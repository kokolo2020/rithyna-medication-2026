-- Additive; existing notes receive an empty attachment list.
begin;
create function public.care_valid_note_photos(p text[]) returns boolean
language sql immutable strict set search_path='' as $$
 select cardinality(p)<=3 and coalesce(array_ndims(p),1)=1 and not exists(
   select from unnest(p) i where i is null or length(i) not between 20 and 128000
    or length(i)%4<>0 or i !~ '^/9j/[A-Za-z0-9+/]*={0,2}$');
$$;
alter table public.care_notes add column photos text[] not null default '{}'::text[];
alter table public.care_notes add constraint care_note_photos_sized check(public.care_valid_note_photos(photos));
alter table public.care_notes add column photo_count integer generated always as (cardinality(photos)) stored;
grant insert(photos) on public.care_notes to authenticated;
create or replace view public.care_effective_notes with (security_invoker=true) as
 select n.id,n.created_at,coalesce(edit.body,n.body) body,
  case when edit.version is not null then edit.happened_at else n.occurred_at end occurred_at,
  coalesce(last.version,0) revision,coalesce(last.operation='void',false) voided,last.amended_at,last.amended_by_name,last.reason,n.photo_count
 from public.care_notes n
 left join lateral (select * from public.care_record_amendments a where a.team_id=n.team_id and a.target_kind='note' and a.target_id=n.id order by version desc limit 1) last on true
 left join lateral (select * from public.care_record_amendments a where a.team_id=n.team_id and a.target_kind='note' and a.target_id=n.id and a.operation='edit' order by version desc limit 1) edit on true
 where public.care_actor_is_papa_for(n.team_id);
commit;
