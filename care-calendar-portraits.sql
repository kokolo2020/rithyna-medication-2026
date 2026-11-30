-- Small, private nurse portraits keyed to the name on the calendar.
begin;
create table public.care_calendar_portraits (
 team_id uuid not null default public.care_actor_team() references public.care_teams(id),
 nurse_key text not null check(nurse_key=lower(btrim(nurse_key)) and char_length(nurse_key) between 1 and 120),
 jpeg text check(jpeg is null or (char_length(jpeg) between 20 and 24000 and jpeg ~ '^/9j/[A-Za-z0-9+/]*={0,2}$')),
 primary key(team_id,nurse_key)
);
alter table public.care_calendar_portraits enable row level security;
revoke all on public.care_calendar_portraits from public,anon,authenticated;
grant select,insert(nurse_key,jpeg),update(nurse_key,jpeg) on public.care_calendar_portraits to authenticated;
create policy portrait_read on public.care_calendar_portraits for select to authenticated
 using(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true');
create policy portrait_add on public.care_calendar_portraits for insert to authenticated
 with check(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true');
create policy portrait_edit on public.care_calendar_portraits for update to authenticated
 using(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true')
 with check(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true');
commit;
