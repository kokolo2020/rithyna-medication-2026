import test from "node:test";import assert from "node:assert/strict";
import {createLiveHandler} from "../netlify/functions/care-api.mjs";
const papa="00000000-0000-0000-0000-000000000001",nurse="00000000-0000-0000-0000-000000000002";
const directory="00000000-0000-0000-0000-000000000021",origin="https://icare-private-care.netlify.app";
const env={ICARE_LIVE_ORIGIN:origin,ICARE_LIVE_OWNER_ID:papa,ICARE_LIVE_OWNER_LOGIN:"owner@example.com",ICARE_LIVE_SUPABASE_URL:"https://fixture.invalid",ICARE_LIVE_SUPABASE_PUBLISHABLE_KEY:"fixture-key"};
const reply=(x,s=200)=>Response.json(x,{status:s});
test("live nurse scope, owner PIN setup, automatic message and audit access gates",async()=>{
 let linked=true, arrivals=true,called=[];
 const h=createLiveHandler({env,transport:async(u,o)=>{
  const url=new URL(u), b=o.body?JSON.parse(o.body):undefined;
  const token=o.headers.authorization==="Bearer n"?"n":o.headers.authorization==="Bearer p"?"p":null;
  called.push(url.pathname);
  if(url.pathname==="/auth/v1/user")return token==="p"?reply({id:papa,app_metadata:{icare_schedule_admin:true}}):
   token==="n"?reply({id:nurse,app_metadata:{icare_live_staff:true,icare_staff_owner:papa}}):reply({},401);
  if(url.pathname.endsWith("/care_members"))return reply([token==="p"?{user_id:papa,display_name:"Fixture Papa",role:"papa"}:{user_id:nurse,display_name:"Fixture Nurse",role:"nurse"}]);
  if(url.pathname.endsWith("care_has_active_pin_account"))return reply(linked);
  if(url.pathname.endsWith("icare-nurse-signin")){
   if(b.action==="set-pin"){assert.equal(token,"p");assert.equal(b.id,directory);return reply({created:true},201);}
   assert.deepEqual(b,{action:"sign-in",name:"fixture nurse",pin:"837441"});
   return reply({accessToken:"n",arrivalUpdated:arrivals});
  }
  if(url.pathname.endsWith("care_staff_signins"))return reply([{name:"Fixture Nurse",signed_in_at:"2042-08-31T01:02:00Z"}]);
  if(url.pathname.endsWith("care_effective_entries")||url.pathname.endsWith("care_slots"))return reply([]);
  throw Error("Unexpected endpoint "+url.pathname);
 }});
 const req=(a,t,b)=>h(new Request(origin+"/.netlify/functions/care-api?action="+a,{method:b?"POST":"GET",headers:{"content-type":"application/json",...(t?{authorization:"Bearer "+t}:{})},body:b?JSON.stringify(b):undefined}));
 const login={role:"nurse",name:"Fixture Nurse",password:"837441"};
 const set={id:directory,pin:"837441"};
 assert.equal((await req("set-staff-pin",null,set)).status,401);
 assert.equal((await req("set-staff-pin","n",set)).status,403);
 assert.equal((await req("set-staff-pin","p",set)).status,201);
 assert.deepEqual(await (await req("login",null,login)).json(),{accessToken:"n",arrivalUpdated:true});
 arrivals=false;assert.equal((await (await req("login",null,login)).json()).arrivalUpdated,false);
 assert.equal((await req("staff-signins","p")).status,200);
 for(const route of ["staff-signins","notes","calendar","directory","note-photos"])assert.equal((await req(route,"n")).status,403);
 for(const route of ["schedule","history"])assert.equal((await req(route,"n")).status,200);
 assert.equal((await req("login",null,{role:"pt",name:"Test PT",password:"123456"})).status,503);
 linked=false;assert.equal((await req("history","n")).status,403);
});
