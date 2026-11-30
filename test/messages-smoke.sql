begin;
insert into auth.users(id) select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid from generate_series(1,5)n;
insert into public.care_teams values ('00000000-0000-0000-0000-000000000011','Fixture A'),('00000000-0000-0000-0000-000000000012','Fixture B');
insert into public.care_members(user_id,team_id,display_name,role) values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','Parent A','papa'),
 ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000012','Parent B','papa');
insert into public.care_directory(id,team_id,role,name) values
 ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','nurse','Nurse A'),
 ('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000011','nurse','Nurse B'),
 ('00000000-0000-0000-0000-000000000023','00000000-0000-0000-0000-000000000011','pt','Example PT'),
 ('00000000-0000-0000-0000-000000000024','00000000-0000-0000-0000-000000000011','ot','Example OT'),
 ('00000000-0000-0000-0000-000000000025','00000000-0000-0000-0000-000000000012','nurse','Nurse C');
set local role service_role;
select public.care_register_pin_member('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000021','nurse a');
select public.care_register_pin_member('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000022','nurse b');
select public.care_register_pin_member('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000025','nurse c');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin
 if jsonb_array_length(public.care_message_box()->'nurses')<>2 then raise exception 'Nurse recipient list incorrect';end if;
 if not public.care_message_send('00000000-0000-0000-0000-000000000041','Fixture to Nurse A','00000000-0000-0000-0000-000000000003') then raise exception 'Parent send';end if;
 if not public.care_message_send('00000000-0000-0000-0000-000000000041','Fixture to Nurse A','00000000-0000-0000-0000-000000000003') then raise exception 'Duplicate retry failed';end if;
 if public.care_message_send('00000000-0000-0000-0000-000000000041','Wrong replay','00000000-0000-0000-0000-000000000003') then raise exception 'Duplicate accepted wrong body';end if;
 if public.care_message_send('00000000-0000-0000-0000-000000000043','Wrong team','00000000-0000-0000-0000-000000000005') then raise exception 'Cross-team recipient';end if;
 if public.care_therapist_manage_link('00000000-0000-0000-0000-000000000021',false) is not null then raise exception 'Nurse link created';end if;
end $$;
select set_config('fixture.pt',public.care_therapist_manage_link('00000000-0000-0000-0000-000000000023',false)->>'code',true);
select set_config('fixture.ot',public.care_therapist_manage_link('00000000-0000-0000-0000-000000000024',false)->>'code',true);
set local role anon;
do $$ declare pt uuid:=current_setting('fixture.pt')::uuid; ot uuid:=current_setting('fixture.ot')::uuid; u uuid; begin
 if public.care_therapist_message(gen_random_uuid(),null,null) is not null then raise exception 'Unknown link exposed identity';end if;
 if public.care_therapist_message(pt,null,null)->>'role' is distinct from 'pt' then raise exception 'PT link identity missing';end if;
 if public.care_therapist_message(ot,null,null)->>'role' is distinct from 'ot' then raise exception 'OT link identity missing';end if;
 for i in 1..6 loop
  u:=gen_random_uuid();
  if public.care_therapist_message(pt,u,'Example PT message')->>'sent' is distinct from 'true' then raise exception 'PT send failed';end if;
 end loop;
 if public.care_therapist_message(pt,u,'Example PT message')->>'sent' is distinct from 'true' then raise exception 'PT retry capped';end if;
 if public.care_therapist_message(pt,gen_random_uuid(),'Example throttled')->>'limited' is distinct from 'true' then raise exception 'Throttling missing';end if;
 if public.care_therapist_message(ot,gen_random_uuid(),'Example OT message')->>'sent' is distinct from 'true' then raise exception 'OT send failed';end if;
 begin perform public.care_message_box(); raise exception 'Anonymous received inbox';exception when insufficient_privilege then null;end;
 begin perform 1 from public.care_messages; raise exception 'Anonymous received table';exception when insufficient_privilege then null;end;
 begin perform 1 from public.care_slots; raise exception 'Anonymous received care schedule';exception when insufficient_privilege then null;end;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000003","app_metadata":{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}}',true);
