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
function create(overrides={},relayPermitted=false){
 const calls=[],providerCalls=[];
 const transport=async(raw,options)=>{
  const url=new URL(raw),path=url.pathname,token=options.headers.authorization;
  if(url.origin==="https://fixture-metered.metered.live"){
   providerCalls.push({url:path,apiKey:url.searchParams.get("apiKey"),region:url.searchParams.get("region"),method:options.method,auth:token});
   return Response.json([{urls:"stun:global.relay.metered.ca:80"},{urls:"turns:global.relay.metered.ca:443?transport=tcp",username:"fixture-username",credential:"fixture-password"},
     {urls:"turn:attacker.test:443",username:"fixture-username",credential:"fixture-password"}]);
  }
  if(url.origin==="https://rtc.live.cloudflare.com"){
   providerCalls.push({url:path,auth:token,payload:JSON.parse(options.body)});
   return Response.json({iceServers:[{urls:["stun:stun.cloudflare.com:3478"]},
    {urls:["turns:turn.cloudflare.com:443?transport=tcp","turn:turn.cloudflare.com:3478?transport=udp","turn:untrusted.test:3478"],username:"fixture-username",credential:"fixture-password"}]}, {status:201});
  }
  const role=token==="Bearer papa"?"papa":"nurse",id=role==="papa"?papa:nurse;
  if(path==="/auth/v1/user")return Response.json({id,app_metadata:
   role==="papa"?{icare_schedule_admin:true}:{icare_live_staff:true,icare_staff_owner:papa}});
  if(path==="/rest/v1/care_members")return Response.json([{user_id:id,display_name:"Fixture "+role,role}]);
  if(path==="/rest/v1/rpc/care_has_active_pin_account")return Response.json(token==="Bearer nurse");
  if(path==="/rest/v1/rpc/care_video_pilot_rpc"){
   const b=JSON.parse(options.body);
   calls.push([token,b]);
   if(b.p_action==="relay")return Response.json(relayPermitted?{authorized:true}:{error:"unavailable"});
   return Response.json({call:null,nurses:[{id:nurse,name:"Fixture Nurse"}]});
  }
  throw Error("Unexpected test request");
 };
 return {handler:createLiveHandler({env:{...env,...overrides},transport}),calls,providerCalls};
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

test("remote credentials are confined to a current authorized call and omit identity at provider",async()=>{
 const config={ICARE_VIDEO_MODE:"remote",ICARE_TURN_KEY_ID:"a".repeat(32),ICARE_TURN_KEY_TOKEN:"fixture-turn-secret-0000"};
 const bad=create({ICARE_VIDEO_MODE:"remote"});
 assert.equal((await (await bad.handler(request("session"))).json()).videoEnabled,undefined);
 assert.equal((await bad.handler(request("video-relay",{id:operation}))).status,403);
 const blocked=create(config);
 assert.equal((await blocked.handler(request("video-relay",{id:operation},"nurse"))).status,403);
 assert.deepEqual(blocked.providerCalls,[]);
 const ok=create(config,true);
 assert.equal((await (await ok.handler(request("session",null,"nurse"))).json()).videoRemote,true);
 assert.equal((await ok.handler(request("video-relay",{id:operation},""))).status,401);
 assert.equal((await ok.handler(request("video-relay",{id:"wrong"}))).status,400);
 assert.deepEqual(ok.providerCalls,[]);
 const result=await ok.handler(request("video-relay",{id:operation},"nurse"));
 assert.equal(result.status,200);
 assert.equal(result.headers.get("cache-control"),"no-store, private");
 assert.deepEqual(await result.json(),{iceServers:[{urls:["turns:turn.cloudflare.com:443?transport=tcp","turn:turn.cloudflare.com:3478?transport=udp"],username:"fixture-username",credential:"fixture-password"}]});
 assert.deepEqual(ok.providerCalls,[{url:"/v1/turn/keys/"+config.ICARE_TURN_KEY_ID+"/credentials/generate-ice-servers",auth:"Bearer "+config.ICARE_TURN_KEY_TOKEN,payload:{ttl:1200}}]);
});

test("Metered pilot requires a short window and scoped credential-only lookup",async()=>{
 const base={ICARE_VIDEO_MODE:"remote-metered",ICARE_METERED_APP_SLUG:"fixture-metered",ICARE_METERED_TURN_CREDENTIAL_KEY:"fixture-credential-key-01"};
 const expires=mins=>new Date(Date.now()+mins*60000).toISOString();
 for(const duration of [-1,5,140]){
   const h=create({...base,ICARE_METERED_TEST_EXPIRES_AT:expires(duration)},true);
   assert.equal((await (await h.handler(request("session"))).json()).videoEnabled,undefined);
   assert.equal((await h.handler(request("video-relay",{id:operation}))).status,403);
   assert.equal(h.providerCalls.length,0);
 }
 const h=create({...base,ICARE_METERED_TEST_EXPIRES_AT:expires(45)},true);
 const out=await h.handler(request("video-relay",{id:operation},"nurse"));
 assert.equal(out.status,200);
 assert.deepEqual(await out.json(),{iceServers:[{urls:["turns:global.relay.metered.ca:443?transport=tcp"],username:"fixture-username",credential:"fixture-password"}]});
 assert.deepEqual(h.providerCalls,[{url:"/api/v1/turn/credentials",apiKey:base.ICARE_METERED_TURN_CREDENTIAL_KEY,region:"global",method:"GET",auth:undefined}]);
});
