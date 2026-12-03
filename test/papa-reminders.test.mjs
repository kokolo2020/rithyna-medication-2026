import {test} from "node:test";
import assert from "node:assert/strict";
import {createHandler} from "../netlify/functions/care-api.mjs";
const papa="11111111-1111-4111-8111-111111111111", nurse="22222222-2222-4222-8222-222222222222";
const id="33333333-3333-4333-8333-333333333333";
const sample={id,revision:null,title:"Pack charger",date:"2040-09-01",time:"17:05",done:false};
function setup(){
 let rows=[],calls=0;
 const transport=async(url,req)=>{
  const auth=req.headers.authorization, owner=auth==="Bearer synthetic-papa";
  const uid=owner?papa:nurse;
  if(url.includes("/auth/v1/user"))return Response.json({id:uid,app_metadata:owner?{icare_schedule_admin:true}:{icare_live_staff:true,icare_staff_owner:papa}});
  if(url.includes("/care_members?"))return Response.json([{user_id:uid,display_name:"Sample",role:owner?"papa":"nurse"}]);
  if(url.includes("/care_has_active_pin_account"))return Response.json(true);
  if(!url.includes("/care_papa_reminders"))throw Error("Unexpected transport");
  calls++; assert.equal(owner,true);
  const u=new URL(url),match=rows.find(x=>"eq."+x.id===u.searchParams.get("id")&&"eq."+x.revision===u.searchParams.get("revision"));
  const body=req.body?JSON.parse(req.body):null;
  if(req.method==="GET"){assert.equal(u.searchParams.get("owner_id"),"eq."+papa);return Response.json(rows);}
  if(req.method==="POST"){assert.equal(body.owner_id,papa);rows.push(body);return Response.json([body],{status:201});}
  assert.equal(u.searchParams.get("owner_id"),"eq."+papa);
  if(!match)return Response.json([]);
  if(req.method==="PATCH"){Object.assign(match,body);return Response.json([match]);}
  if(req.method==="DELETE"){rows=rows.filter(x=>x!==match);return Response.json([match]);}
  throw Error("Unexpected method");
 };
 const handler=createHandler({env:{SUPABASE_URL:"https://sample.supabase.co",SUPABASE_ANON_KEY:"sample"},transport,liveOwner:{id:papa,email:"sample@example.com"},staffEnabled:true});
 return {calls:()=>calls, async request(action,data,who="papa"){
   const response=await handler(new Request("https://private.example.com/.netlify/functions/care-api?action="+action,{method:data?"POST":"GET",headers:{...(who?{authorization:"Bearer synthetic-"+who}:{}),...(data?{"content-type":"application/json"}:{})},body:data?JSON.stringify(data):undefined}));
   return {status:response.status,headers:response.headers,data:await response.json()};
 }};
}
test("signed out and nurses cannot list, save or remove personal reminders",async()=>{
 const a=setup();
 for(const [action,data] of [["papa-reminders",null],["papa-reminder-save",sample],["papa-reminder-remove",{id,revision:id}]]){
  assert.equal((await a.request(action,data,null)).status,401);
  assert.equal((await a.request(action,data,"nurse")).status,403);
 }
 assert.equal(a.calls(),0);
});
test("Papa can list, create, complete, reopen and delete; stale writes fail",async()=>{
 const a=setup();
 const list=await a.request("papa-reminders");
 assert.match(list.headers.get("cache-control"),/no-store, private/);
 assert.deepEqual(list.data.reminders,[]);
 assert.equal((await a.request("papa-reminder-save",{...sample,date:"2040-02-30"})).status,400);
 const created=await a.request("papa-reminder-save",sample);
 assert.equal(created.status,200,JSON.stringify(created.data));
 const edited=await a.request("papa-reminder-save",{...sample,revision:created.data.reminder.revision,done:true});
 assert.equal(edited.status,200);
 assert.equal((await a.request("papa-reminders")).data.reminders[0].done,true);
 assert.equal((await a.request("papa-reminder-save",{...sample,revision:created.data.reminder.revision})).status,409);
 const reopen=await a.request("papa-reminder-save",{...sample,revision:edited.data.reminder.revision});
 assert.equal(reopen.data.reminder.done,false);
 assert.equal((await a.request("papa-reminder-remove",{id,revision:reopen.data.reminder.revision})).status,200);
 assert.deepEqual((await a.request("papa-reminders")).data.reminders,[]);
});
