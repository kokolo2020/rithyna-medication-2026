begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000003');
insert into public.care_teams(id,display_name) values ('00000000-0000-0000-0000-000000000011','Fixture A'),('00000000-0000-0000-0000-000000000012','Fixture B');
insert into public.care_members(user_id,team_id,display_name,role) values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','Parent A','papa'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012','Parent B','papa'),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000011','Nurse A','nurse');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);

insert into public.care_calendar_portraits(nurse_key,jpeg) values ('fixture','/9j/AAAAAAAAAAAAAAAA')
on conflict (team_id,nurse_key) do update set nurse_key=excluded.nurse_key,jpeg=excluded.jpeg;
insert into public.care_calendar_portraits(nurse_key,jpeg) values ('fixture',null)
on conflict (team_id,nurse_key) do update set nurse_key=excluded.nurse_key,jpeg=excluded.jpeg;
do $$ begin
 if not exists(select from public.care_calendar_portraits where nurse_key='fixture' and jpeg is null) then raise exception 'removal failed'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin
 if exists(select from public.care_calendar_portraits) then raise exception 'cross-team read'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000003","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin
 if exists(select from public.care_calendar_portraits) then raise exception 'nurse read'; end if;
 begin insert into public.care_calendar_portraits(nurse_key,jpeg) values ('fixture',null); raise exception 'nurse write';
 exception when insufficient_privilege then null; end;
end $$;
set local role anon;
do $$ begin
 begin perform 1 from public.care_calendar_portraits; raise exception 'anon read';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
