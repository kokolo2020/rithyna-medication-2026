begin;
set local lock_timeout = '5s';
alter table public.care_entries add column entered_in_error boolean not null default false;
create unique index care_entries_one_valid_record on public.care_entries(team_id,schedule_key,scheduled_date)
  where not entered_in_error;
alter table public.care_entries drop constraint care_entries_team_id_schedule_key_scheduled_date_key;

-- Retain the original effective record projection and its existing access controls.
do $$
declare existing text;
begin
  existing := rtrim(rtrim(pg_get_viewdef('public.care_effective_entries'::regclass,true)),';');
  execute 'create or replace view public.care_effective_entries as
    select v.*, original.entered_in_error from ('||existing||') v
    join public.care_entries original on original.id=v.id';
end $$;

create function public.care_undo_dose_confirmation(p_id uuid,p_version integer,p_not_given boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare new_version integer;
begin
  if p_not_given is distinct from true then
    raise exception using errcode='22023',message='Confirm the medication was not given.';
  end if;
  -- Reuses team, active member, Papa/nurse ownership, shift, revision, and row-lock checks.
  new_version := public.care_amend_record('dose',p_id,p_version,'void',null,null,
    'Accidental confirmation. Medication was not given.');
  update public.care_entries set entered_in_error=true where id=p_id;
  if not found then raise exception using errcode='40001',message='The entry changed.'; end if;
  return new_version;
end $$;
revoke all on function public.care_undo_dose_confirmation(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.care_undo_dose_confirmation(uuid,integer,boolean) to authenticated;

-- A reopened slot is shown immediately, but cannot be re-confirmed before schedule.
-- Keep ordinary, verified off-schedule entries unchanged.
create function public.care_guard_reopened_confirmation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.care_entries e where e.team_id=new.team_id and e.schedule_key=new.schedule_key
    and e.scheduled_date=new.scheduled_date and e.entered_in_error)
    and (statement_timestamp() at time zone 'Asia/Bangkok' < new.scheduled_date+new.scheduled_time
      or new.actual_date+new.actual_time < new.scheduled_date+new.scheduled_time) then
    raise exception using errcode='22023',message='The reopened slot cannot be confirmed before its scheduled time.';
  end if;
  return new;
end $$;
revoke all on function public.care_guard_reopened_confirmation() from public,anon,authenticated;
create trigger care_guard_reopened_confirmation before insert on public.care_entries
  for each row execute function public.care_guard_reopened_confirmation();
notify pgrst,'reload schema';
commit;
