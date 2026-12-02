import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db=new PGlite();
const id=i=>i+'0000000-0000-4000-8000-000000000000';
const [team,team2,papa,target,other,outsider,disabled,mid,anotherPapa,replyId]=[1,2,3,4,5,6,7,8,9].map(id).concat("00000000-0000-4000-8000-000000000010");
// The related response is an independent message.

await db.exec(`
 create role anon; create role authenticated;
 create table test_members(user_id uuid primary key,team_id uuid,role text,active boolean);
 insert into test_members values ('${papa}','${team}','papa',true), ('${target}','${team}','nurse',true),
 ('${other}','${team}','nurse',true), ('${outsider}','${team2}','nurse',true), ('${disabled}','${team}','nurse',false), ('${anotherPapa}','${team}','papa',true);
 create table public.care_messages(team_id uuid,sender_kind text,sender_id uuid,id uuid,staff_id uuid,body text,
   primary key(team_id,sender_kind,sender_id,id));
 create table public.care_message_dismissals(team_id uuid,viewer_id uuid,sender_kind text,sender_id uuid,message_id uuid, foreign key(team_id,sender_kind,sender_id,message_id) references public.care_messages(team_id,sender_kind,sender_id,id));
 create function public.care_message_actor() returns table(user_id uuid,team_id uuid,role text) language sql stable security definer set search_path=''
 as $$select user_id,team_id,role from public.test_members where user_id=nullif(current_setting('test.actor',true),'')::uuid and active$$;
 create function public.care_message_send(p_id uuid,p_body text,p_recipient uuid) returns boolean language plpgsql security definer set search_path='' as $$
 declare a record; begin
  select * into a from public.care_message_actor();
  if a.role='nurse' and p_recipient is null then p_recipient:=a.user_id;
  elsif a.role<>'papa' or not exists(select 1 from public.test_members where user_id=p_recipient and team_id=a.team_id and role='nurse' and active) then return false;end if;
  insert into public.care_messages values(a.team_id,a.role,a.user_id,p_id,p_recipient,p_body) on conflict do nothing;
  return exists (select from public.care_messages where team_id=a.team_id and sender_id=a.user_id and id=p_id and staff_id=p_recipient and body=p_body);
 end $$;
 create function public.care_message_box() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('nurses','[]'::jsonb,'messages',coalesce(jsonb_agg(jsonb_build_object('id',m.id,'sender_kind',m.sender_kind,'message_sender',m.sender_id)), '[]'::jsonb))
 from public.care_messages m cross join public.care_message_actor() a where m.team_id=a.team_id and (a.role='papa' or m.staff_id=a.user_id)
 and not exists(select from public.care_message_dismissals d where d.viewer_id=a.user_id and d.team_id=m.team_id and d.sender_id=m.sender_id and d.sender_kind=m.sender_kind and d.message_id=m.id)
 $$;
`);
await db.exec(await readFile('supabase/migrations/20261201000000_icare_message_photos.sql','utf8'));
const jpeg=Buffer.from([255,216,255,...Array(15).fill(32),255,217]).toString('base64');
const actor=(i='',role='authenticated')=>db.exec(`reset role; set test.actor='${i}'; set role ${role};`);
const scalar=async (sql,vars)=> (await db.query(sql,vars)).rows[0].v;
const add=(recipient=target,j=jpeg)=>scalar('select public.care_send_message_photo($1,$2,$3,$4) v',[mid,'Photo attached.',recipient,j]);
const photo=()=>scalar('select public.care_message_photo($1,$2) v',[papa,mid]);
const box=()=>scalar('select public.care_message_box_with_photos() v');
await actor('','anon');await assert.rejects(photo,/permission denied/);
await actor(papa);assert.equal(await add(outsider),false);assert.equal(await add(disabled),false);
assert.equal(await add(),true);assert.equal(await add(),true);assert.equal(await add(other),false);
assert.equal(await photo(),jpeg);assert.equal((await box()).messages[0].has_photo,true);
await assert.rejects(db.query('select * from icare_message_media.photos'),/permission denied/);
await actor(target);assert.equal(await photo(),jpeg);assert.equal((await box()).messages[0].has_photo,true);
await assert.rejects(add(),/No photo sending access/);
for(const x of [other,outsider]){await actor(x);assert.equal(await photo(),null);assert.equal((await box()).messages.length,0);}
await actor(disabled);await assert.rejects(photo,/No messaging access/);
await db.exec(`reset role; insert into public.care_message_dismissals values ('${team}','${target}','papa','${papa}','${mid}');`);
await actor(target);assert.equal(await photo(),null);assert.equal((await box()).messages.length,0);
await actor(papa);assert.equal(await photo(),jpeg);
await db.exec('reset role');
await db.exec(await readFile('supabase/migrations/20261201020000_icare_message_delete_everyone.sql','utf8'));
await db.exec(`insert into public.care_messages values ('${team}','nurse','${target}','${replyId}','${target}','A separate reply');`);
const remove=(message=mid)=>scalar('select public.care_message_delete_everyone($1) v',[message]);
await actor('','anon');await assert.rejects(remove,/permission denied/);
await actor(target);await assert.rejects(remove,/Papa access required/);
await actor(anotherPapa);assert.equal(await remove(),false);
await actor(papa);assert.equal(await remove(replyId),false);
assert.equal(await remove(),true);assert.equal(await remove(),true);
assert.equal(await add(),false);
assert.equal(await photo(),null);assert.equal((await box()).messages.some(m=>m.id===mid),false);
await actor(target);assert.equal(await photo(),null);assert.equal((await box()).messages.some(m=>m.id===mid),false);
assert.equal((await box()).messages.some(m=>m.id===replyId),true);
await db.exec('reset role');
assert.equal(await scalar('select count(*)::integer v from icare_message_media.photos'),0);
assert.equal(await scalar('select count(*)::integer v from public.care_message_dismissals'),0);
await db.exec(await readFile('supabase/migrations/20261202040000_icare_papa_delete_team_message.sql','utf8'));
await db.exec(await readFile('supabase/migrations/20261202130000_icare_nurse_message_photos.sql','utf8'));
const nursePhotoId=id('a');
const uploadNurse=(recipient=null)=>scalar('select public.care_send_message_photo($1,$2,$3,$4) v',[nursePhotoId,'Photo attached.',recipient,jpeg]);
const readNurse=()=>scalar('select public.care_message_photo($1,$2) v',[target,nursePhotoId]);
await actor(target);await assert.rejects(uploadNurse(other),{code:'42501'});
assert.equal(await uploadNurse(),true);assert.equal(await uploadNurse(),true);
assert.equal(await readNurse(),jpeg);
assert.equal((await box()).messages.find(m=>m.id===nursePhotoId).has_photo,true);
for(const who of [other,outsider]){
 await actor(who);assert.equal(await readNurse(),null);assert(!(await box()).messages.some(m=>m.id===nursePhotoId));
}
await actor(papa);assert.equal(await readNurse(),jpeg);assert((await box()).messages.some(m=>m.id===nursePhotoId&&m.has_photo));
assert.equal(await scalar('select public.care_message_delete_team_message($1,$2,$3) v',['nurse',target,nursePhotoId]),true);
assert.equal(await readNurse(),null);
await actor(target);assert.equal(await readNurse(),null);assert.equal(await uploadNurse(),false);
await db.close();console.log('SQL migration: sender, recipient, wrong nurse, separate team, disabled, anonymous, dismissal and retry checks passed');
