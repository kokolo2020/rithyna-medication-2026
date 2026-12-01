-- Completion is distinct from editing or deleting a calendar entry.
begin;
alter table public.care_calendar_plans
  add column completed_at timestamptz,
  add column completed_by_name text,
  add constraint care_calendar_completion_fields check (
    (completed_at is null and completed_by_name is null) or
    (completed_at is not null and completed_by_name is not null and cancelled_at is null
     and starts is not null and kind in ('appointment','pt','ot'))
  );
create policy care_calendar_completed_immutable on public.care_calendar_plans
  as restrictive for update to authenticated
  using (completed_at is null) with check (completed_at is null);

create function public.care_complete_appointment(p_id uuid,p_revision integer)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  v_team uuid := public.care_actor_team();
  v_actor uuid := auth.uid();
  v_metadata jsonb := auth.jwt()->'app_metadata';
  v_name text;
  v_now timestamptz;
  v_plan public.care_calendar_plans%rowtype;
begin
  if v_actor is null or v_team is null or not coalesce(
    (v_metadata->>'icare_schedule_admin'='true' and public.care_actor_is_papa_for(v_team)) or
    (v_metadata->>'icare_live_staff'='true' and public.care_has_active_pin_account()),false) then
    raise insufficient_privilege;
  end if;
  select coalesce(nullif(trim(m.display_name),''),case when m.role='papa' then 'Papa' else 'Nurse' end)
    into v_name from public.care_members m where m.user_id=v_actor and m.team_id=v_team and m.active;
  if not found then raise insufficient_privilege; end if;
  select * into v_plan from public.care_calendar_plans
    where id=p_id and team_id=v_team and kind in ('appointment','pt','ot') and cancelled_at is null
    for update;
  if not found then return jsonb_build_object('status','conflict'); end if;
  if v_plan.completed_at is not null then return jsonb_build_object('status','done'); end if;
  if p_revision is null or v_plan.revision<>p_revision or v_plan.revision>=2147483647 then
    return jsonb_build_object('status','conflict');
  end if;
  v_now := clock_timestamp();
  if v_plan.starts is null or
     ((v_plan.day + coalesce(v_plan.ends,v_plan.starts)) at time zone 'Asia/Bangkok') > v_now then
    return jsonb_build_object('status','not_due');
  end if;
  update public.care_calendar_plans set completed_at=v_now,completed_by_name=v_name,revision=revision+1 where id=p_id;
  return jsonb_build_object('status','done');
end;
$$;
revoke all on function public.care_complete_appointment(uuid,integer) from public, anon, authenticated;
grant execute on function public.care_complete_appointment(uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
