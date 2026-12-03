const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ROLE = new Set(["papa", "nurse"]);
const METHODS = new Map([
  ["video-state","GET"], ["video-command","POST"], ["video-relay","POST"], ["papa-reminders","GET"], ["papa-reminder-alerts","GET"], ["display-reminder-alerts","POST"], ["papa-reminder-save","POST"], ["papa-reminder-remove","POST"], ["blood-test-history","GET"], ["nurse-cartoon","GET"], ["appointments","GET"], ["save-appointment","POST"], ["complete-appointment","POST"], ["message-box","GET"], ["message-photo","POST"], ["send-message","POST"], ["respond-message","POST"], ["dismiss-message","POST"], ["delete-message-everyone","POST"], ["therapist-link","POST"], ["therapist-message","POST"],
  ["display-manage","POST"], ["display-pair","POST"], ["display-data","POST"], ["login", "POST"], ["session", "GET"], ["set-staff-pin","POST"], ["staff-signins","GET"], ["make-staff-picker","POST"], ["staff-picker","POST"], ["schedule", "GET"],
  ["history", "GET"], ["calendar","GET"], ["calendar-photo","GET"], ["save-calendar-photo","POST"], ["directory","GET"], ["save-directory","POST"], ["therapist-photo","GET"], ["save-therapist-photo","POST"], ["amend-record","POST"], ["undo-dose-confirmation","POST"], ["record", "POST"], ["members", "GET"], ["manage", "POST"], ["add-extra-medication","POST"], ["remove-extra-medication","POST"], ["notes","GET"], ["note-photos","GET"], ["add-note","POST"]
]);
const BANGKOK_DAY = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"});
const bangkokDay = (instant) => {
  const values = Object.fromEntries(BANGKOK_DAY.formatToParts(instant).map(({type,value}) => [type,value]));
  return values.year + "-" + values.month + "-" + values.day;
};
// Both clients use Bangkok reminder dates. The server supplies the clock.
export function activePapaAlerts(rows, at) {
  const alerts=[];
  for(const r of rows) {
    if(r?.done!==false||!UUID.test(r.id||"")||!realDate(r.due_date)||typeof r.due_time!=="string"||!TIME.test(r.due_time.slice(0,5))||typeof r.title!=="string")continue;
    const time=r.due_time.slice(0,5), due=Date.parse(r.due_date+"T"+time+":00+07:00");
    for(const hours of [12,4]){
      const when=due-hours*3600000;
      if(when<=at&&when>at-600000)alerts.push({key:r.id+":"+r.due_date+":"+time+":"+hours,title:r.title,hours,when});
    }
  }
  return alerts.sort((a,b)=>a.when-b.when||a.key.localeCompare(b.key)).slice(0,50);
}
const MIME = "application/json; charset=utf-8";
const MAX_BODY = 8192;
const MAX_MESSAGE_PHOTO = 128000;
function validMessageJpeg(value) {
  if (typeof value !== "string" || value.length < 20 || value.length > MAX_MESSAGE_PHOTO ||
      value.length % 4 !== 0 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(value)) return false;
  const bytes = Buffer.from(value,"base64");
  return bytes.toString("base64") === value && bytes[0] === 255 && bytes[1] === 216 &&
    bytes[bytes.length-2] === 255 && bytes[bytes.length-1] === 217;
}

const respond = (status, body, headers = {}) => new Response(JSON.stringify(body), {
  status,
  headers: {
    "content-type": MIME,
    "cache-control": "no-store, private",
    "x-content-type-options": "nosniff",
    ...headers
  }
});
const fail = (status, error, code, headers) => respond(status, {error, code}, headers);
const unavailable = () => fail(503, "The care service is temporarily unavailable.", "unavailable");
const unauthenticated = () => fail(401, "Please sign in again.", "not_signed_in");
const forbidden = () => fail(403, "This account is not allowed to do that.", "forbidden");

function realDate(value) {
  if (typeof value !== "string" || !DATE.test(value) || value < "2000-01-01") return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function credentials(env) {
  try {
    const rawUrl = env.SUPABASE_URL;
    const key = env.SUPABASE_ANON_KEY;
    if (typeof key !== "string" || !key || key.length > 4096 || /\s/.test(key)) return null;
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    // Refuse obvious service/secret keys rather than risk bypassing RLS after a misconfiguration.
    if (/^sb_secret_/i.test(key)) return null;
    if (key.split(".").length === 3) {
      try {
        const payload = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8"));
        if (payload.role !== "anon") return null;
      } catch { return null; }
    }
    return {origin:url.origin, key};
  } catch { return null; }
}

function member(row) {
  if (!row || !UUID.test(row.user_id || "") || !ROLE.has(row.role) || typeof row.display_name !== "string") return null;
  return {id:row.user_id, name:row.display_name, role:row.role};
}

const AMENDMENT_COLUMNS=",revision,voided,amended_at,amended_by_name,reason";
function amendmentFields(row){
 return Number.isInteger(row.revision)?{revision:row.revision,voided:row.voided===true,
  amendedAt:row.amended_at,amendedBy:row.amended_by_name,amendmentReason:row.reason}:{};
}
function entry(row) {
  return {
    id:row.id,
    slotId:row.slot_id,
    scheduledDate:row.scheduled_date,
    actualDate:row.actual_date,
    actualTime:String(row.actual_time).slice(0,5),
    givenById:row.given_by_id,
    givenBy:row.given_by_name,
    loggedById:row.logged_by_id,
    loggedBy:row.logged_by_name,
    items:row.items,
    note:row.note,
    recordedAt:row.recorded_at,
    slotLabel:row.slot_label,
    scheduledTime:String(row.scheduled_time).slice(0,5),
    ...amendmentFields(row),
    enteredInError:row.entered_in_error===true
  };
}

async function readBody(request, maxBody=MAX_BODY) {
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) return null;
  const len = Number(request.headers.get("content-length") || 0);
  if (len > maxBody) return null;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > maxBody) return null;
    const body = JSON.parse(raw);
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch { return null; }
}

