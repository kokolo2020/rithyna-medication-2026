-- Private directory only. No Auth accounts, appointments, shifts, or reminders.
begin;
create table public.care_directory (
 id uuid primary key default gen_random_uuid(),
 team_id uuid not null default public.care_actor_team() references public.care_teams(id),
 role text not null check (role in ('nurse','pt','ot')),
 name text not null check (name=btrim(name) and char_length(name) between 1 and 80),
 archived boolean not null default false,
 revision integer not null default 0 check (revision>=0)
);
create unique index care_directory_unique on public.care_directory(team_id,role,lower(name)) where not archived;
alter table public.care_directory enable row level security;
revoke all on public.care_directory from public,anon,authenticated;
grant select,insert(role,name),update(role,name,archived,revision) on public.care_directory to authenticated;
create policy directory_read on public.care_directory for select to authenticated
 using(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true');
create policy directory_add on public.care_directory for insert to authenticated
 with check(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true');
create policy directory_edit on public.care_directory for update to authenticated
 using(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true')
 with check(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true');
commit;
