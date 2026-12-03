import {createHash,createHmac,timingSafeEqual,randomUUID} from "node:crypto";
const aud="icare-isolated-phone-test-v1";
const IDs={papa:"11111111-1111-4111-8111-111111111111",nurse:"22222222-2222-4222-8222-222222222222"};
const out=(n,v)=>Response.json(v,{status:n,headers:{"Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff"}});
const forbidden=()=>out(403,{code:"forbidden"});
const down=()=>out(503,{code:"test_unavailable"});
const hash=s=>createHash("sha256").update(String(s)).digest();
const equal=(a,b)=>timingSafeEqual(hash(a),hash(b));
const who=role=>({role,id:IDs[role],name:role==="papa"?"Test Papa":"Test Nurse"});
export const storeKey="call";
export function createHandler({env,store,transport=fetch,clock=Date.now}){
 const cfg=()=>{
  const vars=env.ICARE_PHONE_TEST_CONFIG?JSON.parse(env.ICARE_PHONE_TEST_CONFIG):env;
  const {TEST_ORIGIN:origin,TEST_MASTER_KEY:key,TEST_PAPA_CODE:originalPapa,TEST_NURSE_CODE:originalNurse,TEST_END:originalExpiry,
   TEST_METERED_APP:app,TEST_METERED_KEY:relay,TEST_METERED_USER:turnUser,TEST_METERED_PASSWORD:turnPassword}=vars;
  // Rotate only the fictional session window, without exporting the existing relay secret.
  const window=env.ICARE_PHONE_TEST_WINDOW?JSON.parse(env.ICARE_PHONE_TEST_WINDOW):null;
  if(window&&(origin!=="https://icare-phone-test--icare-isolated-lab.netlify.app"||window.origin!==origin))return null;
  const [papa,nurse,expires]=window?[window.papa,window.nurse,window.expires]:[originalPapa,originalNurse,originalExpiry];
  const end=Date.parse(expires||""), now=clock();
  const direct=[turnUser,turnPassword].every(x=>typeof x==="string"&&/^[a-z0-9._~-]{8,128}$/i.test(x));
  const byKey=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(app||"")&&/^[a-z0-9_.~-]{16,256}$/i.test(relay||"");
  if(!/^https:\/\/[a-z0-9-]+\.netlify\.app$/i.test(origin||"")||!/^[a-z0-9_-]{40,128}$/i.test(key||"")||
   !/^\d{12}$/.test(papa||"")||!/^\d{12}$/.test(nurse||"")||papa===nurse||
   !(end>now&&end<=now+120*60000)||(!direct&&!byKey))return null;
  return {origin,key,papa,nurse,end,app,relay,direct,turnUser,turnPassword};
 };
 const sign=(p,key)=>createHmac("sha256",key).update(p).digest("base64url");
 async function body(req){
  if(!/^application\/json(?:;|$)/i.test(req.headers.get("content-type")||""))return null;
  const data=await req.text();if(Buffer.byteLength(data)>34000)return null;
  try{return JSON.parse(data);}catch{return null;}
 }
 const issue=(r,c)=>{
  const payload=Buffer.from(JSON.stringify({aud,role:r,sid:randomUUID(),exp:c.end})).toString("base64url");
  return payload+"."+sign(payload,c.key);
 };
 const auth=(req,c)=>{
  const raw=req.headers.get("authorization")||"";
  const m=/^Bearer ([a-z\d_-]{1,400})\.([a-z\d_-]{43})$/i.exec(raw);
  if(!m||!equal(m[2],sign(m[1],c.key)))return null;
  try{
   const a=JSON.parse(Buffer.from(m[1],"base64url").toString("utf8"));
   return a.aud===aud&&Object.hasOwn(IDs,a.role)&&a.exp===c.end&&a.exp>clock()?a:null;
  }catch{return null;}
 };
 const share=(row,a)=>{
  const outgoing=row.caller===a.role;
  return {id:row.id,status:row.status,outgoing,name:a.role==="papa"?"Test Nurse":"Test Papa",expiresAt:new Date(row.exp).toISOString(),
   remainingMs:Number.isFinite(row.connectedAt)?Math.max(0,row.exp-clock()):null,
   offer:!outgoing&&row.status==="accepted"?row.offer:null,answer:outgoing&&row.status==="accepted"?row.answer:null};
 };
 const active=(r,t)=>r&&r.exp>t&&["ringing","accepted"].includes(r.status);
 const visible=(r,a)=>r.caller===a.role?r.callerSid===a.sid:(!r.calleeSid||r.calleeSid===a.sid);
 const write=(prior,row)=>store.setJSON(storeKey,row,prior?{onlyIfMatch:prior.etag}:{onlyIfNew:true});
 return async req=>{
  try{
   const c=cfg();if(!c){
    if(env.ICARE_PHONE_TEST_CONFIG){
     const row=await store.getWithMetadata(storeKey,{type:"json"});
     if(row?.data?.exp<=clock()&&(row.data.offer||row.data.answer))
      await write(row,{...row.data,offer:null,answer:null});
    }
    return down();
   }
   const u=new URL(req.url), o=req.headers.get("origin");
   if(u.origin!==c.origin||(o&&o!==c.origin))return forbidden();
   const action=u.searchParams.get("action");
   if(action==="login"){
    if(req.method!=="POST")return out(405,{code:"method"});
    const b=await body(req),r=b?.role==="nurse"?"nurse":"papa";
    if(b?.name?.trim().toLowerCase()!==who(r).name.toLowerCase()||typeof b?.password!=="string"||!equal(b.password,c[r]))return out(401,{code:"invalid_test_login"});
    return out(200,{accessToken:issue(r,c),arrivalUpdated:true});
   }
   const a=auth(req,c);if(!a)return out(401,{code:"not_signed_in"});
   if(req.method==="GET"){
    if(action==="session")return out(200,{member:who(a.role),videoEnabled:true,videoRemote:true});
    if(action==="schedule")return out(200,{date:new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(clock()),serverNowMs:clock(),slots:[]});
    if(action==="history")return out(200,{entries:[]});
    if(action==="members")return out(200,{members:[]});
    if(action==="video-state"){
     const current=(await store.getWithMetadata(storeKey,{type:"json"}))?.data;
     return out(200,{call:current?.window===c.end&&active(current,clock())&&visible(current,a)?share(current,a):null,nurses:a.role==="papa"?[who("nurse")]:[]});
    }
    return out(404,{code:"not_found"});
   }
   if(req.method!=="POST"||!["video-command","video-relay"].includes(action))return out(404,{code:"not_found"});
   const b=await body(req),op=action==="video-relay"?"relay":b?.action;
   if(!b||!["start","accept","decline","end","offer","answer","clear","relay","connected"].includes(op))return out(400,{code:"invalid"});
   for(let i=0;i<4;i++){
    const prior=await store.getWithMetadata(storeKey,{type:"json"}), r=prior?.data?.window===c.end?prior.data:null, now=clock();
    let next;
    if(op==="start"){
     if(active(r,now)||r?.starts>=6||(r&&now-r.started<4000)||c.end-now<2*60000||
      (a.role==="papa"?b.recipient!==IDs.nurse:b.recipient!=null))return out(409,{code:"call_unavailable"});
     next={id:randomUUID(),window:c.end,caller:a.role,callerSid:a.sid,calleeSid:null,started:now,starts:(r?.starts||0)+1,exp:Math.min(c.end,now+45000),status:"ringing",offer:null,answer:null,clear:false,grants:{}};
    }else{
     if(!active(r,now)||b.id!==r.id||!visible(r,a))return forbidden();
     const caller=r.caller===a.role;
     next={...r};
     if(op==="accept"&&!caller&&r.status==="ringing"){
      next.status="accepted";next.calleeSid=a.sid;next.exp=Math.min(c.end,now+90*1000);
     }else if((op==="decline"&&!caller&&r.status==="ringing")||(op==="end"&&(caller||r.status==="accepted"))){
      next.status="ended";next.offer=next.answer=null;next.exp=now;
     }else if(r.status==="accepted"){
      const s=b.sdp,valid=typeof s==="string"&&s.startsWith("v=0\r\n")&&Buffer.byteLength(s)<=28000;
      if(op==="offer"&&caller&&!r.clear&&!r.offer&&valid)next.offer=s;
      else if(op==="answer"&&!caller&&!r.clear&&r.offer&&!r.answer&&valid)next.answer=s;
      else if(op==="clear"&&caller&&r.answer){next.offer=next.answer=null;next.clear=true;}
      else if(op==="connected"&&(r.answer||r.clear)){
       if(!Number.isFinite(r.connectedAt)){next.connectedAt=now;next.exp=Math.min(c.end,now+120000);}
      }
      else if(op==="relay"){
       const old=r.grants[a.role];
       if(old&&(old.count>=3||now-old.at<8000))return out(429,{code:"relay_limit"});
       next.grants={...r.grants,[a.role]:{count:(old?.count||0)+1,at:now}};
      }else return out(409,{code:"call_unavailable"});
     }else return forbidden();
    }
    if(!(await write(prior,next)).modified)continue;
    if(op!=="relay")return out(200,{call:share(next,a),nurses:[]});
    if(c.direct)return out(200,{iceServers:[{
     urls:["turn:global.relay.metered.ca:80","turns:global.relay.metered.ca:443?transport=tcp"],
     username:c.turnUser,credential:c.turnPassword
    }]});
    const response=await transport("https://"+c.app+".metered.live/api/v1/turn/credentials?"+new URLSearchParams({apiKey:c.relay,region:"global"}),{method:"GET",redirect:"error",signal:AbortSignal.timeout(5000)});
    if(!response.ok)return down();
    const values=await response.json();if(!Array.isArray(values)||values.length>10)return down();
    const iceServers=values.flatMap(x=>{
     const urls=(Array.isArray(x?.urls)?x.urls:[x?.urls]).filter(y=>typeof y==="string"&&/^(?:turns:[a-z0-9-]+\.relay\.metered\.ca:443(?:\?transport=tcp)?|turn:[a-z0-9-]+\.relay\.metered\.ca:(?:443|80)(?:\?transport=(?:tcp|udp))?)$/i.test(y));
     return urls.length&&[x.username,x.credential].every(s=>typeof s==="string"&&s.length>7&&s.length<512&&!/\s/.test(s))?[{urls,username:x.username,credential:x.credential}]:[];
    });
    if(!iceServers.length)return down();
    return out(200,{iceServers});
   }
   return out(409,{code:"retry"});
  }catch{return down();}
 };
}
