-- Opt-in production calling. No media or recordings, only temporary WebRTC signaling.
begin;
create schema if not exists care_live_video_private;
revoke all on schema care_live_video_private from public,anon,authenticated;
create table care_live_video_private.calls (
 id uuid primary key default gen_random_uuid(),
 team_id uuid not null references public.care_teams(id),
 papa_id uuid not null references public.care_members(user_id),
 nurse_id uuid not null references public.care_members(user_id),
 caller_id uuid not null check(caller_id in (papa_id,nurse_id)),
 caller_session uuid not null,
 callee_session uuid,
 caller_relay_at timestamptz,
 callee_relay_at timestamptz,
 caller_relay_count smallint not null default 0 check(caller_relay_count between 0 and 3),
 callee_relay_count smallint not null default 0 check(callee_relay_count between 0 and 3),
 status text not null default 'ringing' check (status in ('ringing','accepted','ended','declined','expired')),
 created_at timestamptz not null default statement_timestamp(),
 connected_at timestamptz,
 expires_at timestamptz not null default (statement_timestamp()+interval '45 seconds'),
 exchanged boolean not null default false,
 offer text check (octet_length(offer) <= 28000),
 answer text check (octet_length(answer) <= 28000)
);
create index care_video_recent_team_idx on care_live_video_private.calls(team_id,created_at desc);
create index care_video_expiration_idx on care_live_video_private.calls(expires_at);
alter table care_live_video_private.calls enable row level security;
revoke all on care_live_video_private.calls from public,anon,authenticated;
create table care_live_video_private.allowed_teams (
 team_id uuid primary key references public.care_teams(id),
 enabled boolean not null default false
);
alter table care_live_video_private.allowed_teams enable row level security;
revoke all on care_live_video_private.allowed_teams from public,anon,authenticated;

-- Require active invite-linked staff in the same team AND a trusted owner claim.
create function care_live_video_private.staff(p_team uuid,p_papa uuid)
returns table(id uuid,name text)
language sql stable security invoker set search_path='' as $$
 with bkk as (select statement_timestamp() at time zone 'Asia/Bangkok' as moment),
 shift as (
  select p.*,count(*) over() as concurrent
  from public.care_calendar_plans p cross join bkk
  where p.team_id=p_team and p.kind='nurse' and p.cancelled_at is null
   and p.day=bkk.moment::date and p.starts<=bkk.moment::time and p.ends>bkk.moment::time
 )
 select m.user_id,d.name from public.care_staff_pin_accounts a
  join public.care_members m on m.user_id=a.user_id and m.team_id=p_team and m.active and m.role='nurse'
  join public.care_directory d on d.id=a.directory_id and d.team_id=p_team and d.role='nurse' and not d.archived
  join shift s on s.concurrent=1 and lower(btrim(s.label))=lower(btrim(d.name))
  join auth.users u on u.id=m.user_id
 where u.raw_app_meta_data->>'icare_live_staff'='true'
   and u.raw_app_meta_data->>'icare_staff_owner'=p_papa::text;
$$;
revoke all on function care_live_video_private.staff(uuid,uuid) from public,anon,authenticated;

