-- Disposable synthetic test database only. No accounts or roster rows seeded.
begin;
create table public.care_roster_days (
  team_id uuid not null references public.care_teams(id),
  day date not null,
  revision integer not null check (revision >= 1),
  changed_at timestamptz not null default statement_timestamp(),
  changed_by uuid not null,
  primary key (team_id,day),
  foreign key (changed_by,team_id) references public.care_members(user_id,team_id)
);
create table public.care_roster_shifts (
  team_id uuid not null,
  day date not null,
  start_at time not null,
  end_at time not null,
  nurse_id uuid not null,
  confirmed_at timestamptz,
  primary key(team_id,day,start_at),
  foreign key (team_id,day) references public.care_roster_days(team_id,day),
  foreign key (nurse_id,team_id) references public.care_members(user_id,team_id),
  check(start_at<end_at)
);
alter table public.care_roster_days enable row level security;
alter table public.care_roster_shifts enable row level security;
revoke all on public.care_roster_days,public.care_roster_shifts from public, anon, authenticated;

create function public.care_read_roster(p_start date)
returns table(day date, revision integer, shifts jsonb)
language plpgsql stable security definer set search_path='' as $$
declare v_actor public.care_members%rowtype;
begin
  select * into v_actor from public.care_members where user_id=(select auth.uid()) and active;
  if not found or (v_actor.role='papa' and auth.jwt()->'app_metadata'->>'icare_schedule_admin' is distinct from 'true') then
    raise exception using errcode='42501',message='Roster access denied.';
  end if;
  if p_start is null or not isfinite(p_start) or p_start not between date '2000-01-01' and date '2100-01-01' then
    raise exception using errcode='22023', message='Invalid date.';
  end if;
  return query select r.day,r.revision,coalesce((
      select jsonb_agg(jsonb_build_object('nurseId',s.nurse_id,'nurseName',m.display_name,'start',left(s.start_at::text,5),
        'end',left(s.end_at::text,5),'confirmedAt',s.confirmed_at) order by s.start_at)
      from public.care_roster_shifts s join public.care_members m on m.user_id=s.nurse_id and m.team_id=s.team_id
      where s.team_id=r.team_id and s.day=r.day and (v_actor.role='papa' or s.nurse_id=v_actor.user_id)
    ),'[]'::jsonb)
    from public.care_roster_days r
    where r.team_id=v_actor.team_id and r.day>=p_start and r.day<p_start+31
      and (v_actor.role='papa' or exists(select 1 from public.care_roster_shifts s
         where s.team_id=r.team_id and s.day=r.day and s.nurse_id=v_actor.user_id)) order by r.day;
end $$;

-- Serialize each day with a revision check before replacing shifts or checking
-- in. Adjacent intervals are legal; overlapping intervals are not. Deleting all
-- shifts leaves a tombstone, not a revision reset. A changed time or nurse clears
-- that shift's check-in; an unchanged shift keeps it.
create function public.care_write_roster(p_day date,p_revision integer,p_action text,p_shifts jsonb default null,p_start time default null)
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_actor public.care_members%rowtype;
  v_today date := (statement_timestamp() at time zone 'Asia/Bangkok')::date;
  v_revision integer;
  v_shift jsonb;
  v_prior jsonb;
  v_end text;
  v_nurse uuid;
begin
  select * into v_actor from public.care_members where user_id=(select auth.uid()) and active for share;
  if not found then raise exception using errcode='42501', message='Roster access denied.'; end if;
  if p_day is null or not isfinite(p_day) or p_day<v_today or p_day>v_today+62
    or p_revision is null or p_revision<0 or p_revision>=2147483647
    or p_action is null or p_action not in ('assign','check-in') then
    raise exception using errcode='22023',message='Invalid roster change.';
  end if;
  if p_action='assign' then
    if v_actor.role<>'papa' or auth.jwt()->'app_metadata'->>'icare_schedule_admin' is distinct from 'true' then
      raise exception using errcode='42501',message='Parent approval required.';
    end if;
    if p_start is not null or jsonb_typeof(p_shifts) is distinct from 'array' then
      raise exception using errcode='22023',message='Provide a list of shifts.';
    end if;
    if jsonb_array_length(p_shifts)>8 then raise exception using errcode='22023',message='Too many shifts.'; end if;
    for v_shift in select value from jsonb_array_elements(p_shifts) order by value->>'start' loop
      if jsonb_typeof(v_shift)<>'object' or coalesce(v_shift->>'nurseId','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        or coalesce(v_shift->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        or coalesce(v_shift->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        or (v_shift->>'start') >= (v_shift->>'end') or (v_end is not null and v_end>(v_shift->>'start')) then
        raise exception using errcode='22023',message='Shifts must have valid non-overlapping times.';
      end if;
      v_nurse:=(v_shift->>'nurseId')::uuid;
      perform 1 from public.care_members where team_id=v_actor.team_id and user_id=v_nurse and active and role='nurse' for share;
      if not found then raise exception using errcode='42501',message='Caregiver is not eligible.'; end if;
      v_end:=v_shift->>'end';
    end loop;
  elsif v_actor.role<>'nurse' or p_day<>v_today or p_start is null or p_shifts is not null then
    raise exception using errcode='42501',message='Check-in is for the assigned nurse today.';
  end if;

  if p_revision=0 and p_action='assign' then
    insert into public.care_roster_days(team_id,day,revision,changed_by)
      values(v_actor.team_id,p_day,1,v_actor.user_id) on conflict do nothing returning revision into v_revision;
  else
    update public.care_roster_days r set revision=r.revision+1,changed_by=v_actor.user_id,changed_at=statement_timestamp()
      where r.team_id=v_actor.team_id and r.day=p_day and r.revision=p_revision returning revision into v_revision;
  end if;
  if v_revision is null then raise exception using errcode='40001',message='Roster changed. Refresh and review.'; end if;

  if p_action='assign' then
    select coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) into v_prior
      from public.care_roster_shifts s where s.team_id=v_actor.team_id and s.day=p_day;
    delete from public.care_roster_shifts s where s.team_id=v_actor.team_id and s.day=p_day;
    insert into public.care_roster_shifts(team_id,day,start_at,end_at,nurse_id,confirmed_at)
      select v_actor.team_id,p_day,(v->>'start')::time,(v->>'end')::time,(v->>'nurseId')::uuid,
        (select (j->>'confirmed_at')::timestamptz from jsonb_array_elements(v_prior) as j
         where (j->>'start_at')::time=(v->>'start')::time and (j->>'end_at')::time=(v->>'end')::time
          and (j->>'nurse_id')::uuid=(v->>'nurseId')::uuid)
      from jsonb_array_elements(p_shifts) as v;
  else
    update public.care_roster_shifts s set confirmed_at=coalesce(s.confirmed_at,statement_timestamp())
      where s.team_id=v_actor.team_id and s.day=p_day and s.nurse_id=v_actor.user_id and s.start_at=p_start
        and s.end_at>(statement_timestamp() at time zone 'Asia/Bangkok')::time;
    if not found then raise exception using errcode='42501',message='This shift is not yours or has ended.'; end if;
  end if;
  return v_revision;
end $$;
revoke all on function public.care_read_roster(date) from public,anon,authenticated;
revoke all on function public.care_write_roster(date,integer,text,jsonb,time) from public,anon,authenticated;
grant execute on function public.care_read_roster(date),public.care_write_roster(date,integer,text,jsonb,time) to authenticated;
commit;
