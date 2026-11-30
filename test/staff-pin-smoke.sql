begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.care_teams(id,display_name) values ('00000000-0000-0000-0000-000000000011','Fixture A');
insert into public.care_members(user_id,team_id,display_name,role) values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','Parent A','papa');
insert into public.care_directory(id,team_id,role,name) values ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','nurse','Example Nurse');
set local role service_role;
do $$ begin
 if not public.care_register_pin_member('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','example nurse') then raise exception 'registration failed';end if;
 for i in 1..6 loop if not public.care_consume_staff_pin_attempt('example nurse') then raise exception 'unexpected block';end if; end loop;
 if public.care_consume_staff_pin_attempt('example nurse') then raise exception '7th attempt accepted';end if;
 if public.care_consume_staff_pin_attempt('unknown') then raise exception 'unknown account accepted';end if;
 if not public.care_note_staff_signin('example nurse','00000000-0000-0000-0000-000000000002') or not public.care_note_staff_signin('example nurse','00000000-0000-0000-0000-000000000002') then raise exception 'sign-in message not created';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002"}',true);
do $$ begin
 if not public.care_has_active_pin_account() then raise exception 'no live link';end if;
 begin perform public.care_consume_staff_pin_attempt('example nurse'); raise exception 'limiter public'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin if (select count(*) from public.care_staff_signins)<>1 then raise exception 'sign-in message not deduplicated';end if; end $$;
update public.care_directory set archived=true where name='Example Nurse';
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002"}',true);
do $$ begin if public.care_has_active_pin_account() or public.care_actor_team() is not null then raise exception 'archive did not revoke'; end if;end $$;
rollback;