create function public.care_live_video_rpc(p_action text,p_id uuid,p_recipient uuid,p_sdp text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare a record; c care_live_video_private.calls%rowtype; sid uuid; papa uuid; nurse uuid; recv jsonb;
        callee uuid; now_at timestamptz:=statement_timestamp(); recipient_name text; my_side boolean;
begin
 select * into a from public.care_message_actor();
 if not found then raise exception using errcode='42501',message='Video access denied';end if;
 if not exists(select from care_live_video_private.allowed_teams t where t.team_id=a.team_id and t.enabled) then
  raise exception using errcode='42501',message='Video not enabled for this team';
 end if;
 begin
  sid=nullif((select auth.jwt())->>'session_id','')::uuid;
 exception when invalid_text_representation then sid=null;
 end;
 if sid is null or not exists(select from auth.sessions s where s.id=sid and s.user_id=a.user_id) then
  raise exception using errcode='42501',message='Active sign-in required';
 end if;
 if a.role='papa' then
  if (select auth.jwt())->'app_metadata'->>'icare_schedule_admin' is distinct from 'true'
   or not exists(select from auth.users u where u.id=a.user_id and u.raw_app_meta_data->>'icare_schedule_admin'='true') then
    raise exception using errcode='42501',message='Video access denied';
  end if;
  papa=a.user_id;
 else
  select m.user_id into papa from public.care_members m join auth.users u on u.id=m.user_id
   where m.team_id=a.team_id and m.active and m.role='papa'
    and u.raw_app_meta_data->>'icare_schedule_admin'='true'
    and m.user_id::text=(select auth.jwt())->'app_metadata'->>'icare_staff_owner';
  if papa is null then raise exception using errcode='42501',message='Video access denied';end if;
  if not exists(select from care_live_video_private.staff(a.team_id,papa) s where s.id=a.user_id) then
   if p_action='state' and p_id is null and p_recipient is null and p_sdp is null then
    return jsonb_build_object('call',null,'nurses','[]'::jsonb,'available',false);
   end if;
   raise exception using errcode='42501',message='Video access denied';
  end if;
 end if;
 if p_action='state' and p_id is null and p_recipient is null and p_sdp is null then
  select v.* into c from care_live_video_private.calls v
   where v.team_id=a.team_id and v.papa_id=papa and a.user_id in (v.papa_id,v.nurse_id)
    and v.expires_at>now_at and v.status in ('ringing','accepted')
    and ((v.caller_id=a.user_id and v.caller_session=sid)
      or (v.caller_id<>a.user_id and (v.callee_session is null or v.callee_session=sid)))
   order by v.created_at desc limit 1;
  if a.role='papa' and c.id is null then
   select coalesce(jsonb_agg(to_jsonb(s) order by s.name,s.id),'[]'::jsonb)
    into recv from (select * from care_live_video_private.staff(a.team_id,papa) d order by d.name,d.id limit 40) s;
  end if;
  if c.id is null then return jsonb_build_object('call',null,'nurses',coalesce(recv,'[]'),'available',true);end if;
 elsif p_action='start' and p_id is null and p_sdp is null then
  nurse=case when a.role='papa' then p_recipient else a.user_id end;
  if (a.role='nurse' and p_recipient is not null)
   or not exists(select from care_live_video_private.staff(a.team_id,papa) s where s.id=nurse)
    then return jsonb_build_object('error','unavailable');end if;
  -- Serialize starts for this care team. Never ring a second nurse while Papa is busy.
  perform pg_advisory_xact_lock(hashtextextended(a.team_id::text,12));
  if exists(select from care_live_video_private.calls v where v.team_id=a.team_id and v.papa_id=papa
   and v.status in ('ringing','accepted') and v.expires_at>now_at) then
   return jsonb_build_object('error','busy');
  end if;
  if (select count(*) from care_live_video_private.calls v where v.team_id=a.team_id and v.caller_id=a.user_id
    and v.created_at>now_at-interval '2 minutes')>=4 then return jsonb_build_object('error','busy');end if;
  insert into care_live_video_private.calls(team_id,papa_id,nurse_id,caller_id,caller_session)
   values(a.team_id,papa,nurse,a.user_id,sid) returning * into c;
 else
  if p_id is null or p_recipient is not null then return jsonb_build_object('error','unavailable');end if;
  select v.* into c from care_live_video_private.calls v
   where v.id=p_id and v.team_id=a.team_id and v.papa_id=papa and a.user_id in(v.papa_id,v.nurse_id)
    and ((v.caller_id=a.user_id and v.caller_session=sid)
      or (v.caller_id<>a.user_id and (v.callee_session=sid or (v.callee_session is null and v.status='ringing'))))
   for update;
  if not found or c.expires_at<=now_at or c.status not in ('ringing','accepted') then
   return jsonb_build_object('error','unavailable');
  end if;
 end if;
 if not exists(select from care_live_video_private.staff(a.team_id,papa) s where s.id=c.nurse_id)
  or not exists(select from public.care_members p join auth.users u on u.id=p.user_id
   where p.team_id=a.team_id and p.user_id=c.papa_id and p.active and p.role='papa'
    and u.raw_app_meta_data->>'icare_schedule_admin'='true')
  or not exists(select from auth.sessions s where s.id=c.caller_session and s.user_id=c.caller_id)
  or (c.callee_session is not null and not exists(select from auth.sessions s where s.id=c.callee_session
    and s.user_id=case when c.caller_id=c.papa_id then c.nurse_id else c.papa_id end)) then
  update care_live_video_private.calls set status='ended',offer=null,answer=null where id=c.id and status in ('ringing','accepted');
  return jsonb_build_object('call',null,'error','unavailable');
 end if;
 my_side=c.caller_id=a.user_id;
 callee=case when c.caller_id=c.papa_id then c.nurse_id else c.papa_id end;
 case p_action
  when 'state','start' then null;
  when 'accept' then
   if a.user_id<>callee or c.status<>'ringing' or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   update care_live_video_private.calls set status='accepted',callee_session=sid,expires_at=now_at+interval '90 seconds'
    where id=c.id returning * into c;
  when 'decline' then
   if a.user_id<>callee or c.status<>'ringing' or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   update care_live_video_private.calls set status='declined',offer=null,answer=null where id=c.id returning * into c;
  when 'end' then
   if (c.status='ringing' and not my_side) or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   update care_live_video_private.calls set status='ended',offer=null,answer=null where id=c.id returning * into c;
  when 'offer' then
   if not my_side or c.status<>'accepted' or c.exchanged or p_sdp is null or octet_length(p_sdp)>28000
     or left(p_sdp,5)<>E'v=0\r\n' or (c.offer is not null and c.offer<>p_sdp) then
    return jsonb_build_object('error','unavailable');end if;
   update care_live_video_private.calls set offer=p_sdp where id=c.id returning * into c;
  when 'answer' then
   if my_side or c.status<>'accepted' or c.exchanged or c.offer is null or p_sdp is null or octet_length(p_sdp)>28000
    or left(p_sdp,5)<>E'v=0\r\n' or (c.answer is not null and c.answer<>p_sdp) then
    return jsonb_build_object('error','unavailable');end if;
   update care_live_video_private.calls set answer=p_sdp where id=c.id returning * into c;
  when 'connected' then
   if c.status<>'accepted' or c.callee_session is null or p_sdp is not null or (c.answer is null and not c.exchanged)
     then return jsonb_build_object('error','unavailable');end if;
   -- A retry or reconnection never extends the established two-minute deadline.
   if c.connected_at is null then
    update care_live_video_private.calls set connected_at=now_at,expires_at=now_at+interval '120 seconds'
     where id=c.id returning * into c;
   end if;
  when 'relay' then
   if c.status<>'accepted' or c.callee_session is null or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   if my_side then
    if c.caller_relay_count>=3 or c.caller_relay_at>now_at-interval '8 seconds' then return jsonb_build_object('error','busy');end if;
    update care_live_video_private.calls set caller_relay_at=now_at,caller_relay_count=caller_relay_count+1 where id=c.id;
   else
    if c.callee_relay_count>=3 or c.callee_relay_at>now_at-interval '8 seconds' then return jsonb_build_object('error','busy');end if;
    update care_live_video_private.calls set callee_relay_at=now_at,callee_relay_count=callee_relay_count+1 where id=c.id;
   end if;
   return jsonb_build_object('authorized',true);
  when 'clear' then
   -- After caller applies the answer, neither SDP needs to be retained.
   if not my_side or c.status<>'accepted' or c.answer is null or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   update care_live_video_private.calls set offer=null,answer=null,exchanged=true where id=c.id returning * into c;
  else return jsonb_build_object('error','unavailable');
 end case;
 if a.role='papa' then select s.name into recipient_name from care_live_video_private.staff(a.team_id,papa) s where s.id=c.nurse_id;
 else recipient_name='Papa';end if;
 return jsonb_build_object('nurses','[]'::jsonb,'available',true,'call',jsonb_build_object(
  'id',c.id,'status',c.status,'outgoing',my_side,'name',recipient_name,'expiresAt',c.expires_at,
  'remainingMs',case when c.connected_at is not null then greatest(0,floor(extract(epoch from (c.expires_at-now_at))*1000)) else null end,
  'offer',case when not my_side and c.status='accepted' then c.offer else null end,
  'answer',case when my_side and c.status='accepted' then c.answer else null end));
end $$;
alter function public.care_live_video_rpc(text,uuid,uuid,text) set statement_timeout = '5s';
revoke all on function public.care_live_video_rpc(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.care_live_video_rpc(text,uuid,uuid,text) to authenticated;

-- Enable a team only after verifying this maintenance job is installed and runs as owner.
-- Browser roles cannot invoke this function.
create function care_live_video_private.prune() returns bigint
language sql volatile security invoker set search_path='' as $$
 with gone as (delete from care_live_video_private.calls where expires_at<=statement_timestamp()
   or status in ('ended','declined','expired') returning 1)
 select count(*) from gone;
$$;
revoke all on function care_live_video_private.prune() from public,anon,authenticated;
-- Keep signaling for no more than a few minutes after an expired or ended call.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
select cron.schedule('icare-live-video-prune','*/5 * * * *','select care_live_video_private.prune()');
-- Intentionally no enabled team rows. The separate production setup must verify
-- the cron cleanup, a dedicated zero-cost relay, and exact live team identity first.
notify pgrst, 'reload schema';
commit;

