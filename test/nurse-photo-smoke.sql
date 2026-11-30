begin;
insert into auth.users(id) values
('91000000-0000-4000-8000-000000000001'),('91000000-0000-4000-8000-000000000002'),
('91000000-0000-4000-8000-000000000003');
insert into public.care_teams(id,display_name) values
('92000000-0000-4000-8000-000000000001','Synthetic Team'),('92000000-0000-4000-8000-000000000002','Separate Team');
insert into public.care_members(user_id,team_id,display_name,role) values
('91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','Synthetic parent','papa'),
('91000000-0000-4000-8000-000000000002','92000000-0000-4000-8000-000000000001','Synthetic nurse','nurse'),
('91000000-0000-4000-8000-000000000003','92000000-0000-4000-8000-000000000002','Other nurse','nurse');
set local role anon;
do $$ begin
 begin perform public.care_current_nurse_card(); raise exception 'Anonymous photo access'; exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"91000000-0000-4000-8000-000000000001","app_metadata":{"icare_schedule_admin":true}}';
do $$
declare d date:=(statement_timestamp() at time zone 'Asia/Bangkok')::date;
begin
 begin perform public.care_put_nurse_photo('91000000-0000-4000-8000-000000000003','/9j/MockFixture'); raise exception 'Cross-team portrait'; exception when insufficient_privilege then null;end;
 perform public.care_put_nurse_photo('91000000-0000-4000-8000-000000000002','/9j/MockFixture');
 perform public.care_write_roster(d,0,'assign','[{"nurseId":"91000000-0000-4000-8000-000000000002","start":"00:00","end":"23:59"}]');
 if public.care_current_nurse_card() is not null then raise exception 'Not checked-in must not appear';end if;
end $$;
set local request.jwt.claims = '{"sub":"91000000-0000-4000-8000-000000000002"}';
do $$
declare d date:=(statement_timestamp() at time zone 'Asia/Bangkok')::date;
begin
 begin perform public.care_current_nurse_card(); raise exception 'Nurse saw private sidebar portrait'; exception when insufficient_privilege then null; end;
 perform public.care_write_roster(d,1,'check-in',null,'00:00');
end $$;
set local request.jwt.claims = '{"sub":"91000000-0000-4000-8000-000000000001","app_metadata":{"icare_schedule_admin":true}}';
do $$ begin
 if public.care_current_nurse_card()->>'jpeg' is distinct from '/9j/MockFixture' then raise exception 'Checked-in photo missing';end if;
 begin perform 1 from public.care_roster_nurse_photos; raise exception 'Direct photo table access'; exception when insufficient_privilege then null;end;
 perform public.care_put_nurse_photo('91000000-0000-4000-8000-000000000002',null);
 if public.care_current_nurse_card()->>'jpeg' is not null then raise exception 'Photo removal failed'; end if;
end $$;
rollback;
