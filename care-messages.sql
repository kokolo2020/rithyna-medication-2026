-- Private two-way Papa/nurse messages and send-only PT/OT links.
begin;
create table public.care_messages (
 team_id uuid not null references public.care_teams(id),
 id uuid not null,
 sender_kind text not null check(sender_kind in ('papa','nurse','pt','ot')),
 sender_id uuid not null,
 staff_id uuid not null,
 staff_name text not null,
 body text not null check(char_length(body) between 1 and 500),
 sent_at timestamptz not null default statement_timestamp(),
 primary key(team_id,sender_kind,sender_id,id)
);
create index care_messages_team_recent on public.care_messages(team_id,sent_at desc);
create index care_messages_staff_recent on public.care_messages(team_id,staff_id,sent_at desc);
alter table public.care_messages enable row level security;
revoke all on public.care_messages from public,anon,authenticated;

create table public.care_therapist_message_links(
 directory_id uuid primary key references public.care_directory(id),
 staff_role text not null check(staff_role in ('pt','ot')),
 token_digest bytea not null unique,
 expires_at timestamptz not null,
 window_started timestamptz not null default statement_timestamp(),
 sends int not null default 0 check(sends between 0 and 6)
);
alter table public.care_therapist_message_links enable row level security;
revoke all on public.care_therapist_message_links from public,anon,authenticated;

create function public.care_message_actor()
returns table(team_id uuid,user_id uuid,role text,staff_name text)
language sql stable security definer set search_path='' as $$
 select m.team_id,m.user_id,m.role,coalesce(d.name,m.display_name)
 from public.care_members m
 left join public.care_staff_pin_accounts a on a.user_id=m.user_id
 left join public.care_directory d on d.id=a.directory_id and d.team_id=m.team_id and d.role='nurse' and not d.archived
 where m.user_id=(select auth.uid()) and m.active and (
  (m.role='papa' and (select auth.jwt())->'app_metadata'->>'icare_schedule_admin'='true') or
  (m.role='nurse' and d.id is not null and (select auth.jwt())->'app_metadata'->>'icare_live_staff'='true'
   and exists(select from public.care_members p where p.team_id=m.team_id and p.active and p.role='papa'
    and p.user_id::text=(select auth.jwt())->'app_metadata'->>'icare_staff_owner'))
 );
$$;
revoke all on function public.care_message_actor() from public,anon,authenticated;

create function public.care_message_box() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a record; messages jsonb; nurses jsonb;
begin
 select * into a from public.care_message_actor();
 if not found then raise exception using errcode='42501',message='No messaging access';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.sent_at desc,x.id desc),'[]'::jsonb) into messages
 from (select m.id,m.sender_kind,m.staff_name,m.body,m.sent_at
  from public.care_messages m where m.team_id=a.team_id and
   (a.role='papa' or (m.staff_id=a.user_id and m.sender_kind in ('nurse','papa')))
  order by m.sent_at desc,m.id desc limit 35) x;
 if a.role='papa' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.name,x.id),'[]'::jsonb) into nurses
  from (select n.user_id as id,d.name from public.care_staff_pin_accounts p
   join public.care_members n on n.user_id=p.user_id and n.team_id=a.team_id and n.active and n.role='nurse'
   join public.care_directory d on d.id=p.directory_id and d.team_id=a.team_id and d.role='nurse' and not d.archived) x;
 end if;
 return jsonb_build_object('messages',messages,'nurses',coalesce(nurses,'[]'::jsonb));
end $$;
revoke all on function public.care_message_box() from public,anon,authenticated;
grant execute on function public.care_message_box() to authenticated;

