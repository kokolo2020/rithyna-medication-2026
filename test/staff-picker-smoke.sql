begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.care_teams(id,display_name) values ('00000000-0000-0000-0000-000000000011','Fixture A');
insert into public.care_members(user_id,team_id,display_name,role) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','Parent A','papa');
insert into public.care_directory(id,team_id,role,name) values ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','nurse','Example Nurse');
set local role service_role;

select public.care_register_pin_member('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','example nurse');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);
select set_config('fixture.share',public.care_make_staff_picker(false)::text,true);
do $$ begin if public.care_make_staff_picker(false)::text<>current_setting('fixture.share') then raise exception 'opening changes token';end if;end $$;
set local role anon;
do $$ begin
 if public.care_staff_picker_names('11111111-1111-1111-1111-111111111111') is not null then raise exception 'unknown token disclosed data';end if;
 if public.care_staff_picker_names(current_setting('fixture.share')::uuid)->'names'->0->>'name' is distinct from 'Example Nurse' then raise exception 'picker names missing';end if;
 begin perform public.care_make_staff_picker(false);raise exception 'anonymous link creation';exception when insufficient_privilege then null;end;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin
 begin perform public.care_make_staff_picker(true);raise exception 'nurse link creation';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);
select public.care_make_staff_picker(true);
do $$ begin if public.care_staff_picker_names(current_setting('fixture.share')::uuid) is not null then raise exception 'old link remained active';end if;end $$;
rollback;
