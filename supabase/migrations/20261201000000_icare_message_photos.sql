begin;
create schema icare_message_media;
revoke all on schema icare_message_media from public, anon, authenticated;
create table icare_message_media.photos (
  team_id uuid not null,
  sender_kind text not null default 'papa' check(sender_kind='papa'),
  sender_id uuid not null,
  message_id uuid not null,
  jpeg text not null check(char_length(jpeg) between 20 and 128000 and char_length(jpeg)%4=0
     and jpeg ~ '^/9j/[A-Za-z0-9+/]*={0,2}$'),
  primary key (team_id, sender_id, message_id),
  foreign key (team_id,sender_kind,sender_id,message_id)
    references public.care_messages(team_id,sender_kind,sender_id,id) on delete cascade
);
alter table icare_message_media.photos enable row level security;
revoke all on icare_message_media.photos from public, anon, authenticated;

-- Reuse the existing authorized, retry-safe message sender inside one transaction.
create function public.care_send_message_photo(p_id uuid,p_body text,p_recipient uuid,p_jpeg text)
returns boolean language plpgsql security definer set search_path='' as $$
declare a record; existing text;
begin
  select * into a from public.care_message_actor();
  if not found or a.role is distinct from 'papa' then
    raise exception using errcode='42501', message='No photo sending access';
  end if;
  if p_jpeg is null or char_length(p_jpeg) not between 20 and 128000 or char_length(p_jpeg)%4<>0
      or p_jpeg !~ '^/9j/[A-Za-z0-9+/]*={0,2}$' then
    return false;
  end if;
  if not coalesce(public.care_message_send(p_id,p_body,p_recipient),false) then return false; end if;
  insert into icare_message_media.photos(team_id,sender_id,message_id,jpeg)
    values(a.team_id,a.user_id,p_id,p_jpeg) on conflict do nothing;
  if found then return true; end if;
  select ph.jpeg into existing from icare_message_media.photos ph
    where ph.team_id=a.team_id and ph.sender_id=a.user_id and ph.message_id=p_id;
  return coalesce(existing=p_jpeg,false);
end $$;

-- The inbox carries only a boolean, never image bytes. Preserve its existing filtering and order.
create function public.care_message_box_with_photos()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a record; inbox jsonb; items jsonb;
begin
  select * into a from public.care_message_actor();
  if not found then raise exception using errcode='42501',message='No messaging access'; end if;
  inbox:=public.care_message_box();
  select coalesce(jsonb_agg(x.m || case when ph.message_id is not null then '{"has_photo":true}'::jsonb
    else '{}'::jsonb end order by x.ord),'[]'::jsonb) into items
  from jsonb_array_elements(inbox->'messages') with ordinality as x(m,ord)
  left join icare_message_media.photos ph on x.m->>'sender_kind'='papa'
    and ph.team_id=a.team_id and ph.sender_id=(x.m->>'message_sender')::uuid
    and ph.message_id=(x.m->>'id')::uuid and (a.role='nurse' or (a.role='papa' and ph.sender_id=a.user_id));
  return jsonb_set(inbox,'{messages}',items);
end $$;

create function public.care_message_photo(p_sender uuid,p_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare a record; photo text;
begin
  select * into a from public.care_message_actor();
  if not found then raise exception using errcode='42501',message='No messaging access'; end if;
  select ph.jpeg into photo from icare_message_media.photos ph
  join public.care_messages m on m.team_id=ph.team_id and m.sender_kind=ph.sender_kind
    and m.sender_id=ph.sender_id and m.id=ph.message_id
  where ph.team_id=a.team_id and ph.sender_id=p_sender and ph.message_id=p_id
    and ((a.role='papa' and m.sender_id=a.user_id) or (a.role='nurse' and m.staff_id=a.user_id))
    and not exists(select 1 from public.care_message_dismissals d where d.team_id=m.team_id
      and d.viewer_id=a.user_id and d.sender_kind=m.sender_kind and d.sender_id=m.sender_id and d.message_id=m.id);
  return photo;
end $$;

revoke all on function public.care_send_message_photo(uuid,text,uuid,text) from public, anon, authenticated;
revoke all on function public.care_message_box_with_photos() from public, anon, authenticated;
revoke all on function public.care_message_photo(uuid,uuid) from public, anon, authenticated;
grant execute on function public.care_send_message_photo(uuid,text,uuid,text) to authenticated;
grant execute on function public.care_message_box_with_photos() to authenticated;
grant execute on function public.care_message_photo(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