export function liveVideoRelay(raw, now=Date.now()) {
  if(typeof raw!=="string"||raw.length>2048)return null;
  try{
    const {username,password,expiresAt}=JSON.parse(raw);
    const ttl=Date.parse(expiresAt)-now;
    if(!(ttl>=15*60000&&ttl<=366*86400000)||!/[a-z]/i.test(username)||!/[a-z]/i.test(password)||
       ![username,password].every(x=>typeof x==="string"&&/^[a-z0-9._~-]{8,128}$/i.test(x)))return null;
    return [{urls:["turn:global.relay.metered.ca:80","turns:global.relay.metered.ca:443?transport=tcp"],username,credential:password}];
  }catch{return null;}
}
export function createHandler({env = process.env, transport = fetch, demoNames = false, liveOwner = null, amendmentsEnabled = false, clock = Date.now, staffEnabled=false, videoRelayConfig=null} = {}) {
  return async function careApi(request) {
    const url = new URL(request.url);
    const action = url.searchParams.get("action") || "";
    const method = METHODS.get(action);
    if (!method) return fail(404, "This care action does not exist.", "not_found");
    if (request.method !== method) return fail(405, "This request method is not supported.", "method", {allow:method});
    const requestOrigin = request.headers.get("origin");
    if (requestOrigin && requestOrigin !== url.origin) return forbidden();
    const cfg = credentials(env);
    if (!cfg) return fail(503, "The new private workspace is not configured.", "not_configured");

    const upstream = async (path, {token, body, prefer, verb} = {}) => {
      const headers = {"apikey":cfg.key, "accept":"application/json"};
      if (token) headers.authorization = "Bearer " + token;
      if (prefer) headers.prefer=prefer;
      if (body !== undefined) headers["content-type"] = "application/json";
      const result = await transport(cfg.origin + path, {
        method:verb || (body === undefined ? "GET" : "POST"),
        headers, body:body === undefined ? undefined : JSON.stringify(body),
        redirect:"error", signal:AbortSignal.timeout(8500)
      });
      return {status:result.status, ok:result.ok, data:await result.json().catch(() => null)};
    };
    const getActor = async token => {
      const validated = await upstream("/auth/v1/user", {token});
      if ([401,403].includes(validated.status)) return {error:unauthenticated()};
      if (!validated.ok || !UUID.test(validated.data?.id || "")) return {error:unavailable()};
      const memberships = await upstream("/rest/v1/care_members?select=user_id,display_name,role&active=eq.true&user_id=eq." + validated.data.id, {token});
      if (!memberships.ok || !Array.isArray(memberships.data)) return {error:unavailable()};
      const actor = member(memberships.data[0]);
      if (!actor || actor.id.toLowerCase() !== validated.data.id.toLowerCase()) return {error:forbidden()};
      if(liveOwner&&actor.id!==liveOwner.id){
        if(!staffEnabled||actor.role!=="nurse"||validated.data.app_metadata?.icare_live_staff!==true||
           validated.data.app_metadata?.icare_staff_owner!==liveOwner.id)return {error:forbidden()};
        const link=await upstream("/rest/v1/rpc/care_has_active_pin_account",{token,body:{}});
        if(!link.ok)return {error:unavailable()};
        if(link.data!==true)return {error:forbidden()};
      }
      return {actor, scheduleAdmin: Boolean(liveOwner && actor.role==="papa" && validated.data.app_metadata?.icare_schedule_admin===true)};
    };
    const bodyInvalid = error => fail(400, error, "invalid_request");

    try {
      if(action==="display-reminder-alerts"){
        if(!liveOwner)return forbidden();
        const b=await readBody(request,256);
        if(typeof b?.key!=="string"||!/^[0-9a-f]{64}$/.test(b.key))return bodyInvalid("Check pairing.");
        const result=await upstream("/rest/v1/rpc/care_display_reminder_alerts",{body:{p_key:b.key}});
        if(!result.ok)return unavailable();
        if(result.data===null)return fail(404,"The pairing is not active.","display_not_paired");
        if(!Array.isArray(result.data)||result.data.length>50||result.data.some(a=>!a||typeof a.key!=="string"||!/^[a-f0-9]{64}$/.test(a.key)))return unavailable();
        return respond(200,{alerts:result.data.map(a=>({key:a.key}))});
      }
      if(action==="display-pair"||action==="display-data"){
        if(!liveOwner)return forbidden();
        const b=await readBody(request,256), pairing=action==="display-pair", secret=pairing?b?.code:b?.key;
        if(typeof secret!=="string"||!(pairing?/^[0-9a-f]{16}$/:/^[0-9a-f]{64}$/).test(secret))return bodyInvalid("Check pairing.");
        const result=await upstream("/rest/v1/rpc/"+(pairing?"care_display_pair":"care_display_data"),{body:pairing?{p_code:secret}:{p_key:secret}});
        if(!result.ok)return unavailable();
        return result.data?respond(200,result.data):fail(404,"The pairing is not active.","display_not_paired");
      }
      if(action==="therapist-message"){
        if(!staffEnabled||!liveOwner)return unavailable();
        const b=await readBody(request);
        const sending=b?.id!==undefined||b?.text!==undefined;
        if(typeof b?.code!=="string"||!UUID.test(b.code)||(sending&&
         (typeof b.id!=="string"||!UUID.test(b.id)||typeof b.text!=="string"||!b.text.trim()||b.text.trim().length>500)))
          return bodyInvalid("Check your link and message.");
        const result=await upstream("/rest/v1/rpc/care_therapist_message",{body:{p_key:b.code,p_id:sending?b.id:null,p_body:sending?b.text.trim():null}});
        if(!result.ok)return unavailable();
        if(!result.data)return fail(404,"Ask Papa for a current therapist link.","therapist_link_invalid");
        if(!sending&&["pt","ot"].includes(result.data.role)&&typeof result.data.name==="string")
          return respond(200,{role:result.data.role,name:result.data.name});
        if(sending&&result.data.sent===true)return respond(200,{sent:true});
        if(result.data.limited)return fail(429,"Wait a minute before sending another message.","message_limit");
        return fail(409,"That message could not be verified.","message_conflict");
      }
      if(action==="staff-picker"){
        if(!staffEnabled||!liveOwner)return unavailable();
        const body=await readBody(request);
        if(!UUID.test(body?.code||""))return bodyInvalid("Use the link shared by Papa.");
        const result=await upstream("/rest/v1/rpc/care_staff_picker_names",{body:{p_token:body.code}});
        if(!result.ok)return unavailable();
        if(!Array.isArray(result.data?.names))return fail(404,"This staff link is not active.","staff_link_inactive");
        return respond(200,{names:result.data.names});
      }
      if (action === "login") {
        const body = await readBody(request);
        if(body?.role==="nurse"){
          if(!staffEnabled||!liveOwner)return unavailable();
          const name=typeof body.name==="string"?body.name.trim().toLowerCase():"";
          if(!/^[a-z0-9][a-z0-9 -]{0,39}$/.test(name)||typeof body.password!=="string"||!/^\d{6}$/.test(body.password))
            return unauthenticated();
          const authn=await upstream("/functions/v1/icare-nurse-signin",{body:{action:"sign-in",name,pin:body.password}});
          if(authn.status===401||authn.status===403)return unauthenticated();
          if(!authn.ok||typeof authn.data?.accessToken!=="string")return unavailable();
          const token=authn.data.accessToken, lookup=await getActor(token);
          if(lookup.error||lookup.actor.role!=="nurse")return unauthenticated();
          return respond(200,{accessToken:token,arrivalUpdated:authn.data.arrivalUpdated===true});
        }
        if(body?.role==="pt"||body?.role==="ot")return fail(503,"Therapist sign-in is not enabled.","staff_not_enabled");
        const byName = typeof body?.name === "string";
        const password = body?.password;
        if (byName && (!(demoNames || liveOwner) || body.name.trim().toLowerCase()!=="papa" || typeof password!=="string" || !/^[0-9]{15}$/.test(password))) return unauthenticated();
        const email = byName ? (liveOwner?.email || "icare-papa-pilot@example.com") : typeof body?.email === "string" ? body.email.trim() : "";
        if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 254 || typeof password !== "string" || !password.length || password.length > 1024) {
          return bodyInvalid("Enter a valid email and password.");
        }
        const authn = await upstream("/auth/v1/token?grant_type=password", {body:{email,password}});
        if (authn.status === 429) return fail(429, "Too many sign-in attempts. Try again later.", "rate_limited");
        if ([400,401,403].includes(authn.status)) return fail(401, "Sign-in did not succeed.", "not_signed_in");
        if (!authn.ok || typeof authn.data?.access_token !== "string") return unavailable();
        const accessToken = authn.data.access_token;
        const lookup = await getActor(accessToken);
        if (lookup.error) return lookup.error;
        if (byName && lookup.actor.role!=="papa") return unauthenticated();
        return respond(200, {accessToken});
      }

      const supplied = request.headers.get("authorization") || "";
      const token = /^Bearer ([A-Za-z0-9._~-]{1,8192})$/i.exec(supplied)?.[1];
      if (!token) return unauthenticated();
      const lookup = await getActor(token);
      if (lookup.error) return lookup.error;
      const actor = lookup.actor;

      if(["papa-reminders","papa-reminder-save","papa-reminder-remove","papa-reminder-alerts"].includes(action)){
        if(!liveOwner||!lookup.scheduleAdmin||actor.role!=="papa"||actor.id!==liveOwner.id)return forbidden();
        const select="id,title,due_date,due_time,done,revision";
        const base="/rest/v1/care_papa_reminders?select="+select+"&owner_id=eq."+actor.id;
        if(action==="papa-reminder-alerts"){
          const at=clock(), first=bangkokDay(new Date(at)), last=bangkokDay(new Date(at+86400000));
          const r=await upstream(base+"&done=eq.false&due_time=not.is.null&due_date=gte."+first+"&due_date=lte."+last,{token});
          return r.ok&&Array.isArray(r.data)?respond(200,{alerts:activePapaAlerts(r.data,at)}):unavailable();
        }
        if(action==="papa-reminders"){
          const r=await upstream(base+"&order=done.asc,due_date.asc,due_time.asc,id.asc",{token});
          return r.ok&&Array.isArray(r.data)?respond(200,{reminders:r.data}):unavailable();
        }
        const b=await readBody(request,2048);
        if(!b||typeof b.id!=="string"||!UUID.test(b.id)||
           (b.revision!==null&&(typeof b.revision!=="string"||!UUID.test(b.revision))))
          return bodyInvalid("Choose a reminder.");
        const remove=action==="papa-reminder-remove";
        if(remove&&b.revision===null)return bodyInvalid("Choose a saved reminder.");
        let body;
        if(!remove){
          const title=typeof b.title==="string"?b.title.trim():"";
          const date=new Date(typeof b.date==="string"&&DATE.test(b.date)?b.date+"T00:00:00Z":"invalid");
          if(!title||title.length>160||!Number.isFinite(date.valueOf())||date.toISOString().slice(0,10)!==b.date||
             !/^[1-9]\d{3}-/.test(b.date)||!(b.time===null||(typeof b.time==="string"&&TIME.test(b.time)))||typeof b.done!=="boolean")
            return bodyInvalid("Enter a reminder and valid Bangkok date or time.");
          body={title, due_date:b.date,due_time:b.time,done:b.done,revision:crypto.randomUUID()};
        }
        const creating=b.revision===null;
        const match="&id=eq."+b.id+"&revision=eq."+b.revision;
        const r=await upstream(creating?"/rest/v1/care_papa_reminders?select="+select:base+match,{
          token,body:creating?{...body,id:b.id,owner_id:actor.id}:body,
          verb:remove?"DELETE":creating?"POST":"PATCH",prefer:"return=representation"
        });
        if(r.status===409||r.data?.code==="23505"||(r.ok&&Array.isArray(r.data)&&r.data.length===0))
          return fail(409,"This reminder may have changed. Refresh and try again.","reminder_changed");
        return r.ok&&Array.isArray(r.data)&&r.data.length===1?respond(200,{reminder:r.data[0]}):unavailable();
      }

      if(action==="blood-test-history"){
        if(!liveOwner||!lookup.scheduleAdmin||actor.role!=="papa"||actor.id!==liveOwner.id)return forbidden();
        const result=await upstream("/rest/v1/care_blood_test_months?select=report_month&order=report_month.desc",{token});
        if(!result.ok||!Array.isArray(result.data)||result.data.some(row=>typeof row?.report_month!=="string"||!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(row.report_month)))return unavailable();
        return respond(200,{months:result.data.map(row=>row.report_month)});
      }

      if(action==="display-manage"){
        if(!liveOwner||!lookup.scheduleAdmin||actor.role!=="papa")return forbidden();
        const b=await readBody(request,256);
        if(!["pair","revoke","status","alert"].includes(b?.mode))return bodyInvalid("Choose a display action.");
        const result=await upstream("/rest/v1/rpc/care_display_manage",{token,body:{p_action:b.mode}});
        if(result.status===403||result.data?.code==="42501")return forbidden();
        return result.ok&&result.data?respond(200,result.data):unavailable();
      }
      if(["video-state","video-command","video-relay"].includes(action)){
        const iceServers=liveVideoRelay(videoRelayConfig,clock());
        if(!iceServers||!liveOwner||!staffEnabled||
           (actor.role==="papa"?(!lookup.scheduleAdmin||actor.id!==liveOwner.id):actor.role!=="nurse"))return forbidden();
        const b=action==="video-state"?{}:await readBody(request,32000);
        const op=action==="video-state"?"state":action==="video-relay"?"relay":b?.action;
        const callId=b?.id??null,recipient=b?.recipient??null,sdp=b?.sdp??null;
        if(!b||(action==="video-command"&&!["start","accept","decline","end","offer","answer","clear","connected"].includes(op))||
           (op==="state"?(callId!==null||recipient!==null||sdp!==null):
            op==="start"?(callId!==null||sdp!==null||(actor.role==="papa"?!UUID.test(recipient||""):recipient!==null)):
            !UUID.test(callId||"")||recipient!==null||(["offer","answer"].includes(op)?
             typeof sdp!=="string"||!sdp.startsWith("v=0\r\n")||Buffer.byteLength(sdp)>28000:sdp!==null)))return bodyInvalid("Invalid video call action.");
        const r=await upstream("/rest/v1/rpc/care_live_video_rpc",{token,body:{p_action:op,p_id:callId,p_recipient:recipient,p_sdp:sdp}});
        if(r.status===403||r.data?.code==="42501")return forbidden();
        if(!r.ok||!r.data)return unavailable();
        if(r.data.error)return fail(409,"The call is not available.","call_unavailable");
        if(op==="relay")return r.data.authorized===true?respond(200,{iceServers}):forbidden();
        return respond(200,{call:r.data.call??null,nurses:Array.isArray(r.data.nurses)?r.data.nurses:[],available:r.data.available!==false});
      }
      if (action === "session") return respond(200, {member:actor,
        ...(liveOwner&&staffEnabled&&liveVideoRelay(videoRelayConfig,clock())&&(lookup.scheduleAdmin||actor.role==="nurse")?{videoEnabled:true,videoRemote:true}:{}),...(lookup.scheduleAdmin?{scheduleAdmin:true}:{}),
        ...(amendmentsEnabled&&lookup.scheduleAdmin?{amendmentsEnabled:true}:{}),
        ...(staffEnabled&&lookup.scheduleAdmin?{staffPinAdmin:true}:{}),
        ...(liveOwner&&(lookup.scheduleAdmin||(staffEnabled&&actor.role==="nurse"))?{appointmentsEnabled:true}:{}),
        ...(staffEnabled&&liveOwner&&(lookup.scheduleAdmin||actor.role==="nurse")?{messagesEnabled:true}:{})});
      if(["message-box","message-photo","send-message","respond-message","dismiss-message","delete-message-everyone","therapist-link"].includes(action)){
        if(!staffEnabled||!liveOwner||(!lookup.scheduleAdmin&&actor.role!=="nurse"))return forbidden();
        let endpoint,body;
        if(action==="message-box"){endpoint="care_message_box_with_photos";body={};}
        if(action==="message-photo"){
          const b=await readBody(request);
          if(!b||![b.sender,b.id].every(x=>typeof x==="string"&&UUID.test(x)))return bodyInvalid("Select a photo.");
          endpoint="care_message_photo";body={p_sender:b.sender,p_id:b.id};
        }
        if(action==="send-message"){
          const b=await readBody(request,MAX_MESSAGE_PHOTO+MAX_BODY);
          const recipient=b?.recipient??null, jpeg=b?.photo??null;
          if(jpeg!==null&&!validMessageJpeg(jpeg))return bodyInvalid("Choose a readable photo.");
          if(typeof b?.id!=="string"||!UUID.test(b.id)||typeof b.text!=="string"||(!b.text.trim()&&jpeg===null)||b.text.trim().length>500||
           (lookup.scheduleAdmin?(typeof recipient!=="string"||!UUID.test(recipient)):recipient!==null))
            return bodyInvalid("Check the recipient and message.");
          endpoint=jpeg===null?"care_message_send":"care_send_message_photo";
          body={p_id:b.id,p_body:b.text.trim()||"Photo attached.",p_recipient:recipient,...(jpeg===null?{}:{p_jpeg:jpeg})};
        }
        if(action==="respond-message"){
          if(actor.role!=="nurse")return forbidden();
          const b=await readBody(request);
          if(!b||![b.id,b.sender,b.message].every(x=>typeof x==="string"&&UUID.test(x))||
             !["ack","reply"].includes(b.kind)||(b.kind==="reply"&&(typeof b.text!=="string"||!b.text.trim()||b.text.trim().length>500)))
            return bodyInvalid("Check the message and try again.");
          endpoint="care_message_respond";body={p_id:b.id,p_sender:b.sender,p_message:b.message,p_kind:b.kind,p_body:b.kind==="reply"?b.text.trim():null};
        }
        if(action==="dismiss-message"){
          const b=await readBody(request);
          if(!b||![b.sender,b.message].every(x=>typeof x==="string"&&UUID.test(x))||!["papa","nurse","pt","ot"].includes(b.kind))
            return bodyInvalid("Select a message to delete.");
          endpoint="care_message_dismiss";body={p_sender:b.sender,p_message:b.message,p_kind:b.kind};
        }
        if(action==="delete-message-everyone"){
          if(!lookup.scheduleAdmin||actor.role!=="papa")return forbidden();
          const b=await readBody(request);
          if(typeof b?.message!=="string"||!UUID.test(b.message))return bodyInvalid("Select a message to delete.");
          if(b.kind===undefined&&b.sender===undefined){endpoint="care_message_delete_everyone";body={p_message:b.message};}
          else{
            if(typeof b.sender!=="string"||!UUID.test(b.sender)||!["papa","nurse","pt","ot"].includes(b.kind))
              return bodyInvalid("Select a message to delete.");
            endpoint="care_message_delete_team_message";body={p_kind:b.kind,p_sender:b.sender,p_message:b.message};
          }
        }
        if(action==="therapist-link"){
          if(!lookup.scheduleAdmin)return forbidden();
          const b=await readBody(request);
          if(typeof b?.id!=="string"||!UUID.test(b.id)||typeof b.revoke!=="boolean")return bodyInvalid("Choose a therapist profile.");
          endpoint="care_therapist_manage_link";body={p_directory:b.id,p_revoke:b.revoke};
        }
        const result=await upstream("/rest/v1/rpc/"+endpoint,{token,body});
        if(result.status===401)return unauthenticated();
        if(result.status===403||result.data?.code==="42501")return forbidden();
        if(!result.ok)return unavailable();
        if(action==="message-box"&&Array.isArray(result.data?.messages)&&Array.isArray(result.data?.nurses))
          return respond(200,{messages:result.data.messages,nurses:lookup.scheduleAdmin?result.data.nurses:[]});
        if(action==="message-photo")
          return result.data===null?fail(404,"This photo isn’t available.","message_photo_unavailable"):
            validMessageJpeg(result.data)?respond(200,{photo:result.data}):unavailable();
        if(action==="send-message"||action==="respond-message")
          return result.data===true?respond(200,{sent:true}):fail(409,"The message wasn’t accepted. Refresh and check the recipient.","message_conflict");
        if(action==="delete-message-everyone")
          return result.data===true?respond(200,{deleted:true}):fail(404,"This message isn’t available.","message_unavailable");
        if(action==="dismiss-message")
          return result.data===true?respond(200,{dismissed:true}):fail(404,"This message isn’t available.","message_unavailable");
        if(action==="therapist-link")
          return result.data?respond(200,result.data):fail(404,"This therapist profile isn’t available.","therapist_unavailable");
        return unavailable();
      }
      if(action==="make-staff-picker"){
        if(!staffEnabled||!liveOwner||!lookup.scheduleAdmin)return forbidden();
        const body=await readBody(request);
        if(!body||typeof body.rotate!=="boolean")return bodyInvalid("Choose the link action.");
        const result=await upstream("/rest/v1/rpc/care_make_staff_picker",{token,body:{p_rotate:body.rotate}});
        return result.ok&&typeof result.data==="string"&&UUID.test(result.data)?respond(200,{code:result.data}):unavailable();
      }
      if(action==="staff-signins"){
        if(!staffEnabled||!liveOwner||!lookup.scheduleAdmin)return forbidden();
        const today=bangkokDay(new Date(clock()));
        const r=await upstream("/rest/v1/care_staff_signins?select=name,signed_in_at&day=eq."+today+"&order=signed_in_at.desc&limit=25",{token});
        if(!r.ok||!Array.isArray(r.data))return unavailable();
        return respond(200,{date:today,events:r.data.map(z=>({name:z.name,signedInAt:z.signed_in_at}))});
      }
      if(action==="set-staff-pin"){
        if(!staffEnabled||!liveOwner||!lookup.scheduleAdmin)return forbidden();
        const body=await readBody(request);
        if(typeof body?.id!=="string"||!UUID.test(body.id)||typeof body.pin!=="string"||!/^\d{6}$/.test(body.pin)||
           (body.replace!==undefined&&typeof body.replace!=="boolean"))
          return bodyInvalid("Enter a six-digit nurse PIN.");
        const set=await upstream("/functions/v1/icare-nurse-signin",{token,body:{action:body.replace===true?"save-pin":"set-pin",id:body.id,pin:body.pin}});
        if(set.status===400)return bodyInvalid("Choose a six-digit PIN that is not a common pattern.");
        if(set.status===409)return set.data?.code==="nurse_name_changed"
          ?fail(409,"This nurse’s sign-in name changed. The PIN wasn’t replaced.","nurse_name_changed")
          :fail(409,"This nurse already has a PIN.","already_configured");
        if(set.status===403)return forbidden();
        if(set.ok&&set.data?.reset===true&&body.replace===true)return respond(200,{reset:true});
        return set.ok&&set.data?.created===true?respond(201,{created:true}):unavailable();
      }
      if(action==="directory"||action==="save-directory"){
        if(!liveOwner||!lookup.scheduleAdmin)return forbidden();
        const base="/rest/v1/care_directory?select=id,name,role,archived,revision";
        const clean=x=>({id:x.id,name:x.name,role:x.role,archived:x.archived,revision:x.revision});
        if(action==="directory"){
          const result=await upstream(base+"&order=archived.asc,role.asc,name.asc,id.asc&limit=501",{token});
          if(!result.ok||!Array.isArray(result.data)||result.data.length>500)return unavailable();
          return respond(200,{people:result.data.map(clean)});
        }
        const {operation,id,revision,name,role}=await readBody(request)||{};
        const adding=operation==="add", edited=adding||operation==="edit";
        if(!["add","edit","archive","restore"].includes(operation)||
           (!adding&&(typeof id!=="string"||!UUID.test(id)||!Number.isInteger(revision)||revision<0||revision>=2147483647))||
           (edited&&(typeof name!=="string"||!name.trim()||Array.from(name.trim()).length>80||/[\x00-\x1f\x7f]/.test(name)||!["nurse","pt","ot"].includes(role))))
          return bodyInvalid("Check the name and care role.");
        const data=edited?{name:name.trim(),role}:{archived:operation==="archive"};
        const match=adding?"":"&id=eq."+id+"&revision=eq."+revision+"&archived=eq."+(operation==="restore");
        if(!adding)data.revision=revision+1;
        const result=await upstream(base+match,{token,body:data,verb:adding?"POST":"PATCH",prefer:"return=representation"});
        if(result.status===401)return unauthenticated();
        if(result.status===403)return forbidden();
        if(result.data?.code==="23505")return fail(409,"That name already exists in this role.","duplicate_person");
        if(result.ok&&Array.isArray(result.data)&&result.data.length===0)
          return fail(409,"This listing changed. Refresh before trying again.","directory_conflict");
        if(!result.ok||!Array.isArray(result.data)||result.data.length!==1)return unavailable();
        return respond(adding?201:200,{person:clean(result.data[0])});
      }
      if(action==="therapist-photo"||action==="save-therapist-photo"){
        if(!liveOwner||!lookup.scheduleAdmin)return forbidden();
        const save=action==="save-therapist-photo", body=save?await readBody(request,27000):null;
        const id=save?body?.id:url.searchParams.get("id");
        if(typeof id!=="string"||!UUID.test(id))return bodyInvalid("Choose a therapist profile.");
        const q=new URLSearchParams({select:save?"id":"therapist_jpeg",id:"eq."+id,archived:"eq.false",role:"in.(pt,ot)"});
        const path="/rest/v1/care_directory?"+q;
        const jpeg=body?.jpeg;
        if(save&&jpeg!==null&&(typeof jpeg!=="string"||jpeg.length<20||jpeg.length>24000||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(jpeg)||jpeg.length%4!==0))
          return bodyInvalid("Choose a small JPEG portrait.");
        const r=await upstream(path,save?{token,body:{therapist_jpeg:jpeg},verb:"PATCH",prefer:"return=representation"}:{token});
        if(r.status===401)return unauthenticated();
        if(r.status===403)return forbidden();
        if(!r.ok||!Array.isArray(r.data)||r.data.length>1)return unavailable();
        if(!r.data.length)return fail(404,"This therapist profile is unavailable.","therapist_unavailable");
        return save?respond(200,{saved:true}):respond(200,{jpeg:r.data[0].therapist_jpeg??null});
      }
      if(action==="calendar-photo"||action==="save-calendar-photo"){
        if(!liveOwner||!lookup.scheduleAdmin)return forbidden();
        const save=action==="save-calendar-photo", body=save?await readBody(request,27000):null;
        const name=save?body?.name:url.searchParams.get("name");
        const key=typeof name==="string"?name.trim().toLowerCase():"";
        if(!key||Array.from(key).length>120||/[\x00-\x1f\x7f]/.test(key))return bodyInvalid("Check the nurse name.");
        const base="/rest/v1/care_calendar_portraits";
        if(save){
          const jpeg=body?.jpeg;
          if(jpeg!==null&&(typeof jpeg!=="string"||jpeg.length<20||jpeg.length>24000||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(jpeg)||jpeg.length%4!==0))
            return bodyInvalid("Choose a small JPEG portrait.");
          const r=await upstream(base+"?on_conflict=team_id,nurse_key",{token,prefer:"resolution=merge-duplicates,return=minimal",body:{nurse_key:key,jpeg}});
          if(r.status===401)return unauthenticated();
          return r.ok?respond(200,{saved:true}):unavailable();
        }
        const params=new URLSearchParams({select:"jpeg",nurse_key:"eq."+key,limit:"1"});
        const r=await upstream(base+"?"+params,{token});
        if(r.status===401)return unauthenticated();
        return r.ok&&Array.isArray(r.data)?respond(200,{jpeg:r.data[0]?.jpeg??null}):unavailable();
      }
      if(action==="nurse-cartoon"){
        if(!liveOwner||!staffEnabled||actor.role!=="nurse")return forbidden();
        const result=await upstream("/rest/v1/rpc/care_own_nurse_profile_photo",{token,body:{}});
        if(result.status===401)return unauthenticated();
        if(!result.ok||!(result.data===null||(typeof result.data==="string"&&result.data.length<=24000&&validMessageJpeg(result.data))))return unavailable();
        return respond(200,{jpeg:result.data});
      }
      if(["appointments","save-appointment","complete-appointment"].includes(action)){
        if(!liveOwner||(!lookup.scheduleAdmin&&(!staffEnabled||actor.role!=="nurse")))return forbidden();
        if(action==="complete-appointment"){
          const b=await readBody(request);
          if(typeof b?.id!=="string"||!UUID.test(b.id)||!Number.isInteger(b.revision)||b.revision<1||b.revision>=2147483647)
            return bodyInvalid("Select an appointment.");
          const r=await upstream("/rest/v1/rpc/care_complete_appointment",{token,body:{p_id:b.id,p_revision:b.revision}});
          if(r.status===401)return unauthenticated();
          if(r.status===403||r.data?.code==="42501")return forbidden();
          if(!r.ok)return unavailable();
          if(r.data?.status==="done")return respond(200,{done:true});
          if(r.data?.status==="not_due")return fail(409,"Done is available once the scheduled time has passed.","appointment_not_due");
          if(r.data?.status==="conflict")return fail(409,"This appointment changed. Refresh and try again.","appointment_conflict");
          return unavailable();
        }
        const base="/rest/v1/care_calendar_plans";
        const instant=new Date(clock());
        const day=bangkokDay(instant);
        const time=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(instant);
        const allowedKinds=["appointment","pt","ot"];
        const select="id,day,kind,label,starts,ends,created_by,revision,completed_at,completed_by_name";
        if(action==="appointments"){
          const q=new URLSearchParams({select,day:"gte."+day,kind:"in.(appointment,pt,ot)",cancelled_at:"is.null",order:"day.asc,starts.asc.nullslast,id.asc",limit:"61"});
          const r=await upstream(base+"?"+q,{token});
          if(r.status===401)return unauthenticated();
          if(r.status===403)return forbidden();
          if(!r.ok||!Array.isArray(r.data)||r.data.some(z=>!z||!UUID.test(z.id)||!allowedKinds.includes(z.kind)||!realDate(z.day)||z.day<day||typeof z.label!=="string"||!Number.isInteger(z.revision)||z.revision<1))return unavailable();
          const events=r.data.slice(0,60).map(z=>({id:z.id,day:z.day,kind:z.kind,label:z.label,starts:z.starts?.slice(0,5)??null,ends:z.ends?.slice(0,5)??null,
            revision:z.revision,editable:!z.completed_at&&(lookup.scheduleAdmin||z.created_by===actor.id),completedAt:z.completed_at??null,completedBy:z.completed_by_name??null}));
          return respond(200,{events,more:r.data.length>60});
        }
        const b=await readBody(request), operation=b?.operation;
        if(!["add","edit","cancel"].includes(operation))return bodyInvalid("Choose an appointment action.");
        const adding=operation==="add", cancelling=operation==="cancel";
        if(!adding&&(typeof b.id!=="string"||!UUID.test(b.id)||!Number.isInteger(b.revision)||b.revision<1||b.revision>=2147483647))
          return bodyInvalid("Select an upcoming appointment.");
        if(!cancelling&&(!allowedKinds.includes(b.kind)||typeof b.label!=="string"||!b.label.trim()||Array.from(b.label.trim()).length>120||
          !realDate(b.day)||b.day<day||b.day>"2099-12-31"||typeof b.starts!=="string"||!TIME.test(b.starts)||
          (b.day===day&&(b.ends||b.starts)<time)||
          (b.ends!==null&&(typeof b.ends!=="string"||!TIME.test(b.ends)||b.ends<=b.starts))))
          return bodyInvalid("Enter a title, Bangkok date and time, and an end time after the start if provided.");
        const q=new URLSearchParams({select:"id"});
        if(!adding){
          q.set("id","eq."+b.id);q.set("revision","eq."+b.revision);q.set("kind","in.(appointment,pt,ot)");q.set("cancelled_at","is.null");q.set("completed_at","is.null");q.set("day","gte."+day);
          if(!lookup.scheduleAdmin)q.set("created_by","eq."+actor.id);
        }
        const fields=cancelling?{cancelled_at:new Date(clock()).toISOString()}:
          {label:b.label.trim(),kind:b.kind,day:b.day,starts:b.starts,ends:b.ends};
        if(!adding)fields.revision=b.revision+1;
        const r=await upstream(base+"?"+q,{token,body:fields,verb:adding?"POST":"PATCH",prefer:"return=representation"});
        if(r.status===401)return unauthenticated();
        if(r.status===403)return forbidden();
        if(r.data?.code==="23505")return fail(409,"An appointment with those details already exists.","appointment_duplicate");
        if(!r.ok||!Array.isArray(r.data)||r.data.length>1)return unavailable();
        if(!r.data.length)return fail(409,"This appointment changed or you don’t have permission. Refresh and try again.","appointment_conflict");
        return respond(adding?201:200,{saved:true});
      }
      if(action==="calendar"){
        if(!liveOwner||!lookup.scheduleAdmin)return forbidden();
        const month=url.searchParams.get("date");
        if(!realDate(month)||month.slice(8)!=="01"||month>"2099-12-01")
          return bodyInvalid("Choose a valid calendar month.");
        const end=new Date(month+"T00:00:00Z");end.setUTCMonth(end.getUTCMonth()+1);
        const tomorrow=bangkokDay(new Date(clock()+86400000));
        const fields="id,revision,day,kind,label,starts,ends,completed_at,completed_by_name";
        const criteria="select="+fields+"&day=gte."+month+"&day=lt."+end.toISOString().slice(0,10)+"&cancelled_at=is.null&order=day.asc,starts.asc.nullslast,id.asc&limit=150";
        const [rows,next]=await Promise.all([
          upstream("/rest/v1/care_calendar_plans?"+criteria,{token}),
          upstream("/rest/v1/care_calendar_plans?select="+fields+"&day=eq."+tomorrow+"&cancelled_at=is.null&order=starts.asc.nullslast,id.asc&limit=24",{token})
        ]);
        if(!rows.ok||!next.ok||!Array.isArray(rows.data)||!Array.isArray(next.data))return unavailable();
        const clean=z=>({...(z.kind!=="nurse"&&UUID.test(z.id)&&Number.isInteger(z.revision)?{id:z.id,revision:z.revision}:{}),day:z.day,kind:z.kind,label:z.label,starts:z.starts?.slice(0,5)??null,ends:z.ends?.slice(0,5)??null,completedAt:z.completed_at??null,completedBy:z.completed_by_name??null});
        return respond(200,{month,tomorrow,events:rows.data.map(clean),tomorrowEvents:next.data.map(clean)});
      }
      if(action==="undo-dose-confirmation"){
        if(!amendmentsEnabled||(!lookup.scheduleAdmin&&actor.role!=="nurse"))return forbidden();
        const {id,revision,notGiven}=await readBody(request)||{};
        if(typeof id!=="string"||!UUID.test(id)||!Number.isInteger(revision)||revision<0||revision>=2147483647||notGiven!==true)
          return bodyInvalid("Select a confirmation and verify the dose was not given.");
        const r=await upstream("/rest/v1/rpc/care_undo_dose_confirmation",{token,body:{p_id:id,p_version:revision,p_not_given:true}});
        if(r.status===401)return unauthenticated();
        if(r.status===403||r.data?.code==="42501")return forbidden();
        if(r.data?.code==="40001")return fail(409,"This record changed. Refresh before trying again.","amendment_conflict");
        return r.ok&&r.data===revision+1?respond(200,{revision:r.data}):unavailable();
      }
      if(action==="amend-record"){
        if(!amendmentsEnabled||(!lookup.scheduleAdmin&&actor.role!=="nurse"))return forbidden();
        const {kind,id,revision,operation,date,time,text,reason}=await readBody(request)||{};
        if(!lookup.scheduleAdmin&&kind!=="dose")return forbidden();
        if(!["dose","note"].includes(kind)||typeof id!=="string"||!UUID.test(id)||!Number.isInteger(revision)||revision<0||revision>=2147483647
          ||!["edit","void"].includes(operation)||typeof reason!=="string"||!reason.trim()||Array.from(reason.trim()).length>300)
          return bodyInvalid("Choose a record and provide a reason.");
        let happenedAt=null;
        if(operation==="edit"){
          if(typeof text!=="string"||Array.from(text.trim()).length>1000||(kind==="note"&&!text.trim()))
           return bodyInvalid("Check the note text.");
          if(kind==="dose"||date||time){
           if(!realDate(date)||typeof time!=="string"||!TIME.test(time))return bodyInvalid("Choose the recorded Bangkok date and time.");
           const when=Date.parse(date+"T"+time+":00+07:00");
           if(!Number.isFinite(when)||when>clock())return bodyInvalid("Enter a Bangkok time that has passed.");
           happenedAt=new Date(when).toISOString();
          }
        }
        const r=await upstream("/rest/v1/rpc/care_amend_record",{token,body:{p_kind:kind,p_id:id,p_version:revision,
         p_operation:operation,p_happened_at:happenedAt,p_body:operation==="edit"?text.trim():null,p_reason:reason.trim()}});
        if(r.status===401)return unauthenticated();
        if(r.status===403||r.data?.code==="42501")return forbidden();
        if(r.data?.code==="40001")return fail(409,"This record changed. Refresh before trying again.","amendment_conflict");
        if(r.data?.code==="22023")return bodyInvalid("Check the amendment.");
        return r.ok&&r.data===revision+1?respond(200,{revision:r.data}):unavailable();
      }
      if (action === "notes" || action === "add-note" || action === "note-photos") {
        if (!(liveOwner && actor.id===liveOwner.id) && !(amendmentsEnabled && lookup.scheduleAdmin)) return forbidden();
        const publicNote = row => ({id:row.id,text:row.body,createdAt:row.created_at,occurredAt:row.occurred_at ?? null,...(Number.isInteger(row.photo_count)?{photoCount:row.photo_count}:{}),...amendmentFields(row)});
        const photoEnabled=!!(liveOwner&&lookup.scheduleAdmin&&amendmentsEnabled);
        const validJpeg=i=>typeof i==="string"&&i.length>=20&&i.length<=128000&&i.length%4===0&&/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(i);
        if(action==="note-photos"){
          if(!photoEnabled)return forbidden();
          const id=url.searchParams.get("id");
          if(!UUID.test(id||""))return bodyInvalid("Choose a note.");
          const active=await upstream("/rest/v1/care_effective_notes?select=id&id=eq."+id+"&voided=eq.false",{token});
          if(!active.ok||!Array.isArray(active.data))return unavailable();
          if(!active.data.length)return fail(404,"The note is not available.","not_found");
          const fetched=await upstream("/rest/v1/care_notes?select=photos&id=eq."+id,{token});
          const photos=fetched.data?.[0]?.photos;
          return fetched.ok&&Array.isArray(photos)&&photos.length<=3&&photos.every(validJpeg)?respond(200,{photos}):unavailable();
        }
        if (action === "notes") {
          const source=amendmentsEnabled?"care_effective_notes":"care_notes";
          const fields="id,body,created_at,occurred_at"+(amendmentsEnabled?AMENDMENT_COLUMNS:"")+(photoEnabled?",photo_count":"");
          const r=await upstream("/rest/v1/"+source+"?select="+fields+"&order=created_at.desc,id.desc&limit=200",{token});
          if (!r.ok || !Array.isArray(r.data)) return unavailable();
          return respond(200,{notes:r.data.map(publicNote)});
        }
        const {id,text,date,time,photos=[]}=await readBody(request,photoEnabled?400000:MAX_BODY)||{};
        if(!Array.isArray(photos)||photos.length>3||(!photoEnabled&&photos.length)||!photos.every(validJpeg))
          return bodyInvalid("Attach up to three small JPEG photos.");
        if (typeof id!=="string" || !UUID.test(id) || typeof text!=="string" || !text.trim() || Array.from(text.trim()).length>1000)
          return bodyInvalid("Enter a note of up to 1,000 characters.");
        let occurredAt=null;
        if(date!==undefined || time!==undefined){
          if(!realDate(date)||typeof time!=="string"||!TIME.test(time))return bodyInvalid("Enter the Bangkok date and time.");
          occurredAt=Date.parse(date+"T"+time+":00+07:00");
          if(!Number.isFinite(occurredAt)||occurredAt>clock())return bodyInvalid("Choose a time that has already passed in Bangkok.");
        }
        const noteFields="id,body,created_at,occurred_at"+(photoEnabled?",photo_count":"");
        const r=await upstream("/rest/v1/care_notes?select="+noteFields,{token,body:{id,body:text.trim(),occurred_at:occurredAt===null?null:new Date(occurredAt).toISOString(),...(photos.length?{photos}:{})},prefer:"return=representation"});
        if (r.ok && r.data?.[0]?.id===id) return respond(201,{note:publicNote(r.data[0])});
        if (r.data?.code==="23505") {
          const existing=await upstream("/rest/v1/care_notes?select="+noteFields+(photoEnabled?",photos":"")+"&id=eq."+id,{token});
          if(existing.ok && existing.data?.[0]?.body===text.trim() && (existing.data[0].occurred_at ? Date.parse(existing.data[0].occurred_at) : null)===occurredAt&&(!photoEnabled||JSON.stringify(existing.data[0].photos||[])===JSON.stringify(photos)))return respond(200,{note:publicNote(existing.data[0])});
          return fail(409,"That note could not be confirmed.","note_conflict");
        }
        if(r.status===401)return unauthenticated();
        return unavailable();
      }
      if (action === "remove-extra-medication") {
        if (!liveOwner || !(lookup.scheduleAdmin || (staffEnabled && actor.role==="nurse"))) return forbidden();
        const {id,notGiven}=await readBody(request)||{};
        if (typeof id!=="string" || !UUID.test(id) || notGiven!==true) return bodyInvalid("Confirm that the medication was not given.");
        const r=await upstream("/rest/v1/rpc/care_remove_extra_medication",{token,body:{p_id:id,p_not_given:true}});
        if (r.ok && r.data===id) return respond(200,{id});
        if (r.status===401) return unauthenticated();
        if (r.status===403 || r.data?.code==="42501") return forbidden();
        if (["22023","23503"].includes(r.data?.code)) return fail(409,"The dose has a record or is no longer pending. Refresh and check.","extra_not_pending");
        return unavailable();
      }
      if (action === "add-extra-medication") {
        if (!liveOwner || !(lookup.scheduleAdmin || (staffEnabled && actor.role==="nurse"))) return forbidden();
        const {id,date,time,name,amount}=await readBody(request)||{};
        if (!UUID.test(id||"") || !realDate(date) || !TIME.test(time||"") ||
          ![name,amount].every(x=>typeof x==="string"&&x.trim().length>0&&Array.from(x.trim()).length<=120))
          return bodyInvalid("Check the Bangkok date, time, name and amount.");
        const r=await upstream("/rest/v1/rpc/care_add_one_time_medication",{token,body:{
          p_id:id,p_day:date,p_time:time,p_name:name.trim(),p_amount:amount.trim()
        }});
        if (r.ok && r.data===id) return respond(200,{id,date});
        if (r.status===401) return unauthenticated();
        if (r.status===403 || r.data?.code==="42501") return forbidden();
        if (r.data?.code==="23505") return fail(409,"An identical extra dose is already on the schedule. Check before adding it again.","extra_duplicate");
        if (r.data?.code==="22023") return bodyInvalid("Check the Bangkok date, time, name and amount.");
        return unavailable();
      }
      if (action === "manage") {
        if (!lookup.scheduleAdmin) return forbidden();
        const b=await readBody(request), {change,id,time,label,items}=b||{};
        if (!["add","edit","remove"].includes(change) ||
          (change==="add" ? id!=null : typeof id!=="string" || !UUID.test(id)) ||
          (change!=="remove" && (typeof time!=="string" || !TIME.test(time) || typeof label!=="string" ||
            label.trim().length<1 || label.trim().length>120 || !Array.isArray(items) || items.length<1 || items.length>24 ||
            !items.every(i=>i && ["name","amount"].every(k=>typeof i[k]==="string" && i[k].trim().length>0 && i[k].trim().length<=120))))) {
          return bodyInvalid("Check the schedule time and medication details.");
        }
        const r=await upstream("/rest/v1/rpc/care_manage_slot",{token,body:{
          p_action:change,p_slot_id:id??null,p_time:change==="remove"?null:time,
          p_label:change==="remove"?null:label.trim(),p_items:change==="remove"?null:items.map(i=>({name:i.name.trim(),amount:i.amount.trim()}))
        }});
        if (r.ok && realDate(r.data)) return respond(200,{effectiveDate:r.data});
        if (r.status===401) return unauthenticated();
        if (r.status===403 || r.data?.code==="42501") return forbidden();
        if (["23P01","22023"].includes(r.data?.code)) return fail(409,"That time already exists or the schedule changed. Refresh and review.","schedule_conflict");
        return unavailable();
      }
      if (action === "members") {
        if (actor.role !== "papa") return forbidden();
        const result = await upstream("/rest/v1/care_members?active=eq.true&select=user_id,display_name,role&order=display_name.asc", {token});
        if (!result.ok || !Array.isArray(result.data)) return unavailable();
        return respond(200, {members:result.data.map(member).filter(Boolean)});
      }
      if (action === "schedule") {
        const serverNowMs = clock();
        const date = url.searchParams.get("date") ?? bangkokDay(new Date(serverNowMs));
        if (!realDate(date)) return bodyInvalid("Choose a valid schedule date.");
        const query = new URLSearchParams({
          select:"id,scheduled_time,label,items"+(liveOwner?",one_time_added_by":""),
          starts_on:"lte." + date,
          or:"(ends_before.is.null,ends_before.gt." + date + ")",
          order:"scheduled_time.asc"
        });
        const result = await upstream("/rest/v1/care_slots?" + query, {token});
        if (!result.ok || !Array.isArray(result.data)) return unavailable();
        const slots = result.data.map(row => ({
          id:row.id, time:String(row.scheduled_time).slice(0,5), label:row.label, items:row.items,...(row.one_time_added_by?{oneTime:true,canRemoveExtra:lookup.scheduleAdmin||actor.id===row.one_time_added_by}:{})
        }));
        return respond(200, {slots, date, serverNowMs});
      }
      if (action === "history") {
        const historyFields = "id,slot_id,slot_label,scheduled_time,scheduled_date,actual_date,actual_time,given_by_id,given_by_name,logged_by_id,logged_by_name,items,note,recorded_at"+(amendmentsEnabled?AMENDMENT_COLUMNS+",entered_in_error":"");
        const result = await upstream("/rest/v1/"+(amendmentsEnabled?"care_effective_entries":"care_entries")+"?select=" + historyFields + "&order=actual_date.desc,actual_time.desc,id.desc&limit=500", {token});
        if (!result.ok || !Array.isArray(result.data)) return unavailable();
        let own=new Set();
        if(staffEnabled&&amendmentsEnabled&&actor.role==="nurse"){
          // Missing roster or transient permission check: read history but hide corrections.
          const rights=await upstream("/rest/v1/rpc/care_own_shift_entry_ids",{token,body:{}}).catch(()=>null);
          if(rights?.ok&&Array.isArray(rights.data))own=new Set(rights.data.filter(x=>typeof x==="string"&&UUID.test(x)));
        }
        return respond(200,{entries:result.data.map(row=>({...entry(row),...(own.has(row.id)&&row.logged_by_id===actor.id&&!row.voided?{canAmend:true}:{})}))});
      }

      const body = await readBody(request);
      const slotId = body?.slotId, scheduledDate = body?.scheduledDate, actualTime = body?.actualTime;
      const actualDate = body?.actualDate ?? scheduledDate;
      const note = body?.note ?? "";
      const givenById = body?.givenById ?? null;
      if (typeof slotId !== "string" || !UUID.test(slotId) || !realDate(scheduledDate) ||
        !realDate(actualDate) || typeof actualTime !== "string" || !TIME.test(actualTime) ||
        typeof note !== "string" || Array.from(note).length > 1000 ||
        (givenById !== null && (typeof givenById !== "string" || !UUID.test(givenById)))) {
        return bodyInvalid("Check the scheduled slot, dates, actual time, and note.");
      }
      if (givenById !== null && actor.role !== "papa") return forbidden();
      // Do not accept actor names, dose amounts, or medication items from the client.
      const result = await upstream("/rest/v1/rpc/care_log_entry", {token, body:{
        p_slot_id:slotId, p_scheduled_date:scheduledDate, p_actual_date:actualDate,
        p_actual_time:actualTime, p_note:note.trim(), p_given_by_id:givenById
      }});
      if (!result.ok) {
        if (result.data?.code === "23505") return fail(409, "That scheduled dose is already recorded. Check History.", "duplicate");
        if (result.data?.code === "42501" || result.status === 403) return forbidden();
        if (["22007","22008","22023","23514"].includes(result.data?.code)) return bodyInvalid("Check the scheduled slot and actual date or time.");
        if (result.status === 401) return unauthenticated();
        return unavailable();
      }
      const row = Array.isArray(result.data) ? result.data[0] : result.data;
      if (!row?.id) return unavailable();
      return respond(201, {entry:entry(row)});
    } catch {
      return unavailable();
    }
  };
}

