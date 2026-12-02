import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS \$\$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid \$\$;
 CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS \$\$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}') \$\$;
 CREATE TABLE public.care_teams(id uuid primary key);
 CREATE TABLE public.care_members(user_id uuid primary key,team_id uuid not null references care_teams,role text,active boolean,display_name text);
 CREATE TABLE public.test_pin_accounts(id uuid primary key references care_members, enabled boolean);
 CREATE FUNCTION public.care_actor_team() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS \$\$ SELECT team_id FROM public.care_members WHERE user_id=auth.uid() AND active \$\$;
 CREATE FUNCTION public.care_actor_is_papa_for(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS \$\$ SELECT EXISTS(SELECT 1 FROM public.care_members WHERE user_id=auth.uid() AND active AND team_id=$1 AND role='papa') \$\$;
 CREATE FUNCTION public.care_has_active_pin_account() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS \$\$ SELECT EXISTS(SELECT 1 FROM public.test_pin_accounts a JOIN public.care_members m ON m.user_id=a.id WHERE a.id=auth.uid() AND m.active AND m.role='nurse' AND a.enabled) \$\$;
`);
await db.exec(await readFile('care-calendar.sql','utf8'));
await db.exec(await readFile('care-appointments.sql','utf8'));
const uuid=n=>n+'0000000-0000-4000-8000-000000000000';
const a=uuid(1),b=uuid(2),papa=uuid(3),nurse=uuid(4),other=uuid(5),outsider=uuid(6),disabled=uuid(7),therapist=uuid(8);
await db.exec(`INSERT INTO care_teams VALUES ('${a}'),('${b}');
 INSERT INTO care_members (user_id,team_id,role,active) VALUES ('${papa}','${a}','papa',true), ('${nurse}','${a}','nurse',true), ('${other}','${a}','nurse',true), ('${outsider}','${b}','nurse',true), ('${disabled}','${a}','nurse',false), ('${therapist}','${a}','ot',true);
 INSERT INTO test_pin_accounts VALUES ('${nurse}',true),('${other}',true),('${outsider}',true),('${disabled}',true);
 INSERT INTO care_calendar_plans (team_id,day,kind,label,starts,ends,created_by) VALUES
 ('${a}',current_date+1,'appointment','Papa visit','10:00',null,'${papa}'),
 ('${a}',current_date+1,'pt','Other PT','11:00',null,'${other}'),
 ('${a}',current_date+1,'nurse','Shift','11:00','12:00',null),
 ('${a}',current_date-1,'ot','Old OT','10:00',null,'${papa}'),
 ('${b}',current_date+1,'appointment','Other team','10:00',null,null);`);
const select=async sql=>(await db.query(sql)).rows;
const who=async (id,metadata,role='authenticated')=>db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${id??''}'; SET request.jwt.claims = '${JSON.stringify({app_metadata:metadata})}'; SET ROLE ${role};`);
const staff={icare_live_staff:true},admin={icare_schedule_admin:true};
const list=()=>select('select label from care_calendar_plans where cancelled_at is null order by label');
await who(null,{},'anon');await assert.rejects(list,/permission denied/);
await who(nurse,staff);assert.deepEqual(await list(),[{label:'Other PT'},{label:'Papa visit'}]);
await assert.rejects(select("insert into care_calendar_plans (day,kind,label,starts) values (current_date+1,'nurse','Forbidden','09:00') returning id"),/row-level security/);
await assert.rejects(select(`insert into care_calendar_plans (team_id,day,kind,label,starts) values ('${b}',current_date+1,'pt','Forbidden','09:00') returning id`),/permission denied/);
await assert.rejects(select("delete from care_calendar_plans where label='Papa visit' returning id"),/permission denied/);
assert.deepEqual(await select("update care_calendar_plans set label='Bad' where label='Papa visit' returning label"),[]);
assert.deepEqual(await select("update care_calendar_plans set label='Bad' where label='Other PT' returning label"),[]);
const add="insert into care_calendar_plans (day,kind,label,starts,ends) values (current_date+1,'ot','Nurse OT','09:00',null) returning id,created_by,revision";
let [mine]=await select(add);assert.equal(mine.created_by,nurse);assert.equal(mine.revision,1);
assert.equal((await select("update care_calendar_plans set label='Renamed',revision=2 where id='"+mine.id+"' and revision=1 returning label"))[0].label,'Renamed');
assert.deepEqual(await select("update care_calendar_plans set label='Race' where id='"+mine.id+"' and revision=1 returning label"),[]);
assert.equal((await select("update care_calendar_plans set cancelled_at=now(),revision=3 where id='"+mine.id+"' returning id"))[0].id,mine.id);
assert.equal((await list()).some(x=>x.label==='Renamed'),false);
assert.deepEqual(await select("update care_calendar_plans set cancelled_at=null where id='"+mine.id+"' returning id"),[]);
assert.equal((await select(add)).length,1);
await assert.rejects(select(add),/duplicate key/);
await who(other,staff);assert(!((await select('select label from care_calendar_plans')).find(x=>x.label==='Renamed')));
await who(outsider,staff);assert.deepEqual(await list(),[{label:'Other team'}]);
await who(disabled,staff);assert.deepEqual(await list(),[]);
await who(therapist,staff);assert.deepEqual(await list(),[]);
await who(nurse,{});assert.deepEqual(await list(),[]);
await who(papa,admin);assert.equal((await select("update care_calendar_plans set label='Papa rescheduled' where label='Other PT' returning label"))[0].label,'Papa rescheduled');
assert.deepEqual(await select("update care_calendar_plans set label='Not allowed' where kind='nurse' returning id"),[]);
assert((await list()).some(x=>x.label==='Shift'));

