import {test} from "node:test";
import assert from "node:assert/strict";
import {createLiveHandler} from "../netlify/functions/care-api.mjs";

const papa="11111111-1111-4111-8111-111111111111",nurse="22222222-2222-4222-8222-222222222222";
const operation="33333333-3333-4333-8333-333333333333",origin="https://pilot-synthetic.example";
const env={ICARE_LIVE_ORIGIN:origin,ICARE_LIVE_OWNER_ID:papa,ICARE_LIVE_OWNER_LOGIN:"papa@test.invalid",
 ICARE_LIVE_SUPABASE_URL:"https://supabase.test.invalid",ICARE_LIVE_SUPABASE_PUBLISHABLE_KEY:"synthetic",ICARE_ENABLE_VIDEO_PILOT:"true",ICARE_VIDEO_PILOT_ORIGIN:origin};
const request=(action,body,token="papa",claimsOrigin=origin)=>new Request(origin+"/.netlify/functions/care-api?action="+action,{
 headers:{...(token?{Authorization:"Bearer "+token}:{}), Origin:claimsOrigin, "Content-Type":"application/json"},
 method:body?"POST":"GET",body:body?JSON.stringify(body):undefined
});
function create(overrides={}){
 const calls=[];
 const transport=async(raw,options)=>{
  const path=new URL(raw).pathname,token=options.headers.authorization;
  const role=token==="Bearer papa"?"papa":"nurse",id=role==="papa"?papa:nurse;
  if(path==="/auth/v1/user")return Response.json({id,app_metadata:
   role==="papa"?{icare_schedule_admin:true}:{icare_live_staff:true,icare_staff_owner:papa}});
  if(path==="/rest/v1/care_members")return Response.json([{user_id:id,display_name:"Fixture "+role,role}]);
  if(path==="/rest/v1/rpc/care_has_active_pin_account")return Response.json(token==="Bearer nurse");
  if(path==="/rest/v1/rpc/care_video_pilot_rpc"){
   calls.push([token,JSON.parse(options.body)]);
   return Response.json({call:null,nurses:[{id:nurse,name:"Fixture Nurse"}]});
  }
  throw Error("Unexpected test request");
 };
 return {handler:createLiveHandler({env:{...env,...overrides},transport}),calls};
}
test("video is opt-in for exact isolated origin and care team",async()=>{
 for(const settings of [{ICARE_ENABLE_VIDEO_PILOT:"false"},{ICARE_VIDEO_PILOT_ORIGIN:"https://not-this.test"}]){
  const {handler,calls}=create(settings);
  const session=await (await handler(request("session"))).json();
  assert.ok(!session.videoEnabled);
  assert.equal((await handler(request("video-state"))).status,403);
  assert.equal(calls.length,0);
 }
 const {handler,calls}=create();
 assert.equal((await (await handler(request("session"))).json()).videoEnabled,true);
 assert.equal((await handler(request("video-state",null,""))).status,401);
 assert.equal((await handler(request("video-state",null,"papa","https://foreign.test"))).status,403);
 assert.equal((await handler(request("video-state",null,"not-known"))).status,403);
 assert.equal(calls.length,0);
});
test("video backend passes only authenticated validated commands and limits SDP",async()=>{
 const {handler,calls}=create();
 assert.equal((await handler(request("video-command",{action:"play arbitrary audio",id:operation}))).status,400);
 assert.equal((await handler(request("video-command",{action:"offer",id:operation,sdp:"v=0\r\n"+"a".repeat(30000)}))).status,400);
 assert.equal((await handler(request("video-command",{action:"answer",id:operation,sdp:"invalid"}))).status,400);
 assert.equal((await handler(request("video-command",{action:"start",recipient:nurse},"nurse"))).status,400);
 assert.equal(calls.length,0);
 const nurseResult=await handler(request("video-state",null,"nurse"));
 assert.deepEqual((await nurseResult.json()).nurses,[]);
 assert.equal(nurseResult.headers.get("cache-control"),"no-store, private");
 assert.equal((await handler(request("video-command",{action:"start",recipient:nurse}))).status,200);
 assert.equal((await handler(request("video-command",{action:"accept",id:operation},"nurse"))).status,200);
 assert.deepEqual(calls,[["Bearer nurse",{p_action:"state",p_id:null,p_recipient:null,p_sdp:null}],
   ["Bearer papa",{p_action:"start",p_id:null,p_recipient:nurse,p_sdp:null}],
   ["Bearer nurse",{p_action:"accept",p_id:operation,p_recipient:null,p_sdp:null}]]);
});