// The hosted pilot uses explicit, separate variables and refuses every other
// origin. Nothing from the existing site's production settings is reused.
export function createPilotHandler({env = process.env, transport = fetch} = {}) {
  return async function pilotApi(request) {
    let allowed;
    try { allowed = new URL(env.ICARE_PILOT_ORIGIN); } catch { return unavailable(); }
    if (allowed.protocol !== "https:" || allowed.origin !== env.ICARE_PILOT_ORIGIN ||
        allowed.origin !== new URL(request.url).origin) return unavailable();
    return createHandler({transport, demoNames:allowed.origin==="https://icare-isolated-lab.netlify.app", env:{
      SUPABASE_URL:env.ICARE_PILOT_SUPABASE_URL,
      SUPABASE_ANON_KEY:env.ICARE_PILOT_SUPABASE_PUBLISHABLE_KEY
    }})(request);
  };
}

// A Papa-only live workspace must be configured explicitly. Otherwise fail closed.
export function createLiveHandler({env=process.env,transport=fetch}={}) {
  const id=env.ICARE_LIVE_OWNER_ID,email=env.ICARE_LIVE_OWNER_LOGIN;
  const url=env.ICARE_LIVE_ORIGIN;
  const db=env.ICARE_LIVE_SUPABASE_URL,key=env.ICARE_LIVE_SUPABASE_PUBLISHABLE_KEY;
  return async request=>{
    if (!UUID.test(id||"") || !/^[^\s@]+@[^\s@]+$/.test(email||"") ||
        new URL(request.url).protocol!=="https:" || url!==new URL(request.url).origin ||
        url==="https://icare-isolated-lab.netlify.app" || !db || !key) return unavailable();
    return createHandler({transport,liveOwner:{id,email},amendmentsEnabled:true,staffEnabled:env.ICARE_LIVE_STAFF_PIN!=="false",videoRelayConfig:env.ICARE_LIVE_VIDEO_RELAY_CONFIG,env:{SUPABASE_URL:db,SUPABASE_ANON_KEY:key}})(request);
  };
}

const pilot=createPilotHandler(),live=createLiveHandler();
export default request=>process.env.ICARE_LIVE_ORIGIN===new URL(request.url).origin?live(request):pilot(request);
