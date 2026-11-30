begin;
create table public.care_message_dismissals(
 team_id uuid not null,
 viewer_id uuid not null references public.care_members(user_id),
 sender_kind text not null,
 sender_id uuid not null,
 message_id uuid not null,
 primary key(team_id,viewer_id,sender_kind,sender_id,message_id),
 foreign key(team_id,sender_kind,sender_id,message_id)
  references public.care_messages(team_id,sender_kind,sender_id,id)
);
alter table public.care_message_dismissals enable row level security;
revoke all on public.care_message_dismissals from public,anon,authenticated;

create function public.care_message_dismiss(p_message uuid,p_sender uuid,p_kind text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare a record;
begin
 select * into a from public.care_message_actor();
 if not found then raise exception using errcode='42501',message='No messaging access';end if;
 if not exists(select from public.care_messages m where m.team_id=a.team_id
   and m.id=p_message and m.sender_kind=p_kind and m.sender_id=p_sender
   and (a.role='papa' or (m.staff_id=a.user_id and m.sender_kind in ('nurse','papa'))))
 then return false;end if;
 insert into public.care_message_dismissals(team_id,viewer_id,sender_kind,sender_id,message_id)
 values(a.team_id,a.user_id,p_kind,p_sender,p_message) on conflict do nothing;
 return true;
end $$;
revoke all on function public.care_message_dismiss(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.care_message_dismiss(uuid,uuid,text) to authenticated;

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
   and not exists(select from public.care_message_dismissals d where d.team_id=m.team_id
    and d.viewer_id=a.user_id and d.sender_kind=m.sender_kind and d.sender_id=m.sender_id and d.message_id=m.id)
 ), recent as (
  (select * from scoped where not replied order by sent_at desc,id desc limit 35)
  union all
  (select * from scoped where replied order by sent_at desc,id desc limit 35)
 )
 select coalesce(jsonb_agg(to_jsonb(x) order by x.sent_at desc,x.id desc),'[]'::jsonb) into messages
 from (select m.id,m.sender_kind,m.staff_name,m.body,m.sent_at,m.response_kind,m.replied,
  m.sender_id as message_sender,
  case when m.sender_kind='papa' then exists(select from public.care_messages k where k.team_id=m.team_id
   and k.staff_id=m.staff_id and k.reply_to=m.id and k.reply_sender_id=m.sender_id and k.response_kind='ack') else false end as acknowledged,
  (select left(p.body,100) from public.care_messages p where p.team_id=m.team_id and p.sender_kind='papa'
    and p.sender_id=m.reply_sender_id and p.id=m.reply_to and p.staff_id=m.staff_id
    and not exists(select from public.care_message_dismissals d where d.team_id=p.team_id and d.viewer_id=a.user_id
      and d.sender_kind=p.sender_kind and d.sender_id=p.sender_id and d.message_id=p.id)) as in_reply_to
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
