begin;
create table public.care_papa_reminders (
 owner_id uuid not null references auth.users(id),
 id uuid not null,
 title text not null check (char_length(btrim(title)) between 1 and 160 and title=btrim(title)),
 due_date date not null check (due_date between date '1000-01-01' and date '9999-12-31'),
 due_time time without time zone,
 done boolean not null default false,
 revision uuid not null,
 primary key (owner_id,id)
);
alter table public.care_papa_reminders enable row level security;
revoke all on public.care_papa_reminders from public, anon, authenticated;
grant select,insert,delete on public.care_papa_reminders to authenticated;
grant update(title,due_date,due_time,done,revision) on public.care_papa_reminders to authenticated;
create policy care_reminders_owner on public.care_papa_reminders for all to authenticated using (
 owner_id=(select auth.uid())
 and (select auth.jwt()->'app_metadata'->>'icare_schedule_admin')='true'
 and exists (select 1 from public.care_members m where m.user_id=(select auth.uid()) and m.active and m.role='papa')
) with check (
 owner_id=(select auth.uid())
 and (select auth.jwt()->'app_metadata'->>'icare_schedule_admin')='true'
 and exists (select 1 from public.care_members m where m.user_id=(select auth.uid()) and m.active and m.role='papa')
);
notify pgrst, 'reload schema';
commit;
