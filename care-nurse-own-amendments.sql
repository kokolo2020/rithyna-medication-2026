-- Planned hours are an authorization boundary, not proof that a nurse gave a dose.
begin;
create function public.care_own_shift_entry_ids() returns setof uuid
language sql stable security definer set search_path='' as $$
 with clk as (
  select statement_timestamp() at time zone 'Asia/Bangkok' as bkk
 ), shift as (
  select m.user_id,m.team_id,p.day,p.starts,p.ends
  from public.care_members m
   join public.care_staff_pin_accounts a on a.user_id=m.user_id
   join public.care_directory d on d.id=a.directory_id and d.team_id=m.team_id
   join public.care_calendar_plans p on p.team_id=m.team_id and p.kind='nurse' and lower(btrim(p.label))=lower(d.name)
   cross join clk c
  where m.user_id=(select auth.uid()) and m.active and m.role='nurse'
   and (select auth.jwt())->'app_metadata'->>'icare_live_staff'='true'
   and d.role='nurse' and not d.archived and p.day=c.bkk::date and p.starts<=c.bkk::time and p.ends>c.bkk::time
   and p.starts is not null and p.ends is not null and not exists(
    select from public.care_calendar_plans p2 where p2.team_id=m.team_id and p2.kind='nurse'
     and p2.day=p.day and p2.id<>p.id and p2.starts<=c.bkk::time and p2.ends>c.bkk::time
   )
 )
 select e.id from shift s join public.care_entries e on e.team_id=s.team_id and e.logged_by_id=s.user_id
 where (e.recorded_at at time zone 'Asia/Bangkok')>=s.day+s.starts and
       (e.recorded_at at time zone 'Asia/Bangkok')<s.day+s.ends
 order by e.recorded_at desc limit 500;
$$;
revoke all on function public.care_own_shift_entry_ids() from public,anon,authenticated;
grant execute on function public.care_own_shift_entry_ids() to authenticated;
create or replace function public.care_amend_record(p_kind text,p_id uuid,p_version integer,
 p_operation text,p_happened_at timestamptz,p_body text,p_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare
 actor public.care_members%rowtype;
 last_version integer;
 last_operation text;
begin
 select * into actor from public.care_members where user_id=(select auth.uid()) and active for share;
 if not found or (actor.role='papa' and auth.jwt()->'app_metadata'->>'icare_schedule_admin' is distinct from 'true')
  or (actor.role='nurse' and (p_kind is distinct from 'dose' or auth.jwt()->'app_metadata'->>'icare_live_staff' is distinct from 'true')) then
  raise exception using errcode='42501',message='This account cannot amend the entry.';
 end if;
 if p_kind is null or p_kind not in ('dose','note') or p_operation is null or p_operation not in ('edit','void')
    or p_id is null or p_version is null or p_version<0 or p_version>=2147483647 or p_reason is null
    or char_length(btrim(p_reason)) not between 1 and 300 then
  raise exception using errcode='22023',message='Invalid amendment.';
 end if;
 if p_operation='edit' and (
  (p_happened_at is not null and (not isfinite(p_happened_at) or p_happened_at>statement_timestamp() or p_happened_at<timestamptz '1999-12-31 17:00:00Z')) or
  (p_kind='dose' and p_happened_at is null) or p_body is null or char_length(p_body)>1000 or
  (p_kind='note' and char_length(btrim(p_body))=0)) then
  raise exception using errcode='22023',message='Invalid date, time or note.';
 end if;
 if p_kind='dose' then
  perform 1 from public.care_entries where id=p_id and team_id=actor.team_id for update;
 else
  perform 1 from public.care_notes where id=p_id and team_id=actor.team_id for update;
 end if;
 if not found then raise exception using errcode='42501',message='That entry is not in this care workspace.'; end if;
 if actor.role='nurse' and not exists(select from public.care_own_shift_entry_ids() as allowed(id) where allowed.id=p_id) then
  raise exception using errcode='42501',message='Nurses may only amend entries they logged during their current rostered shift.';
 end if;
 select version,operation into last_version,last_operation from public.care_record_amendments
 where team_id=actor.team_id and target_kind=p_kind and target_id=p_id order by version desc limit 1;
 if coalesce(last_version,0)<>p_version or last_operation='void' then
  raise exception using errcode='40001',message='The entry changed. Refresh before continuing.';
 end if;
 insert into public.care_record_amendments(team_id,target_kind,target_id,version,operation,happened_at,body,reason,amended_by,amended_by_name)
 values(actor.team_id,p_kind,p_id,p_version+1,p_operation,case when p_operation='edit' then p_happened_at end,
  case when p_operation='edit' then p_body end,btrim(p_reason),actor.user_id,actor.display_name);
 return p_version+1;
end $$;
commit;
