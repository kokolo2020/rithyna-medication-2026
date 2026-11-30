begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000003');
insert into public.care_teams(id,display_name) values ('00000000-0000-0000-0000-000000000011','Fixture A'),('00000000-0000-0000-0000-000000000012','Fixture B');
insert into public.care_members(user_id,team_id,display_name,role) values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','Parent A','papa'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012','Parent B','papa'),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000011','Nurse A','nurse');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);
insert into public.care_directory(role,name) values ('nurse','Example A'),('pt','Example B'),('ot','Example C');
update public.care_directory set therapist_jpeg='/9j/'||repeat('A',20) where role in ('pt','ot');
do $$ begin
 if (select count(*) from public.care_directory where therapist_jpeg is not null)<>2 then raise exception 'therapist photo update failed'; end if;
 begin
  update public.care_directory set therapist_jpeg='invalid' where role='pt';
  raise exception 'invalid photo allowed';
 exception when check_violation then null; end;
end $$;
update public.care_directory set therapist_jpeg=null where role='ot';
update public.care_directory set name='Edited A',revision=1 where role='nurse' and revision=0;
update public.care_directory set archived=true,revision=2 where role='nurse' and revision=1;
do $$ begin
 if (select count(*) from public.care_directory)<>3 or not exists(select from public.care_directory where archived and revision=2 and name='Edited A') then raise exception 'owner CRUD failed'; end if;
 begin
  delete from public.care_directory;
  raise exception 'hard delete allowed';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin
 if exists(select from public.care_directory) then raise exception 'cross-team read'; end if;
 update public.care_directory set archived=false;
 if found then raise exception 'cross-team write'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000003","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin
 if exists(select therapist_jpeg from public.care_directory) then raise exception 'nurse read'; end if;
 update public.care_directory set therapist_jpeg=null;
 if found then raise exception 'nurse portrait update'; end if;
 begin
  insert into public.care_directory(role,name) values ('pt','Not allowed');
  raise exception 'nurse write';
 exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
 begin perform 1 from public.care_directory; raise exception 'anon read';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
