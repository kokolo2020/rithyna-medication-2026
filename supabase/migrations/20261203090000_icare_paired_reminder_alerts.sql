begin;
-- The pairing key authorizes a fixed, title-free list of only active alerts.
create function public.care_display_reminder_alerts(p_key text)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  stamp timestamptz := statement_timestamp();
  paired_team uuid;
  items jsonb;
begin
  if p_key is null or p_key !~ '^[a-f0-9]{64}$' then return null; end if;
  select p.team_id into paired_team from icare_family_display.pairings p
    where p.device_hash=sha256(convert_to(p_key,'UTF8')) and p.device_expires>stamp;
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('key',a.alert_key) order by a.alert_time,a.alert_key),'[]'::jsonb) into items
  from (
    select encode(sha256(convert_to(p_key||':'||r.id::text||':'||r.due_date::text||':'||r.due_time::text||':'||o.hours::text,'UTF8')),'hex') alert_key,
           ((r.due_date+r.due_time) at time zone 'Asia/Bangkok')-make_interval(hours=>o.hours) as alert_time
    from public.care_papa_reminders r join public.care_members m on m.user_id=r.owner_id
    join auth.users u on u.id=r.owner_id
    cross join (values (12),(4)) o(hours)
    where m.team_id=paired_team and m.active and m.role='papa'
      and u.raw_app_meta_data->>'icare_schedule_admin'='true'
      and not r.done and r.due_time is not null
      and r.due_date between (stamp at time zone 'Asia/Bangkok')::date and (stamp at time zone 'Asia/Bangkok')::date+1
      and ((r.due_date+r.due_time) at time zone 'Asia/Bangkok')-make_interval(hours=>o.hours)>stamp-interval '10 minutes'
      and ((r.due_date+r.due_time) at time zone 'Asia/Bangkok')-make_interval(hours=>o.hours)<=stamp
    order by alert_time,alert_key limit 50
  ) a;
  return items;
end $$;
revoke all on function public.care_display_reminder_alerts(text) from public,anon,authenticated;
grant execute on function public.care_display_reminder_alerts(text) to anon;
notify pgrst,'reload schema';
commit;
