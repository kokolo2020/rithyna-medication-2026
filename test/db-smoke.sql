-- Run only through psql in a dedicated, disposable, empty Supabase staging project.
-- All role changes and fixtures stay in this transaction; there is intentionally no COMMIT.
\set ON_ERROR_STOP on
\if :{?care_disposable_staging}
\else
  \set care_disposable_staging NOT_CONFIRMED
\endif

begin;
set local lock_timeout = '3s';
set local statement_timeout = '20s';
select set_config('care_smoke.confirmation', :'care_disposable_staging', true);
do $$
begin
  if current_user <> 'postgres'
    or current_setting('care_smoke.confirmation', true) is distinct from 'I_VERIFIED_DISPOSABLE_STAGING' then
    raise exception 'Refusing: verify disposable empty staging as postgres and pass the exact confirmation flag';
  end if;
  if exists (select from auth.users)
    or exists (select from public.care_teams)
    or exists (select from public.care_members)
    or exists (select from public.care_slots)
    or exists (select from public.care_entries) then
    raise exception 'Refusing: staging already contains accounts or care data';
  end if;
end $$;

select set_config('care_smoke.team', gen_random_uuid()::text, true),
       set_config('care_smoke.other_team', gen_random_uuid()::text, true),
       set_config('care_smoke.papa', gen_random_uuid()::text, true),
       set_config('care_smoke.nurse', gen_random_uuid()::text, true),
       set_config('care_smoke.inactive', gen_random_uuid()::text, true),
       set_config('care_smoke.other_nurse', gen_random_uuid()::text, true),
       set_config('care_smoke.unassigned', gen_random_uuid()::text, true),
       set_config('care_smoke.old_slot', gen_random_uuid()::text, true),
       set_config('care_smoke.new_slot', gen_random_uuid()::text, true),
       set_config('care_smoke.other_slot', gen_random_uuid()::text, true),
       set_config('care_smoke.schedule_key', gen_random_uuid()::text, true),
       set_config('care_smoke.old_date', ((current_timestamp at time zone 'Asia/Bangkok')::date-2)::text, true),
       set_config('care_smoke.new_date', ((current_timestamp at time zone 'Asia/Bangkok')::date-1)::text, true);

-- Fixture UUIDs are not credentials. These rows have fake emails and no passwords.
-- Inserting directly avoids Auth API, mail, and reliance on external identity providers.
insert into auth.users(id, aud, role, email)
select current_setting('care_smoke.'||name)::uuid, 'authenticated', 'authenticated',
       name||'@db-smoke.invalid'
from unnest(array['papa','nurse','inactive','other_nurse','unassigned']) as fixture(name);

insert into public.care_teams(id,display_name) values
 (current_setting('care_smoke.team')::uuid,'Synthetic one'),
 (current_setting('care_smoke.other_team')::uuid,'Synthetic two');

insert into public.care_members(user_id,team_id,display_name,role,active) values
 (current_setting('care_smoke.papa')::uuid,current_setting('care_smoke.team')::uuid,'Example parent','papa',true),
 (current_setting('care_smoke.nurse')::uuid,current_setting('care_smoke.team')::uuid,'Example nurse','nurse',true),
 (current_setting('care_smoke.inactive')::uuid,current_setting('care_smoke.team')::uuid,'Example inactive','nurse',false),
 (current_setting('care_smoke.other_nurse')::uuid,current_setting('care_smoke.other_team')::uuid,'Example outside nurse','nurse',true);

insert into public.care_slots(id,team_id,schedule_key,scheduled_time,label,items,starts_on,ends_before)
values
 (current_setting('care_smoke.old_slot')::uuid,current_setting('care_smoke.team')::uuid,
  current_setting('care_smoke.schedule_key')::uuid,time '08:30','Fixture slot before',
  '[{"name":"Fixture A","amount":"Sample amount"},{"name":"Fixture B","amount":"Second amount"}]'::jsonb,
  date '2000-01-01',current_setting('care_smoke.new_date')::date),
 (current_setting('care_smoke.new_slot')::uuid,current_setting('care_smoke.team')::uuid,
  current_setting('care_smoke.schedule_key')::uuid,time '09:00','Fixture slot after',
  '[{"name":"Fixture C","amount":"Revised amount"}]'::jsonb,current_setting('care_smoke.new_date')::date,null),
 (current_setting('care_smoke.other_slot')::uuid,current_setting('care_smoke.other_team')::uuid,
  gen_random_uuid(),time '10:00','Other team slot',
  '[{"name":"Fixture D","amount":"Other amount"}]'::jsonb,date '2000-01-01',null);

