// The Edge Function uses Supabase's runtime service credential. That credential
// never leaves this server. All responses are private and uncached.
const origin=Deno.env.get("SUPABASE_URL")!;
const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anon=Deno.env.get("SUPABASE_ANON_KEY")!;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const keyRx=/^[a-z0-9][a-z0-9 -]{0,39}$/;
const reply=(status:number,data:unknown)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store, private","x-content-type-options":"nosniff"}});
const bad=()=>reply(400,{code:"invalid_request"});
const denied=()=>reply(401,{code:"not_signed_in"});
const blocked=()=>reply(403,{code:"forbidden"});
const unavailable=()=>reply(503,{code:"unavailable"});
async function call(path:string, {credential=service, token=credential, method="GET",body,prefer}:{credential?:string,token?:string,method?:string,body?:unknown,prefer?:string}={}){
 const headers:Record<string,string>={apikey:credential,authorization:"Bearer "+token,accept:"application/json"};
 if(body!==undefined)headers["content-type"]="application/json";
 if(prefer)headers.prefer=prefer;
 const r=await fetch(origin+path,{method,headers,body:body!==undefined?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(5500)});
 return {ok:r.ok,status:r.status,data:await r.json().catch(()=>null)};
}
const encode=new TextEncoder();
const hmac=async(s:string)=>{
 const key=await crypto.subtle.importKey("raw",encode.encode(service),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,encode.encode(s))),c=>c.toString(16).padStart(2,"0")).join("");
};
const alias=async(k:string)=>"n-"+(await hmac("icare-nurse-email-v1:"+k)).slice(0,40)+"@staff.icare-private-care.netlify.app";
const password=(k:string,pin:string)=>hmac("icare-nurse-pin-v1:"+k+":"+pin);
const eq=(p:Record<string,string>)=>new URLSearchParams(p).toString();
Deno.serve(async request=>{
 if(!service||!origin||!anon)return unavailable();
 if(request.method!=="POST"||!(request.headers.get("content-type")||"").startsWith("application/json"))return bad();
 if(Number(request.headers.get("content-length")||0)>1024)return bad();
 try{
  const raw=await request.text();if(raw.length>1024)return bad();
  const input=JSON.parse(raw);
  if(typeof input?.pin!=="string"||!/^\d{6}$/.test(input.pin))return bad();
  if(input.action==="sign-in"){
   const k=typeof input.name==="string"?input.name.trim().toLowerCase():"";
   if(!keyRx.test(k))return denied();
   const attempt=await call("/rest/v1/rpc/care_consume_staff_pin_attempt",{method:"POST",body:{p_key:k}});
   if(!attempt.ok)return unavailable();
   if(attempt.data!==true)return denied();
   const auth=await call("/auth/v1/token?grant_type=password",{credential:anon,method:"POST",body:{email:await alias(k),password:await password(k,input.pin)}});
   if(!auth.ok||typeof auth.data?.access_token!=="string"||!uuid.test(auth.data?.user?.id||""))return denied();
   const notice=await call("/rest/v1/rpc/care_note_staff_signin",{method:"POST",body:{p_key:k,p_user:auth.data.user.id}}).catch(()=>null);
   return reply(200,{accessToken:auth.data.access_token,arrivalUpdated:notice?.data===true});
  }
  if(!["set-pin","save-pin"].includes(input.action)||typeof input.id!=="string"||!uuid.test(input.id))return bad();
  const token=/^Bearer (.+)$/.exec(request.headers.get("authorization")||"")?.[1];if(!token)return denied();
  const owner=await call("/auth/v1/user",{credential:anon,token});
  if(!owner.ok||!uuid.test(owner.data?.id||"")||owner.data?.app_metadata?.icare_schedule_admin!==true)return blocked();
  const ownerId=owner.data.id;
  const authz=await call("/rest/v1/care_members?"+eq({select:"team_id",user_id:"eq."+ownerId,role:"eq.papa",active:"eq.true",limit:"2"}),{credential:anon,token});
  const team=authz.data?.[0]?.team_id;
  if(!authz.ok||authz.data?.length!==1||!uuid.test(team||""))return blocked();
  const person=await call("/rest/v1/care_directory?"+eq({select:"id,name",id:"eq."+input.id,team_id:"eq."+team,role:"eq.nurse",archived:"eq.false",limit:"2"}),{credential:anon,token});
  const entry=person.data?.[0];
  if(!person.ok||person.data?.length!==1||!entry)return blocked();
  const nurseKey=String(entry.name).trim().toLowerCase();
  if(!keyRx.test(nurseKey)||/^(\d)\1{5}$/.test(input.pin)||["123456","654321","121212","112233"].includes(input.pin))return bad();
  const known=await call("/rest/v1/care_staff_pin_accounts?"+eq({select:"user_id,nurse_key",directory_id:"eq."+entry.id,limit:"2"}));
  if(!known.ok||!Array.isArray(known.data)||known.data.length>1)return unavailable();
  if(known.data.length){
   if(input.action==="set-pin")return reply(409,{code:"already_configured"});
   const account=known.data[0];
   if(!uuid.test(account?.user_id||"")||account.user_id===ownerId)return blocked();
   if(account.nurse_key!==nurseKey)return reply(409,{code:"nurse_name_changed"});
   const uid=account.user_id, path="/auth/v1/admin/users/"+uid;
   const member=await call("/rest/v1/care_members?"+eq({select:"user_id",user_id:"eq."+uid,team_id:"eq."+team,role:"eq.nurse",active:"eq.true",limit:"2"}),{credential:anon,token});
   if(!member.ok||!Array.isArray(member.data))return unavailable();
   if(member.data.length!==1||member.data[0]?.user_id!==uid)return blocked();
   const target=await call(path);
   if(!target.ok)return unavailable();
   if(target.data?.id!==uid||target.data?.email!==await alias(nurseKey)||
      target.data?.app_metadata?.icare_live_staff!==true||target.data?.app_metadata?.icare_staff_owner!==ownerId)return blocked();
   // Change only the password on the existing identity; clinical records and links stay attached.
   const changed=await call(path,{method:"PUT",body:{password:await password(nurseKey,input.pin)}});
   if(changed.ok&&changed.data?.id===uid)return reply(200,{reset:true});
   if(changed.data?.error_code==="same_password"||changed.data?.code==="same_password")return bad();
   return unavailable();
  }
  const user=await call("/auth/v1/admin/users",{method:"POST",body:{email:await alias(nurseKey),password:await password(nurseKey,input.pin),email_confirm:true,app_metadata:{icare_live_staff:true,icare_staff_owner:ownerId}}});
  const uid=user.data?.id;
  if(!user.ok||!uuid.test(uid||""))return unavailable();
  const enrolled=await call("/rest/v1/rpc/care_register_pin_member",{method:"POST",body:{p_user:uid,p_owner:ownerId,p_directory:entry.id,p_key:nurseKey}});
  if(enrolled.ok&&enrolled.data===true)return reply(201,{created:true});
  // Delete only this attempt’s brand-new account, never one previously linked.
  if(enrolled.ok&&enrolled.data===false)await call("/auth/v1/admin/users/"+uid,{method:"DELETE"});
  return unavailable();
 }catch{return unavailable();}
});
