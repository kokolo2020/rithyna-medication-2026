-- Apply only after schema.sql, care-notes.sql and care-note-event-time.sql.
-- Appends corrections; never changes or deletes the original care entry.
begin;
create table public.care_record_amendments (
 team_id uuid not null references public.care_teams(id),
 target_kind text not null check(target_kind in ('dose','note')),
 target_id uuid not null,
 version integer not null check(version>0),
 operation text not null check(operation in ('edit','void')),
 happened_at timestamptz,
 body text,
 reason text not null check(char_length(btrim(reason)) between 1 and 300),
 amended_by uuid not null,
 amended_by_name text not null,
 amended_at timestamptz not null default statement_timestamp(),
 primary key(team_id,target_kind,target_id,version),
 foreign key(amended_by,team_id) references public.care_members(user_id,team_id)
);
alter table public.care_record_amendments enable row level security;
revoke all on public.care_record_amendments from public,anon,authenticated;
grant select on public.care_record_amendments to authenticated;
create policy care_record_amendments_read on public.care_record_amendments for select to authenticated
 using(team_id=(select public.care_actor_team()) and
   (target_kind='dose' or public.care_actor_is_papa_for(team_id)));

create function public.care_amend_record(p_kind text,p_id uuid,p_version integer,
 p_operation text,p_happened_at timestamptz,p_body text,p_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare
 actor public.care_members%rowtype;
 last_version integer;
 last_operation text;
begin
 select * into actor from public.care_members where user_id=(select auth.uid()) and role='papa' and active for share;
 if not found or auth.jwt()->'app_metadata'->>'icare_schedule_admin' is distinct from 'true' then
  raise exception using errcode='42501',message='Parent approval required.';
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
revoke all on function public.care_amend_record(text,uuid,integer,text,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.care_amend_record(text,uuid,integer,text,timestamptz,text,text) to authenticated;

create view public.care_effective_entries with (security_invoker=true) as
 select e.id,e.slot_id,e.slot_label,e.scheduled_time,e.scheduled_date,e.given_by_id,e.given_by_name,e.logged_by_id,e.logged_by_name,e.items,e.recorded_at,
  coalesce((edit.happened_at at time zone 'Asia/Bangkok')::date,e.actual_date) actual_date,
  coalesce((edit.happened_at at time zone 'Asia/Bangkok')::time,e.actual_time) actual_time,
  coalesce(edit.body,e.note) note,coalesce(last.version,0) revision,
  coalesce(last.operation='void',false) voided,last.amended_at,last.amended_by_name,last.reason
 from public.care_entries e
 left join lateral (select * from public.care_record_amendments a where a.team_id=e.team_id and a.target_kind='dose' and a.target_id=e.id order by version desc limit 1) last on true
 left join lateral (select * from public.care_record_amendments a where a.team_id=e.team_id and a.target_kind='dose' and a.target_id=e.id and a.operation='edit' order by version desc limit 1) edit on true;

create view public.care_effective_notes with (security_invoker=true) as
 select n.id,n.created_at,coalesce(edit.body,n.body) body,
  case when edit.version is not null then edit.happened_at else n.occurred_at end occurred_at,
  coalesce(last.version,0) revision,coalesce(last.operation='void',false) voided,last.amended_at,last.amended_by_name,last.reason
 from public.care_notes n
 left join lateral (select * from public.care_record_amendments a where a.team_id=n.team_id and a.target_kind='note' and a.target_id=n.id order by version desc limit 1) last on true
 left join lateral (select * from public.care_record_amendments a where a.team_id=n.team_id and a.target_kind='note' and a.target_id=n.id and a.operation='edit' order by version desc limit 1) edit on true
 where public.care_actor_is_papa_for(n.team_id);
revoke all on public.care_effective_entries,public.care_effective_notes from public,anon,authenticated;
grant select on public.care_effective_entries,public.care_effective_notes to authenticated;
commit;
