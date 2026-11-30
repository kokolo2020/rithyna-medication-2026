-- Review branch / disposable synthetic test database only.
begin;
create table public.care_roster_nurse_photos (
 team_id uuid not null references public.care_teams(id),
 nurse_id uuid not null,
 jpeg text not null check(char_length(jpeg) between 8 and 60000 and jpeg ~ '^/9j/[A-Za-z0-9+/]+={0,2}$'),
 primary key(team_id,nurse_id),
 foreign key(nurse_id,team_id) references public.care_members(user_id,team_id)
);
alter table public.care_roster_nurse_photos enable row level security;
revoke all on public.care_roster_nurse_photos from public,anon,authenticated;

-- Papa sees a portrait only for today's current, checked-in nurse.
create function public.care_current_nurse_card()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_team uuid;
 v_now timestamp:=statement_timestamp() at time zone 'Asia/Bangkok';
 v_result jsonb;
begin
 select team_id into v_team from public.care_members where user_id=(select auth.uid()) and active and role='papa';
 if v_team is null or auth.jwt()->'app_metadata'->>'icare_schedule_admin' is distinct from 'true' then
   raise exception using errcode='42501',message='Photo access denied.';
 end if;
 select jsonb_build_object('name',m.display_name,'jpeg',p.jpeg,'ends',left(s.end_at::text,5))
 into v_result
 from public.care_roster_shifts s join public.care_members m on m.user_id=s.nurse_id and m.team_id=s.team_id and m.active and m.role='nurse'
 left join public.care_roster_nurse_photos p on p.team_id=s.team_id and p.nurse_id=s.nurse_id
 where s.team_id=v_team and s.day=v_now::date and s.start_at<=v_now::time and s.end_at>v_now::time and s.confirmed_at is not null;
 return v_result;
end $$;

create function public.care_put_nurse_photo(p_nurse uuid,p_jpeg text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_team uuid;
begin
 select team_id into v_team from public.care_members where user_id=(select auth.uid()) and active and role='papa' for share;
 if v_team is null or auth.jwt()->'app_metadata'->>'icare_schedule_admin' is distinct from 'true' then
   raise exception using errcode='42501',message='Photo management denied.';
 end if;
 perform 1 from public.care_members where user_id=p_nurse and team_id=v_team and active and role='nurse' for share;
 if not found then raise exception using errcode='42501',message='Nurse is not in this team.';
 end if;
 if p_jpeg is null then
   delete from public.care_roster_nurse_photos where team_id=v_team and nurse_id=p_nurse;
 elsif char_length(p_jpeg) not between 8 and 60000 or p_jpeg !~ '^/9j/[A-Za-z0-9+/]+={0,2}$' then
   raise exception using errcode='22023',message='Invalid portrait.';
 else
   insert into public.care_roster_nurse_photos(team_id,nurse_id,jpeg) values(v_team,p_nurse,p_jpeg)
    on conflict(team_id,nurse_id) do update set jpeg=excluded.jpeg;
 end if;
 return true;
end $$;
revoke all on function public.care_current_nurse_card(),public.care_put_nurse_photo(uuid,text) from public,anon,authenticated;
grant execute on function public.care_current_nurse_card(),public.care_put_nurse_photo(uuid,text) to authenticated;
commit;
