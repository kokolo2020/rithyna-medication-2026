-- Staff accounts are provisioned on request by the private edge function.
begin;
create table public.care_staff_pin_accounts(
 nurse_key text primary key check(nurse_key ~ '^[a-z0-9][a-z0-9 -]{0,39}$'),
 user_id uuid not null unique references public.care_members(user_id),
 directory_id uuid not null unique references public.care_directory(id),
 window_started timestamptz not null default statement_timestamp(),
 tries integer not null default 0 check(tries between 0 and 6)
);
alter table public.care_staff_pin_accounts enable row level security;
revoke all on public.care_staff_pin_accounts from public,anon,authenticated;
grant select,insert on public.care_staff_pin_accounts to service_role;
create function public.care_consume_staff_pin_attempt(p_key text) returns boolean
language sql volatile security definer set search_path='' as $$
 with attempt as (
  update public.care_staff_pin_accounts a
   set tries=case when a.window_started<=statement_timestamp()-interval '15 minutes' then 1 else a.tries+1 end,
       window_started=case when a.window_started<=statement_timestamp()-interval '15 minutes' then statement_timestamp() else a.window_started end
   where a.nurse_key=p_key and (a.tries<6 or a.window_started<=statement_timestamp()-interval '15 minutes')
    and exists(select from public.care_members m where m.user_id=a.user_id and m.role='nurse' and m.active)
    and exists(select from public.care_directory d where d.id=a.directory_id and d.role='nurse' and not d.archived)
   returning a.nurse_key
 )
 select exists(select 1 from attempt);
$$;
revoke all on function public.care_consume_staff_pin_attempt(text) from public,anon,authenticated;
grant execute on function public.care_consume_staff_pin_attempt(text) to service_role;
-- The service-side link is a second check on every nurse operation in the web app.
create function public.care_has_active_pin_account() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.care_staff_pin_accounts a
  join public.care_members m on m.user_id=a.user_id
  join public.care_directory d on d.id=a.directory_id and d.team_id=m.team_id
  where a.user_id=(select auth.uid()) and m.active and m.role='nurse' and d.role='nurse' and not d.archived);
$$;
revoke all on function public.care_has_active_pin_account() from public,anon,authenticated;
grant execute on function public.care_has_active_pin_account() to authenticated;
create function public.care_register_pin_member(p_user uuid,p_owner uuid,p_directory uuid,p_key text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare t uuid; n text;
begin
 select d.team_id,d.name into t,n from public.care_directory d
  join public.care_members m on m.team_id=d.team_id
  where d.id=p_directory and d.role='nurse' and not d.archived and lower(d.name)=p_key
    and m.user_id=p_owner and m.role='papa' and m.active for share of d,m;
 if not found then return false;end if;
 insert into public.care_members(user_id,team_id,display_name,role,active) values(p_user,t,n,'nurse',true);
 insert into public.care_staff_pin_accounts(nurse_key,user_id,directory_id) values(p_key,p_user,p_directory);
 return true;
end $$;
revoke all on function public.care_register_pin_member(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.care_register_pin_member(uuid,uuid,uuid,text) to service_role;
create function public.care_archive_pin_member() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.archived or new.role<>'nurse' then
  update public.care_members m set active=false
   where m.user_id=(select a.user_id from public.care_staff_pin_accounts a where a.directory_id=new.id);
 end if;
 return new;
end $$;
revoke all on function public.care_archive_pin_member() from public,anon,authenticated;
create trigger care_directory_revoke_pin after update of archived,role on public.care_directory
 for each row execute function public.care_archive_pin_member();
create table public.care_staff_signins(
 team_id uuid not null references public.care_teams(id),
 nurse_id uuid not null references public.care_members(user_id),
 day date not null,
 signed_in_at timestamptz not null,
 name text not null,
 primary key(nurse_id,day)
);
create index care_staff_signins_team_day on public.care_staff_signins(team_id,day);
alter table public.care_staff_signins enable row level security;
revoke all on public.care_staff_signins from public,anon,authenticated;
grant select on public.care_staff_signins to authenticated;
create policy care_staff_signins_parent_read on public.care_staff_signins for select to authenticated
 using(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true');
create function public.care_note_staff_signin(p_key text,p_user uuid) returns boolean
language sql volatile security definer set search_path='' as $$
 with person as (
  select m.team_id,m.user_id,m.display_name from public.care_staff_pin_accounts a
   join public.care_members m on m.user_id=a.user_id
   join public.care_directory d on d.id=a.directory_id and d.team_id=m.team_id
   where a.nurse_key=p_key and m.user_id=p_user and m.role='nurse' and m.active and d.role='nurse' and not d.archived
 ), wrote as (
  insert into public.care_staff_signins(team_id,nurse_id,day,signed_in_at,name)
  select team_id,user_id,(statement_timestamp() at time zone 'Asia/Bangkok')::date,statement_timestamp(),display_name from person
  on conflict(nurse_id,day) do nothing
 )
 select exists(select from person);
$$;
revoke all on function public.care_note_staff_signin(text,uuid) from public,anon,authenticated;
grant execute on function public.care_note_staff_signin(text,uuid) to service_role;
commit;
