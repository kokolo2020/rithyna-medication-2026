begin;
insert into auth.users(id) values
('81000000-0000-4000-8000-000000000001'),('81000000-0000-4000-8000-000000000002'),
('81000000-0000-4000-8000-000000000003'),('81000000-0000-4000-8000-000000000004');
insert into public.care_teams(id,display_name) values
('82000000-0000-4000-8000-000000000001','Synthetic Team'),('82000000-0000-4000-8000-000000000002','Separate Team');
insert into public.care_members(user_id,team_id,display_name,role) values
('81000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000001','Synthetic Parent','papa');
insert into public.care_therapy_members(user_id,team_id,display_name,discipline) values
('81000000-0000-4000-8000-000000000002','82000000-0000-4000-8000-000000000001','Synthetic PT','PT'),
('81000000-0000-4000-8000-000000000003','82000000-0000-4000-8000-000000000001','Synthetic OT','OT'),
('81000000-0000-4000-8000-000000000004','82000000-0000-4000-8000-000000000002','Other OT','OT');
insert into public.care_therapy_visits(id,team_id,therapist_id,starts_at) values
('83000000-0000-4000-8000-000000000001','82000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000002',now()),
('83000000-0000-4000-8000-000000000002','82000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000003',now()),
('83000000-0000-4000-8000-000000000003','82000000-0000-4000-8000-000000000002','81000000-0000-4000-8000-000000000004',now()),
('83000000-0000-4000-8000-000000000004','82000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000002',now()+interval '1 day');
insert into public.care_slots(team_id,scheduled_time,label,items,starts_on) values
('82000000-0000-4000-8000-000000000001','08:00','Synthetic med','[{"name":"Example","amount":"Synthetic"}]',current_date-1);
set local role anon;
do $$ begin
 begin perform public.care_therapy_today();raise exception 'Anonymous therapy access';exception when insufficient_privilege then null;end;
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"81000000-0000-4000-8000-000000000002"}';
do $$
declare a uuid:='83000000-0000-4000-8000-000000000001'; view_data jsonb;
begin
 view_data:=public.care_therapy_today();
 if jsonb_array_length(view_data->'visits')<>1 or view_data->'visits'->0->>'discipline'<>'PT' then raise exception 'Unrelated visits visible';end if;
 if exists(select from public.care_slots) then raise exception 'Therapist reads meds';end if;
 begin perform public.care_therapy_check_in('83000000-0000-4000-8000-000000000002',0,'arrived');raise exception 'Wrote other therapist’s visit';exception when insufficient_privilege then null;end;
 begin perform public.care_therapy_check_in('83000000-0000-4000-8000-000000000004',0,'arrived');raise exception 'Wrote another day';exception when insufficient_privilege then null;end;
 if public.care_therapy_check_in(a,0,'on_way')<>1 then raise exception 'On the way failed';end if;
 begin perform public.care_therapy_check_in(a,0,'arrived');raise exception 'Stale update accepted';exception when serialization_failure then null;end;
 if public.care_therapy_check_in(a,1,'arrived')<>2 then raise exception 'Arrival failed';end if;
 if public.care_therapy_check_in(a,2,'note','@waiting area')<>3 then raise exception 'Note failed';end if;
 view_data:=public.care_therapy_today()->'visits'->0;
 if view_data->>'status'<>'arrived' or view_data->>'note'<>'@waiting area' or view_data->>'statusAt' is null then raise exception 'Note suppressed arrival or missing attribution time';end if;
end $$;
set local request.jwt.claims = '{"sub":"81000000-0000-4000-8000-000000000001","app_metadata":{"icare_schedule_admin":true}}';
do $$ begin
 if jsonb_array_length(public.care_therapy_today()->'visits')<>2 then raise exception 'Parent visibility incorrect';end if;
 begin perform public.care_therapy_check_in('83000000-0000-4000-8000-000000000002',0,'arrived');raise exception 'Parent impersonated a therapist';exception when insufficient_privilege then null;end;
end $$;
rollback;
