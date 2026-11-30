-- iCare appointment access. No existing rows are modified or seeded.
begin;

alter table public.care_calendar_plans
 add column created_by uuid default null references public.care_members(user_id) on delete set null,
 add column cancelled_at timestamptz,
 add column revision integer not null default 1 check (revision > 0);
alter table public.care_calendar_plans
 alter column team_id set default public.care_actor_team(),
 alter column created_by set default auth.uid();
create index care_calendar_plans_upcoming_idx on public.care_calendar_plans(team_id,day,starts,id)
 where kind in ('appointment','pt','ot') and cancelled_at is null;

-- Keep the existing Papa SELECT policy. This policy never grants access to shifts.
create policy care_upcoming_nurse_read on public.care_calendar_plans for select to authenticated
 using (
  team_id=(select public.care_actor_team()) and (select public.care_has_active_pin_account())
  and (select auth.jwt()->'app_metadata'->>'icare_live_staff')='true'
  and kind in ('appointment','pt','ot')
  and day >= (statement_timestamp() at time zone 'Asia/Bangkok')::date
  and (cancelled_at is null or created_by=(select auth.uid()))
 );

grant insert(day,kind,label,starts,ends), update(day,kind,label,starts,ends,cancelled_at,revision)
 on public.care_calendar_plans to authenticated;

create policy care_upcoming_add on public.care_calendar_plans for insert to authenticated
 with check (
  kind in ('appointment','pt','ot') and cancelled_at is null and revision=1
  and created_by=(select auth.uid()) and team_id=(select public.care_actor_team())
  and day >= (statement_timestamp() at time zone 'Asia/Bangkok')::date
  and (
   (public.care_actor_is_papa_for(team_id) and (select auth.jwt()->'app_metadata'->>'icare_schedule_admin')='true')
   or ((select public.care_has_active_pin_account()) and (select auth.jwt()->'app_metadata'->>'icare_live_staff')='true')
  )
 );

create policy care_upcoming_edit on public.care_calendar_plans for update to authenticated
 using (
  kind in ('appointment','pt','ot') and cancelled_at is null and team_id=(select public.care_actor_team())
  and day >= (statement_timestamp() at time zone 'Asia/Bangkok')::date
  and (
   (public.care_actor_is_papa_for(team_id) and (select auth.jwt()->'app_metadata'->>'icare_schedule_admin')='true')
   or (created_by=(select auth.uid()) and (select public.care_has_active_pin_account()) and (select auth.jwt()->'app_metadata'->>'icare_live_staff')='true')
  )
 )
 with check (
  kind in ('appointment','pt','ot') and team_id=(select public.care_actor_team())
  and day >= (statement_timestamp() at time zone 'Asia/Bangkok')::date
  and (
   (public.care_actor_is_papa_for(team_id) and (select auth.jwt()->'app_metadata'->>'icare_schedule_admin')='true')
   or (created_by=(select auth.uid()) and (select public.care_has_active_pin_account()) and (select auth.jwt()->'app_metadata'->>'icare_live_staff')='true')
  )
 );

-- Keep uniqueness for active events, while letting a cancelled appointment be rebooked.
create unique index care_calendar_plans_active_unique
 on public.care_calendar_plans(team_id,day,kind,label,starts,ends) nulls not distinct
 where cancelled_at is null;
alter table public.care_calendar_plans
 drop constraint care_calendar_plans_team_id_day_kind_label_starts_ends_key;
notify pgrst, 'reload schema';
commit;
