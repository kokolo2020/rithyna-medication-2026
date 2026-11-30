begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002'),('00000000-0000-0000-0000-000000000003');
insert into public.care_teams(id,display_name) values ('00000000-0000-0000-0000-000000000011','Fixture A');
insert into public.care_members(user_id,team_id,display_name,role) values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','Parent A','papa'),
 ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000011','Nurse B','nurse');
insert into public.care_directory(id,team_id,role,name) values
 ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','nurse','Example Nurse'),
 ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000011','nurse','New Nurse');
select public.care_register_pin_member('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','example nurse');
insert into public.care_calendar_plans(team_id,day,kind,label,starts,ends)
 values('00000000-0000-0000-0000-000000000011',(statement_timestamp() at time zone 'Asia/Bangkok')::date,'nurse','Example Nurse','00:00','23:59:59');
insert into public.care_slots(id,team_id,scheduled_time,label,items,starts_on)
 values ('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000011','06:00','Fixture dose','[{"name":"Sample","amount":"Example"}]','2020-01-01'),
 ('00000000-0000-0000-0000-000000000042','00000000-0000-0000-0000-000000000011','09:00','Fixture second dose','[{"name":"Sample","amount":"Example"}]','2020-01-01');
insert into public.care_entries(id,team_id,slot_id,schedule_key,slot_label,scheduled_time,scheduled_date,actual_date,actual_time,given_by_id,given_by_name,logged_by_id,logged_by_name,items,recorded_at)
select case when scheduled_time='06:00' then '00000000-0000-0000-0000-000000000051'::uuid else '00000000-0000-0000-0000-000000000052'::uuid end, team_id,id,schedule_key,label,scheduled_time,
 (statement_timestamp() at time zone 'Asia/Bangkok')::date,(statement_timestamp() at time zone 'Asia/Bangkok')::date,'00:00',
 case when scheduled_time='06:00' then '00000000-0000-0000-0000-000000000002'::uuid else '00000000-0000-0000-0000-000000000003'::uuid end,'Some nurse',
 case when scheduled_time='06:00' then '00000000-0000-0000-0000-000000000002'::uuid else '00000000-0000-0000-0000-000000000003'::uuid end,'Some nurse',items,statement_timestamp() from public.care_slots;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002","app_metadata":{"icare_live_staff":true}}',true);
do $$ begin
 if (select count(*) from public.care_own_shift_entry_ids())<>1 then raise exception 'incorrect ownership scope';end if;
 if public.care_amend_record('dose','00000000-0000-0000-0000-000000000051',0,'edit',statement_timestamp(),'Updated note','Typed wrong note')<>1 then raise exception 'own edit denied';end if;
 begin perform public.care_amend_record('dose','00000000-0000-0000-0000-000000000052',0,'void',null,null,'Not mine');
 raise exception 'other nurse void allowed';exception when insufficient_privilege then null;end;
end $$;
reset role;
insert into public.care_calendar_plans(team_id,day,kind,label,starts,ends)
 values('00000000-0000-0000-0000-000000000011',(statement_timestamp() at time zone 'Asia/Bangkok')::date,'nurse','Nurse B','00:00','23:59:59');
set local role authenticated;
do $$ begin
 if exists(select from public.care_own_shift_entry_ids()) then raise exception 'overlap not blocked';end if;
 begin perform public.care_amend_record('dose','00000000-0000-0000-0000-000000000051',1,'void',null,null,'Ambiguous shift');
 raise exception 'ambiguous shift did not block';exception when insufficient_privilege then null;end;
end $$;
reset role;
delete from public.care_calendar_plans;
set local role authenticated;
do $$ begin
 begin perform public.care_amend_record('dose','00000000-0000-0000-0000-000000000051',1,'void',null,null,'No shift');
 raise exception 'missing shift did not block';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ declare token uuid; begin
 if public.care_amend_record('dose','00000000-0000-0000-0000-000000000052',0,'void',null,null,'Parent correction')<>1 then raise exception 'Papa override denied';end if;
 token=public.care_make_staff_picker(false);
 if jsonb_array_length(public.care_staff_picker_names(token)->'names')<>2 then raise exception 'not all active nurses shown';end if;
 if not exists(select from jsonb_array_elements(public.care_staff_picker_names(token)->'names') n where n->>'name'='New Nurse' and n->>'key' is null) then raise exception 'missing no PIN status';end if;
end $$;
rollback;
