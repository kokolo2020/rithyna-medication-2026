begin;
alter table icare_message_media.deleted_messages
  add column sender_kind text not null default 'papa';
alter table icare_message_media.deleted_messages drop constraint deleted_messages_pkey,
  add primary key (team_id,sender_kind,sender_id,message_id);

create or replace function icare_message_media.skip_deleted_message()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.team_id::text||new.sender_id::text||new.id::text,25));
  if exists(select 1 from icare_message_media.deleted_messages x
    where x.team_id=new.team_id and x.sender_kind=new.sender_kind and x.sender_id=new.sender_id and x.message_id=new.id) then
    return null;
  end if;
  return new;
end $$;

create function public.care_message_delete_team_message(p_kind text,p_sender uuid,p_message uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare a record;
begin
  select * into a from public.care_message_actor();
  if not found or a.role is distinct from 'papa' or a.team_id is null then
    raise exception using errcode='42501',message='Papa access required';
  end if;
  if p_kind is null or p_kind not in ('papa','nurse','pt','ot') or p_sender is null or p_message is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(a.team_id::text||p_sender::text||p_message::text,25));
  if exists(select 1 from icare_message_media.deleted_messages x
    where x.team_id=a.team_id and x.sender_kind=p_kind and x.sender_id=p_sender and x.message_id=p_message) then return true; end if;
  perform 1 from public.care_messages m where m.team_id=a.team_id
    and m.sender_kind=p_kind and m.sender_id=p_sender and m.id=p_message for update;
  if not found then return false; end if;
  delete from public.care_message_dismissals d where d.team_id=a.team_id and d.sender_kind=p_kind
    and d.sender_id=p_sender and d.message_id=p_message;
  delete from public.care_messages m where m.team_id=a.team_id and m.sender_kind=p_kind
    and m.sender_id=p_sender and m.id=p_message;
  if not found then return false; end if;
  insert into icare_message_media.deleted_messages(team_id,sender_kind,sender_id,message_id)
    values(a.team_id,p_kind,p_sender,p_message);
  return true;
end $$;
revoke all on function public.care_message_delete_team_message(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.care_message_delete_team_message(text,uuid,uuid) to authenticated;

-- Compatibility for clients that only send the ID of Papa's own message.
create or replace function public.care_message_delete_everyone(p_message uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare a record;
begin
  select * into a from public.care_message_actor();
  if not found or a.role is distinct from 'papa' then
    raise exception using errcode='42501',message='Papa access required';
  end if;
  return public.care_message_delete_team_message('papa',a.user_id,p_message);
end $$;
notify pgrst,'reload schema';
commit;
