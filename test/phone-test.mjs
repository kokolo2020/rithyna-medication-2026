import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../netlify/lib/test-handler.mjs';
const now=Date.parse('2042-01-01T10:00:00Z');
const env={TEST_ORIGIN:'https://phone-fixture.netlify.app',TEST_MASTER_KEY:'a'.repeat(48),TEST_PAPA_CODE:'123456789012',TEST_NURSE_CODE:'123456789013',TEST_END:new Date(now+3600000).toISOString(),TEST_METERED_APP:'fixture',TEST_METERED_KEY:'fixturesecret123456789'};
test('isolated private calls use session binding, CAS, and short-lived relay deferral',async()=>{
 let stored=null,etag=0,t=now,provider=0;
 const store={
  getWithMetadata:async ()=>stored?{data:structuredClone(stored),etag:String(etag)}:null,
  setJSON:async (_k,row,o)=>{
   if(o.onlyIfNew?stored:o.onlyIfMatch!==String(etag))return {modified:false};
   stored=structuredClone(row);etag++;return {modified:true};
  }
 };
 const h=createHandler({env,store,clock:()=>t,transport:async url=>{
  const u=new URL(url);assert.equal(u.origin,'https://fixture.metered.live');assert.equal(u.searchParams.get('apiKey'),env.TEST_METERED_KEY);provider++;
  return Response.json([{urls:'turns:global.relay.metered.ca:443?transport=tcp',username:'test-user',credential:'test-password'},{urls:'turn:other.invalid:80',username:'test-user',credential:'test-password'}]);
 }});
 const req=(a,b,k,origin=env.TEST_ORIGIN)=>h(new Request(origin+'/.netlify/functions/care-api?action='+a,{
  method:b?'POST':'GET',headers:{'content-type':'application/json',...(k?{authorization:'Bearer '+k}:{})},body:b?JSON.stringify(b):undefined
 }));
 const login=async (role,password)=>await req('login',{role,password,name:role==='papa'?'Test Papa':'Test Nurse'});
 assert.equal((await login('papa',env.TEST_NURSE_CODE)).status,401);
 const papa=(await (await login('papa',env.TEST_PAPA_CODE)).json()).accessToken;
 const nurse=(await (await login('nurse',env.TEST_NURSE_CODE)).json()).accessToken;
 const nurse2=(await (await login('nurse',env.TEST_NURSE_CODE)).json()).accessToken;
 assert.equal((await req('session',null,papa,'https://other.netlify.app')).status,403);
 assert.equal((await req('video-state',null,'x.y')).status,401);
 const profile=(await (await req('video-state',null,papa)).json()).nurses[0];
 const start=await Promise.all([req('video-command',{action:'start',recipient:profile.id},papa),req('video-command',{action:'start',recipient:profile.id},papa)]);
 assert.deepEqual(start.map(x=>x.status).sort(),[200,409]);
 const id=(await start.find(x=>x.status===200).json()).call.id;
 assert.equal((await req('video-relay',{id},papa)).status,403);
 assert.equal((await req('video-command',{action:'accept',id},nurse)).status,200);
 assert.equal((await req('video-relay',{id},nurse2)).status,403);
 const relay=await req('video-relay',{id},nurse);
 assert.equal(relay.status,200);assert.deepEqual((await relay.json()).iceServers[0].urls,['turns:global.relay.metered.ca:443?transport=tcp']);
 assert.equal((await req('video-relay',{id},nurse)).status,429);assert.equal(provider,1);
 const sdp='v=0\r\nfixture';
 assert.equal((await req('video-command',{action:'offer',id,sdp},papa)).status,200);
 assert.equal((await (await req('video-state',null,nurse2)).json()).call,null);
 assert.equal((await (await req('video-state',null,nurse)).json()).call.offer,sdp);
 assert.equal((await req('video-command',{action:'connected',id},nurse)).status,409);
 assert.equal((await (await req('video-state',null,papa)).json()).call.remainingMs,null);
 const initial=t;
 t+=17000;
 assert.equal((await req('video-command',{action:'answer',id,sdp},nurse)).status,200);
 const opened=await (await req('video-command',{action:'connected',id},nurse)).json();
 assert.equal(opened.call.remainingMs,120000);
 const expiry=stored.exp;
 assert.equal(expiry,initial+17000+120000);
 t+=30000;
 assert.equal((await (await req('video-command',{action:'connected',id},papa)).json()).call.remainingMs,90000);
 assert.equal(stored.exp,expiry);
 t=expiry-1;
 assert.equal((await (await req('video-state',null,nurse)).json()).call.remainingMs,1);
 t=expiry;
 assert.equal((await (await req('video-state',null,papa)).json()).call,null);
 assert.equal((await req('video-command',{action:'connected',id},nurse)).status,403);
 t=now+3600001;assert.equal((await req('session',null,papa)).status,503);
});

test("reopening the isolated branch requires new codes and preserves short expiry",async()=>{
 let t=now;
 const origin='https://icare-phone-test--icare-isolated-lab.netlify.app';
 const base={...env,TEST_ORIGIN:origin,TEST_END:new Date(now-60000).toISOString()};
 const window={origin,papa:'123456789021',nurse:'123456789022',expires:new Date(now+3600000).toISOString()};
 const req=(params,code)=>createHandler({env:{ICARE_PHONE_TEST_CONFIG:JSON.stringify(base),ICARE_PHONE_TEST_WINDOW:JSON.stringify(params)},store:{getWithMetadata:async()=>null},clock:()=>t})(new Request(origin+'/.netlify/functions/care-api?action=login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({role:'papa',name:'Test Papa',password:code})}));
 assert.equal((await req(window,env.TEST_PAPA_CODE)).status,401);
 assert.equal((await req(window,window.papa)).status,200);
 assert.equal((await req({...window,origin:'https://other.netlify.app'},window.papa)).status,503);
 t=now+3600001;
 assert.equal((await req(window,window.papa)).status,503);
});
