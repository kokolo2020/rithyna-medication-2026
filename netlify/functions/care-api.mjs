const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ROLE = new Set(["papa", "nurse"]);
const METHODS = new Map([
  ["login", "POST"], ["session", "GET"], ["schedule", "GET"],
  ["history", "GET"], ["amend-record","POST"], ["record", "POST"], ["members", "GET"], ["manage", "POST"], ["notes","GET"], ["add-note","POST"], ["roster","GET"], ["roster-change","POST"], ["current-nurse-card","GET"], ["nurse-photo","POST"], ["therapy-login","POST"], ["therapy","GET"], ["therapy-update","POST"]
]);
const BANGKOK_DAY = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"});
const bangkokDay = (instant) => {
  const values = Object.fromEntries(BANGKOK_DAY.formatToParts(instant).map(({type,value}) => [type,value]));
  return values.year + "-" + values.month + "-" + values.day;
};
const MIME = "application/json; charset=utf-8";
const MAX_BODY = 8192;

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

function validPortrait(jpeg){
 if(typeof jpeg!=="string"||jpeg.length>60000||!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(jpeg))return false;
 const b=Buffer.from(jpeg,"base64");
 return b.length>=16&&b[0]===255&&b[1]===216&&b.at(-2)===255&&b.at(-1)===217;
}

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
    ...amendmentFields(row)
  };
}

async function readBody(request, limit=MAX_BODY) {
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) return null;
  const len = Number(request.headers.get("content-length") || 0);
  if (len > limit) return null;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > limit) return null;
    const body = JSON.parse(raw);
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch { return null; }
}