await db.exec(`RESET ROLE;
 CREATE TABLE public.care_directory (id uuid primary key, team_id uuid, role text, archived boolean);
 CREATE TABLE public.care_staff_pin_accounts (user_id uuid, directory_id uuid);
 INSERT INTO care_directory VALUES ('${uuid(1)}','${a}','nurse',false),('${uuid(2)}','${a}','nurse',false),('${uuid(3)}','${a}','nurse',true);
 INSERT INTO care_staff_pin_accounts VALUES ('${nurse}','${uuid(1)}'),('${other}','${uuid(2)}'),('${disabled}','${uuid(3)}');`);
await db.exec(await readFile('care-nurse-cartoons.sql','utf8'));
await db.exec(`INSERT INTO care_nurse_cartoons VALUES ('${uuid(1)}','/9j/AAAAAAAAAAAAAA=='),('${uuid(2)}','/9j/BBBBBBBBBBBBBB=='),('${uuid(3)}','/9j/CCCCCCCCCCCCCC==');`);
const pics=()=>select('select jpeg from care_nurse_cartoons');
await who(nurse,staff);assert.deepEqual(await pics(),[{jpeg:'/9j/AAAAAAAAAAAAAA=='}]);
assert.deepEqual(await select('select jpeg from care_nurse_cartoons limit 1'),[{jpeg:'/9j/AAAAAAAAAAAAAA=='}]);
await assert.rejects(select('select directory_id from care_nurse_cartoons'),/permission denied/);
await who(other,staff);assert.deepEqual(await pics(),[{jpeg:'/9j/BBBBBBBBBBBBBB=='}]);
await who(papa,admin);assert.deepEqual(await pics(),[]);
await who(therapist,staff);assert.deepEqual(await pics(),[]);
await who(disabled,staff);assert.deepEqual(await pics(),[]);
await who(null,{},'anon');await assert.rejects(pics,/permission denied/);
console.log('SQL: same-team active staff only; shift, anonymous, archived, cross-team, ownership, soft cancellation and Papa override all passed.');

await db.exec(`RESET ROLE;
 ALTER TABLE public.care_directory ADD COLUMN name text;
 UPDATE public.care_directory SET name=' Nurse Example ' WHERE id='${uuid(1)}';
 UPDATE public.care_directory SET name='Second Nurse' WHERE id='${uuid(2)}';
 CREATE TABLE public.care_calendar_portraits(team_id uuid,nurse_key text,jpeg text,primary key(team_id,nurse_key));
 INSERT INTO care_calendar_portraits VALUES
 ('${a}','nurse example','uploaded'),('${b}','nurse example','different team');
`);
await db.exec(await readFile('supabase/migrations/20261202150000_icare_nurse_profile_photo.sql','utf8'));
const own=async()=>(await select('select public.care_own_nurse_profile_photo() as jpeg'))[0].jpeg;
await who(nurse,staff);assert.equal(await own(),'uploaded');
await who(other,staff);assert.equal(await own(),'/9j/BBBBBBBBBBBBBB==');
await who(outsider,staff);assert.equal(await own(),null);
await who(disabled,staff);assert.equal(await own(),null);
await who(papa,admin);assert.equal(await own(),null);
await who(null,{},'anon');await assert.rejects(own,/permission denied/);
console.log('Nurse portrait: current upload, private team scope and original cartoon fallback passed.');

await db.exec('RESET ROLE');
await db.exec(await readFile('supabase/migrations/20261201010000_icare_appointment_completion.sql','utf8'));
const ids={past:uuid(9),untimed:'01000000-0000-4000-8000-000000000000',range:'02000000-0000-4000-8000-000000000000',other:'03000000-0000-4000-8000-000000000000'};
await db.exec(`
 UPDATE care_members SET display_name='Example Nurse' WHERE user_id='${nurse}';
 INSERT INTO care_calendar_plans (id,team_id,day,kind,label,starts,ends,created_by) VALUES
 ('${ids.past}','${a}',(clock_timestamp() at time zone 'Asia/Bangkok')::date-1,'appointment','Past visit','10:00',null,'${papa}'),
 ('${ids.untimed}','${a}',(clock_timestamp() at time zone 'Asia/Bangkok')::date,'pt','No time',null,null,null),
 ('${ids.range}','${a}',(clock_timestamp() at time zone 'Asia/Bangkok')::date,'ot','Range','00:00','23:59:59','${other}'),
 ('${ids.other}','${b}',(clock_timestamp() at time zone 'Asia/Bangkok')::date-1,'pt','Other team old','10:00',null,null);`);
const done=async(id,rev=1)=>(await select(`select public.care_complete_appointment('${id}',${rev}) as outcome`))[0].outcome.status;
await who(null,{},'anon');await assert.rejects(done(ids.past),/permission denied/);
await who(disabled,staff);await assert.rejects(done(ids.past),/privilege/);
await who(therapist,staff);await assert.rejects(done(ids.past),/privilege/);
await who(nurse,staff);
assert.equal(await done(ids.other),'conflict');
assert.equal(await done(ids.untimed),'not_due');
assert.equal(await done(ids.range),'not_due');
assert.equal(await done(ids.past,2),'conflict');
assert.equal(await done(ids.past),'done');
await who(papa,admin);assert.equal(await done(ids.past),'done');
assert.deepEqual(await select("select completed_by_name,revision from care_calendar_plans where id='"+ids.past+"'"),[{completed_by_name:'Example Nurse',revision:2}]);
await assert.rejects(select("update care_calendar_plans set completed_by_name='Fake'"),/permission denied/);
await db.close();
console.log('Completion time, actor, stale revision, idempotence and denied targets verified.');
