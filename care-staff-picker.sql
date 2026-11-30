-- Optional team link; the public sign-in page does not list staff.
begin;
create table public.care_staff_picker_links(
 team_id uuid primary key references public.care_teams(id),
 token uuid not null default gen_random_uuid() unique
);
alter table public.care_staff_picker_links enable row level security;
revoke all on public.care_staff_picker_links from public,anon,authenticated;
create function public.care_make_staff_picker(p_rotate boolean default false) returns uuid
language plpgsql volatile security definer set search_path='' as $$
declare t uuid; k uuid;
begin
 select m.team_id into t from public.care_members m
 where m.user_id=(select auth.uid()) and m.role='papa' and m.active
  and (select auth.jwt())->'app_metadata'->>'icare_schedule_admin'='true';
 if t is null then raise exception using errcode='42501',message='Parent access required';end if;
 if p_rotate then
  insert into public.care_staff_picker_links(team_id) values(t)
  on conflict(team_id) do update set token=gen_random_uuid() returning token into k;
 else
  insert into public.care_staff_picker_links(team_id) values(t) on conflict(team_id) do nothing;
  select e.token into k from public.care_staff_picker_links e where e.team_id=t;
 end if;
 return k;
end $$;
revoke all on function public.care_make_staff_picker(boolean) from public,anon,authenticated;
grant execute on function public.care_make_staff_picker(boolean) to authenticated;
create function public.care_staff_picker_names(p_token uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('names',coalesce((
   select jsonb_agg(jsonb_build_object('name',x.name,'key',x.nurse_key) order by x.name,x.nurse_key)
   from (
    select d.name,a.nurse_key from public.care_staff_pin_accounts a
     join public.care_directory d on d.id=a.directory_id
     join public.care_members m on m.user_id=a.user_id and m.team_id=d.team_id
    where d.team_id=l.team_id and d.role='nurse' and not d.archived and m.active and m.role='nurse'
    order by d.name,a.nurse_key limit 30
   ) x
 ), '[]'::jsonb))
 from public.care_staff_picker_links l where l.token=p_token;
$$;
revoke all on function public.care_staff_picker_names(uuid) from public,anon,authenticated;
grant execute on function public.care_staff_picker_names(uuid) to anon,authenticated;
commit;
