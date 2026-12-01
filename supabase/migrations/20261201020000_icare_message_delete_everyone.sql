begin;
-- Store only an identifier, never the deleted message or its photo.
create table icare_message_media.deleted_messages (
  team_id uuid not null,
  sender_id uuid not null,
  message_id uuid not null,
  primary key (team_id,sender_id,message_id)
);
alter table icare_message_media.deleted_messages enable row level security;
revoke all on icare_message_media.deleted_messages from public,anon,authenticated;

-- Coordinate retries of the original send with deletion, so stale requests cannot restore it.
create function icare_message_media.skip_deleted_message()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.sender_kind='papa' then
    perform pg_advisory_xact_lock(hashtextextended(new.team_id::text||new.sender_id::text||new.id::text,25));
    if exists(select 1 from icare_message_media.deleted_messages x
      where x.team_id=new.team_id and x.sender_id=new.sender_id and x.message_id=new.id) then
      return null;
    end if;
  end if;
  return new;
end $$;
revoke all on function icare_message_media.skip_deleted_message() from public,anon,authenticated;
create trigger care_messages_skip_deleted before insert on public.care_messages
  for each row execute function icare_message_media.skip_deleted_message();

create function public.care_message_delete_everyone(p_message uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare a record;
begin
  select * into a from public.care_message_actor();
  if not found or a.role is distinct from 'papa' then
    raise exception using errcode='42501',message='Papa access required';
  end if;
  if p_message is null then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(a.team_id::text||a.user_id::text||p_message::text,25));
  if exists(select 1 from icare_message_media.deleted_messages x
    where x.team_id=a.team_id and x.sender_id=a.user_id and x.message_id=p_message) then return true; end if;
  perform 1 from public.care_messages m where m.team_id=a.team_id
    and m.sender_kind='papa' and m.sender_id=a.user_id and m.id=p_message for update;
  if not found then return false; end if;

  -- The old per-viewer dismissals restrict deletion. Photos are removed by their FK.
  delete from public.care_message_dismissals d where d.team_id=a.team_id and d.sender_kind='papa'
    and d.sender_id=a.user_id and d.message_id=p_message;
  delete from public.care_messages m where m.team_id=a.team_id and m.sender_kind='papa'
    and m.sender_id=a.user_id and m.id=p_message;
  if not found then return false; end if;
  insert into icare_message_media.deleted_messages values(a.team_id,a.user_id,p_message);
  return true;
end $$;
revoke all on function public.care_message_delete_everyone(uuid) from public,anon,authenticated;
grant execute on function public.care_message_delete_everyone(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