create function public.care_message_send(p_id uuid,p_body text,p_recipient uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare a record; dest uuid; n text; old record;
begin
 select * into a from public.care_message_actor();
 if not found then raise exception using errcode='42501',message='No messaging access';end if;
 if p_id is null or p_body is null or char_length(btrim(p_body)) not between 1 and 500 then return false;end if;
 if a.role='papa' then
  select m.user_id,d.name into dest,n from public.care_staff_pin_accounts l
   join public.care_members m on m.user_id=l.user_id and m.active and m.role='nurse' and m.team_id=a.team_id
   join public.care_directory d on d.id=l.directory_id and d.team_id=a.team_id and d.role='nurse' and not d.archived
   where m.user_id=p_recipient;
  if not found then return false;end if;
 else
  if p_recipient is not null then return false;end if;
  dest=a.user_id;n=a.staff_name;
 end if;
 insert into public.care_messages(team_id,id,sender_kind,sender_id,staff_id,staff_name,body)
 values(a.team_id,p_id,a.role,a.user_id,dest,n,btrim(p_body)) on conflict do nothing;
 if found then return true;end if;
 select * into old from public.care_messages m where m.team_id=a.team_id and m.sender_kind=a.role and m.sender_id=a.user_id and m.id=p_id;
 return coalesce(old.body=btrim(p_body) and old.staff_id=dest,false);
end $$;
revoke all on function public.care_message_send(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.care_message_send(uuid,text,uuid) to authenticated;

create function public.care_therapist_manage_link(p_directory uuid,p_revoke boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare a record; d record; k uuid; e timestamptz;
begin
 select * into a from public.care_message_actor();
 if not found or a.role<>'papa' then raise exception using errcode='42501',message='Parent access required';end if;
 select x.id,x.role into d from public.care_directory x where x.id=p_directory and x.team_id=a.team_id for share;
 if not found then return null;end if;
 if p_revoke then
  delete from public.care_therapist_message_links where directory_id=d.id;
  return jsonb_build_object('revoked',true);
 end if;
 if d.role not in ('pt','ot') or not exists(select from public.care_directory x where x.id=d.id and not x.archived) then return null;end if;
 k=gen_random_uuid(); e=statement_timestamp()+interval '30 days';
 insert into public.care_therapist_message_links(directory_id,staff_role,token_digest,expires_at)
 values(d.id,d.role,sha256(convert_to(k::text,'UTF8')),e)
 on conflict(directory_id) do update set staff_role=excluded.staff_role,token_digest=excluded.token_digest,expires_at=excluded.expires_at,
  sends=0,window_started=statement_timestamp();
 return jsonb_build_object('code',k,'expiresAt',e);
end $$;
revoke all on function public.care_therapist_manage_link(uuid,boolean) from public,anon,authenticated;
grant execute on function public.care_therapist_manage_link(uuid,boolean) to authenticated;

create function public.care_therapist_message(p_key uuid,p_id uuid,p_body text) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare d record; link record; k bytea; prior text;
begin
 if p_key is null then return null;end if;
 k=sha256(convert_to(p_key::text,'UTF8'));
 select x.id,x.team_id,x.name,x.role into d from public.care_directory x
 join public.care_therapist_message_links l on l.directory_id=x.id and l.staff_role=x.role
 where l.token_digest=k and l.expires_at>statement_timestamp() and not x.archived and x.role in('pt','ot') for share of x;
 if not found then return null;end if;
 if p_id is null and p_body is null then return jsonb_build_object('name',d.name,'role',d.role);end if;
 if p_id is null or p_body is null or char_length(btrim(p_body)) not between 1 and 500 then return null;end if;
 select * into link from public.care_therapist_message_links l
  where l.directory_id=d.id and l.staff_role=d.role and l.token_digest=k and l.expires_at>statement_timestamp() for update;
 if not found then return null;end if;
 select m.body into prior from public.care_messages m where m.team_id=d.team_id and m.sender_kind=d.role and m.sender_id=d.id and m.id=p_id;
 if found then return jsonb_build_object('sent',prior=btrim(p_body));end if;
 if link.sends>=6 and link.window_started>statement_timestamp()-interval '1 minute' then return jsonb_build_object('limited',true);end if;
 update public.care_therapist_message_links set
  sends=case when window_started<=statement_timestamp()-interval '1 minute' then 1 else sends+1 end,
  window_started=case when window_started<=statement_timestamp()-interval '1 minute' then statement_timestamp() else window_started end
  where directory_id=d.id;
 insert into public.care_messages(team_id,id,sender_kind,sender_id,staff_id,staff_name,body)
 values(d.team_id,p_id,d.role,d.id,d.id,d.name,btrim(p_body));
 return jsonb_build_object('sent',true);
end $$;
revoke all on function public.care_therapist_message(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.care_therapist_message(uuid,uuid,text) to anon;

-- Archiving/restoring or switching therapist roles must not resurrect an old link.
create function public.care_revoke_changed_therapist_link() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.archived or new.role is distinct from old.role then
   delete from public.care_therapist_message_links where directory_id=new.id;
 end if;
 return new;
end $$;
revoke all on function public.care_revoke_changed_therapist_link() from public,anon,authenticated;
create trigger care_directory_revoke_message_link after update of archived,role on public.care_directory
 for each row execute function public.care_revoke_changed_therapist_link();
commit;
