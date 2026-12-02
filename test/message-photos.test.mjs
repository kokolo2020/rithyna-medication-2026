import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../netlify/functions/care-api.mjs';
const papa='11111111-1111-4111-8111-111111111111', target='22222222-2222-4222-8222-222222222222',
 other='33333333-3333-4333-8333-333333333333', id='44444444-4444-4444-8444-444444444444';
const jpeg=Buffer.from([255,216,255,...Array(15).fill(32),255,217]).toString('base64');
test('Papa and nurses can send photos within their existing message permissions, photo-only works, read access stays delegated to the same authenticated actor', async()=>{
 let sent=[], actors={papa,target,other}, disabled=false, deleted=false;
 const h=createHandler({env:{SUPABASE_URL:'https://db.example',SUPABASE_ANON_KEY:'anon'},staffEnabled:true,liveOwner:{id:papa},
  transport:async(raw,opt)=>{
   const path=new URL(raw).pathname, token=new Headers(opt.headers).get('authorization')?.slice(7), uid=actors[token];
   const body=opt.body?JSON.parse(opt.body):null;
   if(path==='/auth/v1/user')return uid?Response.json({id:uid,app_metadata:uid===papa?{icare_schedule_admin:true}:{icare_live_staff:true,icare_staff_owner:papa}}):Response.json({}, {status:401});
   if(path.endsWith('/care_members'))return Response.json([{user_id:uid,display_name:'Fictional',role:uid===papa?'papa':'nurse'}]);
   if(path.endsWith('/care_has_active_pin_account'))return Response.json(!disabled);
   if(path.endsWith('/care_send_message_photo')||path.endsWith('/care_message_send')){sent.push({path,token,body});return Response.json(true);}
   if(path.endsWith('/care_message_delete_team_message')){assert.equal(token,'papa');assert.deepEqual(body,{p_kind:'nurse',p_sender:target,p_message:id});return Response.json(true);}
   if(path.endsWith('/care_message_delete_everyone')){assert.equal(token,'papa');assert.deepEqual(body,{p_message:id});deleted=true;return Response.json(true);}
   if(path.endsWith('/care_message_box_with_photos'))return Response.json({messages:uid===other||deleted?[]:[{id,has_photo:true}],nurses:[]});
   if(path.endsWith('/care_message_photo')){assert.deepEqual(body,{p_sender:papa,p_id:id});return Response.json(uid===other||deleted?null:jpeg);}
   throw Error(path);
  }});
 const api=(action,actor,payload)=>h(new Request('https://app.example/api?action='+action,{method:payload?'POST':'GET',
  headers:{...(actor?{Authorization:'Bearer '+actor}:{}),...(payload?{'Content-Type':'application/json'}:{})},body:payload?JSON.stringify(payload):undefined}));
 const photo={id,recipient:target,text:'',photo:jpeg}, read={id,sender:papa};
 assert.equal((await api('send-message',null,photo)).status,401);
 assert.equal((await api('message-photo',null,read)).status,401);
 assert.equal((await api('send-message','target',photo)).status,400);
 assert.equal((await api('send-message','papa',{...photo,photo:'data:image/svg+xml,malicious'})).status,400);
 assert.equal((await api('send-message','papa',{...photo,photo:'/9j/'+ 'A'.repeat(132000)})).status,400);
 assert.equal((await api('send-message','papa',{...photo,recipient:null})).status,400);
 assert.equal((await api('send-message','papa',photo)).status,200);
 assert.equal(sent[0].body.p_body,'Photo attached.');
 assert.equal(sent[0].body.p_jpeg,jpeg);
 assert.equal(sent[0].body.p_recipient,target);
 assert.equal((await api('send-message','target',{id,text:'Text works',recipient:null})).status,200);
 assert.match(sent[1].path,/care_message_send$/);
 assert.equal((await api('send-message','target',{...photo,recipient:null})).status,200);
 assert.deepEqual(sent[2].body,{p_id:id,p_body:'Photo attached.',p_recipient:null,p_jpeg:jpeg});
 assert.deepEqual(await (await api('message-box','target')).json(),{messages:[{id,has_photo:true}],nurses:[]});
 assert.deepEqual(await (await api('message-box','other')).json(),{messages:[],nurses:[]});
 const allowed=await api('message-photo','target',read);assert.equal(allowed.status,200);
 assert.equal(allowed.headers.get('cache-control'),'no-store, private');assert.deepEqual(await allowed.json(),{photo:jpeg});
 assert.equal((await api('message-photo','other',read)).status,404);
 assert.equal((await api('message-photo','target',{...read,id:'bad'})).status,400);
 assert.equal((await api('delete-message-everyone',null,{message:id})).status,401);
 assert.equal((await api('delete-message-everyone','target',{message:id})).status,403);
 assert.equal((await api('delete-message-everyone','papa',{message:'not-id'})).status,400);
 assert.equal((await api('delete-message-everyone','papa',{message:id,sender:other})).status,400);
 assert.equal((await api('delete-message-everyone','target',{message:id,sender:target,kind:'nurse'})).status,403);
 assert.deepEqual(await (await api('delete-message-everyone','papa',{message:id,sender:target,kind:'nurse'})).json(),{deleted:true});
 assert.deepEqual(await (await api('delete-message-everyone','papa',{message:id})).json(),{deleted:true});
 assert.deepEqual(await (await api('message-box','target')).json(),{messages:[],nurses:[]});
 assert.equal((await api('message-photo','target',read)).status,404);
 disabled=true;assert.equal((await api('message-photo','target',read)).status,403);
});
