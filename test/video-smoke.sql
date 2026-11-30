begin;
-- Team A contains Papa, two active linked nurses and a therapist directory row.
-- Team B has its own Papa and separate active nurse.
insert into auth.users(id,raw_app_meta_data) values
 ('00000000-0000-0000-0000-000000000001','{"icare_schedule_admin":true}'),
 ('00000000-0000-0000-0000-000000000002','{"icare_schedule_admin":true}'),
 ('00000000-0000-0000-0000-000000000003','{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}'),
 ('00000000-0000-0000-0000-000000000004','{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}'),
 ('00000000-0000-0000-0000-000000000005','{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000002"}'),
 ('00000000-0000-0000-0000-000000000006','{"icare_schedule_admin":true}');
insert into auth.sessions(id,user_id)
 select ('00000000-0000-0000-0000-0000000000'||(11+n)::text)::uuid,
        ('00000000-0000-0000-0000-00000000000'||n::text)::uuid from generate_series(1,6)n;
insert into auth.sessions values('00000000-0000-0000-0000-000000000019','00000000-0000-0000-0000-000000000003');
insert into public.care_teams values ('00000000-0000-0000-0000-000000000021','Fixture A'),('00000000-0000-0000-0000-000000000022','Fixture B');
insert into care_video_private.allowed_teams(team_id,enabled) values ('00000000-0000-0000-0000-000000000021',true),('00000000-0000-0000-0000-000000000022',true);
insert into public.care_members(user_id,team_id,display_name,role) values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','Parent A','papa'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000022','Parent B','papa');
insert into public.care_directory(id,team_id,role,name) values
 ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000021','nurse','Nurse A'),
 ('00000000-0000-0000-0000-000000000032','00000000-0000-0000-0000-000000000021','nurse','Nurse B'),
 ('00000000-0000-0000-0000-000000000033','00000000-0000-0000-0000-000000000021','pt','PT'),
 ('00000000-0000-0000-0000-000000000034','00000000-0000-0000-0000-000000000022','nurse','Nurse C');
set local role service_role;
select public.care_register_pin_member('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000031','nurse a');
select public.care_register_pin_member('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000032','nurse b');
select public.care_register_pin_member('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000034','nurse c');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","session_id":"00000000-0000-0000-0000-000000000012","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ declare c uuid; d jsonb; begin
 if jsonb_array_length(public.care_video_pilot_rpc('state',null,null,null)->'nurses')<>2 then raise exception 'Bad roster';end if;
 if public.care_video_pilot_rpc('start',null,'00000000-0000-0000-0000-000000000005',null)->>'error' <> 'unavailable' then raise exception 'Cross team dial';end if;
 if public.care_video_pilot_rpc('start',null,'00000000-0000-0000-0000-000000000033',null)->>'error' <> 'unavailable' then raise exception 'Therapist dial';end if;
 d=public.care_video_pilot_rpc('start',null,'00000000-0000-0000-0000-000000000003',null)->'call';
 c=(d->>'id')::uuid;
 if c is null or d->>'status'<>'ringing' then raise exception 'No invitation';end if;
 perform set_config('fixture.call',c::text,true);
 if public.care_video_pilot_rpc('offer',c,null,E'v=0\r\na=example')->>'error'<>'unavailable' then raise exception 'Pre-accept media';end if;
 if public.care_video_pilot_rpc('relay',c,null,null)->>'error' is distinct from 'unavailable' then raise exception 'Relay before accept';end if;
 if public.care_video_pilot_rpc('start',null,'00000000-0000-0000-0000-000000000004',null)->>'error'<>'busy' then raise exception 'Two concurrent calls';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000004","session_id":"00000000-0000-0000-0000-000000000015","app_metadata":{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}}',true);
do $$ declare c uuid:=current_setting('fixture.call')::uuid; begin
 if public.care_video_pilot_rpc('state',null,null,null)->>'call' is not null then raise exception 'Unrelated nurse saw call';end if;
 if public.care_video_pilot_rpc('accept',c,null,null)->>'error'<>'unavailable' then raise exception 'Unrelated nurse could join';end if;