export function createHandler({env = process.env, transport = fetch, demoNames = false, liveOwner = null, rosterEnabled = false, therapyEnabled = false, amendmentsEnabled = false, clock = Date.now} = {}) {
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

    const upstream = async (path, {token, body, prefer} = {}) => {
      const headers = {"apikey":cfg.key, "accept":"application/json"};
      if (token) headers.authorization = "Bearer " + token;
      if (prefer) headers.prefer=prefer;
      if (body !== undefined) headers["content-type"] = "application/json";
      const result = await transport(cfg.origin + path, {
        method:body === undefined ? "GET" : "POST",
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
      if(liveOwner && actor.id!==liveOwner.id) return {error:forbidden()};
      const rosterAdmin=actor.role==="papa" && validated.data.app_metadata?.icare_schedule_admin===true;
      return {actor, scheduleAdmin:Boolean((liveOwner || amendmentsEnabled) && rosterAdmin), rosterAdmin};
    };
    const bodyInvalid = error => fail(400, error, "invalid_request");

    try {
      if(action.startsWith("therapy")){
        if(!therapyEnabled)return forbidden();
        if(action==="therapy-login"){
          const {email,password}=await readBody(request)||{};
          if(typeof email!=="string"||email.length>254||!/^therapy-[a-z0-9-]+@example\.com$/.test(email.trim().toLowerCase())||
             typeof password!=="string"||!password||password.length>1024)return unauthenticated();
          const authn=await upstream("/auth/v1/token?grant_type=password",{body:{email:email.trim().toLowerCase(),password}});
          if(authn.status===429)return fail(429,"Too many sign-in attempts. Try again later.","rate_limited");
          const token=authn.data?.access_token;
          if(!authn.ok||typeof token!=="string")return unauthenticated();
          const check=await upstream("/rest/v1/rpc/care_therapy_today",{token,body:{}});
          if(!check.ok)return forbidden();
          return respond(200,{accessToken:token});
        }
        const token=/^Bearer ([A-Za-z0-9._~-]{1,8192})$/i.exec(request.headers.get("authorization")||"")?.[1];
        if(!token)return unauthenticated();
        if(action==="therapy"){
          const r=await upstream("/rest/v1/rpc/care_therapy_today",{token,body:{}});
          if(r.status===401)return unauthenticated();
          if(r.status===403||r.data?.code==="42501")return forbidden();
          if(!r.ok||!["papa","therapist"].includes(r.data?.role)||!Array.isArray(r.data.visits))return unavailable();
          return respond(200,r.data);
        }
        const {visitId,version,kind,note=""}=await readBody(request)||{};
        if(typeof visitId!=="string"||!UUID.test(visitId)||!Number.isInteger(version)||version<0||version>=2147483647||
          !["on_way","arrived","note"].includes(kind)||typeof note!=="string"||Array.from(note.trim()).length>160||
          (kind==="note"&&!note.trim()))return bodyInvalid("Check the appointment and short note.");
        const r=await upstream("/rest/v1/rpc/care_therapy_check_in",{token,
          body:{p_visit:visitId,p_version:version,p_kind:kind,p_note:note.trim()}});
        if(r.status===401)return unauthenticated();
        if(r.status===403||r.data?.code==="42501")return forbidden();
        if(r.data?.code==="40001")return fail(409,"Refresh the appointment before retrying.","therapy_conflict");
        if(r.data?.code==="22023")return bodyInvalid("This status cannot be recorded.");
        if(!r.ok||r.data!==version+1)return unavailable();
        return respond(200,{version:r.data});
      }
      if (action === "login") {
        const body = await readBody(request);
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

      const canRoster = rosterEnabled && (actor.role==="nurse" || lookup.rosterAdmin);
      if (action === "session") return respond(200, {member:actor,...(lookup.scheduleAdmin?{scheduleAdmin:true}:{}),...(canRoster?{rosterEnabled:true}:{}),...(amendmentsEnabled&&lookup.scheduleAdmin?{amendmentsEnabled:true}:{})});
      if(action==="current-nurse-card"||action==="nurse-photo"){
        if(!canRoster||!lookup.rosterAdmin)return forbidden();
        if(action==="current-nurse-card"){
          const r=await upstream("/rest/v1/rpc/care_current_nurse_card",{token,body:{}});
          if(!r.ok)return unavailable();
          if(r.data===null)return respond(200,{card:null});
          const {name,jpeg,ends}=r.data||{};
          if(typeof name!=="string"||typeof ends!=="string"||!TIME.test(ends))return unavailable();
          return respond(200,{card:{name,ends,jpeg:validPortrait(jpeg)?jpeg:null}});
        }
        const {nurseId,jpeg}=await readBody(request,62000)||{};
        if(typeof nurseId!=="string"||!UUID.test(nurseId)||(jpeg!==null&&!validPortrait(jpeg)))return bodyInvalid("Choose an eligible nurse and a valid portrait.");
        const r=await upstream("/rest/v1/rpc/care_put_nurse_photo",{token,body:{p_nurse:nurseId,p_jpeg:jpeg}});
        if(r.status===403||r.data?.code==="42501")return forbidden();
        return r.ok&&r.data===true?respond(200,{saved:true}):unavailable();
      }
      if (action === "roster" || action === "roster-change") {
        if (!canRoster) return forbidden();
        if (action === "roster") {
          const start=url.searchParams.get("date");
          if (!realDate(start) || start>"2100-01-01") return bodyInvalid("Choose a valid roster date.");
          const r=await upstream("/rest/v1/rpc/care_read_roster",{token,body:{p_start:start}});
          if (r.status===403 || r.data?.code==="42501") return forbidden();
          if (!r.ok || !Array.isArray(r.data)) return unavailable();
          return respond(200,{days:r.data.map(x=>({day:x.day,revision:x.revision,shifts:Array.isArray(x.shifts)?x.shifts.map(z=>({nurseId:z.nurseId,nurseName:z.nurseName,start:z.start,end:z.end,confirmedAt:z.confirmedAt})):[]})),
            today:bangkokDay(new Date(clock()))});
        }
        const {day,revision,change,shifts,start}=await readBody(request)||{};
        const validShifts=Array.isArray(shifts)&&shifts.length<=8&&shifts.every(s=>s && typeof s.nurseId==="string"&&UUID.test(s.nurseId)&&
          typeof s.start==="string"&&TIME.test(s.start)&&typeof s.end==="string"&&TIME.test(s.end)&&s.start<s.end);
        if (!realDate(day) || !Number.isInteger(revision) || revision<0 || revision>=2147483647 ||
            !["assign","check-in"].includes(change) || (change==="assign"?(!validShifts||start!=null):(typeof start!=="string"||!TIME.test(start)||shifts!=null)))
          return bodyInvalid("Check the roster date and shift times.");
        if ((change==="assign"&&!lookup.rosterAdmin)||(change==="check-in"&&actor.role!=="nurse")) return forbidden();
        const r=await upstream("/rest/v1/rpc/care_write_roster",{token,body:{p_day:day,p_revision:revision,p_action:change,
          p_shifts:change==="assign"?shifts.map(({nurseId,start,end})=>({nurseId,start,end})):null,p_start:change==="check-in"?start:null}});
        if (r.ok && Number.isInteger(r.data) && r.data===revision+1) return respond(200,{revision:r.data});
        if (r.status===401) return unauthenticated();
        if (r.status===403 || r.data?.code==="42501") return forbidden();
        if (r.data?.code==="40001") return fail(409,"Roster changed. Refresh and review.","roster_conflict");
        if (r.data?.code==="22023") return bodyInvalid("The roster date is no longer editable.");
        return unavailable();
      }
      if(action==="amend-record"){
        if(!amendmentsEnabled||!lookup.scheduleAdmin)return forbidden();
        const {kind,id,revision,operation,date,time,text,reason}=await readBody(request)||{};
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
      if (action === "notes" || action === "add-note") {
        if (!(liveOwner && actor.id===liveOwner.id) && !(amendmentsEnabled && lookup.scheduleAdmin)) return forbidden();
        const publicNote = row => ({id:row.id,text:row.body,createdAt:row.created_at,occurredAt:row.occurred_at ?? null,...amendmentFields(row)});
        if (action === "notes") {
          const source=amendmentsEnabled?"care_effective_notes":"care_notes";
          const fields="id,body,created_at,occurred_at"+(amendmentsEnabled?AMENDMENT_COLUMNS:"");
          const r=await upstream("/rest/v1/"+source+"?select="+fields+"&order=created_at.desc,id.desc&limit=200",{token});
          if (!r.ok || !Array.isArray(r.data)) return unavailable();
          return respond(200,{notes:r.data.map(publicNote)});
        }
        const {id,text,date,time}=await readBody(request)||{};
        if (typeof id!=="string" || !UUID.test(id) || typeof text!=="string" || !text.trim() || Array.from(text.trim()).length>1000)
          return bodyInvalid("Enter a note of up to 1,000 characters.");
        let occurredAt=null;
        if(date!==undefined || time!==undefined){
          if(!realDate(date)||typeof time!=="string"||!TIME.test(time))return bodyInvalid("Enter the Bangkok date and time.");
          occurredAt=Date.parse(date+"T"+time+":00+07:00");
          if(!Number.isFinite(occurredAt)||occurredAt>clock())return bodyInvalid("Choose a time that has already passed in Bangkok.");
        }
        const r=await upstream("/rest/v1/care_notes?select=id,body,created_at,occurred_at",{token,body:{id,body:text.trim(),occurred_at:occurredAt===null?null:new Date(occurredAt).toISOString()},prefer:"return=representation"});
        if (r.ok && r.data?.[0]?.id===id) return respond(201,{note:publicNote(r.data[0])});
        if (r.data?.code==="23505") {
          const existing=await upstream("/rest/v1/care_notes?select=id,body,created_at,occurred_at&id=eq."+id,{token});
          if(existing.ok && existing.data?.[0]?.body===text.trim() && (existing.data[0].occurred_at ? Date.parse(existing.data[0].occurred_at) : null)===occurredAt)return respond(200,{note:publicNote(existing.data[0])});
          return fail(409,"That note could not be confirmed.","note_conflict");
        }
        if(r.status===401)return unauthenticated();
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
          select:"id,scheduled_time,label,items",
          starts_on:"lte." + date,
          or:"(ends_before.is.null,ends_before.gt." + date + ")",
          order:"scheduled_time.asc"
        });
        const result = await upstream("/rest/v1/care_slots?" + query, {token});
        if (!result.ok || !Array.isArray(result.data)) return unavailable();
        const slots = result.data.map(row => ({
          id:row.id, time:String(row.scheduled_time).slice(0,5), label:row.label, items:row.items
        }));
        return respond(200, {slots, date, serverNowMs});
      }
      if (action === "history") {
        const historyFields = "id,slot_id,slot_label,scheduled_time,scheduled_date,actual_date,actual_time,given_by_id,given_by_name,logged_by_id,logged_by_name,items,note,recorded_at"+(amendmentsEnabled?AMENDMENT_COLUMNS:"");
        const result = await upstream("/rest/v1/"+(amendmentsEnabled?"care_effective_entries":"care_entries")+"?select=" + historyFields + "&order=actual_date.desc,actual_time.desc,id.desc&limit=500", {token});
        if (!result.ok || !Array.isArray(result.data)) return unavailable();
        return respond(200, {entries:result.data.map(entry)});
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
    return createHandler({transport, amendmentsEnabled:allowed.origin==="https://icare-isolated-lab.netlify.app" && env.ICARE_PILOT_AMENDMENTS==="true", therapyEnabled:allowed.origin==="https://icare-isolated-lab.netlify.app" && env.ICARE_PILOT_THERAPY==="true", rosterEnabled:allowed.origin==="https://icare-isolated-lab.netlify.app" && env.ICARE_PILOT_ROSTER==="true", demoNames:allowed.origin==="https://icare-isolated-lab.netlify.app", env:{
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
    return createHandler({transport,liveOwner:{id,email},env:{SUPABASE_URL:db,SUPABASE_ANON_KEY:key}})(request);
  };
}

const pilot=createPilotHandler(),live=createLiveHandler();
export default request=>process.env.ICARE_LIVE_ORIGIN===new URL(request.url).origin?live(request):pilot(request);