-- Match PostgREST's SQL role and claims GUC; this does not mint a real JWT.
set local role anon;
select set_config('request.jwt.claim.sub','',true),
       set_config('request.jwt.claims','{"role":"anon"}',true);
do $$
begin
  begin
    perform count(*) from public.care_members;
    raise exception 'Anonymous membership SELECT unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from public.care_slots;
    raise exception 'Anonymous schedule SELECT unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  begin
    perform count(*) from public.care_entries;
    raise exception 'Anonymous history SELECT unexpectedly succeeded';
  exception when insufficient_privilege then null; end;
  if has_function_privilege(current_user, 'public.care_log_entry(uuid,date,date,time without time zone,text,uuid)', 'EXECUTE') then
    raise exception 'Anonymous logging EXECUTE was granted';
  end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims',json_build_object('role','authenticated','sub',current_setting('care_smoke.nurse'))::text,true);
do $$
declare
  d date := current_setting('care_smoke.old_date')::date;
  old_slot uuid := current_setting('care_smoke.old_slot')::uuid;
  new_slot uuid := current_setting('care_smoke.new_slot')::uuid;
  other_slot uuid := current_setting('care_smoke.other_slot')::uuid;
  nurse uuid := current_setting('care_smoke.nurse')::uuid;
  e public.care_entries;
begin
  if auth.uid() is distinct from nurse then raise exception 'Nurse claim was not resolved'; end if;
  if (select count(*) from public.care_members) <> 1
    or not exists (select from public.care_members where user_id=nurse) then
    raise exception 'Nurse must see only their own membership';
  end if;
  if (select count(*) from public.care_slots) <> 2
    or exists (select from public.care_slots where id=other_slot) then
    raise exception 'Nurse schedule RLS scope is incorrect';
  end if;
  if has_table_privilege(current_user,'public.care_entries','INSERT')
    or has_table_privilege(current_user,'public.care_entries','UPDATE')
    or has_table_privilege(current_user,'public.care_entries','DELETE') then
    raise exception 'Authenticated direct mutation access was granted';
  end if;
  begin
    perform public.care_log_entry(old_slot,d,d,time '08:38','',current_setting('care_smoke.papa')::uuid);
    raise exception 'Nurse unexpectedly logged for someone else';
  exception when insufficient_privilege then null; end;
  begin
    perform public.care_log_entry(other_slot,d,d,time '10:10','');
    raise exception 'Nurse unexpectedly logged on another team slot';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.care_log_entry(new_slot,d,d,time '09:10','');
    raise exception 'Nurse unexpectedly used a schedule version not active that day';
  exception when invalid_parameter_value then null; end;
  select * into strict e from public.care_log_entry(old_slot,d,d,time '08:38','   A synthetic retrospective log   ');
  if e.slot_id is distinct from old_slot or e.scheduled_date is distinct from d or e.actual_date is distinct from d
    or e.actual_time is distinct from time '08:38' or e.scheduled_time is distinct from time '08:30'
    or e.slot_label is distinct from 'Fixture slot before'
    or e.given_by_id is distinct from nurse or e.logged_by_id is distinct from nurse
    or e.given_by_name is distinct from 'Example nurse' or e.logged_by_name is distinct from 'Example nurse'
    or e.items is distinct from '[{"name":"Fixture A","amount":"Sample amount"},{"name":"Fixture B","amount":"Second amount"}]'::jsonb
    or e.note is distinct from 'A synthetic retrospective log' then
    raise exception 'Exact historical schedule or attributed snapshot is incorrect';
  end if;
end $$;

select set_config('request.jwt.claims',json_build_object('role','authenticated','sub',current_setting('care_smoke.papa'))::text,true);
do $$
declare
  d date := current_setting('care_smoke.new_date')::date;
  old_slot uuid := current_setting('care_smoke.old_slot')::uuid;
  new_slot uuid := current_setting('care_smoke.new_slot')::uuid;
  nurse uuid := current_setting('care_smoke.nurse')::uuid;
  papa uuid := current_setting('care_smoke.papa')::uuid;
  e public.care_entries;
