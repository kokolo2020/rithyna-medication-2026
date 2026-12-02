begin;
set local lock_timeout = '5s';
set local search_path = public, extensions;
alter table public.care_slots
 add column one_time_added_by uuid,
 add constraint care_one_time_exact_day check (
  one_time_added_by is null or (ends_before is not null and ends_before = starts_on + 1)
 );
-- Preserve the unique-time exclusion for recurring slots; extras are independent.
do $$
declare constraint_name text;
begin
 select c.conname into strict constraint_name from pg_catalog.pg_constraint c
 where c.conrelid='public.care_slots'::regclass and c.contype='x'
 and pg_get_constraintdef(c.oid) like '%scheduled_time WITH =%';
 execute format('alter table public.care_slots drop constraint %I',constraint_name);
end $$;
alter table public.care_slots add constraint care_recurring_slot_time_exclusion
 exclude using gist (team_id with =, scheduled_time with =, daterange(starts_on,ends_before,'[)') with &&)
 where (one_time_added_by is null);
create unique index care_unique_extra_dose
 on public.care_slots(team_id,starts_on,scheduled_time,lower(items->0->>'name'),lower(items->0->>'amount'))
 where one_time_added_by is not null;

create function public.care_add_one_time_medication(
 p_id uuid,p_day date,p_time time without time zone,p_name text,p_amount text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor public.care_members%rowtype;
 bkk timestamp := statement_timestamp() at time zone 'Asia/Bangkok';
 meds jsonb;
begin
 select m.* into actor from public.care_members m
 where m.user_id=(select auth.uid()) and m.active for share;
 if not found then raise exception using errcode='42501',message='No active care member.'; end if;
 if actor.role='papa' and (select auth.jwt())->'app_metadata'->>'icare_schedule_admin'='true' then
  null;
 elsif actor.role='nurse' and (select auth.jwt())->'app_metadata'->>'icare_live_staff'='true' then
  if p_day is distinct from bkk::date or not exists(
   select from public.care_staff_pin_accounts a
   join public.care_directory d on d.id=a.directory_id and d.team_id=actor.team_id
   join public.care_calendar_plans p on p.team_id=d.team_id and p.kind='nurse' and lower(btrim(p.label))=lower(d.name)
   where a.user_id=actor.user_id and d.role='nurse' and not d.archived
    and p.day=bkk::date and p.starts<=bkk::time and p.ends>bkk::time and p.cancelled_at is null
    and not exists(select from public.care_calendar_plans q where q.team_id=p.team_id and q.kind='nurse' and q.day=p.day
     and q.id<>p.id and q.cancelled_at is null and q.starts<=bkk::time and q.ends>bkk::time)
  ) then raise exception using errcode='42501',message='Only the nurse on duty can add an extra dose today.'; end if;
 else raise exception using errcode='42501',message='Caregiver access required.';
 end if;
 meds := jsonb_build_array(jsonb_build_object('name',btrim(p_name),'amount',btrim(p_amount)));
 if p_id is null or p_day is null or p_day<bkk::date or p_day>bkk::date+30
  or p_time is null or p_time>=time '24:00:00' or extract(second from p_time)<>0
  or not coalesce(public.care_valid_items(meds),false) then
  raise exception using errcode='22023',message='Invalid date, time or medication.';
 end if;
 insert into public.care_slots(id,team_id,scheduled_time,label,items,starts_on,ends_before,one_time_added_by)
 values (p_id,actor.team_id,p_time,'Extra medication',meds,p_day,p_day+1,actor.user_id)
 on conflict(id) do nothing;
 if exists(select from public.care_slots s where s.id=p_id and s.team_id=actor.team_id
    and s.one_time_added_by=actor.user_id and s.starts_on=p_day and s.scheduled_time=p_time and s.items=meds) then
  return p_id;
 end if;
 raise exception using errcode='23505',message='Extra dose request conflict.';
end $$;
revoke all on function public.care_add_one_time_medication(uuid,date,time without time zone,text,text) from public,anon,authenticated;
grant execute on function public.care_add_one_time_medication(uuid,date,time without time zone,text,text) to authenticated;

create function public.care_guard_one_time_confirmation() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.care_slots s where s.id=new.slot_id and s.team_id=new.team_id and s.one_time_added_by is not null)
  and new.actual_date+new.actual_time<new.scheduled_date+new.scheduled_time then
  raise exception using errcode='22023',message='An extra dose cannot be confirmed before its scheduled time.';
 end if;
 return new;
end $$;
revoke all on function public.care_guard_one_time_confirmation() from public,anon,authenticated;
create trigger care_guard_one_time_confirmation before insert on public.care_entries
 for each row execute function public.care_guard_one_time_confirmation();
commit;
