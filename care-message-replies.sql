begin;
alter table public.care_messages
 add column response_kind text,
 add column reply_to uuid,
 add column reply_sender_id uuid,
 add constraint care_message_response_shape check (
   (response_kind is null and reply_to is null and reply_sender_id is null)
   or (response_kind is not null and response_kind in ('ack','reply') and reply_to is not null
       and reply_sender_id is not null and sender_kind='nurse' and sender_id=staff_id));
create unique index care_message_ack_once
 on public.care_messages(team_id,staff_id,reply_sender_id,reply_to) where response_kind='ack';
create index care_message_reply_lookup on public.care_messages(team_id,staff_id,reply_sender_id,reply_to) where response_kind='reply';

create function public.care_message_respond(p_sender uuid,p_message uuid,p_id uuid,p_kind text,p_body text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare a record; existing record; txt text;
begin
 select * into a from public.care_message_actor();
 if not found or a.role<>'nurse' then raise exception using errcode='42501',message='Nurse access required';end if;
 if p_sender is null or p_message is null or p_id is null or p_kind is null or p_kind not in ('ack','reply') then return false;end if;
 if not exists(select from public.care_messages m where m.team_id=a.team_id and m.sender_kind='papa'
   and m.sender_id=p_sender and m.id=p_message and m.staff_id=a.user_id) then return false;end if;
 txt:=case when p_kind='ack' then 'Confirmed received.' else btrim(p_body) end;
 if txt is null or char_length(txt) not between 1 and 500 then return false;end if;
 insert into public.care_messages(team_id,id,sender_kind,sender_id,staff_id,staff_name,body,response_kind,reply_to,reply_sender_id)
 values(a.team_id,p_id,'nurse',a.user_id,a.user_id,a.staff_name,txt,p_kind,p_message,p_sender) on conflict do nothing;
 if found then return true;end if;
 if p_kind='ack' then
  return exists(select from public.care_messages m where m.team_id=a.team_id and m.staff_id=a.user_id and
   m.response_kind='ack' and m.reply_to=p_message and m.reply_sender_id=p_sender);
 end if;
 select * into existing from public.care_messages m where m.team_id=a.team_id and m.sender_id=a.user_id
  and m.sender_kind='nurse' and m.id=p_id;
 return coalesce(existing.body=txt and existing.response_kind=p_kind and existing.reply_to=p_message and existing.reply_sender_id=p_sender,false);
end $$;
revoke all on function public.care_message_respond(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.care_message_respond(uuid,uuid,uuid,text,text) to authenticated;

create or replace function public.care_message_box() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a record; messages jsonb; nurses jsonb;
begin
 select * into a from public.care_message_actor();
 if not found then raise exception using errcode='42501',message='No messaging access';end if;
 with scoped as (
  select m.*, (m.sender_kind='papa' and exists(select from public.care_messages k where k.team_id=m.team_id
   and k.staff_id=m.staff_id and k.reply_to=m.id and k.reply_sender_id=m.sender_id and k.response_kind='reply')) as replied
  from public.care_messages m where m.team_id=a.team_id and
   (a.role='papa' or (m.staff_id=a.user_id and m.sender_kind in ('nurse','papa')))
 ), recent as (
  (select * from scoped where not replied order by sent_at desc,id desc limit 35)
  union all
  (select * from scoped where replied order by sent_at desc,id desc limit 35)
 )
 select coalesce(jsonb_agg(to_jsonb(x) order by x.sent_at desc,x.id desc),'[]'::jsonb) into messages
 from (select m.id,m.sender_kind,m.staff_name,m.body,m.sent_at,m.response_kind,m.replied,
  case when m.sender_kind='papa' then m.sender_id end as message_sender,
  case when m.sender_kind='papa' then exists(select from public.care_messages k where k.team_id=m.team_id
   and k.staff_id=m.staff_id and k.reply_to=m.id and k.reply_sender_id=m.sender_id and k.response_kind='ack') else false end as acknowledged,
  (select left(p.body,100) from public.care_messages p where p.team_id=m.team_id and p.sender_kind='papa'
    and p.sender_id=m.reply_sender_id and p.id=m.reply_to and p.staff_id=m.staff_id) as in_reply_to
  from recent m) x;
 if a.role='papa' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.name,x.id),'[]'::jsonb) into nurses
  from (select n.user_id as id,d.name from public.care_staff_pin_accounts p
   join public.care_members n on n.user_id=p.user_id and n.team_id=a.team_id and n.active and n.role='nurse'
   join public.care_directory d on d.id=p.directory_id and d.team_id=a.team_id and d.role='nurse' and not d.archived) x;
 end if;
 return jsonb_build_object('messages',messages,'nurses',coalesce(nurses,'[]'::jsonb));
end $$;
commit;
