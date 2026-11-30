-- Separate pilot migration. No media or recordings, only ephemeral WebRTC signaling.
begin;
create schema if not exists care_video_private;
revoke all on schema care_video_private from public,anon,authenticated;
create table care_video_private.calls (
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
 expires_at timestamptz not null default (statement_timestamp()+interval '45 seconds'),
 exchanged boolean not null default false,
 offer text check (octet_length(offer) <= 28000),
 answer text check (octet_length(answer) <= 28000)
);
create index care_video_recent_team_idx on care_video_private.calls(team_id,created_at desc);
create index care_video_expiration_idx on care_video_private.calls(expires_at);
alter table care_video_private.calls enable row level security;
revoke all on care_video_private.calls from public,anon,authenticated;
create table care_video_private.allowed_teams (
 team_id uuid primary key references public.care_teams(id),
 enabled boolean not null default false
);
alter table care_video_private.allowed_teams enable row level security;
revoke all on care_video_private.allowed_teams from public,anon,authenticated;

-- Require active invite-linked staff in the same team AND a trusted owner claim.
create function care_video_private.staff(p_team uuid,p_papa uuid)
returns table(id uuid,name text)
language sql stable security invoker set search_path='' as $$
 select m.user_id,d.name from public.care_staff_pin_accounts a
  join public.care_members m on m.user_id=a.user_id and m.team_id=p_team and m.active and m.role='nurse'
  join public.care_directory d on d.id=a.directory_id and d.team_id=p_team and d.role='nurse' and not d.archived
  join auth.users u on u.id=m.user_id
 where u.raw_app_meta_data->>'icare_live_staff'='true'
   and u.raw_app_meta_data->>'icare_staff_owner'=p_papa::text;
$$;
revoke all on function care_video_private.staff(uuid,uuid) from public,anon,authenticated;

