begin;
insert into auth.users(id) values
('71000000-0000-4000-8000-000000000001'),('71000000-0000-4000-8000-000000000002'),
('71000000-0000-4000-8000-000000000003'),('71000000-0000-4000-8000-000000000004');
insert into public.care_teams(id,display_name) values
('72000000-0000-4000-8000-000000000001','Synthetic Team'),('72000000-0000-4000-8000-000000000002','Separate Team');
insert into public.care_members(user_id,team_id,display_name,role) values
('71000000-0000-4000-8000-000000000001','72000000-0000-4000-8000-000000000001','Synthetic Parent','papa'),
('71000000-0000-4000-8000-000000000002','72000000-0000-4000-8000-000000000001','Synthetic Nurse','nurse'),
('71000000-0000-4000-8000-000000000003','72000000-0000-4000-8000-000000000001','Replacement Nurse','nurse'),
('71000000-0000-4000-8000-000000000004','72000000-0000-4000-8000-000000000002','Separate Nurse','nurse');
select set_config('care_smoke.roster_day',((transaction_timestamp() at time zone 'Asia/Bangkok')::date)::text,true);
set local role anon;
do $$ begin
  begin perform public.care_read_roster(current_setting('care_smoke.roster_day')::date); raise exception 'Anonymous read'; exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"71000000-0000-4000-8000-000000000001","user_metadata":{"icare_schedule_admin":true}}';
do $$ begin
  begin perform public.care_write_roster(current_setting('care_smoke.roster_day')::date,0,'assign','[]'); raise exception 'Untrusted claim accepted'; exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims = '{"sub":"71000000-0000-4000-8000-000000000001","app_metadata":{"icare_schedule_admin":true}}';
do $$
declare d date:=current_setting('care_smoke.roster_day')::date;
  split jsonb:='[{"nurseId":"71000000-0000-4000-8000-000000000002","start":"08:00","end":"18:00"},{"nurseId":"71000000-0000-4000-8000-000000000003","start":"18:00","end":"23:59"}]';
begin
  begin perform 1 from public.care_roster_shifts; raise exception 'Direct read allowed'; exception when insufficient_privilege then null; end;
  begin perform public.care_write_roster(d,0,'assign','[{"nurseId":"71000000-0000-4000-8000-000000000004","start":"08:00","end":"18:00"}]'); raise exception 'Cross-team assignment'; exception when insufficient_privilege then null; end;
  begin perform public.care_write_roster(d,0,'assign',jsonb_set(split,'{1,start}','"17:30"')); raise exception 'Overlapping shifts accepted'; exception when invalid_parameter_value then null; end;
  if public.care_write_roster(d,0,'assign',split)<>1 then raise exception 'Assignment missing'; end if;
  if (select jsonb_array_length(shifts) from public.care_read_roster(d))<>2 then raise exception 'Both shifts not visible to Papa'; end if;
  begin perform public.care_write_roster(d,0,'assign','[]'); raise exception 'Stale write accepted'; exception when serialization_failure then null; end;
end $$;
set local request.jwt.claims = '{"sub":"71000000-0000-4000-8000-000000000004"}';
do $$ begin
  if exists(select from public.care_read_roster(current_setting('care_smoke.roster_day')::date)) then raise exception 'Cross-team visibility'; end if;
end $$;
set local request.jwt.claims = '{"sub":"71000000-0000-4000-8000-000000000003"}';
do $$
declare d date:=current_setting('care_smoke.roster_day')::date;
begin
  if not exists(select from public.care_read_roster(d) where revision=1 and jsonb_array_length(shifts)=1 and shifts->0->>'start'='18:00') then raise exception 'Nurse must see only own shift'; end if;
  begin perform public.care_write_roster(d,1,'check-in',null,'08:00'); raise exception 'Nurse confirmed another shift'; exception when insufficient_privilege then null; end;
  begin perform public.care_write_roster(d,1,'assign','[]'); raise exception 'Nurse can assign'; exception when insufficient_privilege then null; end;
  if public.care_write_roster(d,1,'check-in',null,'18:00')<>2 then raise exception 'Check-in missing'; end if;
end $$;
set local request.jwt.claims = '{"sub":"71000000-0000-4000-8000-000000000001","app_metadata":{"icare_schedule_admin":true}}';
do $$
declare d date:=current_setting('care_smoke.roster_day')::date;
  roster jsonb;
  split jsonb:='[{"nurseId":"71000000-0000-4000-8000-000000000002","start":"08:00","end":"18:00"},{"nurseId":"71000000-0000-4000-8000-000000000003","start":"18:00","end":"23:59"}]';
begin
  select shifts into strict roster from public.care_read_roster(d);
  if roster->0->>'confirmedAt' is not null or roster->1->>'confirmedAt' is null then raise exception 'Wrong shift confirmation'; end if;
  if public.care_write_roster(d,2,'assign',jsonb_set(split,'{0,start}','"09:00"'))<>3 then raise exception 'Edit not saved'; end if;
  select shifts into strict roster from public.care_read_roster(d);
  if roster->0->>'start' is distinct from '09:00' or roster->1->>'confirmedAt' is null then raise exception 'Edit reset unrelated confirmation'; end if;
  if public.care_write_roster(d,3,'assign',jsonb_build_array(split->0))<>4 then raise exception 'Remove not saved'; end if;
  select shifts into strict roster from public.care_read_roster(d);
  if jsonb_array_length(roster)<>1 then raise exception 'Shift still present'; end if;
  perform public.care_write_roster(d,4,'assign','[]');
  if not exists(select from public.care_read_roster(d) where revision=5 and shifts='[]'::jsonb) then raise exception 'Clear did not keep revision'; end if;
end $$;
rollback;
