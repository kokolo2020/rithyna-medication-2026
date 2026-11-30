-- Additive Papa-only planning view, separate from clinical records and reminders.
begin;
create table public.care_calendar_plans (
 id uuid primary key default gen_random_uuid(),
 team_id uuid not null references public.care_teams(id),
 day date not null,
 kind text not null check(kind in ('nurse','pt','ot','appointment')),
 label text not null check(char_length(btrim(label)) between 1 and 120),
 starts time(0),
 ends time(0),
 check(kind<>'nurse' or ((starts is null and ends is null) or (starts is not null and ends is not null and starts<ends))),
 check(ends is null or (starts is not null and starts<ends)),
 unique nulls not distinct(team_id,day,kind,label,starts,ends)
);
create index care_calendar_plans_team_day_idx on public.care_calendar_plans(team_id,day);
alter table public.care_calendar_plans enable row level security;
revoke all on public.care_calendar_plans from public,anon,authenticated;
grant select on public.care_calendar_plans to authenticated;
create policy care_calendar_plans_papa_read on public.care_calendar_plans for select to authenticated
 using(public.care_actor_is_papa_for(team_id) and auth.jwt()->'app_metadata'->>'icare_schedule_admin'='true');
commit;
