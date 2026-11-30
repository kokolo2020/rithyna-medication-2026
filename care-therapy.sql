-- Synthetic staging only. Therapy accounts are never medication care members.
begin;
create table public.care_therapy_members (
 user_id uuid primary key references auth.users(id),
 team_id uuid not null references public.care_teams(id),
 display_name text not null check(char_length(btrim(display_name)) between 1 and 120),
 discipline text not null check(discipline in ('PT','OT')),
 active boolean not null default true,
 unique(user_id,team_id)
);
create table public.care_therapy_visits (
 id uuid primary key default gen_random_uuid(),
 team_id uuid not null references public.care_teams(id),
 therapist_id uuid not null,
 starts_at timestamptz not null,
 revision integer not null default 0,
 unique(therapist_id,starts_at),
 foreign key(therapist_id,team_id) references public.care_therapy_members(user_id,team_id)
);
create table public.care_therapy_events (
 visit_id uuid not null references public.care_therapy_visits(id),
 revision integer not null,
 actor uuid not null references public.care_therapy_members(user_id),
 kind text not null check(kind in ('on_way','arrived','note')),
 body text not null check(char_length(body)<=160),
 occurred_at timestamptz not null default statement_timestamp(),
 primary key(visit_id,revision)
);
alter table public.care_therapy_members enable row level security;
alter table public.care_therapy_visits enable row level security;
alter table public.care_therapy_events enable row level security;
revoke all on public.care_therapy_members,public.care_therapy_visits,public.care_therapy_events from public,anon,authenticated;

-- A therapist gets only own visits. An explicitly authorized Papa sees visits
-- for his own team. The response contains no patient details or medications.
create function public.care_therapy_today()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_user uuid:=(select auth.uid());
  v_team uuid;
  v_parent boolean:=false;
  v_assignments jsonb;
  v_day date:=(statement_timestamp() at time zone 'Asia/Bangkok')::date;
begin
  select team_id into v_team from public.care_therapy_members where user_id=v_user and active;
  if not found and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true' then
    select team_id into v_team from public.care_members where user_id=v_user and active and role='papa';
    v_parent:=found;
  end if;
  if v_team is null then raise exception using errcode='42501',message='Therapy access denied.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.id,'startsAt',v.starts_at,'therapist',m.display_name,'discipline',m.discipline,
    'version',v.revision,'status',coalesce((
       select e.kind from public.care_therapy_events e where e.visit_id=v.id and e.kind in ('on_way','arrived')
       order by e.revision desc limit 1), 'scheduled'),
    'statusAt',(
       select e.occurred_at from public.care_therapy_events e where e.visit_id=v.id and e.kind in ('on_way','arrived')
       order by e.revision desc limit 1),
    'note',(
       select e.body from public.care_therapy_events e where e.visit_id=v.id and e.body<>''
       order by e.revision desc limit 1),
    'noteAt',(
       select e.occurred_at from public.care_therapy_events e where e.visit_id=v.id and e.body<>''
       order by e.revision desc limit 1)
  ) order by v.starts_at),'[]'::jsonb) into v_assignments
  from public.care_therapy_visits v join public.care_therapy_members m on m.user_id=v.therapist_id and m.team_id=v.team_id
  where v.team_id=v_team and (v_parent or v.therapist_id=v_user)
   and v.starts_at >= (v_day::timestamp at time zone 'Asia/Bangkok')
   and v.starts_at < ((v_day+1)::timestamp at time zone 'Asia/Bangkok');
  return jsonb_build_object('role',case when v_parent then 'papa' else 'therapist' end,'day',v_day,'visits',v_assignments);
end $$;

create function public.care_therapy_check_in(p_visit uuid,p_version integer,p_kind text,p_note text default '')
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_user uuid:=(select auth.uid());
  v_team uuid;
  v_visit public.care_therapy_visits%rowtype;
  v_note text:=btrim(coalesce(p_note,''));
begin
  select team_id into v_team from public.care_therapy_members where user_id=v_user and active for share;
  if not found then raise exception using errcode='42501',message='Therapy access denied.'; end if;
  if p_kind is null or p_kind not in ('on_way','arrived','note') or p_version is null or p_version<0 or p_version>=2147483647
    or char_length(v_note)>160 or (p_kind='note' and char_length(v_note)=0) then
    raise exception using errcode='22023',message='Invalid check-in.';
  end if;
  select * into v_visit from public.care_therapy_visits where id=p_visit and team_id=v_team and therapist_id=v_user for update;
  if not found or (v_visit.starts_at at time zone 'Asia/Bangkok')::date<>(statement_timestamp() at time zone 'Asia/Bangkok')::date then
    raise exception using errcode='42501',message='Appointment is not yours today.';
  end if;
  if v_visit.revision<>p_version then raise exception using errcode='40001',message='Refresh the appointment before retrying.'; end if;
  if p_kind<>'note' and exists(select 1 from public.care_therapy_events where visit_id=p_visit and kind=p_kind) then
    raise exception using errcode='40001',message='This status was already recorded.';
  end if;
  if p_kind='on_way' and exists(select 1 from public.care_therapy_events where visit_id=p_visit and kind='arrived') then
    raise exception using errcode='22023',message='Arrival was already recorded.';
  end if;
  update public.care_therapy_visits set revision=p_version+1 where id=p_visit;
  insert into public.care_therapy_events(visit_id,revision,actor,kind,body) values(p_visit,p_version+1,v_user,p_kind,v_note);
  return p_version+1;
end $$;
revoke all on function public.care_therapy_today(),public.care_therapy_check_in(uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.care_therapy_today(),public.care_therapy_check_in(uuid,integer,text,text) to authenticated;
commit;