create function public.care_video_pilot_rpc(p_action text,p_id uuid,p_recipient uuid,p_sdp text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare a record; c care_video_private.calls%rowtype; sid uuid; papa uuid; nurse uuid; recv jsonb;
        callee uuid; now_at timestamptz:=statement_timestamp(); recipient_name text; my_side boolean;
begin
 select * into a from public.care_message_actor();
 if not found then raise exception using errcode='42501',message='Video access denied';end if;
 if not exists(select from care_video_private.allowed_teams t where t.team_id=a.team_id and t.enabled) then
  raise exception using errcode='42501',message='Video pilot not enabled for this team';
 end if;
 begin
  sid=nullif((select auth.jwt())->>'session_id','')::uuid;
 exception when invalid_text_representation then sid=null;
 end;
 if sid is null or not exists(select from auth.sessions s where s.id=sid and s.user_id=a.user_id) then
  raise exception using errcode='42501',message='Active sign-in required';
 end if;
 if a.role='papa' then papa=a.user_id;
 else
  select m.user_id into papa from public.care_members m join auth.users u on u.id=m.user_id
   where m.team_id=a.team_id and m.active and m.role='papa'
    and u.raw_app_meta_data->>'icare_schedule_admin'='true'
    and m.user_id::text=(select auth.jwt())->'app_metadata'->>'icare_staff_owner';
  if papa is null or not exists(select from care_video_private.staff(a.team_id,papa) s where s.id=a.user_id) then
   raise exception using errcode='42501',message='Video access denied';
  end if;
 end if;
 if p_action='state' and p_id is null and p_recipient is null and p_sdp is null then
  select v.* into c from care_video_private.calls v
   where v.team_id=a.team_id and v.papa_id=papa and a.user_id in (v.papa_id,v.nurse_id)
    and v.expires_at>now_at and v.status in ('ringing','accepted')
    and ((v.caller_id=a.user_id and v.caller_session=sid)
      or (v.caller_id<>a.user_id and (v.callee_session is null or v.callee_session=sid)))
   order by v.created_at desc limit 1;
  if a.role='papa' and c.id is null then
   select coalesce(jsonb_agg(to_jsonb(s) order by s.name,s.id),'[]'::jsonb)
    into recv from (select * from care_video_private.staff(a.team_id,papa) d order by d.name,d.id limit 40) s;
  end if;
  if c.id is null then return jsonb_build_object('call',null,'nurses',coalesce(recv,'[]'));end if;
 elsif p_action='start' and p_id is null and p_sdp is null then
  nurse=case when a.role='papa' then p_recipient else a.user_id end;
  if (a.role='nurse' and p_recipient is not null)
   or not exists(select from care_video_private.staff(a.team_id,papa) s where s.id=nurse)
    then return jsonb_build_object('error','unavailable');end if;
  -- Serialize starts for this care team. Never ring a second nurse while Papa is busy.
  perform pg_advisory_xact_lock(hashtextextended(a.team_id::text,12));
  if exists(select from care_video_private.calls v where v.team_id=a.team_id and v.papa_id=papa
   and v.status in ('ringing','accepted') and v.expires_at>now_at) then
   return jsonb_build_object('error','busy');
  end if;
  if (select count(*) from care_video_private.calls v where v.team_id=a.team_id and v.caller_id=a.user_id
    and v.created_at>now_at-interval '2 minutes')>=4 then return jsonb_build_object('error','busy');end if;
  insert into care_video_private.calls(team_id,papa_id,nurse_id,caller_id,caller_session)
   values(a.team_id,papa,nurse,a.user_id,sid) returning * into c;
 else
  if p_id is null or p_recipient is not null then return jsonb_build_object('error','unavailable');end if;
  select v.* into c from care_video_private.calls v
   where v.id=p_id and v.team_id=a.team_id and v.papa_id=papa and a.user_id in(v.papa_id,v.nurse_id)
    and ((v.caller_id=a.user_id and v.caller_session=sid)
      or (v.caller_id<>a.user_id and (v.callee_session=sid or (v.callee_session is null and v.status='ringing'))))
   for update;
  if not found or c.expires_at<=now_at or c.status not in ('ringing','accepted') then
   return jsonb_build_object('error','unavailable');
  end if;
 end if;
 if not exists(select from care_video_private.staff(a.team_id,papa) s where s.id=c.nurse_id)
  or not exists(select from public.care_members p join auth.users u on u.id=p.user_id
   where p.team_id=a.team_id and p.user_id=c.papa_id and p.active and p.role='papa'
    and u.raw_app_meta_data->>'icare_schedule_admin'='true')
  or not exists(select from auth.sessions s where s.id=c.caller_session and s.user_id=c.caller_id)
  or (c.callee_session is not null and not exists(select from auth.sessions s where s.id=c.callee_session
    and s.user_id=case when c.caller_id=c.papa_id then c.nurse_id else c.papa_id end)) then
  update care_video_private.calls set status='ended',offer=null,answer=null where id=c.id and status in ('ringing','accepted');
  return jsonb_build_object('call',null,'error','unavailable');
 end if;
 my_side=c.caller_id=a.user_id;
 callee=case when c.caller_id=c.papa_id then c.nurse_id else c.papa_id end;
 case p_action
  when 'state','start' then null;
  when 'accept' then
   if a.user_id<>callee or c.status<>'ringing' or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   update care_video_private.calls set status='accepted',callee_session=sid,expires_at=now_at+interval '15 minutes'
    where id=c.id returning * into c;
  when 'decline' then
   if a.user_id<>callee or c.status<>'ringing' or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   update care_video_private.calls set status='declined',offer=null,answer=null where id=c.id returning * into c;
  when 'end' then
   if (c.status='ringing' and not my_side) or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   update care_video_private.calls set status='ended',offer=null,answer=null where id=c.id returning * into c;
  when 'offer' then
   if not my_side or c.status<>'accepted' or c.exchanged or p_sdp is null or octet_length(p_sdp)>28000
     or left(p_sdp,5)<>E'v=0\r\n' or (c.offer is not null and c.offer<>p_sdp) then
    return jsonb_build_object('error','unavailable');end if;
   update care_video_private.calls set offer=p_sdp where id=c.id returning * into c;
  when 'answer' then
   if my_side or c.status<>'accepted' or c.exchanged or c.offer is null or p_sdp is null or octet_length(p_sdp)>28000
    or left(p_sdp,5)<>E'v=0\r\n' or (c.answer is not null and c.answer<>p_sdp) then
    return jsonb_build_object('error','unavailable');end if;
   update care_video_private.calls set answer=p_sdp where id=c.id returning * into c;
  when 'relay' then
   if c.status<>'accepted' or c.callee_session is null or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   if my_side then
    if c.caller_relay_count>=3 or c.caller_relay_at>now_at-interval '8 seconds' then return jsonb_build_object('error','busy');end if;
    update care_video_private.calls set caller_relay_at=now_at,caller_relay_count=caller_relay_count+1 where id=c.id;
   else
    if c.callee_relay_count>=3 or c.callee_relay_at>now_at-interval '8 seconds' then return jsonb_build_object('error','busy');end if;
    update care_video_private.calls set callee_relay_at=now_at,callee_relay_count=callee_relay_count+1 where id=c.id;
   end if;
   return jsonb_build_object('authorized',true);
  when 'clear' then
   -- After caller applies the answer, neither SDP needs to be retained.
   if not my_side or c.status<>'accepted' or c.answer is null or p_sdp is not null then return jsonb_build_object('error','unavailable');end if;
   update care_video_private.calls set offer=null,answer=null,exchanged=true where id=c.id returning * into c;
  else return jsonb_build_object('error','unavailable');
 end case;
 if a.role='papa' then select s.name into recipient_name from care_video_private.staff(a.team_id,papa) s where s.id=c.nurse_id;
 else recipient_name='Papa';end if;
 return jsonb_build_object('nurses','[]'::jsonb,'call',jsonb_build_object(
  'id',c.id,'status',c.status,'outgoing',my_side,'name',recipient_name,'expiresAt',c.expires_at,
  'offer',case when not my_side and c.status='accepted' then c.offer else null end,
  'answer',case when my_side and c.status='accepted' then c.answer else null end));
end $$;
revoke all on function public.care_video_pilot_rpc(text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.care_video_pilot_rpc(text,uuid,uuid,text) to authenticated;

-- Schedule this maintenance procedure on the isolated pilot database before enabling it.
-- It may only be run by the SQL maintenance owner, never a browser role.
create function care_video_private.prune() returns bigint
language sql volatile security invoker set search_path='' as $$
 with gone as (delete from care_video_private.calls where expires_at<=statement_timestamp()
   or status in ('ended','declined','expired') returning 1)
 select count(*) from gone;
$$;
revoke all on function care_video_private.prune() from public,anon,authenticated;
commit;