end $$;

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000003","session_id":"00000000-0000-0000-0000-000000000014","app_metadata":{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}}',true);
do $$ declare c uuid:=current_setting('fixture.call')::uuid; begin
 if public.care_video_pilot_rpc('state',null,null,null)->'call'->>'id' is distinct from c::text then raise exception 'No callee invite';end if;
 if public.care_video_pilot_rpc('accept',c,null,null)->'call'->>'status'<>'accepted' then raise exception 'Cannot accept';end if;
 if public.care_video_pilot_rpc('relay',c,null,null)->>'authorized' is distinct from 'true' then raise exception 'Authorized nurse relay missing';end if;
 if public.care_video_pilot_rpc('relay',c,null,null)->>'error' is distinct from 'busy' then raise exception 'Relay reissue throttle missing';end if;
 if public.care_video_pilot_rpc('answer',c,null,E'v=0\r\na=example')->>'error'<>'unavailable' then raise exception 'Premature answer';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","session_id":"00000000-0000-0000-0000-000000000012","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ declare c uuid:=current_setting('fixture.call')::uuid; begin
 if public.care_video_pilot_rpc('offer',c,null,E'v=0\r\na=private-fixture-sdp')->'call'->>'status'<>'accepted' then raise exception 'Caller offer failed';end if;
 if public.care_video_pilot_rpc('relay',c,null,null)->>'authorized' is distinct from 'true' then raise exception 'Separate authorized Papa relay missing';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000003","session_id":"00000000-0000-0000-0000-000000000019","app_metadata":{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}}',true);
do $$ declare c uuid:=current_setting('fixture.call')::uuid; begin
 if public.care_video_pilot_rpc('state',null,null,null)->>'call' is not null then raise exception 'Separate session saw SDP';end if;
 if public.care_video_pilot_rpc('end',c,null,null)->>'error'<>'unavailable' then raise exception 'Separate session ended call';end if;
 if public.care_video_pilot_rpc('relay',c,null,null)->>'error' is distinct from 'unavailable' then raise exception 'Separate session got relay';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002","session_id":"00000000-0000-0000-0000-000000000013","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ declare c uuid:=current_setting('fixture.call')::uuid; begin
 if public.care_video_pilot_rpc('state',null,null,null)->>'call' is not null then raise exception 'Other team saw SDP';end if;
 if public.care_video_pilot_rpc('end',c,null,null)->>'error'<>'unavailable' then raise exception 'Other team ended call';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000003","session_id":"00000000-0000-0000-0000-000000000014","app_metadata":{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}}',true);
do $$ declare c uuid:=current_setting('fixture.call')::uuid; begin
 if public.care_video_pilot_rpc('state',null,null,null)->'call'->>'offer' is distinct from E'v=0\r\na=private-fixture-sdp' then raise exception 'Authorized session missing SDP';end if;
 if public.care_video_pilot_rpc('answer',c,null,E'v=0\r\na=answer-fixture')->'call'->>'status' is distinct from 'accepted' then raise exception 'Answer failed';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","session_id":"00000000-0000-0000-0000-000000000012","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ declare c uuid:=current_setting('fixture.call')::uuid; begin
 if public.care_video_pilot_rpc('state',null,null,null)->'call'->>'answer' is distinct from E'v=0\r\na=answer-fixture' then raise exception 'Caller missing answer';end if;
 if public.care_video_pilot_rpc('clear',c,null,null)->'call'->>'status' is distinct from 'accepted' then raise exception 'Clear failed';end if;
 if public.care_video_pilot_rpc('state',null,null,null)->'call'->>'answer' is not null then raise exception 'SDP retained after clear';end if;
 if public.care_video_pilot_rpc('offer',c,null,E'v=0\r\na=other-sdp')->>'error'<>'unavailable' then raise exception 'SDP re-upload allowed';end if;
 begin perform 1 from care_video_private.calls;raise exception 'Direct signaling table read';exception when insufficient_privilege then null;end;
end $$;
reset role;
delete from auth.sessions where id='00000000-0000-0000-0000-000000000014';
do $$ begin
 if not exists(select from care_video_private.calls where id=current_setting('fixture.call')::uuid and offer is null and answer is null)
  then raise exception 'Signal row not scrubbed';end if;
end $$;
set local role authenticated;
do $$ begin
 if public.care_video_pilot_rpc('state',null,null,null)->>'call' is not null then raise exception 'Call visible after callee session revoked';end if;
end $$;
reset role;
update care_video_private.calls set expires_at=statement_timestamp()-interval '1 second';
do $$ begin if care_video_private.prune()<>1 then raise exception 'TTL prune missing';end if;end $$;
update care_video_private.allowed_teams set enabled=false where team_id='00000000-0000-0000-0000-000000000021';
set local role authenticated;
do $$ begin
 begin perform public.care_video_pilot_rpc('state',null,null,null);raise exception 'Disabled team saw pilot';exception when insufficient_privilege then null;end;
end $$;
set local role anon;
do $$ begin
 begin perform public.care_video_pilot_rpc('state',null,null,null);raise exception 'Anonymous call discovery';exception when insufficient_privilege then null;end;
end $$;
rollback;
