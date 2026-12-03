import {test} from "node:test";
import assert from "node:assert/strict";
import {createHandler,activePapaAlerts} from "../netlify/functions/care-api.mjs";
const id="33333333-3333-4333-8333-333333333333";
const papa="11111111-1111-4111-8111-111111111111";
const nurse="22222222-2222-4222-8222-222222222222";
const due={id,title:"Private sample",due_date:"2040-09-02",due_time:"07:00:00",done:false};
const twelve=Date.parse("2040-09-01T19:00:00+07:00"), four=Date.parse("2040-09-02T03:00:00+07:00");
test("Bangkok alerts cross midnight, with only a ten-minute delivery window",()=>{
 assert.equal(activePapaAlerts([due],twelve-1).length,0);
 assert.equal(activePapaAlerts([due],twelve)[0].hours,12);
 assert.equal(activePapaAlerts([due],twelve+599999).length,1);
 assert.equal(activePapaAlerts([due],twelve+600000).length,0);
 assert.equal(activePapaAlerts([due],four)[0].hours,4);
 assert.notEqual(activePapaAlerts([due],four)[0].key,activePapaAlerts([due],twelve)[0].key);
 assert.equal(activePapaAlerts([{...due,done:true},{...due,due_time:null},{...due,due_time:"08:00:00"}],four).length,0);
});
test("only authenticated Papa gets titles; iPad must pair and receives opaque keys only",async()=>{
 const alertKey="b".repeat(64), paired="a".repeat(64), unpaired="c".repeat(64);let calls=0;
 const handler=createHandler({clock:()=>twelve,env:{SUPABASE_URL:"https://sample.supabase.co",SUPABASE_ANON_KEY:"sample"},staffEnabled:true,
 liveOwner:{id:papa,email:"sample@example.com"},transport:async(url,req)=>{
   const owner=req.headers.authorization==="Bearer example-papa", uid=owner?papa:nurse;
   if(url.includes("/auth/v1/user"))return Response.json({id:uid,app_metadata:owner?{icare_schedule_admin:true}:{icare_live_staff:true,icare_staff_owner:papa}});
   if(url.includes("/care_members?"))return Response.json([{user_id:uid,display_name:"Sample",role:owner?"papa":"nurse"}]);
   if(url.includes("/care_has_active_pin_account"))return Response.json(true);
   if(url.includes("/care_display_reminder_alerts")){
    assert.equal(req.headers.authorization,undefined);assert.equal(req.headers.apikey,"sample");
    return Response.json(JSON.parse(req.body).p_key===paired?[{key:alertKey,title:"should not leak",id}]:null);
   }
   assert.ok(owner);calls++;return Response.json([due]);
 }});
 const get=who=>handler(new Request("https://site.test/?action=papa-reminder-alerts",{headers:who?{Authorization:"Bearer example-"+who}:{}}));
 const post=key=>handler(new Request("https://site.test/?action=display-reminder-alerts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key})}));
 assert.equal((await get(null)).status,401);
 assert.equal((await get("nurse")).status,403);
 assert.equal(calls,0);
 assert.equal((await (await get("papa")).json()).alerts[0].title,due.title);
 assert.equal((await post(unpaired)).status,404);
 const res=await post(paired);
 assert.match(res.headers.get("cache-control"),/no-store, private/);
 assert.deepEqual(await res.json(),{alerts:[{key:alertKey}]});
});