do $$ declare a jsonb:=public.care_message_box(); begin
 if jsonb_array_length(a->'messages')<>1 or a->'messages'->0->>'body'<>'Fixture to Nurse A' or jsonb_array_length(a->'nurses')<>0 then raise exception 'Nurse isolation failed';end if;
 if not public.care_message_send('00000000-0000-0000-0000-000000000042','Reply from nurse',null) then raise exception 'Nurse send failed';end if;

 if not public.care_message_respond('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041',gen_random_uuid(),'ack',null) then raise exception 'Receipt failed';end if;
 if not public.care_message_respond('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041',gen_random_uuid(),'ack',null) then raise exception 'Repeated receipt failed';end if;
 if not public.care_message_respond('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000090','reply','Fixture linked reply') then raise exception 'Reply failed';end if;
 if not public.care_message_respond('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000090','reply','Fixture linked reply') then raise exception 'Repeated reply failed';end if;
 if public.care_message_send(gen_random_uuid(),'Misrouted nurse message','00000000-0000-0000-0000-000000000004') then raise exception 'Nurse could select recipient';end if;
 begin perform public.care_therapist_manage_link('00000000-0000-0000-0000-000000000023',false);raise exception 'Nurse created link';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000004","app_metadata":{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}}',true);
do $$ begin if jsonb_array_length(public.care_message_box()->'messages')<>0 then raise exception 'Other nurse saw inbox';end if;
 if public.care_message_respond('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041',gen_random_uuid(),'ack',null) then raise exception 'Other nurse confirmed message';end if;
 if public.care_message_respond('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000041',gen_random_uuid(),'reply','Wrong nurse') then raise exception 'Other nurse replied';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin if jsonb_array_length(public.care_message_box()->'messages')<>0 then raise exception 'Other team got messages';end if;end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ declare a jsonb:=public.care_message_box()->'messages'; begin
 if jsonb_array_length(a)<>11 then raise exception 'Parent cannot see all messages';end if;
 if not exists(select from jsonb_array_elements(a) e where e->>'sender_kind'='papa' and e->>'acknowledged'='true' and e->>'replied'='true') then raise exception 'Receipt missing for Papa';end if;
 if not exists(select from jsonb_array_elements(a) e where e->>'response_kind'='reply' and e->>'in_reply_to'='Fixture to Nurse A') then raise exception 'Reply context missing';end if;
 begin perform public.care_message_respond(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'ack',null);raise exception 'Papa could acknowledge as nurse';exception when insufficient_privilege then null;end;
end $$;
do $$ declare a jsonb; begin
 if not public.care_message_dismiss('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','papa') then raise exception 'Guardian delete failed';end if;
 if not public.care_message_dismiss('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','papa') then raise exception 'Guardian delete retry failed';end if;
 a:=public.care_message_box()->'messages';
 if jsonb_array_length(a)<>10 or exists(select from jsonb_array_elements(a) e where e->>'in_reply_to'='Fixture to Nurse A')
 then raise exception 'Guardian still sees dismissed original or quote';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000004","app_metadata":{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}}',true);
do $$ begin if public.care_message_dismiss('00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000001','papa') then raise exception 'Unrelated nurse can delete';end if;end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000003","app_metadata":{"icare_live_staff":true,"icare_staff_owner":"00000000-0000-0000-0000-000000000001"}}',true);
do $$ declare a jsonb:=public.care_message_box()->'messages'; begin
 if not exists(select from jsonb_array_elements(a) e where e->>'body'='Fixture to Nurse A')
 then raise exception 'Guardian deletion changed nurse copy';end if;
 if not public.care_message_dismiss('00000000-0000-0000-0000-000000000090','00000000-0000-0000-0000-000000000003','nurse')
 then raise exception 'Nurse could not clean own inbox';end if;
end $$;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","app_metadata":{"icare_schedule_admin":true}}',true);
do $$ begin
 if not exists(select from jsonb_array_elements(public.care_message_box()->'messages') e where e->>'body'='Fixture linked reply')
 then raise exception 'Nurse dismissal affected Papa’s copy';end if;
end $$;
select public.care_therapist_manage_link('00000000-0000-0000-0000-000000000023',false);
update public.care_directory set archived=true where id='00000000-0000-0000-0000-000000000024';
update public.care_directory set archived=false where id='00000000-0000-0000-0000-000000000024';
set local role anon;
do $$ begin
 if public.care_therapist_message(current_setting('fixture.pt')::uuid,null,null) is not null then raise exception 'Old link survived replacement';end if;
 if public.care_therapist_message(current_setting('fixture.ot')::uuid,null,null) is not null then raise exception 'Archived link resurrected';end if;
end $$;
rollback;
