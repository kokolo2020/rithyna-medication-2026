begin;
set local lock_timeout='5s';
create schema icare_extra_audit;
revoke all on schema icare_extra_audit from public,anon,authenticated;
create table icare_extra_audit.removals(
 slot_id uuid primary key, team_id uuid not null, removed_by uuid not null,
 removed_at timestamptz not null default statement_timestamp(), original_slot jsonb not null
);
alter table icare_extra_audit.removals enable row level security;
revoke all on icare_extra_audit.removals from public,anon,authenticated;

create function public.care_remove_extra_medication(p_id uuid,p_not_given boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor public.care_members%rowtype;
 slot public.care_slots%rowtype;
 bkk timestamp := statement_timestamp() at time zone 'Asia/Bangkok';
 is_papa boolean;
begin
 if p_not_given is distinct from true or p_id is null then
  raise exception using errcode='22023',message='Confirm that no medication was given.';
 end if;
 select m.* into actor from public.care_members m where m.user_id=(select auth.uid()) and m.active for share;
 if not found then raise exception using errcode='42501',message='No active care member.'; end if;
 is_papa:=actor.role='papa' and coalesce((select auth.jwt())->'app_metadata'->>'icare_schedule_admin','false')='true';
 if not is_papa and (actor.role<>'nurse' or (select auth.jwt())->'app_metadata'->>'icare_live_staff' is distinct from 'true' or not exists(
  select from public.care_staff_pin_accounts a
  join public.care_directory d on d.id=a.directory_id and d.team_id=actor.team_id
  join public.care_calendar_plans p on p.team_id=d.team_id and p.kind='nurse' and lower(btrim(p.label))=lower(d.name)
  where a.user_id=actor.user_id and d.role='nurse' and not d.archived
   and p.day=bkk::date and p.starts<=bkk::time and p.ends>bkk::time and p.cancelled_at is null
   and not exists(select from public.care_calendar_plans q where q.team_id=p.team_id and q.kind='nurse' and q.day=p.day
    and q.id<>p.id and q.cancelled_at is null and q.starts<=bkk::time and q.ends>bkk::time)
 )) then raise exception using errcode='42501',message='Caregiver access required.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,412536));
 select s.* into slot from public.care_slots s where s.id=p_id and s.team_id=actor.team_id
  and s.one_time_added_by is not null for update;
 if not found then
  if exists(select from icare_extra_audit.removals a where a.slot_id=p_id and a.team_id=actor.team_id and a.removed_by=actor.user_id) then return p_id; end if;
  raise exception using errcode='22023',message='No pending extra dose found.';
 end if;
 if not is_papa and (slot.one_time_added_by<>actor.user_id or slot.starts_on<>bkk::date) then
  raise exception using errcode='42501',message='Nurses can remove their own extra doses during their shift.';
 end if;
 if exists(select from public.care_entries e where e.slot_id=p_id and e.team_id=actor.team_id) then
  raise exception using errcode='23503',message='An administration record exists; leave it in history.';
 end if;
 insert into icare_extra_audit.removals(slot_id,team_id,removed_by,original_slot)
 values (p_id,actor.team_id,actor.user_id,to_jsonb(slot));
 delete from public.care_slots where id=p_id and team_id=actor.team_id and one_time_added_by is not null;
 return p_id;
end $$;
revoke all on function public.care_remove_extra_medication(uuid,boolean) from public,anon,authenticated;
grant execute on function public.care_remove_extra_medication(uuid,boolean) to authenticated;

create function icare_extra_audit.prevent_replay() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.one_time_added_by is not null then
  perform pg_advisory_xact_lock(hashtextextended(new.id::text,412536));
  if exists(select from icare_extra_audit.removals where slot_id=new.id) then
   raise exception using errcode='23505',message='This replaced request was already removed.';
  end if;
 end if;
 return new;
end $$;
revoke all on function icare_extra_audit.prevent_replay() from public,anon,authenticated;
create trigger care_extra_prevent_replay before insert on public.care_slots for each row execute function icare_extra_audit.prevent_replay();
commit;
