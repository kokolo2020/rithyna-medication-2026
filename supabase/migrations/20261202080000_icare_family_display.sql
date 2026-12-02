begin;
create schema if not exists icare_family_display;
revoke all on schema icare_family_display from public,anon,authenticated;
create table icare_family_display.pairings (
 team_id uuid primary key references public.care_teams(id),
 setup_hash bytea unique, setup_expires timestamptz,
 device_hash bytea unique, device_expires timestamptz,
 paired_at timestamptz, alert_at timestamptz
);
alter table icare_family_display.pairings enable row level security;
revoke all on icare_family_display.pairings from public,anon,authenticated;

create function public.care_display_manage(p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare parent public.care_members%rowtype; code text;
begin
 select * into parent from public.care_members m where m.user_id=(select auth.uid()) and m.active and m.role='papa' for share;
 if not found or auth.jwt()->'app_metadata'->>'icare_schedule_admin' is distinct from 'true' then
   raise exception using errcode='42501',message='Papa access required';
 end if;
 if p_action='status' then
   return jsonb_build_object('paired',exists(select 1 from icare_family_display.pairings x where x.team_id=parent.team_id and x.device_expires>statement_timestamp()));
 elsif p_action='pair' then
   code:=left(replace(gen_random_uuid()::text,'-',''),12)||right(replace(gen_random_uuid()::text,'-',''),4);
   insert into icare_family_display.pairings(team_id,setup_hash,setup_expires)
    values(parent.team_id,sha256(convert_to(code,'UTF8')),statement_timestamp()+interval '10 minutes')
    on conflict(team_id) do update set setup_hash=excluded.setup_hash,setup_expires=excluded.setup_expires;
   return jsonb_build_object('code',code);
 elsif p_action='alert' then
   update icare_family_display.pairings x set alert_at=case when x.alert_at>statement_timestamp()-interval '20 seconds'
     then x.alert_at else statement_timestamp() end where x.team_id=parent.team_id and x.device_expires>statement_timestamp();
   return jsonb_build_object('queued',found);
 elsif p_action='revoke' then
   delete from icare_family_display.pairings where team_id=parent.team_id;
   return jsonb_build_object('paired',false);
 end if;
 raise exception using errcode='22023',message='Invalid display action';
end $$;

create function public.care_display_pair(p_code text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare key text; matched uuid;
begin
 if p_code is null or p_code !~ '^[0-9a-f]{16}$' then return null; end if;
 key:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 update icare_family_display.pairings set setup_hash=null,setup_expires=null,
  device_hash=sha256(convert_to(key,'UTF8')),device_expires=statement_timestamp()+interval '90 days',paired_at=statement_timestamp(),alert_at=null
  where setup_hash=sha256(convert_to(p_code,'UTF8')) and setup_expires>statement_timestamp()
  returning team_id into matched;
 if matched is null then return null; end if;
 return jsonb_build_object('key',key);
end $$;

create function public.care_display_data(p_key text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare team uuid; stamp timestamptz:=statement_timestamp(); today date:=(stamp at time zone 'Asia/Bangkok')::date; doses jsonb; visits jsonb; alert_stamp timestamptz;
begin
 if p_key is null or p_key !~ '^[0-9a-f]{64}$' then return null; end if;
 select x.team_id,x.alert_at into team,alert_stamp from icare_family_display.pairings x where x.device_hash=sha256(convert_to(p_key,'UTF8')) and x.device_expires>stamp
  and exists(select 1 from public.care_members m where m.team_id=x.team_id and m.active and m.role='papa');
 if not found then return null; end if;
 select coalesce(jsonb_agg(jsonb_build_object('time',to_char(s.scheduled_time,'HH24:MI'),
  'status',case when v.operation='void' then 'check' when e.id is not null then 'recorded' else 'pending' end,
  'recordedTime',case when e.id is not null and v.operation is distinct from 'void' then to_char(coalesce((v.happened_at at time zone 'Asia/Bangkok')::time,e.actual_time),'HH24:MI') end,
  'recordedDay',case when e.id is not null and v.operation is distinct from 'void' then coalesce((v.happened_at at time zone 'Asia/Bangkok')::date,e.actual_date) end)
  order by s.scheduled_time),'[]'::jsonb) into doses
 from public.care_slots s
 left join public.care_entries e on e.team_id=team and e.schedule_key=s.schedule_key and e.scheduled_date=today and not e.entered_in_error
 left join lateral (select a.operation,a.happened_at from public.care_record_amendments a where a.team_id=team and a.target_kind='dose' and a.target_id=e.id order by a.version desc limit 1) v on true
 where s.team_id=team and s.starts_on<=today and (s.ends_before is null or s.ends_before>today);

 select coalesce(jsonb_agg(jsonb_build_object('day',a.day,'type',a.kind,
  'time',to_char(a.starts,'HH24:MI'),'done',a.completed_at is not null) order by a.day,a.starts nulls last,a.kind),'[]'::jsonb) into visits
 from (select p.day,p.kind,p.starts,p.completed_at from public.care_calendar_plans p
 where p.team_id=team and p.kind in ('pt','ot','appointment') and p.cancelled_at is null and p.day>=today and p.day<today+31
 order by p.day,p.starts nulls last,p.kind limit 100) a;
 return jsonb_build_object('day',today,'serverNowMs',floor(extract(epoch from stamp)*1000)::bigint,'doses',doses,'appointments',visits,'alertAt',case when alert_stamp>stamp-interval '10 minutes' then alert_stamp end);
end $$;
revoke all on function public.care_display_manage(text) from public,anon,authenticated;
revoke all on function public.care_display_pair(text),public.care_display_data(text) from public,anon,authenticated;
grant execute on function public.care_display_manage(text) to authenticated;
grant execute on function public.care_display_pair(text),public.care_display_data(text) to anon,authenticated;
notify pgrst,'reload schema';
commit;
