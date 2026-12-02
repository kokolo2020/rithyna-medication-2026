begin;
create function public.care_own_nurse_profile_photo()
returns text language sql stable security definer set search_path='' as $$
 select coalesce(p.jpeg,c.jpeg)
 from public.care_directory d
 left join public.care_calendar_portraits p on p.team_id=d.team_id and p.nurse_key=lower(btrim(d.name))
 left join public.care_nurse_cartoons c on c.directory_id=d.id
 where d.id=(select icare_private.my_nurse_directory_id())
   and d.role='nurse' and not d.archived;
$$;
revoke all on function public.care_own_nurse_profile_photo() from public,anon,authenticated;
grant execute on function public.care_own_nurse_profile_photo() to authenticated;
notify pgrst,'reload schema';
commit;
