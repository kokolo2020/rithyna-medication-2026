begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000003');
insert into public.care_teams(id,display_name) values ('00000000-0000-0000-0000-000000000011','Fixture A'),('00000000-0000-0000-0000-000000000012','Fixture B');
insert into public.care_members(user_id,team_id,display_name,role) values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','Parent A','papa'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012','Parent B','papa'),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000011','Nurse A','nurse');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);

insert into public.care_notes(body,photos) values('Fixture note',array_fill('/9j/AAAAAAAAAAAAAAAA'::text,array[3]));
insert into public.care_notes(body) values('Fixture without photos');
do $$ begin
 if not exists(select from public.care_effective_notes where photo_count=3 and not voided) or not exists(select from public.care_effective_notes where photo_count=0) then
  raise exception 'note photos unavailable'; end if;
 begin
  insert into public.care_notes(body,photos) values('Too many',array_fill('/9j/AAAAAAAAAAAAAAAA'::text,array[4]));
  raise exception 'four photos passed';
 exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin
 if exists(select from public.care_notes) then raise exception 'cross-team photos visible'; end if;
end $$;
set local role anon;
do $$ begin
 begin perform photos from public.care_notes; raise exception 'anon read';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
