begin;
create or replace function public.care_staff_picker_names(p_token uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('names',coalesce((
   select jsonb_agg(jsonb_build_object('name',x.name,'key',x.nurse_key) order by x.name,x.nurse_key)
   from (
    select d.name,case when m.active and m.role='nurse' then a.nurse_key else null end as nurse_key
    from public.care_directory d
    left join public.care_staff_pin_accounts a on a.directory_id=d.id
    left join public.care_members m on m.user_id=a.user_id and m.team_id=d.team_id
    where d.team_id=l.team_id and d.role='nurse' and not d.archived
    order by d.name,a.nurse_key limit 30
   ) x
 ), '[]'::jsonb))
 from public.care_staff_picker_links l where l.token=p_token;
$$;
commit;
