-- Store optional private cartoons separately. Existing profile photos are not changed.
begin;
create schema if not exists icare_private;
revoke all on schema icare_private from public,anon,authenticated;
grant usage on schema icare_private to authenticated;
create function icare_private.my_nurse_directory_id() returns uuid
 language sql stable security definer set search_path='' as $$
 select d.id
 from public.care_staff_pin_accounts p
 join public.care_members m on m.user_id=p.user_id
 join public.care_directory d on d.id=p.directory_id and d.team_id=m.team_id
 where p.user_id=(select auth.uid()) and m.active and m.role='nurse'
   and d.role='nurse' and not d.archived
   and (select auth.jwt()->'app_metadata'->>'icare_live_staff')='true'
 $$;
revoke all on function icare_private.my_nurse_directory_id() from public,anon,authenticated;
grant execute on function icare_private.my_nurse_directory_id() to authenticated;
create table public.care_nurse_cartoons (
 directory_id uuid primary key references public.care_directory(id) on delete cascade,
 jpeg text not null check(length(jpeg) between 20 and 24000 and length(jpeg)%4=0
  and jpeg ~ '^/9j/[A-Za-z0-9+/]*={0,2}$')
);
alter table public.care_nurse_cartoons enable row level security;
revoke all on public.care_nurse_cartoons from public,anon,authenticated;
grant select(jpeg) on public.care_nurse_cartoons to authenticated;
create policy care_nurse_cartoons_own_read on public.care_nurse_cartoons for select to authenticated
 using (directory_id=(select icare_private.my_nurse_directory_id()));
notify pgrst, 'reload schema';
commit;