begin
  if auth.uid() is distinct from papa then raise exception 'Papa claim was not resolved'; end if;
  if (select count(*) from public.care_members) <> 2
    or not exists (select from public.care_members where user_id=nurse and role='nurse')
    or not exists (select from public.care_members where user_id=papa and role='papa') then
    raise exception 'Papa membership visibility must exclude inactive and outside members';
  end if;
  begin
    perform public.care_log_entry(new_slot,d,d,time '09:05','',current_setting('care_smoke.other_nurse')::uuid);
    raise exception 'Papa unexpectedly logged for an outside caregiver';
  exception when insufficient_privilege then null; end;
  begin
    perform public.care_log_entry(new_slot,d,d,time '09:05','',current_setting('care_smoke.inactive')::uuid);
    raise exception 'Papa unexpectedly logged for an inactive caregiver';
  exception when insufficient_privilege then null; end;
  begin
    perform public.care_log_entry(old_slot,d-1,d-1,time '09:10','Must not overwrite');
    raise exception 'Duplicate slot date was accepted for different logger';
  exception when unique_violation then null; end;
  select * into strict e from public.care_entries where slot_id=old_slot;
  if e.note is distinct from 'A synthetic retrospective log' or e.logged_by_id is distinct from nurse then
    raise exception 'Original record changed after duplicate';
  end if;
  select * into strict e from public.care_log_entry(new_slot,d,d,time '09:05','',nurse);
  if e.logged_by_id is distinct from papa or e.given_by_id is distinct from nurse
    or e.logged_by_name is distinct from 'Example parent' or e.given_by_name is distinct from 'Example nurse'
    or e.slot_label is distinct from 'Fixture slot after'
    or e.items is distinct from '[{"name":"Fixture C","amount":"Revised amount"}]'::jsonb then
    raise exception 'New schedule version or delegation attribution is incorrect';
  end if;
  if (select count(*) from public.care_entries) <> 2 then
    raise exception 'Expected exactly two own-team entries';
  end if;
end $$;

select set_config('request.jwt.claims',json_build_object('role','authenticated','sub',current_setting('care_smoke.other_nurse'))::text,true);
do $$
declare
  d date := current_setting('care_smoke.new_date')::date;
  other_slot uuid := current_setting('care_smoke.other_slot')::uuid;
begin
  if (select count(*) from public.care_members) <> 1 or (select count(*) from public.care_slots) <> 1
    or not exists (select from public.care_slots where id=other_slot)
    or exists (select from public.care_entries) then
    raise exception 'Other team could read data across teams';
  end if;
  perform public.care_log_entry(other_slot,d,d,time '10:08','Separate team');
  if (select count(*) from public.care_entries) <> 1 then
    raise exception 'Other team did not see its own entry only';
  end if;
end $$;

select set_config('request.jwt.claims',json_build_object('role','authenticated','sub',current_setting('care_smoke.nurse'))::text,true);
do $$
begin
  if (select count(*) from public.care_entries) <> 2
    or exists (select from public.care_entries where slot_id=current_setting('care_smoke.other_slot')::uuid) then
    raise exception 'Nurse history can see an entry from another team';
  end if;
end $$;

do $$
declare
  fixture text;
  d date := current_setting('care_smoke.new_date')::date;
begin
  foreach fixture in array array['inactive','unassigned'] loop
    perform set_config('request.jwt.claims',json_build_object('role','authenticated','sub',current_setting('care_smoke.'||fixture))::text,true);
    if exists (select from public.care_members) or exists (select from public.care_slots)
      or exists (select from public.care_entries) then
      raise exception 'Unassigned or inactive identity exposed rows: %', fixture;
    end if;
    begin
      perform public.care_log_entry(current_setting('care_smoke.new_slot')::uuid,d,d,time '09:15','');
      raise exception 'Unassigned or inactive identity logged data: %', fixture;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;

reset role;
rollback;
\echo 'PASS: role/RLS/attribution/version/duplicate assertions passed; fixtures rolled back.'
