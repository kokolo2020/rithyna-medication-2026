begin;
insert into auth.users(id) values
('a1000000-0000-4000-8000-000000000001'),('a1000000-0000-4000-8000-000000000002'),('a1000000-0000-4000-8000-000000000003');
insert into public.care_teams(id,display_name) values
('a2000000-0000-4000-8000-000000000001','Synthetic team'),('a2000000-0000-4000-8000-000000000002','Separate team');
insert into public.care_members(user_id,team_id,display_name,role) values
('a1000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','Synthetic parent','papa'),
('a1000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000001','Synthetic nurse','nurse'),
('a1000000-0000-4000-8000-000000000003','a2000000-0000-4000-8000-000000000002','Other parent','papa');
insert into public.care_slots(id,team_id,scheduled_time,label,items,starts_on) values
('a3000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','06:00','Fictional slot','[{"name":"Fictional medicine","amount":"Sample amount"}]',date '2020-01-01');
insert into public.care_notes(id,team_id,author_id,body) values
('a4000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','Original sample note');
set local role anon;
do $$ begin
 begin perform 1 from public.care_effective_entries;raise exception 'Anon read';exception when insufficient_privilege then null;end;
end $$;
set local role authenticated;
set local request.jwt.claims='{"sub":"a1000000-0000-4000-8000-000000000001","app_metadata":{"icare_schedule_admin":true}}';
do $$
declare id_dose uuid;
begin
 select id into id_dose from public.care_log_entry('a3000000-0000-4000-8000-000000000001','2021-01-01','2021-01-01','07:00');
 perform set_config('test.amend_dose',id_dose::text,true);
end $$;
do $$
declare id_dose uuid:=current_setting('test.amend_dose')::uuid; id_note uuid:='a4000000-0000-4000-8000-000000000001';
begin
 if public.care_amend_record('dose',id_dose,0,'edit','2021-01-01 06:00+07','Corrected observation','Verified date and time')<>1 then raise exception 'Correction not saved';end if;
 if not exists(select from public.care_effective_entries where id=id_dose and actual_time='06:00' and note='Corrected observation' and revision=1 and logged_by_name='Synthetic parent') then raise exception 'Effective row incorrect';end if;
 if not exists(select from public.care_entries where id=id_dose and actual_time='07:00' and note='') then raise exception 'Original dose was altered';end if;
 begin perform public.care_amend_record('dose',id_dose,0,'void',null,null,'Stale');raise exception 'Stale edit succeeded';exception when serialization_failure then null;end;
 perform public.care_amend_record('dose',id_dose,1,'void',null,null,'Entered by mistake');
 if not exists(select from public.care_effective_entries where id=id_dose and voided and revision=2) then raise exception 'Void not visible';end if;
 begin perform public.care_log_entry('a3000000-0000-4000-8000-000000000001','2021-01-01','2021-01-01','06:00');raise exception 'Void allowed duplicate';exception when unique_violation then null;end;
 perform public.care_amend_record('note',id_note,0,'edit','2021-01-01 09:00+07','Corrected sample note','Confirmed wording');
 if not exists(select from public.care_effective_notes where id=id_note and body='Corrected sample note') then raise exception 'Note edit missing';end if;
 perform public.care_amend_record('note',id_note,1,'void',null,null,'Duplicate observation');
 if not exists(select from public.care_effective_notes where id=id_note and voided) then raise exception 'Note void missing';end if;
 if not exists(select from public.care_notes where id=id_note and body='Original sample note') then raise exception 'Original note was altered';end if;
end $$;
set local request.jwt.claims='{"sub":"a1000000-0000-4000-8000-000000000002","app_metadata":{"icare_schedule_admin":true}}';
do $$ begin
 if not exists(select from public.care_effective_entries where voided) then raise exception 'Nurse cannot see medication interlock';end if;
 if exists(select from public.care_effective_notes) then raise exception 'Nurse sees private notes';end if;
 begin perform public.care_amend_record('dose',current_setting('test.amend_dose')::uuid,2,'void',null,null,'No');raise exception 'Nurse amended';exception when insufficient_privilege then null;end;
end $$;
set local request.jwt.claims='{"sub":"a1000000-0000-4000-8000-000000000003","app_metadata":{"icare_schedule_admin":true}}';
do $$ begin
 if exists(select from public.care_effective_entries) then raise exception 'Separate team read medication';end if;
 begin perform public.care_amend_record('dose',current_setting('test.amend_dose')::uuid,2,'void',null,null,'No');raise exception 'Cross-team amended';exception when insufficient_privilege then null;end;
end $$;
rollback;
