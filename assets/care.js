(() => {
"use strict";
const $ = id => document.getElementById(id);
const themePicker=$("care-theme");
const themes={classic:"#3d247c",winter:"#17486f",christmas:"#741c34"};
const themeChoices={papa:null,staff:null};
const isTheme=value=>Object.prototype.hasOwnProperty.call(themes,value);
const themeKey=scope=>scope==="staff"?"icare-staff-theme":"icare-theme";
let themeScope=null;
function applyTheme(value){
 document.documentElement.dataset.careTheme=value;
 themePicker.value=value;
 document.querySelector('meta[name="theme-color"]')?.setAttribute("content",themes[value]);
}
function setThemeScope(scope){
 if(!themePicker||scope===themeScope)return;
 themeScope=scope;
 document.documentElement.dataset.careThemeScope=scope;
 applyTheme(themeChoices[scope]||(scope==="staff"?"christmas":"classic"));
}
if(themePicker){
 for(const scope of ["papa","staff"]){
  try{const saved=localStorage.getItem(themeKey(scope));if(isTheme(saved))themeChoices[scope]=saved;}catch{}
 }
 const hash=typeof location==="undefined"?"":location.hash;
 setThemeScope(/^#(?:nurse-list|therapist-message)=/.test(hash)?"staff":"papa");
 themePicker.addEventListener("change",()=>{
  if(!isTheme(themePicker.value))return;
  const value=themePicker.value;
  themeChoices[themeScope]=value;
  applyTheme(value);
  try{localStorage.setItem(themeKey(themeScope),value);}catch{}
 });
}
const state = {
  token:null, member:null, nurseCartoon:null, nursePhotoRead:0, appointmentsEnabled:false, appointments:[], appointmentStatus:"idle", appointmentRead:0, appointmentMore:false, staffPinAdmin:false, messagesEnabled:false, scheduleAdmin:false, amendmentsEnabled:false, members:[], slots:[], rows:[], historyOpenDays:null, progressOrder:"scheduled", calendarMonth:"", calendarSelected:"", calendarRead:0, calendarDay:"", calendarLoading:false, teamRead:0, route:"today",
  load:"idle", notes:[], noteStatus:"idle", noteDraft:"", noteMedName:"", noteMedAmount:"", noteMedOpen:false, noteWhen:null, noteRetry:null, notePhotos:[], noteChoosing:false, noteBusy:false, noteRead:0, day:"", version:0, read:0, collapsed:false, uncertain:new Set(), confirming:new Set()
};
const tz = "Asia/Bangkok";
const dateFmt = new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"});
const timeFmt = new Intl.DateTimeFormat("en-GB",{timeZone:tz,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const niceDay = new Intl.DateTimeFormat("en-GB",{timeZone:"UTC",weekday:"short",day:"numeric",month:"short",year:"numeric"});
const showDate = x => /^\d{4}-\d{2}-\d{2}$/.test(x||"") ? niceDay.format(new Date(x+"T12:00:00Z")) : "Unknown date";
let clockAnchor=null;
function clearNoteDraft(){state.noteDraft="";state.noteMedName="";state.noteMedAmount="";state.noteMedOpen=false;state.noteWhen=null;state.noteRetry=null;state.notePhotos=[];state.noteChoosing=false;}

const now = () => {
 const instant=clockAnchor?new Date(clockAnchor.server+Math.max(0,performance.now()-clockAnchor.received)):new Date();
 const p=Object.fromEntries(dateFmt.formatToParts(instant).map(x=>[x.type,x.value]));
 return {day:p.year+"-"+p.month+"-"+p.day,time:timeFmt.format(instant)};
};
const hm = x => typeof x==="string" && /^\d{2}:\d{2}(:\d{2})?$/.test(x) ? x.slice(0,5) : "";
const val = (x,fallback="") => typeof x==="string" ? x : fallback;
const emptyMessage = "Nothing was assumed about any dose. Use your usual care process if you are unsure.";
const icon = id => {
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("class","icon");svg.setAttribute("aria-hidden","true");
  const use=document.createElementNS("http://www.w3.org/2000/svg","use");
  use.setAttribute("href","#"+id);svg.append(use);return svg;
};
const el = (tag,cls,...children) => {
 const n=document.createElement(tag);if(cls)n.className=cls;
 for(const x of children)if(x!==null&&x!==undefined)n.append(typeof x==="string"?document.createTextNode(x):x);
 return n;
};
const button = (label,ic,cls,fn) => {
 const b=el("button",cls,ic?icon(ic):null,label);b.type="button";if(fn)b.addEventListener("click",fn);return b;
};
const tile=(ic,theme="purple")=>el("span","tile "+theme,icon(ic));
const label=(name,ic,input)=>{const l=el("label","",icon(ic),name);l.htmlFor=input.id;return el("div","field",l,input);};
const input=(type,id,value="")=>{const e=el("input");e.id=id;e.type=type;e.value=value;return e;};
const requestKey=(slotId,day)=>String(slotId)+"/"+day;
const belongsToSlot=(e,slotId,day)=>String(e.slotId)===String(slotId)&&e.scheduledDate===day;
const recorded=(slotId,day)=>state.rows.find(e=>belongsToSlot(e,slotId,day)&&!(e.voided&&e.enteredInError));
const reopened=(slotId,day)=>state.rows.some(e=>belongsToSlot(e,slotId,day)&&e.voided&&e.enteredInError);
function say(message="",problem=false) {
 const n=$("notice");n.className="notice"+(problem?" problem":"");n.textContent=message;n.hidden=!message;
}
class ApiError extends Error {
 constructor(status,code=""){super("Request failed");this.status=status;this.code=code;}
}
async function api(action,{method="GET",data,token=state.token,date,name,id}={}) {
 const q = new URLSearchParams({action}); if(date)q.set("date",date); if(name)q.set("name",name); if(id)q.set("id",id);
 const headers={"Accept":"application/json"}; if(data)headers["Content-Type"]="application/json";
 if(token)headers.Authorization="Bearer "+token;
 let r;
 try {r=await fetch("/.netlify/functions/care-api?"+q,{method,headers,body:data?JSON.stringify(data):undefined,cache:"no-store",credentials:"same-origin"});}
 catch{throw new ApiError(0,"network");}
 const json=await r.json().catch(()=>null);
 if(!r.ok||!json)throw new ApiError(r.ok?502:r.status,val(json?.code));
 return json;
}
function signout(message="") {
 videoPilot?.reset();state.videoEnabled=false;state.videoRemote=false;
 papaReminders={rows:[],status:"idle",seq:papaReminders.seq+1};
 clearPapaAlerts();
 state.nurseCartoon=null;state.appointmentsEnabled=false;state.appointments=[];state.appointmentStatus="idle";state.appointmentMore=false;state.appointmentRead++;
 if(loginParent&&!loginForm.parentNode)loginParent.append(loginForm);
 clockAnchor=null;clearNoteDraft();state.notes=[];state.noteStatus="idle";state.noteBusy=false;state.noteRead++;
 state.version++;state.read++;state.messagesEnabled=false;pendingMessageAcks.clear();lastPreviewKey=null;messageRead++;messagesPanel=null;const preview=$("message-peek");if(preview){preview.hidden=true;preview.replaceChildren();}state.token=null;state.member=null;state.staffPinAdmin=false;state.scheduleAdmin=false;state.amendmentsEnabled=false;state.members=[];state.slots=[];state.rows=[];state.historyOpenDays=null;state.progressOrder="scheduled";state.calendarMonth="";state.calendarSelected="";state.calendarRead++;state.calendarDay="";state.calendarLoading=false;state.teamRead++;state.route="today";state.load="idle";state.day="";state.uncertain=new Set();state.confirming=new Set();
 if($("record-dialog").open)$("record-dialog").close();
 $("record-dialog").replaceChildren();$("workspace").replaceChildren();$("password").value="";
 $("login-error").textContent="";$("login-error").hidden=true;
 shell();say(message,!!message);
}
async function staffSignins(){
 if(!state.staffPinAdmin)return;
 const v=state.version;
 try{
  const res=await api("staff-signins");
  if(v!==state.version||!state.staffPinAdmin)return;
  const events=dataShape(res,"events");
  const target=$("staff-signins");
  if(!target)return;
  target.replaceChildren(el("h2","","Staff sign-ins today"),
    ...events.map(z=>el("p","",z.name+" signed in at "+noteStamp(z.signedInAt)+". This is not a medication confirmation.")));
  if(!events.length)target.append(el("p","muted","No nurse has signed in today."));
 }catch{
  const target=$("staff-signins");if(v===state.version&&target)target.replaceChildren(el("p","muted","Sign-in messages are unavailable."));
 }
}
function syncThemeScope(){
 const role=state.member?.role||$("staff-role")?.value;
 const hash=typeof location==="undefined"?"":location.hash;
 setThemeScope(["nurse","pt","ot"].includes(role)||/^#(?:nurse-list|therapist-message)=/.test(hash)?"staff":"papa");
}
function shell(){
 syncThemeScope();
 const ready=!!state.member;
 for(const routeName of ["notes","calendar","team"])
  for(const n of document.querySelectorAll('[data-route="'+routeName+'"]'))n.hidden=!state.scheduleAdmin;
 $("app-shell").classList.toggle("signed",ready);$("app-shell").classList.toggle("collapsed",state.collapsed);
 for(const id of ["sidebar","toggle-nav","session-nav","mobile-nav","workspace"])$(id).hidden=!ready;
 $("signin").hidden=ready;
 for(const n of document.querySelectorAll('[data-route="appointments"]'))n.hidden=!state.appointmentsEnabled||state.member?.role!=="nurse";
 const header=$("session-nav");header.replaceChildren();
 if(ready){
  const b=button("", "logout","icon-button",()=>signout());
  b.title="Sign out";b.setAttribute("aria-label","Sign out");
  header.append(el("div","session-name",el("strong","",state.member.name),el("small","",state.member.role==="papa"?"Parent":"Nurse")),
   state.messagesEnabled?button("Messages","note","button message-nav",()=>route("messages")):null,b);
 }
 const toggle=$("toggle-nav");
 toggle.setAttribute("aria-expanded",String(!state.collapsed));toggle.setAttribute("aria-label",state.collapsed?"Show menu":"Hide menu");toggle.title=state.collapsed?"Show menu":"Hide menu";
}
function route(to){
 if(!state.member||(!["today","records","progress"].includes(to)&&!(state.scheduleAdmin&&["notes","calendar","team"].includes(to))&&!(isPapaReminderOwner()&&to==="reminders")&&!(state.messagesEnabled&&to==="messages")&&!(state.appointmentsEnabled&&to==="appointments")))return;
 if(to!==state.route){messagesPanel=null;const peek=$("message-peek");if(peek){peek.hidden=true;peek.replaceChildren();}}
 state.route=to;render();videoPilot?.draw();
 if(to==="reminders")void loadPapaReminders();
 if(to==="notes"||to==="progress")void loadNotes();
 if(to==="calendar")void loadCalendar();
 if(to==="appointments"||to==="today")void loadAppointments();
 if(to==="team")void loadDirectory();
 if(to==="today"&&state.messagesEnabled)void loadMessages();
 window.scrollTo(0,0);
}
function dataShape(data,key){if(!Array.isArray(data?.[key]))throw new ApiError(502,"invalid_response");return data[key];}
async function loadCare({silent=false}={}){
 if(!state.member)return false;
 const v=state.version,read=++state.read;
 if(!silent){
  state.load="loading";render();
  if(state.route==="progress"&&state.scheduleAdmin)void loadNotes();
 }
 try{
  const [s,h,m]=await Promise.all([api("schedule").then(data=>({data,received:performance.now()})),api("history"),state.member.role==="papa"?api("members").catch(e=>{if(e.status===401)throw e;return {members:[]};}):{members:[]}]);
  if(v!==state.version||read!==state.read)return false;
  const {date,serverNowMs}=s.data;
  if(typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(serverNowMs))
   throw new ApiError(502,"invalid_response");
  clockAnchor={server:serverNowMs,received:s.received};
  state.slots=dataShape(s.data,"slots");state.rows=dataShape(h,"entries");state.members=dataShape(m,"members");state.day=date;state.load="ready";
  if($("record-dialog").open)for(const id of ["scheduled-date","actual-date"]){
   const field=$(id);if(field)field.max=date;
  }
  for(const row of state.rows)if(!row.enteredInError)state.uncertain.delete(requestKey(row.slotId,row.scheduledDate));
  render();return true;
 }catch(e){
  if(v!==state.version||read!==state.read)return false;
  if(e.status===401){signout("Your session expired. Sign in again.");return false;}
  state.load="error";render();return false;
 }
}
// Display only: split explicit tablet expressions without changing either number.
 // Keep any other saved amount verbatim, including liquids and qualified instructions.
function tabletDisplay(amount){
 const prefix="^([0-9]+(?:\\.[0-9]+)?)\\s*(mg|mcg|µg)\\s*";
 const count="([0-9]+(?:\\.[0-9]+)?)";
 const first=new RegExp(prefix+"tablets?\\s*[×x]\\s*"+count+"$","iu").exec(amount);
 const second=new RegExp(prefix+"[×x]\\s*"+count+"\\s*tablets?$","iu").exec(amount);
 const split=first||second;
 if(!split)return {quantity:amount};
 return {strength:split[1]+" "+split[2],quantity:split[3]+(Number(split[3])===1?" tablet":" tablets")};
}
function medList(items){
 if(!Array.isArray(items)||!items.length)return el("p","muted","No medications listed.");
 const list=el("ol","meds");
 for(const m of items){
   const {strength,quantity}=tabletDisplay(val(m?.amount,"Amount not available"));
   list.append(el("li","",el("div","med-row",
    el("strong","med-name",val(m?.name,"Unnamed item"),strength?el("span","med-strength"," "+strength):null),
    el("span","med-amount",quantity)
   )));
 }
 return list;
}
function empty(title,detail,ic="pill"){return el("div","card empty",tile(ic,"coral"),el("div","",el("strong","",title),el("p","muted",detail)));}
function status(given,text=""){
 return el("span","status "+(given?"given":"unrecorded"),given?icon("check"):null,text||(given?"Recorded":"Not recorded"));
}
function hero(title,description,compact=false){
 const t=el("strong","","");
 t.dataset.liveClock="true";
 return el("div",compact?"hero compact-hero":"hero",el("div","",compact?null:el("span","eyebrow",document.body.hasAttribute("data-private-workspace")?"ICARE · PRIVATE WORKSPACE":"ICARE · TEST WORKSPACE"),el("h1","",title),el("p","",description)),
   el("div","clock",icon("clock"),el("div","",el("small","","Bangkok time"),t)));
}
function syncClock(){
 const stamp=now(),e=document.querySelector("[data-live-clock]");if(e)e.textContent=stamp.time;
 for(const b of document.querySelectorAll("button[data-confirm-time]")){
  if(b.dataset.confirmTime)b.disabled=stamp.day!==state.day||stamp.time<b.dataset.confirmTime;
 }
}
function refreshButton(){
 return button("Refresh","refresh","button",()=>{say();void loadCare();if(state.route==="today"){void loadAppointments();void loadNurseCartoon();}});
}
function dayProgress(){
 const total=state.slots.length;
 const done=state.slots.filter(s=>{const row=recorded(s.id,state.day);return row&&!row.voided;}).length;
 const complete=total>0&&done===total;
 const entries=[];
 for(const r of state.rows){
  if(r.voided||r.actualDate!==state.day)continue;
  const scheduled=state.progressOrder==="scheduled"&&r.scheduledDate===state.day&&Boolean(hm(r.scheduledTime));
  entries.push({time:hm(scheduled?r.scheduledTime:r.actualTime),scheduled,kind:"medication",row:r,id:val(r.id)});
 }
 if(state.scheduleAdmin&&state.noteStatus==="ready")for(const n of state.notes){
  if(n.voided)continue;
  const date=new Date(n.occurredAt||n.createdAt||"");
  if(!Number.isFinite(date.valueOf()))continue;
  const parts=Object.fromEntries(dateFmt.formatToParts(date).map(p=>[p.type,p.value]));
  if(parts.year+"-"+parts.month+"-"+parts.day!==state.day)continue;
  entries.push({time:timeFmt.format(date),kind:"note",row:n,id:val(n.id)});
 }
 entries.sort((a,b)=>(a.time||"99:99").localeCompare(b.time||"99:99")||a.kind.localeCompare(b.kind)||hm(a.row.scheduledTime).localeCompare(hm(b.row.scheduledTime))||a.id.localeCompare(b.id));
 const head=el("div","day-progress-head",tile(complete?"check":"history",complete?"green":"purple"),
  el("div","day-progress-copy",el("h2","","Recorded today"),
   el("p","muted",total?done+" of "+total+" scheduled slots recorded":"No medication scheduled today.")),
  button("View records","history","button",()=>route("records")));
 const order=el("div","progress-order");
 for(const [value,labelText] of [["scheduled","Schedule order"],["given","Time given"]]){
  const choice=button(labelText,null,"button",()=>{
   if(state.progressOrder===value)return;
   state.progressOrder=value;render();
   document.querySelector?.('[data-progress-order="'+value+'"]')?.focus();
  });
  choice.dataset.progressOrder=value;choice.setAttribute("aria-pressed",String(state.progressOrder===value));order.append(choice);
 }
 const body=el("ol","progress-timeline");
 for(const e of entries){
  const r=e.row,isNote=e.kind==="note";
  const title=isNote?"Care note":val(r.slotLabel,"Medication");
  const badge=isNote?(r.occurredAt?"Note":"Saved note"):"Given";
  body.append(el("li","progress-event "+e.kind,
   el("div","progress-event-clock",el("time","",e.time||"Time unavailable"),
    isNote?null:el("small","muted",e.scheduled?"Scheduled":"Given")),
   el("div","progress-event-copy",el("div","progress-event-head",el("strong","",title),
     el("span","progress-type",badge),amendmentActions(r,isNote?"note":"dose")),isNote?el("p","entry-note",val(r.text)):medList(r.items),
     e.scheduled?el("p","meta","Recorded time given: "+(hm(r.actualTime)||"Time unavailable")):null,
     isNote?notePhotoLink(r):confirmationDetails(r),isNote?null:undoDoseButton(r),amendmentAudit(r))));
 }
 const noteProblem=state.scheduleAdmin&&state.noteStatus==="error"?el("p","muted","Today’s notes couldn’t load. Tap Refresh to try again."):null;
 const noteLoading=state.scheduleAdmin&&(state.noteStatus==="idle"||state.noteStatus==="loading")?el("p","muted","Loading today’s notes…"):null;
 const noEntries=!entries.length&&!noteProblem&&!noteLoading?el("p","muted","No recorded medication"+(state.scheduleAdmin?" or notes":"")+" today."):null;
 return el("section","card day-progress",head,order,
  el("p","muted progress-order-help",state.progressOrder==="scheduled"?
   "Medication is shown at its scheduled time. Notes use their event time.":
   "Medication is shown at the recorded time given, not the confirmation time."),
  entries.length?body:null,noteProblem,noteLoading,noEntries);
}

async function showBloodTestHistory(){
 const token=state.token,version=state.version;
 if(!token||!state.scheduleAdmin||state.member?.role!=="papa")return;
 const dialog=$("record-dialog");
 if(dialog.open)return;
 const list=el("div","","Loading report months…");
 const close=button("Close",null,"button",()=>dialog.close());
 const title=el("h2","","Blood test history");title.id="record-title";
 dialog.replaceChildren(title,el("p","muted","Historical reports · month and year only"),list,close);
 dialog.addEventListener("close",()=>list.replaceChildren(),{once:true});
 dialog.showModal();
 try{
  const {months}=await api("blood-test-history");
  if(!dialog.open||!list.isConnected||state.version!==version||state.token!==token)return;
  if(!Array.isArray(months)||months.some(m=>typeof m!=="string"||!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(m)))throw new ApiError(502);
  const fmt=new Intl.DateTimeFormat("en",{month:"long",year:"numeric",timeZone:"UTC"});
  list.replaceChildren(months.length?el("ul","",...months.map(m=>el("li","",fmt.format(new Date(m+"-01T00:00:00Z"))))):el("p","muted","No report months saved yet."));
 }catch(e){
  if(!dialog.open||!list.isConnected||state.version!==version||state.token!==token)return;
  if(e.status===401){dialog.close();signout("Please sign in again.");return;}
  list.textContent="Report months couldn’t load. Close this panel and try again.";
 }
}
let papaReminders={rows:[],status:"idle",seq:0};
const isPapaReminderOwner=()=>Boolean(state.scheduleAdmin&&state.member?.role==="papa");
let papaAlertPoll=null,papaAlerts=[],papaSeen=new Set(),papaRang=new Set(),papaAudio=null;
function clearPapaAlerts(){
 papaAlertPoll=null;papaAlerts=[];papaSeen.clear();papaRang.clear();
 if(papaAudio){void papaAudio.close().catch(()=>{});papaAudio=null;}
 const strip=$("papa-reminder-alert-strip");if(strip){strip.hidden=true;strip.replaceChildren();}
}
function papaChime(){
 if(papaAudio?.state!=="running")return;
 for(const [i,hz] of [784,1047].entries()){
  const t=papaAudio.currentTime+i*.16, osc=papaAudio.createOscillator(), level=papaAudio.createGain();
  osc.frequency.value=hz;level.gain.setValueAtTime(.001,t);
  level.gain.exponentialRampToValueAtTime(.15,t+.02);level.gain.exponentialRampToValueAtTime(.001,t+.14);
  osc.connect(level);level.connect(papaAudio.destination);osc.start(t);osc.stop(t+.15);
 }
}
async function enablePapaSound(){
 if(!isPapaReminderOwner())return;
 try{
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)throw Error("No audio");
  papaAudio ||= new Audio();await papaAudio.resume();
  if(papaAudio.state!=="running")throw Error("No sound");
  papaChime();say("Reminder sound is on while iCare is open.");
 }catch{say("Sound couldn’t start. Check your volume and try again.",true);}
}
function renderPapaAlerts(){
 const strip=$("papa-reminder-alert-strip");
 if(!strip)return;
 const alerts=isPapaReminderOwner()&&document.visibilityState==="visible"?papaAlerts.filter(a=>!papaSeen.has(a.key)):[];
 strip.hidden=!alerts.length;
 if(!alerts.length){strip.replaceChildren();return;}
 if(alerts.some(a=>!papaRang.has(a.key))&&papaAudio?.state==="running"){
  for(const a of alerts)papaRang.add(a.key);papaChime();
 }
 const set=alerts.map(a=>a.key+":"+a.title).join("|");
 if(strip.dataset.alertSet===set&&strip.firstChild)return;
 strip.dataset.alertSet=set;
 strip.replaceChildren(el("div","",el("strong","","Papa reminder alert"),
  el("ul","",...alerts.map(a=>el("li","",a.title+" · "+a.hours+"-hour reminder")))),
  el("div","actions",button("Open Reminders","clock","button",()=>route("reminders")),
    button("Dismiss","check","button",()=>{for(const a of alerts)papaSeen.add(a.key);renderPapaAlerts();})));
}
async function pollPapaAlerts(){
 if(!isPapaReminderOwner()||document.visibilityState!=="visible"||papaAlertPoll)return;
 const attempt={},version=state.version;papaAlertPoll=attempt;
 try{
  const rows=dataShape(await api("papa-reminder-alerts"),"alerts");
  if(version!==state.version||papaAlertPoll!==attempt)return;
  papaAlerts=rows.filter(a=>typeof a?.key==="string"&&typeof a.title==="string"&&[12,4].includes(a.hours));
  const keys=new Set(papaAlerts.map(a=>a.key));
  for(const set of [papaSeen,papaRang])for(const key of set)if(!keys.has(key))set.delete(key);
 }catch{if(version===state.version)papaAlerts=[];}
 finally{if(papaAlertPoll===attempt){papaAlertPoll=null;renderPapaAlerts();}}
}
async function loadPapaReminders(){
 if(!isPapaReminderOwner()||state.route!=="reminders")return;
 const seq=++papaReminders.seq,version=state.version;
 papaReminders.status="loading";render();
 try{
  const rows=dataShape(await api("papa-reminders"),"reminders");
  if(seq!==papaReminders.seq||version!==state.version)return;
  papaReminders.rows=rows;papaReminders.status="ready";
 }catch(e){
  if(seq!==papaReminders.seq||version!==state.version)return;
  if(e.status===401){signout("Please sign in again.");return;}
  papaReminders.status="error";
 }
 if(state.route==="reminders")render();
}
function renderPapaReminders(root){
 const actions=el("div","section-head",button("Back to Today","calendar","button",()=>route("today")),
  button("Refresh","refresh","button",()=>void loadPapaReminders()));
 if(papaReminders.status==="ready")actions.append(button("Add reminder","plus","button primary",()=>openPapaReminder()),button("Test alert sound",null,"button",()=>void enablePapaSound()));
 root.replaceChildren(hero("Reminders","Private to Papa · Bangkok time",true),actions);
 if(papaReminders.status==="ready"){
  const makeRow=row=>{
   const time=typeof row.due_time==="string"?row.due_time.slice(0,5):"";
   const stamp=now(),past=row.due_date<stamp.day||row.due_date===stamp.day&&time&&time<=stamp.time;
   const item=el("article","card papa-reminder",
     el("div","papa-reminder-info",el("strong","",row.title),el("p","muted",showDate(row.due_date)+(time?" · "+time:"")),
     el("span","status"+(row.done?" given":past?" papa-reminder-due":""),row.done?"Done":past?"Due":row.due_date===stamp.day?"Today":"Upcoming")));
   const toggle=button(row.done?"Reopen":"Mark done","check","button",()=>void writePapaReminder(toggle,{...reminderFields(row),done:!row.done},false));
   const edit=button("Edit","note","button",()=>openPapaReminder(row));
   const remove=button("Delete","trash","button",()=>openPapaReminder(row,true));
   item.append(el("div","papa-reminder-actions",toggle,edit,remove));
   return item;
  };
  const pending=papaReminders.rows.filter(x=>!x.done),done=papaReminders.rows.filter(x=>x.done).reverse();
  if(pending.length)root.append(el("div","entries papa-reminder-list",...pending.map(makeRow)));
  else root.append(empty("No pending reminders","Add a personal reminder to get started.","clock"));
  if(done.length)root.append(el("details","card papa-reminder-archive",el("summary","","Completed ("+done.length+")"),el("div","entries papa-reminder-list",...done.map(makeRow))));
  root.append(el("p","muted papa-reminder-foot","Timed reminders alert 12 and 4 hours early while iCare and the paired iPad display are open. The iPad shows no reminder details. Date-only reminders have no alerts."));
 }else if(papaReminders.status==="error")root.append(empty("Reminders couldn’t load","Tap Refresh to try again.","shield"));
 else root.append(empty("Loading reminders","Retrieving your private list.","clock"));
 syncClock();
}
const reminderFields=row=>({id:row.id,revision:row.revision,title:row.title,date:row.due_date,time:row.due_time?.slice(0,5)||null,done:row.done});
async function writePapaReminder(control,fields,deleting,error=null,dialog=null){
 if(!isPapaReminderOwner()||control.disabled)return;
 const version=state.version;control.disabled=true;if(error)error.textContent="";
 try{
  await api(deleting?"papa-reminder-remove":"papa-reminder-save",{method:"POST",data:fields});
  if(version!==state.version)return;
  if(dialog?.open)dialog.close();
  say(deleting?"Reminder deleted.":"Reminder saved.");
  await loadPapaReminders();void pollPapaAlerts();
 }catch(e){
  if(version!==state.version)return;
  if(e.status===401){signout("Please sign in again.");return;}
  const message=e.status===409?"This reminder may have changed. Close this panel if open and tap Refresh.":"Couldn’t save the change. Try again.";
  if(error)error.textContent=message;
  else say(message,true);
  control.disabled=false;
 }
}
function openPapaReminder(row=null,deleting=false){
 if(!isPapaReminderOwner())return;
 const dialog=$("record-dialog");
 if(dialog.open)return;
 if(!row&&!window.crypto?.randomUUID){say("This browser can’t create a reminder securely.",true);return;}
 const fields=row?reminderFields(row):{id:window.crypto.randomUUID(),revision:null,done:false,title:"",date:now().day,time:null};
 const heading=el("h2","",deleting?"Delete reminder?":row?"Edit reminder":"Add reminder");heading.id="record-title";
 const form=el("form","papa-reminder-form");
 const title=input("text","papa-reminder-title",fields.title);title.required=true;title.maxLength=160;
 const date=input("date","papa-reminder-date",fields.date);date.required=true;
 const time=input("time","papa-reminder-time",fields.time||"");
 if(deleting)form.append(el("p","","Remove “"+row.title+"” from your reminders?"));
 else form.append(label("Reminder","note",title),label("Date","calendar",date),label("Bangkok time (optional)","clock",time),el("p","muted","Set a time for alerts 12 hours and 4 hours before."));
 const error=el("p","error");error.setAttribute("role","alert");
 const save=button(deleting?"Delete reminder":"Save reminder",deleting?"trash":"check",deleting?"button danger":"button primary");save.type="submit";
 const cancel=button("Cancel",null,"button",()=>dialog.close());
 form.append(error,el("div","papa-reminder-actions",cancel,save));
 form.addEventListener("submit",event=>{event.preventDefault();void writePapaReminder(save,deleting?fields:{...fields,title:title.value,date:date.value,time:time.value||null},deleting,error,dialog);});
 dialog.replaceChildren(heading,form);dialog.showModal();
}
function render(){
 if(!state.member)return;
 for(const n of document.querySelectorAll("[data-route]")){
  if(n.dataset.route===state.route||(state.route==="progress"&&n.dataset.route==="today"))n.setAttribute("aria-current","page");else n.removeAttribute("aria-current");
 }
 const root=$("workspace");
 if(["calendar","team"].includes(state.route)&&state.scheduleAdmin)return;
 if(state.route==="appointments"&&state.appointmentsEnabled){renderAppointments(root);return;}
 if(state.route==="messages"&&state.messagesEnabled){renderMessages(root);return;}
 if(state.route==="reminders"&&isPapaReminderOwner()){renderPapaReminders(root);return;}
 if(state.route==="notes"&&state.scheduleAdmin){renderNotes(root);return;}
 if(state.route==="progress"){
  root.replaceChildren(hero("Today’s progress",showDate(state.day||now().day)),
   el("div","section-head progress-nav",
    button("Back to medication schedule","calendar","button",()=>route("today")),refreshButton()),
   state.load==="ready"?dayProgress():state.load==="loading"?
    empty("Loading today’s progress","Retrieving today’s medication records.","clock"):
    empty("Progress couldn’t load","Tap Refresh to try again.","shield"));
  syncClock();return;
 }
 const today=state.route==="today";
 const head=hero(today?"Today":"Records",today?showDate(state.day||now().day):"Medication administration history",today);
 const caption=el("div","",el("h2","",today?"Medication schedule":"Administration log"));
 const actions=el("div","hero-inline",refreshButton());
 if(today)actions.append(button("View today’s progress","history","button",()=>route("progress")));
 if(today&&state.scheduleAdmin)actions.prepend(button("Add note","note","button",()=>route("notes")));
 if(today&&isPapaReminderOwner())actions.append(button("Reminders","clock","button papa-reminders-open",()=>route("reminders")));
 if(today&&state.scheduleAdmin){
  const alert=button("Alert iPad","shield","button",()=>void alertFamilyDisplay(alert));
  actions.append(alert);
 }
 if(today&&state.load==="ready"&&state.scheduleAdmin)
  actions.append(button("Manage schedule","calendar","button",showScheduleSettings));
 if(!today&&state.scheduleAdmin&&state.member.role==="papa")actions.append(button("Blood test history","calendar","button",showBloodTestHistory));
 if(!today&&state.load==="ready")actions.prepend(button("Log past dose","plus","button primary",()=>openRecord()));
 const nurseToday=today&&state.member.role==="nurse";
 const section=el("div",nurseToday?"section-head nurse-medication-heading":"section-head",caption,actions);
 if(nurseToday&&state.nurseCartoon)section.append(nurseSchedulePortrait());
 root.replaceChildren(head);
 if(today&&state.member.role==="nurse"&&state.appointmentsEnabled)root.append(el("div","appointment-peek"));
 root.append(section);
 renderAppointmentPeek();
 if(state.load==="loading"){root.append(empty("Loading care workspace","Retrieving the schedule and records.","clock"));syncClock();return;}
 if(state.load!=="ready"){root.append(empty("Care information couldn’t load","No new record can be made until the schedule and history load. "+emptyMessage,"shield"));syncClock();return;}
 if(today){
  const canAdd=canAddExtraMedication();
  const addFallback=()=>{if(canAdd)actions.prepend(extraMedicationAction());};
  if(!state.slots.length){addFallback();root.append(empty("No medications scheduled","There are no schedule entries for this date."));syncClock();return;}
  const pending=state.slots.filter(s=>{const row=recorded(s.id,state.day);return !row||row.voided;});
  if(!pending.length){addFallback();root.append(empty("No doses left to record today","Confirmed doses are in Records.","check"));syncClock();return;}
  const collection=el("div","doses");
  let hasAddAction=false;
  for(const s of pending.sort((a,b)=>hm(a.time).localeCompare(hm(b.time)))){
   const day=state.day,key=requestKey(s.id,day);
   const voided=recorded(s.id,day)?.voided===true, corrected=!voided&&reopened(s.id,day);
   const unknown=state.uncertain.has(key),saving=state.confirming.has(key);
   const heading=el("div","dose-heading",tile("pill","coral"),
    el("div","dose-title",el("time","",hm(s.time)||"Time unavailable"),el("h3","",val(s.label,"Scheduled dose"))),
    status(false,voided?"Record deleted":unknown?"Check status":saving?"Saving…":corrected?"Confirmation undone":""));
   const body=el("div","dose-list",medList(s.items));
   if(unknown)body.append(el("p","meta","Save status is uncertain. Check with your team before logging again."));
   const hasItems=Array.isArray(s.items)&&s.items.length>0;
   const a=el("div","actions");
   if(voided)body.append(el("p","meta","The record was deleted. Check with the care team; this is not a prompt to give the dose again."));
   if(corrected)body.append(el("p","meta","The mistaken confirmation was undone. Verify with the care team before recording a dose."));
   if(!voided&&!unknown&&!saving&&hasItems){
    if(hm(s.time)){
     const confirm=button("Given at "+hm(s.time),"check","button primary",()=>{
      if(corrected||s.oneTime){if(state.day===day&&now().time>=hm(s.time))openRecord(s,{defaultTime:hm(s.time)});}
      else void confirmAtScheduledTime(s,day);
     });
     confirm.dataset.confirmTime=hm(s.time);a.append(confirm);
    }
    const different=button("","clock","icon-button time-log-action",()=>{if(state.day===day&&(!(corrected||s.oneTime)||now().time>=hm(s.time)))openRecord(s);});
    different.setAttribute("aria-label","Log different time");different.title="Log different time";
    if((corrected||s.oneTime)&&hm(s.time))different.dataset.confirmTime=hm(s.time);
    if(canAdd){
     a.classList.add("with-extra-med");
     a.append(el("div","extra-med-group",different,extraMedicationAction()));
     hasAddAction=true;
    }else a.append(different);
   }
   if(s.oneTime&&s.canRemoveExtra&&!recorded(s.id,day)&&!corrected&&!unknown&&!saving){
    const remove=button("","trash","icon-button extra-remove-action",()=>openRemoveExtra(s,day));
    remove.setAttribute("aria-label","Remove one-time dose");remove.title="Remove one-time dose";
    (a.querySelector(".extra-med-group")||a).append(remove);
    a.classList.add("with-extra-remove");
   }
   collection.append(el("article","card dose",heading,body,a.childElementCount?a:null));
  }
  if(!hasAddAction)addFallback();
  root.append(collection);
 } else {
  if(!state.rows.length){root.append(empty("No medication records yet","Confirmed entries will appear here.","history"));syncClock();return;}
  const visible=state.rows.filter(r=>!r.voided);
  if(visible.length)root.append(groupedHistory(visible));
  else root.append(empty("No active medication records","Deleted records are retained for review.","history"));
  const archive=amendmentArchive(state.rows,"dose");if(archive)root.append(archive);
 }

 syncClock();
}

// Use the saved Bangkok administration date and time, not the scheduled
// date or the timestamp when the record was saved.
function confirmationDetails(row){
 const person="Given by "+val(row.givenBy,"Unknown")+" · Confirmed by "+val(row.loggedBy,"Unknown");
 const saved=Date.parse(row.recordedAt||"");
 return el("div","confirmation-details",el("p","meta",person),
  Number.isFinite(saved)?el("p","meta","Confirmation saved: "+noteStamp(row.recordedAt)):null);
}
function groupedHistory(rows){
 const groups=new Map();
 for(const e of rows){
  const raw=val(e.actualDate);
  const parsed=/^\d{4}-\d{2}-\d{2}$/.test(raw)?new Date(raw+"T00:00:00Z"):null;
  const day=parsed&&Number.isFinite(parsed.valueOf())&&parsed.toISOString().slice(0,10)===raw?raw:"";
  if(!groups.has(day))groups.set(day,[]);
  groups.get(day).push(e);
 }
 const days=[...groups.keys()].sort((a,b)=>b.localeCompare(a));
 if(!state.historyOpenDays)state.historyOpenDays=new Set(days.slice(0,1));
 const wrapper=el("div","history-days");
 for(const day of days){
  const group=groups.get(day);
  const entryTime=e=>hm(e.actualTime)||"99:99";
  group.sort((a,b)=>entryTime(a).localeCompare(entryTime(b))||hm(a.scheduledTime).localeCompare(hm(b.scheduledTime))||val(a.id).localeCompare(val(b.id)));
  const section=el("details","card history-day");
  section.open=state.historyOpenDays.has(day);
  section.addEventListener("toggle",()=>{
   if(section.isConnected===false||!state.historyOpenDays)return;
   if(section.open)state.historyOpenDays.add(day);else state.historyOpenDays.delete(day);
  });
  const heading=el("summary","history-day-summary",
   el("span","history-day-date",day?showDate(day):"Administration date unavailable"),
   el("span","history-day-count",group.length+(group.length===1?" entry":" entries")));
  const list=el("div","entries history-entry-list");
  for(const e of group){
   const body=el("div","",el("div","record-title-line",el("h3","",val(e.slotLabel,"Scheduled dose")),amendmentActions(e,"dose")),el("time","",hm(e.actualTime)||"Time unavailable"),
     el("p","meta","Scheduled: "+showDate(e.scheduledDate)+(hm(e.scheduledTime)?" · "+hm(e.scheduledTime):"")),medList(e.items),
     confirmationDetails(e),undoDoseButton(e),e.note?el("p","entry-note",val(e.note)):null,amendmentAudit(e));
   list.append(el("article","card entry",tile("history"),body,status(true,"Given")));
  }
  section.append(heading,list);wrapper.append(section);
 }
 return wrapper;
}

const noteDateFmt=new Intl.DateTimeFormat("en-GB",{timeZone:tz,dateStyle:"medium",timeStyle:"short"});
function noteStamp(value){
 const d=new Date(value);return Number.isFinite(d.valueOf()) ? noteDateFmt.format(d)+" · Bangkok time" : "Time unavailable";
}
async function loadNotes(){
 if(!state.scheduleAdmin)return;
 const v=state.version,r=++state.noteRead;
 state.noteStatus="loading";if(state.route==="notes"||state.route==="progress")render();
 try{
  const res=await api("notes");if(v!==state.version||r!==state.noteRead)return;
  state.notes=dataShape(res,"notes");state.noteStatus="ready";
 }catch(ex){
  if(v!==state.version||r!==state.noteRead)return;
  if(ex.status===401){signout("Your session expired. Sign in again.");return;}
  state.noteStatus="error";
 }
 if(state.route==="notes"||state.route==="progress")render();
}
function renderNotes(root){
 const form=el("form","card note-form");
 const current=now(), when=state.noteWhen||{date:current.day,time:current.time};
 const date=input("date","note-date",when.date),time=input("time","note-time",when.time);
 date.required=time.required=true;date.max=current.day;
 date.disabled=time.disabled=state.noteBusy||Boolean(state.noteRetry);
 const keepWhen=()=>{state.noteWhen={date:date.value,time:time.value};};
 date.addEventListener("input",keepWhen);time.addEventListener("input",keepWhen);
 date.addEventListener("change",keepWhen);time.addEventListener("change",keepWhen);
 const useNow=button("Use current time","clock","button",()=>{
  const current=now();date.value=current.day;time.value=current.time;keepWhen();
 });useNow.disabled=date.disabled;
 const field=el("textarea");field.id="care-note";field.maxLength=1000;field.rows=3;field.required=true;
 field.value=state.noteDraft;field.placeholder="What would you like to note?";
 field.readOnly=state.noteBusy||Boolean(state.noteRetry);
 field.addEventListener("input",()=>{state.noteDraft=field.value;});
 const medication=el("details","note-medication"),medName=input("text","note-med-name",state.noteMedName),
   medAmount=input("text","note-med-amount",state.noteMedAmount);
 medName.maxLength=medAmount.maxLength=120;
 medName.readOnly=medAmount.readOnly=field.readOnly;
 medName.placeholder="Medication name";medAmount.placeholder="Amount";
 medication.open=state.noteMedOpen||Boolean(medName.value||medAmount.value);
 medication.addEventListener("toggle",()=>{if(medication.isConnected!==false)state.noteMedOpen=medication.open;});
 medName.addEventListener("input",()=>{state.noteMedName=medName.value;});
 medAmount.addEventListener("input",()=>{state.noteMedAmount=medAmount.value;});
 medication.append(el("summary","","Add medication (optional)"),
   el("p","muted","This is saved with the note. It won’t mark a dose as given or change the schedule."),
   el("div","fields",label("Medication name","pill",medName),label("Amount","pill",medAmount)));
 const save=el("button","button primary",icon("check"),state.noteBusy?"Saving…":state.noteRetry?"Retry same note":"Save note");
 save.type="submit";save.disabled=state.noteBusy||state.noteChoosing;
 const tip=state.noteRetry?"Save wasn’t confirmed. Retry this same note to avoid a duplicate.":"Medication details are optional.";
 form.append(el("h2","","Add a note"),
   el("div","fields",label("Date (Bangkok)","calendar",date),label("Time (Bangkok)","clock",time)),useNow,
   label("Care note","note",field),medication,notePhotoPicker(),el("p","muted",tip),save);
 form.addEventListener("submit",async event=>{
  event.preventDefault();if(state.noteBusy||state.noteChoosing||!state.scheduleAdmin||!field.value.trim())return;
  const med=medName.value.trim(),amount=medAmount.value.trim();
  if(!state.noteRetry&&Boolean(med)!==Boolean(amount)){say("Enter both medication name and amount, or leave both blank.",true);return;}
  const body=field.value.trim()+(med&&amount?"\n\nMedication details: "+med+" · "+amount:"");
  if(!state.noteRetry&&Array.from(body).length>1000){say("Shorten the note and medication details to 1,000 characters total.",true);return;}
  const v=state.version, payload=state.noteRetry||{id:crypto.randomUUID(),text:body,date:date.value,time:time.value,...(state.notePhotos.length?{photos:state.notePhotos.slice()}: {})};
  state.noteWhen={date:payload.date,time:payload.time};
  state.noteDraft=field.value;state.noteMedName=medName.value;state.noteMedAmount=medAmount.value;
  state.noteBusy=true;state.noteRead++;render();
  try{
   const res=await api("add-note",{method:"POST",data:payload});
   if(v!==state.version)return;
   if(res?.note?.id!==payload.id)throw new ApiError(502);
   clearNoteDraft();state.noteBusy=false;say("Care note saved.");
   void loadNotes();
  }catch(ex){
   if(v!==state.version)return;
   if(ex.status===401){signout("Your session expired. Sign in again.");return;}
   state.noteBusy=false;state.noteRetry=ex.status===0||ex.status>=500?payload:null;
   say(state.noteRetry?"The save could not be confirmed.":"Note not saved. Check the text, date and Bangkok time.",true);
   if(state.route==="notes")render();
  }
 });
 const list=el("div","entries");
 if(state.noteStatus==="loading")list.append(empty("Loading notes","Checking your saved care notes.","note"));
 else if(state.noteStatus==="error")list.append(empty("Notes could not load","Use Refresh notes to try again.","note"));
 else if(!state.notes.some(n=>!n.voided))list.append(empty("No care notes yet","Your notes will appear here.","note"));
 else for(const item of state.notes.filter(n=>!n.voided))list.append(el("article","card entry",tile("note"),el("div","",
   el("div","record-title-line",el("strong","","Care note"),amendmentActions(item,"note")),
   el("p","meta",(item.occurredAt?"Happened ":"Saved ")+noteStamp(item.occurredAt||item.createdAt)),el("p","entry-note",item.text),notePhotoLink(item),
   item.occurredAt?el("small","muted","Saved "+noteStamp(item.createdAt)):null,amendmentAudit(item))));
 root.replaceChildren(hero("Care Notes","Daily updates and observations"),form,
   el("div","section-head",el("h2","","Saved notes"),button("Refresh notes","refresh","button",()=>void loadNotes())),list);
 const archive=amendmentArchive(state.notes,"note");if(archive)root.append(archive);
 syncClock();
}

function notePhotoPicker(){
 const wrap=el("div","note-photo-field"), file=input("file","note-photos-input");
 file.multiple=true;file.accept="image/jpeg,image/png,image/webp";
 file.disabled=state.noteBusy||state.noteChoosing||Boolean(state.noteRetry)||state.notePhotos.length>=3;
 const previews=el("div","note-photo-previews");
 state.notePhotos.forEach((jpeg,i)=>{
  const im=el("img","");im.alt="Attachment "+(i+1);im.src="data:image/jpeg;base64,"+jpeg;
  const remove=button("","trash","icon-button",()=>{state.notePhotos.splice(i,1);render();});
  remove.setAttribute("aria-label","Remove attachment "+(i+1));
  remove.disabled=state.noteBusy||state.noteChoosing||Boolean(state.noteRetry);
  previews.append(el("div","note-photo-thumb",im,remove));
 });
 const selection=label("Add photos (optional)","person",file);
 wrap.append(selection,el("p","muted",state.noteChoosing?"Preparing photos…":state.notePhotos.length+" of 3 photos attached"),previews);
 file.addEventListener("change",async()=>{
  if(file.disabled||state.noteChoosing)return;
  const chosen=Array.from(file.files||[]);
  if(chosen.length+state.notePhotos.length>3){file.value="";say("You can attach up to three photos per note.",true);return;}
  if(!chosen.length)return;
  const v=state.version;state.noteChoosing=true;render();
  try{
   const prepared=[];
   for(const photo of chosen)prepared.push(await careJpeg(photo,false));
   if(v!==state.version)return;
   state.notePhotos.push(...prepared);say();
  }catch(e){if(v===state.version)say(e.message||"Could not open the photo.",true);}
  finally{if(v===state.version){state.noteChoosing=false;if(state.route==="notes")render();}}
 });
 return wrap;
}
function notePhotoLink(note){
 if(!Number.isInteger(note.photoCount)||note.photoCount<1||note.voided)return null;
 return button(note.photoCount===1?"View photo":"View "+note.photoCount+" photos","person","button",()=>void openNotePhotos(note.id));
}
async function openNotePhotos(id){
 const dialog=$("record-dialog"),v=state.version;
 if(dialog.open||!state.scheduleAdmin)return;
 const title=el("h2","","Care note photos");title.id="record-title";
 const gallery=el("div","care-note-gallery",el("p","muted","Loading photos…"));
 const panel=el("div","note-gallery-panel",title,gallery,button("Close",null,"button",()=>dialog.close()));
 dialog.replaceChildren(panel);dialog.showModal();
 try{
  const photos=dataShape(await api("note-photos",{id}),"photos");
  if(v!==state.version||!dialog.contains(panel)||!dialog.open)return;
  gallery.replaceChildren(...photos.slice(0,3).filter(jpeg=>typeof jpeg==="string"&&jpeg.length<=128000&&/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(jpeg)).map((jpeg,i)=>{
   const im=el("img","");im.alt="Care note photo "+(i+1);im.src="data:image/jpeg;base64,"+jpeg;return im;
  }));
  if(!gallery.childElementCount)gallery.append(el("p","muted","No photos attached."));
 }catch(e){if(v===state.version&&dialog.contains(panel)){
  if(e.status===401){signout("Your session expired. Sign in again.");return;}
  gallery.replaceChildren(el("p","muted","The photos couldn’t load."));
 }}
}
function dayOffset(day,amount){
 return new Date(Date.parse(day+"T00:00:00Z")+amount*86400000).toISOString().slice(0,10);
}
const planTypes={nurse:"Nurse",pt:"Physical therapy",ot:"Occupational therapy",appointment:"Appointment"};
function nurseSchedulePortrait(){
 return el("span","schedule-portrait",portraitImage(state.member.name,state.nurseCartoon));
}
async function loadNurseCartoon(){
 if(!state.appointmentsEnabled||state.member?.role!=="nurse")return;
 const v=state.version,read=++state.nursePhotoRead;
 try{
  const {jpeg}=await api("nurse-cartoon");
  if(v!==state.version||read!==state.nursePhotoRead||!(jpeg===null||(typeof jpeg==="string"&&jpeg.length<=24000&&/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(jpeg))))return;
  if(jpeg===state.nurseCartoon)return;
  state.nurseCartoon=jpeg;
  const heading=$("workspace").querySelector(".nurse-medication-heading");
  if(heading){heading.querySelector(".schedule-portrait")?.remove();if(jpeg)heading.append(nurseSchedulePortrait());}
 }catch{/* An optional portrait must not block sign-in. */}
}
function appointmentWhen(a){
 return showDate(a.day)+" · "+(hm(a.starts)?hm(a.starts)+(hm(a.ends)?"–"+hm(a.ends):""):"Time not set");
}
function appointmentDue(a,instant=clockAnchor?clockAnchor.server+Math.max(0,performance.now()-clockAnchor.received):Date.now()){
 const cutoff=hm(a.ends)||hm(a.starts);
 return !a.completedAt&&!!hm(a.starts)&&!!cutoff&&Date.parse(a.day+"T"+cutoff+":00+07:00")<=instant;
}
function appointmentCompletion(a){
 return "Done"+(a.completedBy?" · "+a.completedBy:"");
}
function upcomingAppointment(){
 return state.appointments.find(a=>!a.completedAt&&!appointmentDue(a));
}
const calendarCompletionButtons=new WeakMap();
function syncCalendarDone(){
 for(const control of $("workspace").querySelectorAll(".calendar-mark-done")){
  const a=calendarCompletionButtons.get(control);
  if(a)control.hidden=!appointmentDue(a);
 }
}
async function markAppointmentDone(a,control){
 const refresh=()=>state.route==="calendar"?loadCalendar():loadAppointments();
 if(control.disabled||!appointmentDue(a))return;
 const v=state.version;
 control.disabled=true;
 try{
  const out=await api("complete-appointment",{method:"POST",data:{id:a.id,revision:a.revision}});
  if(v!==state.version)return;
  if(out.done!==true)throw new ApiError(502);
  say("Appointment marked Done.");
  await refresh();
 }catch(error){
  if(v!==state.version)return;
  if(error.status===401){signout("Your session expired. Sign in again.");return;}
  say(error.code==="appointment_not_due"?"Done is available once the scheduled time has passed.":"Couldn’t verify the change. Refresh before trying again.");
  if(error.status===409)void refresh();
 }finally{control.disabled=false;}
}
function renderAppointmentPeek(){
 const target=$("workspace").querySelector(".appointment-peek");
 if(!target)return;
 const a=state.appointmentStatus==="ready"?upcomingAppointment():null;
 const due=state.appointmentStatus==="ready"?state.appointments.filter(a=>appointmentDue(a)).length:0;
 const detail=due?due+(due===1?" appointment to mark Done":" appointments to mark Done"):a?appointmentWhen(a)+" · "+a.label:
  state.appointmentStatus==="ready"?"Nothing upcoming is listed":
  state.appointmentStatus==="error"?"Open to try again":"Checking the calendar…";
 if(target.dataset.appointmentDetail===detail&&target.firstChild)return;
 target.dataset.appointmentDetail=detail;
 const b=button("",null,"appointment-shortcut",()=>route("appointments"));
 b.append(icon("calendar"),el("span","",el("strong","","Upcoming appointments"),el("small","",detail)),el("span","appointment-arrow","›"));
 b.lastChild.setAttribute("aria-hidden","true");target.replaceChildren(b);
}
async function loadAppointments(){
 if(!state.appointmentsEnabled||!state.member)return;
 const v=state.version,r=++state.appointmentRead;
 const update=()=>{
  if(state.route==="appointments")render();
  else if(state.route==="today")renderAppointmentPeek();
 };
 state.appointmentStatus="loading";update();
 try{
  const data=await api("appointments");
  if(v!==state.version||r!==state.appointmentRead)return;
  state.appointments=dataShape(data,"events");state.appointmentMore=data.more===true;state.appointmentStatus="ready";
 }catch(error){
  if(v!==state.version||r!==state.appointmentRead)return;
  if(error.status===401){signout("Your session expired. Sign in again.");return;}
  state.appointments=[];state.appointmentMore=false;state.appointmentStatus="error";
 }
 update();
}
function renderAppointments(root){
 const actions=el("div","hero-inline",button("Refresh","refresh","button",()=>void loadAppointments()));
 if(state.appointmentStatus==="ready")actions.prepend(button("Add appointment","plus","button primary",()=>appointmentEditor()));
 if(state.scheduleAdmin)actions.append(button("Back to calendar","calendar","button",()=>route("calendar")));
 const title=el("div","section-head",el("h2","","Today & upcoming"),actions);
 root.replaceChildren(hero("Appointments","Dates and times are in Bangkok time",true),title);
 if(state.appointmentStatus!=="ready"){
  root.append(state.appointmentStatus==="error"?empty("Appointments couldn’t load","Tap Refresh to try again.","calendar"):
   empty("Checking the calendar","Loading upcoming appointments.","calendar"));
 }else if(!state.appointments.length){
  root.append(empty("No upcoming appointments listed","New appointments will appear here.","calendar"));
 }else{
  const groups=[["Ready to mark Done",state.appointments.filter(a=>appointmentDue(a))],
   ["Upcoming",state.appointments.filter(a=>!a.completedAt&&!appointmentDue(a))],
   ["Completed today",state.appointments.filter(a=>a.completedAt)]];
  for(const [label,events] of groups){
   if(!events.length)continue;
   const list=el("ul","appointment-list");
   for(const a of events){
    const chip=el("span","appointment-type",planTypes[a.kind]||"Appointment");chip.dataset.kind=a.kind;
    let controls=null;
    if(a.completedAt)controls=el("span","appointment-complete",icon("check"),appointmentCompletion(a));
    else if(appointmentDue(a)){
     const done=button("Done","check","button primary",()=>void markAppointmentDone(a,done));
     done.setAttribute("aria-label","Mark "+a.label+" Done");
     controls=el("div","appointment-actions",done);
    }else if(a.editable===true)controls=el("div","appointment-actions",
     button("Edit","pencil","button",()=>appointmentEditor(a)),button("Delete","trash","button",()=>appointmentEditor(a,true)));
    list.append(el("li","card appointment-row",el("div","",chip,el("h3","",a.label),el("p","muted",appointmentWhen(a))),controls));
   }
   root.append(el("section","appointment-group",el("h3","",label),list));
  }
  root.dataset.appointmentDue=state.appointments.filter(a=>appointmentDue(a)).map(a=>a.id).join(",");
  if(state.appointmentMore)root.append(el("p","muted","Showing the next 60 appointments."));
 }
 syncClock();
}
function appointmentEditor(a,cancel=false){
 const d=$("record-dialog"),v=state.version;
 if(d.open||!state.appointmentsEnabled||state.route!=="appointments"||(a&&a.editable!==true))return;
 const name=input("text","appointment-title",a?.label||"");name.required=true;name.maxLength=120;
 const date=input("date","appointment-date",a?.day||now().day);date.min=now().day;date.required=true;
 const time=input("time","appointment-time",hm(a?.starts));time.required=true;
 const end=input("time","appointment-end",hm(a?.ends));
 const kind=el("select","");kind.id="appointment-kind";
 for(const k of ["appointment","pt","ot"]){const o=el("option","",planTypes[k]);o.value=k;kind.append(o);}
 kind.value=a?.kind||"appointment";
 const error=el("p","error");error.setAttribute("role","alert");error.hidden=true;
 const submit=el("button","button primary",cancel?"Delete appointment":"Save appointment");submit.type="submit";
 const close=button(cancel?"Keep appointment":"Cancel",null,"button",()=>d.close());
 const form=el("form","",el("h2","",cancel?"Delete this appointment?":a?"Edit appointment":"Add appointment"));
 if(cancel)form.append(el("p","",a.label+" · "+appointmentWhen(a)),el("p","muted","It will no longer appear on the care team’s calendar."));
 else form.append(label("Appointment title","calendar",name),label("Type","calendar",kind),
  label("Date (Bangkok)","calendar",date),el("div","fields",label("Start time","clock",time),label("End time (optional)","clock",end)));
 form.append(error,el("div","actions",close,submit));d.replaceChildren(form);
 form.addEventListener("submit",async e=>{
  e.preventDefault();if(submit.disabled)return;error.hidden=true;
  if(!cancel&&end.value&&end.value<=time.value){error.textContent="End time must be after the start time.";error.hidden=false;return;}
  const data={operation:cancel?"cancel":a?"edit":"add",...(a?{id:a.id,revision:a.revision}:{}),
   ...(cancel?{}:{label:name.value,kind:kind.value,day:date.value,starts:time.value,ends:end.value||null})};
  submit.disabled=true;close.disabled=true;
  try{
   await api("save-appointment",{method:"POST",data});
   if(v!==state.version)return;
   if(d.open)d.close();say(cancel?"Appointment deleted from the calendar.":"Appointment saved.");
   await loadAppointments();
  }catch(ex){
   if(v!==state.version)return;
   if(ex.status===401){signout("Your session expired. Sign in again.");return;}
   error.textContent=ex.code==="appointment_duplicate"?"An appointment with those details already exists.":
    ex.status===409?"This appointment changed or you don’t have permission. Close this window and refresh.":
    ex.status===400?"Enter a title, a valid Bangkok date and time, and an optional end time after the start.":"Couldn’t confirm this change. Refresh the appointment list before trying again.";
   error.hidden=false;
  }finally{submit.disabled=false;close.disabled=false;}
 });
 d.showModal();(cancel?close:name).focus();
}
function portraitImage(name,jpeg){
 const initials=name.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]||"").join("").toLocaleUpperCase();
 if(jpeg&&/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(jpeg)&&jpeg.length<=24000){
  const im=el("img","nurse-portrait");im.alt="";im.src="data:image/jpeg;base64,"+jpeg;return im;
 }
 return el("span","nurse-portrait initials",initials||"?");
}
function portraitControl(name,title,person){
 const therapist=person&&["pt","ot"].includes(person.role);
 const subject=therapist?"therapist":"nurse";
 const avatar=el("span","nurse-avatar",portraitImage(name));
 const caption="Edit "+subject+" photo for "+name;
 const photo=button("",therapist?"camera":"pencil","icon-button",()=>openCalendarPhoto(name,avatar.dataset.hasPhoto==="yes",therapist?person:null));
 photo.title=caption;photo.setAttribute("aria-label",caption);
 photo.disabled=true;
 const v=state.version, location=state.route;
 void api(therapist?"therapist-photo":"calendar-photo",therapist?{id:person.id}:{name}).then(({jpeg})=>{
  if(v!==state.version||state.route!==location)return;
  if(jpeg){avatar.replaceChildren(portraitImage(name,jpeg));avatar.dataset.hasPhoto="yes";}
 }).catch(()=>{}).finally(()=>{photo.disabled=false;});
 return el("div","plan-nurse",avatar,title,photo);
}
function planRows(rows,emptyText,{portraits=true}={}){
 if(!rows.length)return el("p","muted",emptyText);
 const list=el("ul","care-plan-rows");
 for(const row of rows){
  const name=val(row.label,"Unnamed plan"),title=el("div","",el("strong","",name),el("small","muted",planTypes[row.kind]||"Plan"));
  const lead=row.kind==="nurse"&&portraits?portraitControl(name,title):title;
  let result=null;
  if(row.completedAt)result=el("span","appointment-complete",icon("check"),appointmentCompletion(row));
  else if(state.appointmentsEnabled&&state.route==="calendar"&&["appointment","pt","ot"].includes(row.kind)&&uuidLink.test(row.id||"")&&Number.isInteger(row.revision)&&hm(row.starts)){
   result=button("Done","check","button primary calendar-mark-done",()=>void markAppointmentDone(row,result));
   result.setAttribute("aria-label","Mark "+name+" Done");
   calendarCompletionButtons.set(result,row);result.hidden=!appointmentDue(row);
  }
  list.append(el("li","",lead,el("div","calendar-plan-status",result,el("span","plan-hours",hm(row.starts)?
   hm(row.starts)+(hm(row.ends)?"–"+hm(row.ends):""):"Hours not provided"))));
 }
 return list;
}
async function careJpeg(file,crop=true){
 if(!file||!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>12000000)
  throw Error("Choose a JPEG, PNG, or WebP image under 12 MB.");
 const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});
 const im=await new Promise((resolve,reject)=>{const pic=new Image();pic.onload=()=>resolve(pic);pic.onerror=reject;pic.src=data;});
 const side=Math.min(im.naturalWidth,im.naturalHeight);
 if(!side)throw Error("Choose a readable image.");
 const out=document.createElement("canvas");
 const scale=Math.min(1,720/Math.max(im.naturalWidth,im.naturalHeight));
 out.width=crop?128:Math.max(1,Math.round(im.naturalWidth*scale));
 out.height=crop?128:Math.max(1,Math.round(im.naturalHeight*scale));
 const ctx=out.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,out.width,out.height);
 if(crop)ctx.drawImage(im,(im.naturalWidth-side)/2,(im.naturalHeight-side)/2,side,side,0,0,128,128);
 else ctx.drawImage(im,0,0,out.width,out.height);
 const max=crop?24000:128000;
 for(const quality of [0.84,0.72,0.60,0.45,0.30]){
  const jpeg=out.toDataURL("image/jpeg",quality).split(",")[1];
  if(jpeg&&jpeg.length<=max)return jpeg;
 }
 throw Error("That image is too detailed. Try a smaller photo.");
}
function openCalendarPhoto(name,hasPhoto,person){
 const subject=person?"Therapist":"Nurse";
 const dialog=$("record-dialog"),v=state.version, location=state.route;
 if(dialog.open||!["calendar","team"].includes(location)||!state.scheduleAdmin||(person&&location!=="team"))return;
 const title=el("h2","",subject+" photo");title.id="record-title";
 const file=input("file","calendar-portrait");file.accept="image/jpeg,image/png,image/webp";
 const error=el("p","error");error.setAttribute("role","alert");error.hidden=true;
 const save=el("button","button primary","Save photo");save.type="submit";
 const cancel=button("Cancel",null,"button",()=>dialog.close());
 let busy=false;
 const active=()=>v===state.version&&state.route===location&&dialog.open&&dialog.contains(file);
 const change=async remove=>{
  if(busy||!active())return;
  busy=true;save.disabled=true;error.hidden=true;
  try{
   let jpeg=null;
   if(!remove)try{jpeg=await careJpeg(file.files[0]);}
   catch(e){throw new ApiError(400,e.message||"Choose a readable image.");}
   if(!active())return;
   const out=await api(person?"save-therapist-photo":"save-calendar-photo",{method:"POST",data:person?{id:person.id,jpeg}:{name,jpeg}});
   if(!active())return;
   if(!out.saved)throw new ApiError(502);
   dialog.close();say(subject+(remove?" photo removed.":" photo saved."));
   if(state.route==="calendar")void loadCalendar();
   if(state.route==="team")void loadDirectory();
  }catch(e){
   if(!active())return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   error.textContent=e.status===400?e.code||"Check the image.":e.status===404?"This profile is no longer available. Refresh Care Team.":"The change could not be verified. Refresh before retrying.";
   error.hidden=false;
  }finally{busy=false;save.disabled=false;}
 };
 const remove=hasPhoto?button("Remove photo","trash","button",()=>void change(true)):null;
 const form=el("form","",title,el("p","",name),el("p","muted",person?"Private photo. It appears beside this therapist in Papa’s Care Team.":"Private photo. It appears in Care Team, on the calendar, and on that nurse’s own screen."),
  label("Choose photo","person",file),error,el("div","actions",cancel,remove,save));
 form.addEventListener("submit",e=>{e.preventDefault();void change(false);});
 dialog.replaceChildren(form);dialog.showModal();
}
async function loadCalendar(month){
 if(!state.scheduleAdmin||state.route!=="calendar")return;
 const root=$("workspace"),v=state.version,r=++state.calendarRead;
 const current=()=>v===state.version&&r===state.calendarRead&&state.route==="calendar";
 const requestDay=now().day;
 const newDay=!!state.calendarDay&&state.calendarDay!==requestDay;
 state.calendarLoading=true;
 const show=month||(!newDay&&state.calendarMonth)||requestDay.slice(0,7)+"-01";
 const banner=hero("Care calendar","Nurse shifts and appointments · Bangkok time");
 const tomorrowBox=el("section","card care-plan-card");
 const gridCard=el("section","card care-plan-card");
 const dayCard=el("section","card care-plan-card calendar-day-card");
 const details=el("div","calendar-day-details");
 dayCard.append(details);
 root.replaceChildren(banner,dayCard,gridCard,tomorrowBox);
 details.append(el("h2","","Today"),el("p","muted","Loading calendar…"));
 tomorrowBox.hidden=true;
 syncClock();
 try{
  const data=await api("calendar",{date:show});
  if(!current())return;
  if(data.month!==show||!/^\d{4}-\d{2}-\d{2}$/.test(data.tomorrow))throw new ApiError(502);
  const events=dataShape(data,"events"),next=dataShape(data,"tomorrowEvents");
  state.calendarMonth=show;
  state.calendarDay=dayOffset(data.tomorrow,-1);
  tomorrowBox.hidden=false;
  tomorrowBox.replaceChildren(el("h2","","Tomorrow"),
   el("p","muted",showDate(data.tomorrow)),
   planRows(next,"No nurse or appointment listed."),
   el("p","muted plan-only","Planned schedule only. Check-ins and alerts aren’t active."));
  const start=new Date(show+"T00:00:00Z"), labelMonth=new Intl.DateTimeFormat("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
  const nextMonth=delta=>new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+delta,1)).toISOString().slice(0,10);
  const prev=button("‹",null,"button",()=>void loadCalendar(nextMonth(-1)));
  const forward=button("›",null,"button",()=>void loadCalendar(nextMonth(1)));
  prev.setAttribute("aria-label","Previous month");forward.setAttribute("aria-label","Next month");
  prev.disabled=show<="2000-01-01";forward.disabled=show>="2099-12-01";
  const grid=el("div","month-grid");
  const count=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
  const cells=[];
  for(const name of ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"])grid.append(el("span","weekday",name));
  for(let i=0;i<(start.getUTCDay()+6)%7;i++)grid.append(el("span","month-gap"));
  const renderDay=(day,userSelected=false)=>{
   state.calendarSelected=day;
   for(const [cell,iso] of cells)cell.setAttribute("aria-pressed",String(iso===day));
   const isToday=day===state.calendarDay;
   details.replaceChildren(el("h2","",isToday?"Today":showDate(day)));
   if(isToday)details.append(el("p","muted",showDate(day)));
   details.append(planRows(events.filter(x=>x.day===day),"No shift or appointment listed."));
   if(userSelected&&dayCard.getBoundingClientRect().top<($("app-shell").querySelector(".top")?.offsetHeight||0)+8)
    dayCard.scrollIntoView({block:"start"});
  };
  for(let k=0;k<count;k++){
   const day=dayOffset(show,k),filled=events.some(x=>x.day===day);
   const cell=button(String(k+1),null,"button day-cell"+(filled?" has-plan":""),()=>renderDay(day,true));
   cell.setAttribute("aria-label",showDate(day)+(filled?", plans listed":", no plans listed"));
   if(filled)cell.append(el("span","plan-dot"));
   cells.push([cell,day]);grid.append(cell);
  }
  const yyyymm=show.slice(0,7);
  const initial=!newDay&&state.calendarSelected.startsWith(yyyymm)?state.calendarSelected:
    state.calendarDay.startsWith(yyyymm)?state.calendarDay:show;
  if(state.appointmentsEnabled)dayCard.append(button("Manage appointments","calendar","button",()=>route("appointments")));
  gridCard.append(el("div","calendar-month-head",prev,el("h2","",labelMonth.format(start)),forward),grid);
  renderDay(initial);
 }catch(e){
  if(!current())return;
  if(e.status===401){signout("Your session expired. Sign in again.");return;}
  details.replaceChildren(el("h2","","Calendar unavailable"),el("p","muted","No coverage has been inferred."),
   button("Retry","refresh","button",()=>void loadCalendar(show)));
  gridCard.hidden=true;tomorrowBox.hidden=true;
  state.calendarDay=requestDay;
 }finally{if(v===state.version&&r===state.calendarRead)state.calendarLoading=false;}
}
const teamRoles={nurse:"Nurses",pt:"Physical therapists",ot:"Occupational therapists"};
async function loadDirectory(){
 if(!state.scheduleAdmin||state.route!=="team")return;
 const root=$("workspace"),v=state.version,r=++state.teamRead;
 const current=()=>v===state.version&&r===state.teamRead&&state.route==="team";
 const list=el("section","entries",el("p","muted","Loading the care team…"));
 root.replaceChildren(hero("Care Team","Private directory"),list);
 syncClock();
 try{
  const people=dataShape(await api("directory"),"people");
  if(!current())return;
  const sectionFor=(kind,heading,rows)=>{
   const group=el("section","card care-plan-card",el("div","section-head",el("h2","",heading),
    button("Add","plus","button",()=>openDirectoryEditor("add",null,kind))));
   const entries=el("ul","care-plan-rows");group.append(entries);
   if(!rows.length)entries.append(el("li","",el("span","muted","No one added yet.")));
   for(const person of rows){
    const edit=button("","pencil","icon-button",()=>openDirectoryEditor("edit",person));
    const remove=button("","trash","icon-button",()=>openDirectoryEditor("archive",person));
    edit.setAttribute("aria-label","Edit "+person.name);remove.setAttribute("aria-label","Remove "+person.name);
    const pin=kind==="nurse"&&state.staffPinAdmin?button("Set / Reset PIN","shield","button",()=>openStaffPin(person)):null;
    const portal=kind!=="nurse"&&state.messagesEnabled?button("","note","icon-button",()=>openTherapistLink(person)):null;
    if(portal){portal.title="Manage message link";portal.setAttribute("aria-label","Message link for "+person.name);}
    const name=el("strong","",person.name);
    entries.append(el("li","team-listing",portraitControl(person.name,name,person),
     el("div","record-title-line team-listing-actions",pin,portal,edit,remove)));
   }
   return group;
  };
  list.replaceChildren(el("p","muted","Use Set / Reset PIN to enable a nurse’s sign-in or replace an existing PIN."),
   ...Object.entries(teamRoles).map(([kind,heading])=>sectionFor(kind,heading,people.filter(x=>x.role===kind&&!x.archived))));
  if(state.staffPinAdmin){
   const notices=el("section","card care-plan-card",el("p","muted","Checking sign-in messages…"));
   notices.id="staff-signins";notices.setAttribute("aria-live","polite");list.prepend(el("section","card care-plan-card",el("div","section-head",el("h2","","Nurse sign-in link"),
    button("Share link","person","button",()=>void openStaffLink()))),notices);void staffSignins();
  }
  list.prepend(el("section","card care-plan-card",el("div","section-head",el("h2","","Family Display"),
   button("Set up iPad","shield","button",()=>void openFamilyDisplay())),
   el("p","muted","A read-only screen for medication times, recorded status and appointments.")));
  const old=people.filter(x=>x.archived);
  if(old.length){
   const archived=el("details","card care-plan-card",el("summary","","Removed listings ("+old.length+")"));
   const items=el("ul","care-plan-rows");archived.append(items);
   for(const person of old)items.append(el("li","",el("strong","",person.name),
    button("Restore",null,"button",()=>openDirectoryEditor("restore",person))));
   list.append(archived);
  }
 }catch(e){
  if(!current())return;
  if(e.status===401){signout("Your session expired. Sign in again.");return;}
  list.replaceChildren(el("p","error","The care team could not load."),button("Retry","refresh","button",()=>void loadDirectory()));
 }
}
async function nurseQrCanvas(link){
 const {default:generator}=await import("./qrcode-4445225.mjs");
 const qr=generator(0,"M");qr.addData(link,"Byte");qr.make();
 const count=qr.getModuleCount(),quiet=4,scale=8;
 const canvas=el("canvas","nurse-link-qr");
 canvas.setAttribute("role","img");
 canvas.setAttribute("aria-label","QR code for the private nurse sign-in link");
 canvas.width=canvas.height=(count+quiet*2)*scale;
 const c=canvas.getContext("2d");
 if(!c)throw Error("Unable to draw QR code");
 c.fillStyle="#fff";c.fillRect(0,0,canvas.width,canvas.height);
 c.fillStyle="#121212";
 for(let row=0;row<count;row++)for(let col=0;col<count;col++)
  if(qr.isDark(row,col))c.fillRect((col+quiet)*scale,(row+quiet)*scale,scale,scale);
 return canvas;
}
async function openStaffLink(){
 if(!state.staffPinAdmin)return;
 const dialog=$("record-dialog"),v=state.version;
 if(dialog.open)return;
 const title=el("h2","","Share nurse sign-in");title.id="record-title";
 const field=input("url","share-nurse-url");field.readOnly=true;
 const msg=el("p","muted","Getting the link…");msg.setAttribute("role","status");
 const copy=button("Copy link","check","button primary",async()=>{
  try{await navigator.clipboard.writeText(field.value);msg.textContent="Link copied.";}
  catch{field.focus();field.select();msg.textContent="Select and copy the link above.";}
 });
 copy.disabled=true;
 const open=el("a","button","Open nurse sign-in");open.hidden=true;
 open.target="_blank";open.rel="noopener noreferrer";
 const rotate=button("Replace link","refresh","button",()=>{
  if(rotate.dataset.confirm!=="1"){rotate.dataset.confirm="1";msg.textContent="Replace again to turn off the old link.";return;}
  void get(true);
 });
 rotate.disabled=true;
 const qrArea=el("figure","nurse-qr-wrap");qrArea.hidden=true;
 let qrTicket=0;
 const panel=el("div","note-gallery-panel",title,el("p","muted","Share only with your nurses. The link lists all active nurses. Nurses need their own PIN to sign in."),
  qrArea,label("Nurse link","person",field),msg,el("div","actions",copy,open,rotate,button("Close",null,"button",()=>dialog.close())));
 dialog.replaceChildren(panel);dialog.showModal();
 dialog.addEventListener("close",()=>{if(dialog.contains(panel)){qrTicket++;dialog.replaceChildren();}},{once:true});
 async function get(rotateLink){
  const ticket=++qrTicket;
  qrArea.hidden=true;qrArea.replaceChildren();field.value="";
  copy.disabled=rotate.disabled=true;open.hidden=true;
  try{
   const data=await api("make-staff-picker",{method:"POST",data:{rotate:rotateLink}});
   if(v!==state.version||!dialog.contains(panel))return;
   if(!/^[0-9a-f-]{36}$/i.test(data.code||""))throw new ApiError(502);
   field.value=location.origin+"/?staff=1#nurse-list="+data.code;
   open.href=field.value;open.hidden=false;
   msg.textContent=rotateLink?"New link ready. The old name picker no longer works.":"Copy this link to share it.";
   copy.disabled=rotate.disabled=false;rotate.dataset.confirm="";
   const link=field.value;
   try{
    const canvas=await nurseQrCanvas(link);
    if(v!==state.version||ticket!==qrTicket||!dialog.open||!dialog.contains(panel)||field.value!==link)return;
    qrArea.replaceChildren(canvas,el("figcaption","muted","Scan with your phone camera, select your name, and enter your PIN."));
    qrArea.hidden=false;
   }catch{}
  }catch(e){
   if(v!==state.version)return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   msg.textContent="The nurse link couldn’t load. Close and try again.";
  }
 }
 await get(false);
}
function openStaffPin(person){
 const dialog=$("record-dialog"),v=state.version;
 if(dialog.open||!state.staffPinAdmin||person.role!=="nurse")return;
 const title=el("h2","","Set / Reset PIN for "+person.name);title.id="record-title";
 const makeField=id=>{
  const e=input("password",id);e.inputMode="numeric";e.autocomplete="new-password";
  e.maxLength=6;e.pattern="[0-9]{6}";e.required=true;return e;
 };
 const pin=makeField("nurse-pin"),again=makeField("repeat-nurse-pin");
 const msg=el("p","error");msg.setAttribute("role","alert");msg.hidden=true;
 const save=el("button","button primary","Save new PIN");save.type="submit";
 const close=button("Cancel",null,"button",()=>dialog.close());
 const form=el("form","",title,
  el("p","muted","This replaces any existing PIN for future sign-ins. Choose a different six-digit PIN for each nurse and share it privately. The old PIN isn’t needed or shown."),
  label("Six-digit PIN","shield",pin),label("Repeat PIN","shield",again),
  msg,el("div","actions",close,save));
 form.addEventListener("submit",async e=>{
  e.preventDefault();if(save.disabled)return;
  msg.hidden=true;
  if(pin.value!==again.value){msg.textContent="The two PINs don’t match.";msg.hidden=false;return;}
  save.disabled=true;close.disabled=true;
  try{
   const data={id:person.id,pin:pin.value,replace:true};
   const result=await api("set-staff-pin",{method:"POST",data});
   if(v!==state.version)return;
   if(result.created!==true&&result.reset!==true)throw new ApiError(502);
   dialog.close();say(result.reset?person.name+"’s PIN was reset. Share the new PIN privately.":person.name+" can now sign in as Nurse using the PIN you set.");
  }catch(e){
   if(v!==state.version)return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   msg.textContent=e.status===409?"The PIN couldn’t be replaced. Check that the nurse’s listing still uses her original sign-in name.":
    e.status===400?"Choose a different six-digit PIN. Common patterns are not accepted.":
    "The PIN change couldn’t be verified. Check whether the nurse can sign in before trying again.";
   msg.hidden=false;
  }finally{pin.value=again.value="";save.disabled=false;close.disabled=false;}
 });
 dialog.replaceChildren(form);dialog.showModal();pin.focus();
}
function openDirectoryEditor(operation,person,kind){
 const dialog=$("record-dialog");
 if(dialog.open||!state.scheduleAdmin)return;
 const edit=operation==="add"||operation==="edit",v=state.version;
 const verb={add:"Add",edit:"Edit",archive:"Remove",restore:"Restore"}[operation];
 const title=el("h2","",verb+" care team member");title.id="record-title";
 const name=input("text","directory-name",person?.name||"");name.required=true;name.maxLength=80;
 const role=el("select","");role.id="directory-role";
 for(const [key,heading] of Object.entries(planTypes))if(key!=="appointment"){
  const option=el("option","",heading);option.value=key;role.append(option);
 }
 role.value=person?.role||kind;
 const message=el("p","error");message.setAttribute("role","alert");message.hidden=true;
 const commit=el("button","button primary",edit?"Save":verb);commit.type="submit";
 const close=button("Cancel",null,"button",()=>dialog.close());
 const form=el("form","",title,edit?label("Name","person",name):el("p","",verb+" "+person.name+" in the directory?"),
  edit?label("Role","person",role):null,el("p","muted","This does not change anyone’s login or scheduled shifts."),
  message,el("div","actions",close,commit));
 form.addEventListener("submit",async e=>{
  e.preventDefault();if(commit.disabled)return;
  commit.disabled=true;message.hidden=true;
  try{
   const data={operation,...(person?{id:person.id,revision:person.revision}:{}),...(edit?{name:name.value.trim(),role:role.value}:{})};
   const result=await api("save-directory",{method:"POST",data});
   if(v!==state.version||!result.person)return;
   if(dialog.contains(form)&&dialog.open)dialog.close();
   say("Care team updated.");void loadDirectory();
  }catch(e){
   if(v!==state.version)return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   message.hidden=false;
   message.textContent=e.code==="duplicate_person"?"That name already exists in this role.":
     e.code==="directory_conflict"?"The listing changed. Close this window and refresh the list.":
     e.status===400?"Check the name and role.":"The save couldn’t be verified. Close this window and check the list before trying again.";
   if(e.code==="duplicate_person"||e.status===400)commit.disabled=false;
   else close.addEventListener("click",()=>void loadDirectory(),{once:true});
  }
 });
 dialog.replaceChildren(form);dialog.showModal();if(edit)name.focus();
}
let familyAlertBusy=false;
async function alertFamilyDisplay(control){
 if(familyAlertBusy||!state.scheduleAdmin||state.member?.role!=="papa")return;
 const v=state.version;familyAlertBusy=true;control.disabled=true;
 try{
  const data=await api("display-manage",{method:"POST",data:{mode:"alert"}});
  if(v!==state.version)return;
  if(data?.queued===true)say("Alert sent to the paired iPad. Delivery hasn’t been confirmed.");
  else if(data?.queued===false)say("No iPad is paired. Set one up in Care Team → Family Display.",true);
  else throw new ApiError(502);
 }catch(e){
  if(v!==state.version)return;
  if(e.status===401){signout("Your session expired. Sign in again.");return;}
  say("Couldn’t verify the iPad alert. Contact someone directly if it’s urgent.",true);
 }finally{familyAlertBusy=false;control.disabled=false;}
}
async function openFamilyDisplay(){
 const dialog=$("record-dialog"),v=state.version;
 if(dialog.open||!state.scheduleAdmin)return;
 const title=el("h2","","Family Display");title.id="record-title";
 const fields=el("div"),status=el("p","muted"),qrBox=el("div");status.setAttribute("role","status");
 const active=()=>v===state.version&&dialog.open&&dialog.contains(title);
 const code=input("text","display-setup-code");code.readOnly=true;code.autocomplete="off";
 const wrap=label("One-time pairing code","shield",code);wrap.hidden=true;
 const copy=button("Copy code","check","button",async()=>{
  try{await navigator.clipboard.writeText(code.value);if(active())status.textContent="Code copied. Paste it on the iPad.";}
  catch{code.select();if(active())status.textContent="Select and copy the displayed code.";}
 });copy.hidden=true;
 let busy=false;
 const make=button("Create pairing code","plus","button primary",()=>void change("pair"));
 const revoke=button("Disconnect paired iPad","trash","button",()=>{
  if(window.confirm("Disconnect the iPad and cancel any unused pairing code?"))void change("revoke");
 });
 const close=button("Close",null,"button",()=>dialog.close());
 async function change(mode){
  if(busy||!active())return;
  busy=true;make.disabled=revoke.disabled=true;
  if(mode!=="status"){code.value="";wrap.hidden=copy.hidden=true;qrBox.replaceChildren();}
  status.textContent="Checking the display…";
  try{
   const data=await api("display-manage",{method:"POST",data:{mode}});
   if(!active())return;
   if(mode==="pair"){
    if(!/^[0-9a-f]{16}$/.test(data?.code||""))throw new ApiError(502);
    code.value=data.code;wrap.hidden=copy.hidden=false;status.textContent="Scan with the iPad Camera within 10 minutes. Pairing a new iPad replaces the old one.";
    const link=new URL("/display/",location.origin);link.hash="pair="+data.code;
    try{
     const qr=await nurseQrCanvas(link.href);
     qr.setAttribute("aria-label","One-time Family Display pairing QR code");
     if(active())qrBox.replaceChildren(qr);
    }catch{if(active())status.textContent="QR couldn’t load. Enter the displayed code on the iPad within 10 minutes.";}
   }else status.textContent=data.paired?"An iPad is paired.":"No iPad is paired.";
  }catch(e){
   if(!active())return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   status.textContent="Couldn’t verify the display setting. Try again.";
  }finally{busy=false;make.disabled=revoke.disabled=false;}
 }
 const link=el("a","","Open the Family Display");link.href="/display/";link.target="_blank";link.rel="noopener noreferrer";
 fields.append(el("p","muted","On the iPad, open the Family Display in Safari and add it to the Home Screen. Open the new icon and enter the one-time code. Or scan the QR for quick Safari setup."),el("p","",link),qrBox,wrap,copy,status,el("div","actions",make,revoke,close));
 dialog.oncancel=null;dialog.replaceChildren(title,fields);dialog.showModal();
 dialog.addEventListener("close",()=>{code.value="";qrBox.replaceChildren();},{once:true});void change("status");
}
function amendmentAudit(row){
 if(!row.revision)return null;
 return el("div","record-audit",el("p","meta",(row.enteredInError?"Confirmation undone by ":row.voided?"Deleted by ":"Edited by ")+val(row.amendedBy,"Unknown")+
  (row.amendedAt?" · "+noteStamp(row.amendedAt):"")),row.amendmentReason?el("p","meta","Reason: "+row.amendmentReason):null);
}
function canAmendRow(row,kind){
 return Boolean(state.amendmentsEnabled||
  (kind==="dose"&&state.member?.role==="nurse"&&row.canAmend===true&&row.loggedById===state.member.id));
}
function amendmentActions(row,kind){
 if(!canAmendRow(row,kind)||!Number.isInteger(row.revision)||row.voided)return null;
 const iconAction=(title,shape,operation)=>{
  const control=button("",shape,"icon-button record-amend-icon",()=>editCareRecord(row,kind,operation));
  control.setAttribute("aria-label",title);control.title=title;return control;
 };
 return el("span","record-amend-actions",iconAction("Edit","pencil","edit"),iconAction("Delete","trash","void"));
}
function amendmentArchive(rows,kind){
 const removed=rows.filter(r=>r.voided);
 const allowed=removed.filter(r=>state.amendmentsEnabled||(kind==="dose"&&r.enteredInError&&r.loggedById===state.member?.id));
 if(!allowed.length)return null;
 const section=el("details","card deleted-records",el("summary","","Deleted "+(kind==="note"?"care notes":"and corrected medication records")+" ("+allowed.length+")"));
 for(const row of allowed){
  const text=kind==="note"?row.text:val(row.slotLabel,"Medication record");
  section.append(el("div","deleted-entry",el("strong","",text),kind==="dose"?
   el("p","meta",showDate(row.actualDate)+" · "+(hm(row.actualTime)||"Time unavailable")):null,amendmentAudit(row)));
 }
 return section;
}
function editCareRecord(row,kind,operation){
 const dialog=$("record-dialog"),session=state.version;
 if(dialog.open||!canAmendRow(row,kind)||row.voided||!Number.isInteger(row.revision))return;
 const deleting=operation==="void",dose=kind==="dose";
 const title=el("h2","",(deleting?"Delete ":"Edit ")+(dose?"medication record":"care note"));title.id="record-title";
 const form=el("form"),stamp=!dose&&row.occurredAt?new Date(row.occurredAt):null;
 const parts=stamp&&Number.isFinite(stamp.valueOf())?
  Object.fromEntries(dateFmt.formatToParts(stamp).map(t=>[t.type,t.value])):null;
 const date=input("date","amend-date",dose?row.actualDate:parts?parts.year+"-"+parts.month+"-"+parts.day:"");
 const time=input("time","amend-time",dose?hm(row.actualTime):parts?timeFmt.format(stamp):"");
 date.max=now().day;date.required=time.required=dose;
 const text=el("textarea");text.id="amend-text";text.maxLength=1000;text.rows=3;text.value=val(dose?row.note:row.text);text.required=!dose;
 const reason=input("text","amend-reason");reason.maxLength=300;reason.required=true;
 const feedback=el("p","error");feedback.setAttribute("role","alert");feedback.hidden=true;
 form.append(title,el("p","muted",deleting?
  dose?"Remove this entry from the active log. The original remains in history, and this will not reopen the dose for another confirmation.":
       "Remove this note from the active list. The original remains in history.":
  dose?"Correct the actual time given or note. The original confirmation and medication details stay unchanged.":
       "Correct the event time or text. The original note stays in history."));
 if(dose)form.append(el("p","",val(row.slotLabel,"Medication record")+" · "+showDate(row.actualDate)));
 if(!deleting)form.append(el("div","fields",label("Date (Bangkok)","calendar",date),label("Time (Bangkok)","clock",time)),
  label(dose?"Record note":"Care note","note",text));
 form.append(label("Reason","note",reason),feedback);
 const save=el("button","button primary",deleting?"Delete record":"Save correction");save.type="submit";
 const cancel=button("Cancel",null,"button",()=>dialog.close());
 form.append(el("div","actions",cancel,save));dialog.replaceChildren(form);dialog.showModal();
 let busy=false;dialog.oncancel=e=>{if(busy)e.preventDefault();};
 const warn=x=>{feedback.textContent=x;feedback.hidden=false;};
 form.addEventListener("submit",async e=>{
  e.preventDefault();if(busy||session!==state.version||!canAmendRow(row,kind))return;
  if(!reason.value.trim()){warn("Enter a reason first.");return;}
  if(!deleting&&Boolean(date.value)!==Boolean(time.value)){warn("Enter both a Bangkok date and time, or leave both blank for a note.");return;}
  busy=true;save.disabled=cancel.disabled=true;feedback.hidden=true;
  try{
   const result=await api("amend-record",{method:"POST",data:{kind,id:row.id,revision:row.revision,operation,
    reason:reason.value.trim(),...(!deleting?{date:date.value,time:time.value,text:text.value}:{})}});
   if(session!==state.version)return;
   if(result?.revision!==row.revision+1)throw new ApiError(502);
   dialog.close();dialog.replaceChildren();say(deleting?"Record deleted from the active log.":"Correction saved.");
   if(dose)void loadCare();else void loadNotes();
  }catch(ex){
   if(session!==state.version)return;
   if(ex.status===401){signout("Your session expired. Sign in again.");return;}
   warn(ex.status===403&&state.member?.role==="nurse"?"You can only change your own records during your current shift. Ask Papa for other corrections.":ex.status===400?"Check the date, time, note, and reason.":
    "This change could not be confirmed. Close this form and refresh before trying again.");
   if(ex.status===400)save.disabled=false;
  }finally{busy=false;cancel.disabled=false;}
 });
}

function undoDoseButton(row){
 if(!canAmendRow(row,"dose")||!Number.isInteger(row.revision)||row.voided)return null;
 return button("Undo confirmation","history","button",()=>{
  const dialog=$("record-dialog"),v=state.version;
  if(dialog.open)return;
  const title=el("h2","","Undo confirmation?");title.id="record-title";
  const check=input("checkbox","dose-not-given");
  const label=el("label","check-label",check,"I verified that none of the medications in this entry were given.");
  label.htmlFor=check.id;
  const feedback=el("p","error");feedback.hidden=true;feedback.setAttribute("role","alert");
  const cancel=button("Cancel",null,"button",()=>dialog.close());
  const save=button("Undo confirmation","history","button danger",async()=>{
   if(save.disabled||!check.checked||v!==state.version)return;
   save.disabled=cancel.disabled=check.disabled=true;
   dialog.oncancel=e=>e.preventDefault();
   try{
    const out=await api("undo-dose-confirmation",{method:"POST",data:{id:row.id,revision:row.revision,notGiven:true}});
    if(v!==state.version)return;
    if(out?.revision!==row.revision+1)throw new ApiError(502);
    dialog.close();say("Confirmation undone. The dose is back on the schedule.");
    state.rows=state.rows.map(r=>r.id===row.id?{...r,voided:true,enteredInError:true,revision:out.revision,
      amendedBy:state.member?.name,amendmentReason:"Accidental confirmation. Medication was not given."}:r);
    route("today");void loadCare({silent:true});
   }catch(e){
    if(v!==state.version)return;
    if(e.status===401){signout("Your session expired. Sign in again.");return;}
    feedback.hidden=false;feedback.textContent=e.status===403?"Nurses can undo only their own confirmations during their current shift. Ask Papa.":"Undo wasn’t verified. Close this window and refresh before trying again.";
   }finally{cancel.disabled=false;dialog.oncancel=null;}
  });
  save.disabled=true;check.addEventListener("change",()=>{save.disabled=!check.checked;});
  dialog.replaceChildren(title,el("p","",val(row.slotLabel,"Scheduled dose")+" · "+showDate(row.scheduledDate)+" · "+hm(row.scheduledTime)),
   el("p","muted","This returns the dose to the schedule and keeps the original confirmation in Records. If any medication was given, do not undo the full entry."),
   label,feedback,el("div","actions",cancel,save));
  dialog.showModal();cancel.focus();
 });
}
function canAddExtraMedication(){
 return Boolean(state.scheduleAdmin||state.member?.role==="nurse");
}
function openRemoveExtra(slot,day){
 const dialog=$("record-dialog"),version=state.version;
 if(dialog.open||state.load!=="ready"||state.day!==day||!slot.oneTime||!slot.canRemoveExtra||!state.slots.includes(slot)||recorded(slot.id,day)||reopened(slot.id,day))return;
 const title=el("h2","","Remove one-time dose?");title.id="record-title";
 const feedback=el("p","error");feedback.hidden=true;feedback.setAttribute("role","alert");
 const check=input("checkbox","extra-not-given"),affirm=el("label","",check," None of this medication was given.");
 affirm.htmlFor=check.id;
 let busy=false;
 const cancel=button("Keep dose",null,"button",()=>dialog.close());
 const remove=button("Remove dose","trash","button danger",async()=>{
  if(busy||!check.checked||version!==state.version)return;
  busy=true;remove.disabled=cancel.disabled=check.disabled=true;
  try{
   const result=await api("remove-extra-medication",{method:"POST",data:{id:slot.id,notGiven:true}});
   if(version!==state.version)return;
   if(result?.id!==slot.id)throw new ApiError(502);
   state.read++;
   state.slots=state.slots.filter(s=>s.id!==slot.id);
   dialog.close();dialog.replaceChildren();say("One-time dose removed. No medication records were changed.");render();void loadCare({silent:true});
  }catch(e){
   if(version!==state.version)return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   feedback.hidden=false;
   feedback.textContent=e.status===403?"Nurses can only remove their own pending extras while on duty. Ask Papa.":e.status===409?"This dose has a record or is no longer pending. Close and refresh.":"Removal couldn’t be verified. Retry this same dose or refresh.";
   remove.disabled=e.status===403||e.status===409;
   if(!remove.disabled)check.disabled=false;
  }finally{busy=false;cancel.disabled=false;}
 });
 remove.disabled=true;check.addEventListener("change",()=>{if(!busy)remove.disabled=!check.checked;});
 dialog.oncancel=e=>{if(busy)e.preventDefault();};
 dialog.replaceChildren(title,el("p","muted",showDate(day)+" · "+hm(slot.time)+" Bangkok"),medList(slot.items),
  el("p","muted","This removes this dose from Today without changing the regular schedule or administration history."),
  affirm,feedback,el("div","actions",cancel,remove));dialog.showModal();cancel.focus();
}
function extraMedicationAction(){
 const b=button("","pill","icon-button extra-med-action",openExtraMedication);
 b.append(icon("plus"));
 b.setAttribute("aria-label","Add medication");b.title="Add one-time medication";
 return b;
}
function openExtraMedication(){
 const dialog=$("record-dialog"),version=state.version,today=now().day;
 if(dialog.open||state.load!=="ready"||!canAddExtraMedication())return;
 const form=el("form"),title=el("h2","","Add medication");title.id="record-title";
 const date=input("date","extra-med-date",today),time=input("time","extra-med-time","");
 const name=input("text","extra-med-name",""),amount=input("text","extra-med-amount","");
 date.min=today;date.max=state.scheduleAdmin?
  new Date(Date.parse(today+"T00:00:00Z")+30*86400000).toISOString().slice(0,10):today;
 if(!state.scheduleAdmin)date.readOnly=true;
 for(const f of [date,time,name,amount])f.required=true;
 name.maxLength=amount.maxLength=120;
 const feedback=el("p","error");feedback.hidden=true;feedback.setAttribute("role","alert");
 const cancel=button("Cancel",null,"button",()=>dialog.close());
 const save=el("button","button primary","Add one-time dose");save.type="submit";
 form.append(title,el("p","muted","This adds a one-time dose only. It does not repeat or record the medication as given."),
  el("div","fields",label("Date (Bangkok)","calendar",date),label("Time (Bangkok)","clock",time),
   label("Medication name and strength","pill",name),label("Amount as prescribed","pill",amount)),
  feedback,el("div","actions",cancel,save));
 let busy=false,retry=null;
 dialog.oncancel=e=>{if(busy)e.preventDefault();};
 dialog.replaceChildren(form);dialog.showModal();time.focus();
 form.addEventListener("submit",async event=>{
  event.preventDefault();if(busy||version!==state.version||!canAddExtraMedication())return;
  if(!name.value.trim()||!amount.value.trim()){
   feedback.hidden=false;feedback.textContent="Enter the medication name and amount.";return;
  }
  const data=retry||{id:crypto.randomUUID(),date:date.value,time:time.value,name:name.value,amount:amount.value};
  busy=true;cancel.disabled=save.disabled=true;feedback.hidden=true;
  for(const f of [date,time,name,amount])f.readOnly=true;
  try{
   const result=await api("add-extra-medication",{method:"POST",data});
   if(version!==state.version)return;
   if(result?.id!==data.id||result?.date!==data.date)throw new ApiError(502);
   dialog.close();dialog.replaceChildren();
   say("One-time dose added for "+showDate(data.date)+" at "+data.time+" (Bangkok). Not marked as given.");
   void loadCare({silent:true});
  }catch(e){
   if(version!==state.version)return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   retry=e.status===0||e.status>=500?data:null;
   feedback.hidden=false;feedback.textContent=e.status===403?"Only Papa or the nurse on duty can add extra medication.":
    e.status===409?"An identical extra dose is already on the schedule. Close this window and refresh.":
    retry?"The save wasn’t confirmed. Retry the same dose to avoid a duplicate.":"Check the Bangkok date and time, medication name, and amount.";
   save.textContent=retry?"Retry same dose":"Add one-time dose";
   if(!retry)for(const f of [date,time,name,amount])f.readOnly=f===date&&!state.scheduleAdmin;
   if(e.status!==409)save.disabled=false;
  }finally{busy=false;cancel.disabled=false;}
 });
}
async function showScheduleSettings(){
 const dialog=$("record-dialog");
 if(!state.scheduleAdmin||state.load!=="ready"||dialog.open)return;
 const today=now().day,v=state.version;
 const tomorrow=new Date(Date.parse(today+"T00:00:00Z")+86400000).toISOString().slice(0,10);
 const title=el("h2","","Manage schedule");title.id="record-title";
 const list=el("div","schedule-items");
 const close=button("Close",null,"button",()=>dialog.close());
 const footer=el("div","actions",button("Add medication time","plus","button primary",()=>{dialog.close();manageSlot();}),close);
 const wrapper=el("div","",title,
  el("p","muted","Showing the schedule for "+showDate(tomorrow)+" (Bangkok). Edit or remove applies from that day. Today and past records stay unchanged."),
  list,footer);
 list.append(el("p","muted","Loading schedule…"));
 dialog.oncancel=null;dialog.replaceChildren(wrapper);dialog.showModal();
 try{
  const result=await api("schedule",{date:tomorrow});
  if(v!==state.version||!dialog.open||wrapper.isConnected===false||wrapper.parentNode&&wrapper.parentNode!==dialog)return;
  if(result.date!==tomorrow)throw new ApiError(502);
  const future=dataShape(result,"slots").filter(s=>!s.oneTime);
  list.replaceChildren();
  if(!future.length)list.append(el("p","muted","No medications scheduled for tomorrow."));
  for(const slot of [...future].sort((a,b)=>hm(a.time).localeCompare(hm(b.time)))){
   const open=remove=>{dialog.close();manageSlot(slot,remove);};
   list.append(el("div","card schedule-item",el("strong","",hm(slot.time)+" · "+slot.label),
    button("Edit","note","button",()=>open(false)),button("Remove",null,"button",()=>open(true))));
  }
 }catch(e){
  if(v!==state.version||!dialog.open||wrapper.isConnected===false)return;
  if(e.status===401){signout("Your session expired. Sign in again.");return;}
  list.replaceChildren(el("p","error","Couldn’t load tomorrow’s schedule. Close and reopen Manage schedule to try again."));
 }
}

function manageSlot(existing,remove=false){
 if(!state.scheduleAdmin||state.load!=="ready"||$("record-dialog").open)return;
 const dialog=$("record-dialog"),version=state.version;
 const title=el("h2","",remove?"Remove schedule time":existing?"Edit schedule time":"Add schedule time");title.id="record-title";
 const form=el("form"),list=el("div","schedule-items"),feedback=el("p","error");
 feedback.setAttribute("role","alert");feedback.hidden=true;
 const time=input("time","setup-time",hm(existing?.time)), name=input("text","setup-label",existing?.label||"");
 time.required=true;name.required=true;name.maxLength=120;
 const pairs=[];
 function addItem(item={}){
  if(pairs.length>=24)return;
  const row=el("div","card schedule-item schedule-edit-row"),n=input("text",""),a=el("textarea");a.rows=2;
  n.value=item.name||"";a.value=item.amount||"";n.required=true;a.required=true;n.maxLength=a.maxLength=120;
  n.setAttribute("aria-label","Medication name");a.setAttribute("aria-label","Amount exactly as prescribed");
  n.placeholder="Medication name";a.placeholder="Amount exactly as prescribed";
  const pair={n,a};pairs.push(pair);
  row.append(n,a,button("Remove item",null,"button",()=>{pairs.splice(pairs.indexOf(pair),1);row.remove();}));
  list.append(row);
 }
 form.append(title,el("p","muted",remove?"Stop this schedule time from tomorrow (Bangkok time). Past records stay unchanged.":existing?"Changes take effect tomorrow (Bangkok time). Past records stay unchanged.":"For medications only. Check the name and amount against the care instructions. To log a care observation, use the Notes tab instead."));
 if(!remove){
  form.append(el("div","fields",label("Bangkok time","clock",time),label("Schedule label","note",name)),list,button("Add medication", "plus","button",()=>addItem()));
  for(const item of existing?.items||[{}])addItem(item);
 }else form.append(el("p","",hm(existing.time)+" · "+existing.label));
 const save=el("button","button primary",remove?"Remove from schedule":"Save schedule time");save.type="submit";
 const cancel=button("Cancel",null,"button",()=>dialog.close());
 form.append(feedback,el("div","actions",cancel,save));dialog.replaceChildren(form);dialog.showModal();
 let busy=false;
 dialog.oncancel=e=>{if(busy)e.preventDefault();};
 form.addEventListener("submit",async e=>{
  e.preventDefault();if(busy||state.load!=="ready"||!state.scheduleAdmin||version!==state.version)return;
  if(!remove&&!pairs.length){feedback.textContent="Add at least one medication.";feedback.hidden=false;return;}
  busy=true;save.disabled=true;cancel.disabled=true;
  try{
   const result=await api("manage",{method:"POST",data:{id:existing?.id,change:remove?"remove":existing?"edit":"add",time:time.value,label:name.value,items:pairs.map(({n,a})=>({name:n.value,amount:a.value}))}});
   if(version!==state.version)return;
   dialog.close();dialog.replaceChildren();say("Schedule change saved. Effective "+showDate(result.effectiveDate)+" (Bangkok).");void loadCare();
  }catch(ex){
   if(version!==state.version)return;
   if(ex.status===401){signout("Your session expired. Sign in again.");return;}
   feedback.hidden=false;
   feedback.textContent=ex.status===400?"Check the time, label, and each medication name and amount.":
    ex.status===409?"That time already exists or was changed. Reopen Manage schedule to load the latest schedule.":
    ex.status===403?"This account can’t edit the medication schedule.":
    "The save could not be verified. Reopen Manage schedule and check tomorrow’s entries before trying again.";
   if(ex.status===400)save.disabled=false;
  }finally{busy=false;if(dialog.open){cancel.disabled=false;}}
 });
}

async function confirmAtScheduledTime(slot,day){
 const stamp=now(), v=state.version, key=requestKey(slot.id,day);
 if(!state.member||state.load!=="ready"||!clockAnchor||$("record-dialog").open||
    day!==state.day||day!==stamp.day||!hm(slot.time)||stamp.time<hm(slot.time)||
    !state.slots.includes(slot)||!Array.isArray(slot.items)||!slot.items.length||
    recorded(slot.id,day)||state.uncertain.has(key)||state.confirming.has(key))return;
 state.confirming.add(key);say();render();
 try{
  const {entry}=await api("record",{method:"POST",data:{slotId:slot.id,scheduledDate:day,actualDate:stamp.day,actualTime:hm(slot.time)}});
  if(v!==state.version)return;
  if(!entry?.id||String(entry.slotId)!==String(slot.id)||entry.scheduledDate!==day)throw new ApiError(502);
  state.rows=[entry,...state.rows.filter(x=>x.id!==entry.id)];
  say("Given record saved.");
  void loadCare({silent:true});
 }catch(e){
  if(v!==state.version)return;
  if(e.status===401){signout("Your session expired. Sign in again.");return;}
  if(e.status===409||e.status===0||e.status>=500){
   state.uncertain.add(key);
   say(e.status===409?"This dose already has a record. Check Records.":"Could not confirm the save. Check Records before trying again.",true);
   void loadCare({silent:true});
  }else say(e.status===403?"You don’t have permission to make this record.":"This record was not saved. Refresh and review the scheduled dose.",true);
 }finally{
  if(v===state.version){state.confirming.delete(key);render();}
 }
}

function openRecord(initialSlot,{defaultTime=""}={}){
 const dialog=$("record-dialog");
 if(dialog.open||!state.member||state.load!=="ready")return;
 const v=state.version,member=state.member,openedDate=now().day;
 const current=now(),asPast=!initialSlot;
 let choices=initialSlot?[initialSlot]:[], schedRead=0, busy=false, noRetry=false;
 const form=el("form"),title=el("h2","",asPast?"Log a past dose":"Confirm medication given");
 title.id="record-title";form.noValidate=true;
 const schedDate=input("date","scheduled-date",current.day);schedDate.max=current.day;schedDate.required=true;
 const slot=el("select");slot.id="scheduled-slot";slot.required=true;
 const notice=el("p","muted","");
 notice.setAttribute("aria-live","polite");
 const sample=el("div","");
 const actualDate=input("date","actual-date",asPast?"":current.day);actualDate.max=current.day;actualDate.required=true;
 const actualTime=input("time","actual-time",defaultTime);actualTime.required=true;
 const note=el("textarea");note.id="dose-note";note.maxLength=500;note.rows=2;
 const checked=input("checkbox","given-confirmed");
 const checkedLabel=el("label","check-label",checked,"I verified these medications were already given.");checkedLabel.htmlFor=checked.id;
 const error=el("p","error");error.setAttribute("role","alert");error.hidden=true;
 const cancel=button("Cancel",null,"button",()=>dialog.close());
 const submit=el("button","button primary",icon("check"),"Save given record");submit.type="submit";
 const person=el("select");person.id="given-by";person.required=true;
 const selfOpt=el("option","",member.name+" (me)");selfOpt.value=String(member.id);person.append(selfOpt);
 if(member.role==="papa")for(const m of state.members)if(m?.id&&String(m.id)!==String(member.id)){const o=el("option","",val(m.name,"Caregiver"));o.value=String(m.id);person.append(o);}
 if(initialSlot){schedDate.disabled=true;slot.disabled=true;}
 const fieldGroup=el("div","fields",label("Scheduled date","calendar",schedDate),label("Scheduled dose","pill",slot));
 form.append(title,el("p","muted","Record only a dose that has already been given."),fieldGroup,notice,sample,el("div","fields",label("Actual date given","calendar",actualDate),label("Actual time given","clock",actualTime)),
  label("Given by","person",person),el("p","meta","Confirmed by "+member.name),label("Note (optional)","note",note),
  checkedLabel,error,el("div","actions",cancel,submit));
 dialog.replaceChildren(form);
 const err=(message="")=>{error.textContent=message;error.hidden=!message;};
 function setChoices(preselect=""){
  const blank=el("option","","Choose a scheduled dose");blank.value="";slot.replaceChildren(blank);
  for(const s of [...choices].sort((a,b)=>hm(a.time).localeCompare(hm(b.time)))){
    const o=el("option","",hm(s.time)+" · "+val(s.label,"Scheduled dose"));o.value=String(s.id);slot.append(o);
  }
  slot.value=preselect; updatePreview();
 }
 function updatePreview(){
  const match=choices.find(s=>String(s.id)===slot.value);
  sample.replaceChildren();if(match)sample.append(medList(match.items));
  submit.disabled=busy||noRetry||!match||!Array.isArray(match.items)||!match.items.length||
   !!recorded(match.id,schedDate.value)||state.uncertain.has(requestKey(match.id,schedDate.value))||
   state.confirming.has(requestKey(match.id,schedDate.value));
  if(match&&recorded(match.id,schedDate.value))err("This scheduled dose already has a record. Open Records to review it.");
  else if(match&&state.uncertain.has(requestKey(match.id,schedDate.value)))err("The save result is uncertain. Check with your team before recording this dose again.");
 }
 async function loadSlots(){
  const day=schedDate.value,seq=++schedRead;
  choices=[];setChoices();slot.disabled=true;
  if(!day||day>now().day){notice.textContent="Choose today or an earlier scheduled date.";return;}
  notice.textContent="Checking the schedule for this date…";
  try{
   const list=await api("schedule",{date:day});
   if(v!==state.version||seq!==schedRead||!dialog.open)return;
   choices=dataShape(list,"slots");slot.disabled=!choices.length;setChoices();
   notice.textContent=choices.length?"":"No scheduled medications were returned for this date.";
  }catch(e){
   if(v!==state.version||seq!==schedRead||!dialog.open)return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   notice.textContent="Couldn’t load this date’s schedule. Close this form and try again.";
  }
 }
 schedDate.addEventListener("change",()=>{checked.checked=false;err();void loadSlots();});
 slot.addEventListener("change",()=>{checked.checked=false;err();updatePreview();});
 dialog.oncancel=e=>{if(busy)e.preventDefault();};
 form.addEventListener("submit",async e=>{
  e.preventDefault();if(busy||noRetry||v!==state.version)return;
  if(state.load!=="ready"){err("Wait for the Bangkok schedule to refresh before saving.");return;}
  const selected=choices.find(s=>String(s.id)===slot.value);
  const day=schedDate.value,atDay=actualDate.value,atTime=hm(actualTime.value),n=now();
  if(!selected||!day||!atDay||!atTime){err("Choose the dose and enter the actual date and time it was given.");return;}
  if(day>n.day||atDay>n.day||(atDay===n.day&&atTime>n.time)){err("Enter a date and time that have already passed.");return;}
  if(!checked.checked){err("Confirm that the medication was already given before saving.");return;}
  if(reopened(selected.id,day)&&atDay+"T"+atTime<day+"T"+hm(selected.time)){
   err("For this reopened dose, enter its scheduled time or a later time when it was actually given.");return;
  }
  const key=requestKey(selected.id,day);
  if(recorded(selected.id,day)||state.uncertain.has(key)||state.confirming.has(key)){updatePreview();return;}
  const req={slotId:selected.id,scheduledDate:day,actualDate:atDay,actualTime:atTime,note:note.value.trim()};
  if(member.role==="papa"&&person.value&&person.value!==String(member.id))req.givenById=person.value;
  err();busy=true;cancel.disabled=true;updatePreview();
  try{
   const result=await api("record",{method:"POST",data:req});
   if(v!==state.version)return;
   if(!result?.entry)throw new ApiError(502,"invalid_response");
   state.rows=[result.entry,...state.rows.filter(x=>x.id!==result.entry.id)];
   state.uncertain.delete(key);dialog.close();dialog.replaceChildren();
   say("Given record saved.");render();void loadCare({silent:true});
  }catch(ex){
   if(v!==state.version)return;
   if(ex.status===401){signout("Your session expired. Sign in again.");return;}
   if(ex.status===409){
    noRetry=true;state.uncertain.add(key);err("A record for this dose already exists. Close this form and review Records. Nothing new was added.");
    void loadCare({silent:true});
   }else if(ex.status===0||ex.status>=500){
    noRetry=true;state.uncertain.add(key);
    err("The server did not confirm whether this record was saved. Close this form, refresh Records, and check with your team before trying again.");
    void loadCare({silent:true});
   }else{
    err(ex.status===403?"You don’t have permission to make this record.":"This record was not accepted. Check the date, time and selected dose.");
   }
  }finally{
   if(v===state.version&&dialog.open){busy=false;cancel.disabled=false;if(noRetry)submit.disabled=true;else updatePreview();}
  }
 });
 dialog.showModal();
 if(initialSlot){
  schedDate.value=state.day||openedDate;actualDate.value=current.day;setChoices(String(initialSlot.id));actualTime.focus();
 }else{setChoices();void loadSlots();schedDate.focus();}
}
const messageKind={nurse:"Nurse",pt:"PT",ot:"OT"};
let messagesPanel=null, messageRead=0, lastPreviewKey=null;
function messageForm({parent=false,photos=parent,send,onSent=()=>{},formLabel="Message",sendLabel="Send"}){
 const target=el("select","");target.id="message-to";target.required=parent;
 const text=el("textarea","");text.id=formLabel==="Your reply"?"message-reply-text":"message-text";text.rows=2;text.maxLength=500;text.required=!photos;
 text.placeholder="Write a short message…";
 const status=el("p","muted message-status");status.setAttribute("role","status");
 const submit=el("button","button primary",sendLabel);submit.type="submit";
 const file=photos?input("file","message-photo"):null;
 if(file)file.accept="image/jpeg,image/png,image/webp";
 const photoPreview=el("div","message-photo-preview");photoPreview.hidden=true;
 const form=el("form","message-form",parent?label("To nurse","person",target):null,label(formLabel,"note",text),
  file?label("Attach a photo (optional)","camera",file):null,file?photoPreview:null,submit,status);
 let retry=null, locked=false, jpeg=null, choosing=false;
 const ready=()=>{submit.disabled=locked||choosing||(parent&&!target.value);};
 const clear=()=>{jpeg=null;if(file)file.value="";photoPreview.replaceChildren();photoPreview.hidden=true;};
 if(file)file.addEventListener("change",async()=>{
  const selected=file.files[0];clear();status.textContent="";
  if(!selected)return;
  const v=state.version;choosing=true;file.disabled=true;ready();status.textContent="Preparing photo…";
  try{
   const encoded=await careJpeg(selected,false);
   if(v!==state.version||!form.isConnected)return;
   jpeg=encoded;
   const image=el("img","message-photo-image");image.alt="Photo to attach";image.src="data:image/jpeg;base64,"+jpeg;
   photoPreview.replaceChildren(image,button("Remove photo","trash","button",()=>{if(!locked){clear();status.textContent="";}}));
   photoPreview.hidden=false;status.textContent="";
  }catch(e){if(v===state.version&&form.isConnected)status.textContent=e.message||"Couldn’t open that photo.";}
  finally{choosing=false;file.disabled=locked;ready();}
 });
 ready();target.addEventListener("change",ready);
 form.addEventListener("submit",async e=>{
  e.preventDefault();
  const body=text.value.trim(),recipient=parent?target.value:null;
  if(locked||choosing||(!body&&!jpeg)||(parent&&!recipient)){
   if(photos&&!body&&!jpeg&&!choosing)status.textContent="Write a message or attach a photo.";
   return;
  }
  if(!retry||retry.text!==body||retry.recipient!==recipient||(retry.photo??null)!==jpeg)
   retry={id:crypto.randomUUID(),text:body,recipient,...(jpeg?{photo:jpeg}:{})};
  locked=true;ready();text.disabled=true;target.disabled=true;if(file)file.disabled=true;status.textContent="Sending…";
  try{
   const r=await send(retry);
   if(!r?.sent)throw new ApiError(502);
   text.value="";clear();retry=null;status.textContent="Message sent.";onSent();
  }catch(e){
   status.textContent=e.code==="therapist_link_invalid"?"This link is no longer active. Ask Papa for a new one.":e.status===429?"Wait a minute, then try again.":e.status===409?"Message not accepted. Refresh and check the recipient.":"Couldn’t verify delivery. Try again with the same message.";
  }finally{locked=false;text.disabled=false;target.disabled=false;if(file)file.disabled=false;ready();}
 });
 return {form,ready,setNurses(rows){
  const old=target.value;const first=el("option","",rows.length?"Select a nurse":"No nurse has an active PIN");
  first.value="";target.replaceChildren(first);
  for(const row of rows){const opt=el("option","",row.name);opt.value=row.id;target.append(opt);}
  target.value=rows.some(x=>x.id===old)?old:"";ready();
 }};
}
const pendingMessageAcks=new Set();
function respondToMessage(msg,kind,id,text){
 return api("respond-message",{method:"POST",data:{sender:msg.message_sender,message:msg.id,kind,id,text}});
}
function replyToPapa(msg){
 const dialog=$("record-dialog"),v=state.version;
 if(dialog.open||state.member?.role!=="nurse")return;
 const title=el("h2","","Reply to Papa");title.id="record-title";title.dataset.replyMessage=msg.message_sender+"/"+msg.id;
 const editor=messageForm({formLabel:"Your reply",sendLabel:"Send reply",send:({id,text})=>{
  if(v!==state.version||!dialog.open||!dialog.contains(title))throw new ApiError(401);
  return respondToMessage(msg,"reply",id,text);
 },onSent:()=>{
  if(v!==state.version||!dialog.open||!dialog.contains(title))return;
  dialog.close();say("Reply sent.");void loadMessages();
 }});
 dialog.replaceChildren(title,el("p","message-quote",msg.body),editor.form,
  button("Cancel",null,"button",()=>dialog.close()));dialog.showModal();
 dialog.addEventListener("close",()=>{if(dialog.contains(title))dialog.replaceChildren();},{once:true});
 editor.form.querySelector("textarea").focus();
}
function confirmMessageDismissal(msg){
 const dialog=$("record-dialog"),v=state.version;
 if(dialog.open||!state.messagesEnabled)return;
 const everyone=state.scheduleAdmin&&state.member?.role==="papa";
 const label=everyone?"Delete for everyone":"Delete for me";
 const heading=el("h2","",label+"?");heading.id="record-title";
 const status=el("p","error");status.setAttribute("role","status");
 const cancel=button("Cancel",null,"button",()=>dialog.close());
 const remove=button(label,"trash","button danger",async()=>{
  if(remove.disabled)return;
  remove.disabled=cancel.disabled=true;status.textContent="";
  try{
   const out=everyone?await api("delete-message-everyone",{method:"POST",data:{message:msg.id,sender:msg.message_sender,kind:msg.sender_kind}}):
    await api("dismiss-message",{method:"POST",data:{sender:msg.message_sender,kind:msg.sender_kind,message:msg.id}});
   if((everyone?out?.deleted:out?.dismissed)!==true)throw new ApiError(502);
   if(v!==state.version)return;
   if(dialog.open&&dialog.contains(heading))dialog.close();
   say(everyone?"Deleted for everyone.":"Removed from your inbox.");void loadMessages();
  }catch(e){
   if(v!==state.version)return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   if(dialog.open&&dialog.contains(heading))status.textContent="Couldn’t remove this message. Try again.";
  }finally{remove.disabled=cancel.disabled=false;}
 });
 dialog.replaceChildren(heading,el("p","",everyone?"This message and any attached photo will be removed for everyone in iCare. This can’t be undone.":
  "It will disappear from your inbox. The other person will keep their copy."),
  status,el("div","actions",cancel,remove));dialog.showModal();cancel.focus();
}
function messagePhoto(msg){
 if(msg.has_photo!==true||!["papa","nurse"].includes(msg.sender_kind)||!uuidLink.test(msg.id||"")||!uuidLink.test(msg.message_sender||""))return null;
 const holder=el("div","message-photo-view"), status=el("small","muted");status.setAttribute("role","status");
 const picture=el("div","message-photo-preview");picture.hidden=true;
 const toggle=button("View photo","camera","button",async()=>{
  if(!picture.hidden){picture.replaceChildren();picture.hidden=true;toggle.textContent="View photo";toggle.setAttribute("aria-expanded","false");return;}
  const v=state.version;toggle.disabled=true;status.textContent="Loading photo…";
  try{
   const r=await api("message-photo",{method:"POST",data:{id:msg.id,sender:msg.message_sender}});
   if(v!==state.version||!holder.isConnected)return;
   if(typeof r.photo!=="string"||r.photo.length>128000||!/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(r.photo))throw new ApiError(502);
   const img=el("img","message-photo-image");img.alt=msg.sender_kind==="papa"?"Photo attached by Papa":"Photo attached by nurse";img.src="data:image/jpeg;base64,"+r.photo;
   picture.replaceChildren(img);picture.hidden=false;toggle.textContent="Hide photo";toggle.setAttribute("aria-expanded","true");status.textContent="";
  }catch(e){
   if(v!==state.version||!holder.isConnected)return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   status.textContent=e.status===404?"This photo is no longer available.":"Couldn’t load the photo. Try again.";
  }finally{toggle.disabled=false;}
 });
 toggle.setAttribute("aria-expanded","false");holder.append(toggle,status,picture);return holder;
}
function messageRow(msg, parent){
 const heading=msg.sender_kind==="papa"?(parent?"To "+msg.staff_name:"Papa"):
  (parent?msg.staff_name+" · "+(messageKind[msg.sender_kind]||"Staff"):"You");
 const stamp=el("small","muted",noteStamp(msg.sent_at));
 const remove=uuidLink.test(msg.id||"")&&uuidLink.test(msg.message_sender||"")?
  button("","trash","icon-button message-delete",()=>confirmMessageDismissal(msg)):null;
 if(remove){const label=parent&&state.member?.role==="papa"?"Delete for everyone":"Delete for me";
  remove.title=label;remove.setAttribute("aria-label",label);}

 const received=()=>el("span","message-received",icon("check"),"Confirmed received");
 const row=el("li","message-row",el("div","message-meta",el("strong","",heading),el("div","message-row-tools",stamp,remove)),
  msg.in_reply_to?el("p","message-quote",(msg.response_kind==="ack"?"For: ":"Reply to: ")+msg.in_reply_to):null,
  el("p","message-body",msg.body),messagePhoto(msg));
 if(msg.sender_kind!=="papa")return row;
 if(msg.replied){if(msg.acknowledged)row.append(received());return row;}
 if(parent){if(msg.acknowledged)row.append(received());return row;}
 if(!uuidLink.test(msg.id||"")||!uuidLink.test(msg.message_sender||""))return row;
 const key=msg.message_sender+"/"+msg.id;
 const feedback=el("small","muted message-response-status");feedback.setAttribute("role","status");
 const ack=button("Confirm received","check","button",async()=>{
  if(pendingMessageAcks.has(key)||state.member?.role!=="nurse")return;
  const v=state.version;pendingMessageAcks.add(key);ack.disabled=true;feedback.textContent="Confirming…";
  try{
   if((await respondToMessage(msg,"ack",crypto.randomUUID(),null))?.sent!==true)throw new ApiError(502);
   if(v!==state.version)return;
   ack.replaceWith(received());feedback.textContent="";void loadMessages();
  }catch(e){
   if(v!==state.version)return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   feedback.textContent="Couldn’t confirm. Tap again to retry.";
  }finally{if(v===state.version){pendingMessageAcks.delete(key);ack.disabled=false;}}
 });
 ack.disabled=pendingMessageAcks.has(key);
 row.append(el("div","message-response-actions",msg.acknowledged?received():ack,
  button("Reply","note","button",()=>replyToPapa(msg))),feedback);
 return row;
}
async function loadMessages(){
 const panel=messagesPanel,preview=$("message-peek");
 if(!state.member||!state.messagesEnabled)return;
 const v=state.version,r=++messageRead;
 const active=()=>v===state.version&&r===messageRead&&state.messagesEnabled;
 try{
  const data=await api("message-box");
  if(!active())return;
  const messages=dataShape(data,"messages"),parent=state.scheduleAdmin;
  const dialog=$("record-dialog");
  const replyKey=dialog.open?dialog.querySelector("[data-reply-message]")?.dataset.replyMessage:null;
  if(replyKey&&!messages.some(m=>m.sender_kind==="papa"&&m.message_sender+"/"+m.id===replyKey)){
   dialog.close();say("This message is no longer available.");
  }
  const latest=messages.find(m=>parent?m.sender_kind!=="papa":m.sender_kind==="papa"&&!m.replied);
  if(latest&&state.route==="today"){
   const previewKey=JSON.stringify(latest);
   if(lastPreviewKey!==previewKey||preview.hidden||!preview.firstElementChild){
   lastPreviewKey=previewKey;
   preview.replaceChildren(el("div","section-head",el("strong","",parent?"Latest staff message":"Message from Papa"),
    button("Open inbox","note","button",()=>route("messages"))),el("ul","messages-list",messageRow(latest,parent)));
   }
   preview.hidden=false;
  }else{preview.replaceChildren();preview.hidden=true;}
  if(panel&&state.route==="messages"&&messagesPanel===panel){
   const nurses=dataShape(data,"nurses");
   const currentKey=JSON.stringify(nurses);
   if(panel.key!==currentKey){panel.key=currentKey;panel.editor.setNurses(nurses);}
   const listKey=JSON.stringify(messages);
   if(panel.listKey!==listKey){
    panel.listKey=listKey;
    const current=messages.filter(m=>!m.replied), archived=messages.filter(m=>m.replied);
    panel.list.replaceChildren(...current.map(m=>messageRow(m,parent)));
    panel.archiveList.replaceChildren(...archived.map(m=>messageRow(m,parent)));
    panel.archiveTitle.textContent="Archived ("+archived.length+")";
    panel.archive.hidden=!archived.length;
    panel.status.textContent=current.length?"":"No recent messages.";
   }else panel.status.textContent=panel.list.childElementCount?"":"No recent messages.";
  }
 }catch(e){
  if(!active())return;
  if(e.status===401){signout("Your session expired. Sign in again.");return;}
  preview.hidden=true;preview.replaceChildren();
  if(panel&&state.route==="messages"&&messagesPanel===panel)panel.status.textContent="Messages couldn’t load. Try Refresh.";
 }
}
function renderMessages(root){
 if(messagesPanel?.section.isConnected)return;
 const v=state.version,parent=state.scheduleAdmin;
 const editor=messageForm({parent,photos:true,send:async payload=>{
  if(v!==state.version)throw new ApiError(401);
  try{return await api("send-message",{method:"POST",data:payload});}
  catch(e){if(e.status===401&&v===state.version)signout("Your session expired. Sign in again.");throw e;}
 },onSent:()=>void loadMessages()});
 const list=el("ul","messages-list"),status=el("p","muted","Loading messages…");
 const archiveList=el("ul","messages-list"),archiveTitle=el("summary","","Archived"),archive=el("details","message-archive",archiveTitle,archiveList);archive.hidden=true;
 const section=el("section","card message-section",el("div","section-head",el("h2","",parent?"Message a nurse":"Message Papa"),
  button("Refresh","refresh","button",()=>void loadMessages())),editor.form,
  el("p","muted","In-app only. For urgent care, contact the person directly."),
  el("h2","","Recent messages"),status,list,archive);
 messagesPanel={section,editor,list,status,archive,archiveList,archiveTitle,key:null};
 root.replaceChildren(hero("Messages","Private care team"),section);syncClock();void loadMessages();
}
function openTherapistLink(person){
 const dialog=$("record-dialog"),v=state.version;
 if(dialog.open||!state.scheduleAdmin||!state.messagesEnabled||!["pt","ot"].includes(person.role))return;
 const heading=el("h2","","Therapist message link");heading.id="record-title";
 const info=el("p","muted","Only share this link with "+person.name+". The link lets its holder send messages as this therapist. It gives no access to medication, records or other messages.");
 const status=el("p","muted");status.setAttribute("role","status");
 const link=input("url","therapist-share");link.readOnly=true;
 const wrap=label("Private link","shield",link);wrap.hidden=true;
 const copy=button("Copy link","check","button primary",async()=>{
  try{await navigator.clipboard.writeText(link.value);status.textContent="Link copied. Share it privately with this therapist.";}
  catch{link.focus();link.select();status.textContent="Select and copy the link.";}
 });copy.hidden=true;
 const controls=el("div","actions");
 const grant=button("Create or replace link","plus","button",()=>void change(false));
 const revoke=button("Revoke link","trash","button",()=>void change(true));
 const close=button("Close",null,"button",()=>dialog.close());
 async function change(remove){
  if(grant.disabled||v!==state.version||!dialog.contains(panel))return;
  grant.disabled=revoke.disabled=close.disabled=true;copy.hidden=wrap.hidden=true;link.value="";
  status.textContent="Working…";
  try{
   const out=await api("therapist-link",{method:"POST",data:{id:person.id,revoke:remove}});
   if(v!==state.version||!dialog.open||!dialog.contains(panel))return;
   if(remove){if(out.revoked!==true)throw new ApiError(502);status.textContent="Link revoked.";return;}
   if(!uuidLink.test(out.code||""))throw new ApiError(502);
   const url=new URL(location.pathname,location.origin);url.hash="therapist-message="+out.code;
   link.value=url.href;wrap.hidden=copy.hidden=false;
   status.textContent="Private link valid for 30 days. Any previous link no longer works.";
  }catch(e){
   if(v!==state.version||!dialog.contains(panel))return;
   if(e.status===401){signout("Your session expired. Sign in again.");return;}
   status.textContent="Couldn’t verify the change. Try again.";
  }finally{grant.disabled=revoke.disabled=close.disabled=false;}
 }
 controls.append(grant,revoke,close);
 const panel=el("section","",heading,el("p","",person.name),info,wrap,copy,status,controls);
 dialog.replaceChildren(panel);dialog.showModal();
}
const uuidLink=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const therapistKey=hash=>/^#therapist-message=(.*)$/.exec(hash)?.[1];
async function therapistEntry(code){
 const card=el("section","card login-card therapist-entry",el("h2","","Message Papa"),el("p","muted","Opening private message link…"));
 const leave=el("a","button","Leave message screen");leave.href=location.pathname;
 const intro=document.querySelector(".welcome p");if(intro)intro.textContent="Send a private message to Papa. Care records aren’t shown here.";
 loginForm.replaceWith(card);
 try{
  if(!uuidLink.test(code))throw new ApiError(404);
  const profile=await api("therapist-message",{method:"POST",data:{code},token:null});
  if(typeof profile.name!=="string"||!["pt","ot"].includes(profile.role))throw new ApiError(404);
  const editor=messageForm({send:({id,text})=>api("therapist-message",{method:"POST",data:{code,id,text},token:null})});
  card.replaceChildren(el("h2","","Message Papa"),el("p","",profile.name+" · "+messageKind[profile.role]),
   editor.form,el("p","muted","For urgent care, contact Papa directly."),leave);
 }catch(e){
  card.replaceChildren(el("h2","","Message link unavailable"),
   el("p","muted",e.status===404?"Ask Papa for a current private link.":"Couldn’t open the link. Refresh to try again."),leave);
 }
}

const loginForm=$("login-form"),loginParent=loginForm.parentNode;
const currentTherapistKey=typeof location==="undefined"?undefined:therapistKey(location.hash);
const readStaffLink=hash=>/^#nurse-list=([0-9a-f-]{36})$/i.exec(hash)?.[1];
const staffLinkCode=typeof location==="undefined"?undefined:readStaffLink(location.hash);
if(typeof location!=="undefined")window.addEventListener("hashchange",()=>{
 if(readStaffLink(location.hash)!==staffLinkCode||therapistKey(location.hash)!==currentTherapistKey)location.reload();
});
async function loadStaffPicker(){
 if(!staffLinkCode||!$("staff-role"))return;
 const role=$("staff-role"),picker=$("staff-name-picker"),typed=$("email"),info=$("staff-picker-info");
 role.value="nurse";role.disabled=true;
 $("typed-signin-name").hidden=true;typed.required=false;typed.disabled=true;
 $("picked-signin-name").hidden=false;picker.required=true;
 $("password").placeholder="6-digit nurse PIN";$("password").autocomplete="off";
 info.textContent="Getting the nurse names…";
 try{
  const rows=dataShape(await api("staff-picker",{method:"POST",data:{code:staffLinkCode},token:null}),"names");
  for(const row of rows){
   if(typeof row.name!=="string"||!row.name.trim())continue;
   const enabled=/^[a-z0-9][a-z0-9 -]{0,39}$/.test(row.key||"");
   const option=el("option","",row.name+(enabled?"":" (PIN not set)"));
   option.value=enabled?row.key:"";option.disabled=!enabled;picker.append(option);
  }
  picker.disabled=false;
  info.textContent=rows.length?"":"No active nurses are listed yet.";
 }catch{
  info.replaceChildren(document.createTextNode("This staff link can’t load. Ask Papa for the current link, or "),
   el("a","","use regular sign-in."));
  info.lastChild.href=location.pathname;
 }
}
if(currentTherapistKey!==undefined)void therapistEntry(currentTherapistKey);else void loadStaffPicker();

$("staff-role")?.addEventListener("change",()=>{
 syncThemeScope();
 const pwd=$("password"),nurse=$("staff-role").value==="nurse";
 pwd.value="";pwd.placeholder=nurse?"6-digit nurse PIN":"";
 pwd.autocomplete=nurse?"off":"current-password";
 if($("staff-link-help"))$("staff-link-help").hidden=!nurse||Boolean(staffLinkCode);
 const therapy=["pt","ot"].includes($("staff-role").value);
 if($("therapist-link-help"))$("therapist-link-help").hidden=!therapy;
 $("login-submit").disabled=therapy;

 $("login-error").hidden=true;
});
loginForm.addEventListener("submit",async e=>{
 e.preventDefault();
 const err=$("login-error"),submit=$("login-submit"),pwd=$("password"),name=$("email");
 if(submit.disabled)return;
 const v=++state.version;
 err.hidden=true;submit.disabled=true;submit.textContent="Signing in…";
 const role=$("staff-role")?.value||"papa";
 const password=role==="nurse"?pwd.value.normalize("NFKC").trim():pwd.value;
 const typedName=role==="nurse"?(staffLinkCode?$("staff-name-picker").value:name.value.normalize("NFKC").trim()):name.value.trim();
 const request={name:typedName,password,...(role!=="papa"?{role}:{})};
 try{
  if(role==="nurse"&&staffLinkCode&&!typedName)throw new ApiError(400,"pick_nurse");
  if(role==="nurse"&&!/^\d{6}$/.test(password))throw new ApiError(400,"invalid_nurse_pin");
  const auth=await api("login",{method:"POST",data:request,token:null});
  request.password="";
  if(v!==state.version)return;
  if(typeof auth?.accessToken!=="string"||!auth.accessToken)throw new ApiError(502);
  const session=await api("session",{token:auth.accessToken});
  if(v!==state.version)return;
  if(!session.member?.id||!session.member?.name||!["papa","nurse"].includes(session.member.role))throw new ApiError(403);
  state.token=auth.accessToken;state.member=session.member;state.staffPinAdmin=session.staffPinAdmin===true&&session.member.role==="papa";state.scheduleAdmin=session.scheduleAdmin===true&&session.member.role==="papa";state.amendmentsEnabled=session.amendmentsEnabled===true&&session.member.role==="papa";state.messagesEnabled=session.messagesEnabled===true;state.videoEnabled=session.videoEnabled===true;state.videoRemote=session.videoRemote===true;state.appointmentsEnabled=session.appointmentsEnabled===true;state.route="today";
  // Removing the successful form lets the browser offer to save the PIN.
  // The app itself never stores it. The same cleared form returns at sign-out.
  loginForm.remove?.();name.value="";say(session.member.role==="nurse"&&auth.arrivalUpdated===false?
   "You’re signed in. The sign-in message couldn’t be confirmed; let Papa know directly.":"");shell();void loadCare();void loadAppointments();void loadNurseCartoon();if(state.messagesEnabled)void loadMessages();videoPilot?.start();void pollPapaAlerts();
 }catch(ex){
  if(v!==state.version)return;
  err.textContent=ex.code==="pick_nurse"?"Select your nurse name.":ex.code==="invalid_nurse_pin"?"Enter the nurse’s six-digit PIN, not Papa’s PIN.":ex.code==="staff_not_enabled"?"Therapist sign-in is not enabled yet.":ex.status===401?"Name or PIN wasn’t accepted.":ex.status===403?"This account does not have care-team access.":"Sign-in is unavailable. Try again or contact your care-team administrator.";
  err.hidden=false;
 }finally{
  request.password="";pwd.value="";submit.disabled=false;submit.textContent="Sign in";
 }
});
const videoPilot=(()=>{
 const panel=$("video-panel");
 if(!panel)return null;
 const controls=$("video-controls"),status=$("video-status"),toggle=$("video-toggle"),inner=$("video-inner");
 const stage=$("video-stage"),play=$("video-play"),countdown=$("video-countdown");
 let cutoff=null,countTick=null;
 let local=null,remote=null,videoSender=null,facing="user",flipping=false;
 let available=false;
 let expanded=false, call=null, nurses=[], pc=null, stream=null, scope=0, timer=null, callChange=0, mediaDeadline=null;
 let busy=false,polling=false,negotiating=false, phase="idle", display="", key="", mediaStatus="", retrySince=0, ignoreId="",permissionDenied=false;
 const eligible=()=>state.videoEnabled&&state.member&&typeof RTCPeerConnection==="function"&&navigator.mediaDevices?.getUserMedia;
 function update(text,problem=false){status.textContent=text;status.classList.toggle("error",problem);}
 function setExpanded(value){
  expanded=value;inner.hidden=!value;toggle.setAttribute("aria-expanded",String(value));draw();
 }
 function updateCountdown(){
  clearTimeout(countTick);countTick=null;
  if(cutoff===null){countdown.hidden=true;return;}
  const left=Math.ceil((cutoff-performance.now())/1000);
  if(left<=0){leave();display="Call ended after two minutes.";draw();goSoon(100);return;}
  countdown.hidden=false;
  countdown.textContent="Time left: "+Math.floor(left/60)+":"+String(left%60).padStart(2,"0");
  countTick=setTimeout(updateCountdown,Math.max(1,Math.min(250,cutoff-performance.now())));
 }
 function startCountdown(milliseconds){
  if(!Number.isFinite(milliseconds))return;
  const limit=performance.now()+Math.min(120000,Math.max(0,milliseconds));
  cutoff=cutoff===null?limit:Math.min(cutoff,limit);
  updateCountdown();
 }
 function stopMedia(){
  cutoff=null;clearTimeout(countTick);countTick=null;countdown.hidden=true;countdown.textContent="";
  scope++;negotiating=false;phase="idle";videoSender=null;facing="user";flipping=false;clearTimeout(mediaDeadline);mediaDeadline=null;
  const old=pc;pc=null;
  if(old){old.ontrack=null;old.onconnectionstatechange=null;old.close();}
  if(stream){stream.getTracks().forEach(track=>track.stop());stream=null;}
  if(local)local.srcObject=null;
  if(remote)remote.srcObject=null;
  local=remote=null;stage.replaceChildren();stage.hidden=true;play.hidden=true;mediaStatus="";
 }
 function leave(){
  const old=call, token=state.token;
  if(old&&(old.status==="accepted"||old.outgoing)&&token){
   // Attempt to tell the other screen, but never delay local track shutdown.
   void fetch("/.netlify/functions/care-api?action=video-command",{
    method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify({action:"end",id:old.id}),cache:"no-store",credentials:"same-origin",keepalive:true
   }).catch(()=>{});
  }
  if(old)ignoreId=old.id;
  call=null;key="";stopMedia();draw();
 }
 function reset(){
  clearTimeout(timer);timer=null;
  leave();nurses=[];ignoreId="";permissionDenied=false;polling=false;busy=false;display="";retrySince=0;expanded=false;available=false;panel.hidden=true;draw();
 }
 function usableSdp(s){return typeof s==="string"&&s.startsWith("v=0\r\n");}
 function waitForIce(connection){
  if(connection.iceGatheringState==="complete")return Promise.resolve();
  return new Promise(resolve=>{
   let timeout;
   const done=()=>{clearTimeout(timeout);connection.removeEventListener("icegatheringstatechange",listener);resolve();};
   const listener=()=>{if(connection.iceGatheringState==="complete")done();};
   connection.addEventListener("icegatheringstatechange",listener);
   timeout=setTimeout(done,state.videoRemote?8500:4500);
  });
 }
 function sync(result,baseScope){
  if(baseScope!==scope)return;
  if(Array.isArray(result.nurses)&&!result.call)nurses=result.nurses;
  if(result.call?.id===ignoreId)return;
  if(result.call&&["ringing","accepted"].includes(result.call.status)){
   if(call?.id!==result.call.id){if(call)stopMedia();display="";}
   call=result.call;
   if(Number.isFinite(call.remainingMs)){
    startCountdown(call.remainingMs);
    if(!call)return;
   }
   if(!call.outgoing)setExpanded(true);
  }else{
   if(call){stopMedia();display="The call ended or expired.";}
   call=null;
  }
  draw();
  if(call?.status==="accepted"&&pc)void advance();
 }
 async function command(op,args={}){
  const s=scope,v=state.version;
  const out=await api("video-command",{method:"POST",data:{action:op,...args}});
  if(v!==state.version||s!==scope)return null;
  return out;
 }
 async function action(op,extras){
  if(busy||permissionDenied||!eligible()||document.visibilityState!=="visible")return;
  const activeCall=call, s=scope, v=state.version;
  callChange++;busy=true;display="";draw();
  try{
   const data=await command(op,{...(op==="start"?{}:{id:activeCall?.id}),...extras});
   if(!data)return;
   if(op==="start")retrySince=0;
   sync(data,s);
  }catch(e){
   if(s!==scope||v!==state.version)return;
   if(e.status===401||e.status===403){permissionDenied=true;leave();display="Video access ended. Sign in again.";}
   else display=e.status===409?"The call is unavailable or the other person is busy.":"Couldn’t reach video calling. Try again.";
   draw();
  }finally{if(v===state.version){busy=false;draw();}}
  goSoon(50);
 }
 function goSoon(ms){
  clearTimeout(timer);
  if(eligible()&&!permissionDenied&&document.visibilityState==="visible")timer=setTimeout(()=>void poll(),ms);
 }
 async function poll(){
  if(polling||!eligible()||document.visibilityState!=="visible"){goSoon(1000);return;}
  if(busy||negotiating){goSoon(1100);return;}
  const token=state.token,v=state.version,s=scope,change=callChange;
  polling=true;
  try{
   const result=await api("video-state",{token});
   if(v===state.version)available=result.available!==false;
   if(v!==state.version||s!==scope||change!==callChange)return;
   retrySince=0;
   sync(result,s);
  }catch(e){
   if(v!==state.version||s!==scope||change!==callChange)return;
   if(call&&(!retrySince||Date.now()-retrySince>12000)){
    if(!retrySince)retrySince=Date.now();
    else {leave();display="The call disconnected. Try again.";draw();}
   }
   if(e.status===401||e.status===403){permissionDenied=true;leave();display="Video access ended. Sign in again.";draw();}
  }finally{
   if(v===state.version){polling=false;goSoon(call?1200:4500);}
  }
 }
 function draw(){
  panel.hidden=!eligible()||(state.route!=="messages"&&!call);
  if(panel.hidden)return;
  if(!expanded){inner.hidden=true;toggle.setAttribute("aria-expanded","false");return;}
  inner.hidden=false;toggle.setAttribute("aria-expanded","true");
  const id=call?.id||"",stateKey=JSON.stringify([id,call?.status,call?.outgoing,phase,busy,nurses,permissionDenied,available,flipping,Boolean(videoSender)]);
  if(key!==stateKey){
   key=stateKey;
   if(!call){
    const start=button(state.member.role==="papa"?"Call nurse":"Call Papa","video-camera","button primary",
     ()=>void action("start",state.member.role==="papa"?{recipient:select.value}:{}));
    start.disabled=busy||permissionDenied||(state.member.role==="nurse"&&!available);
    let select=null;
    if(state.member.role==="papa"){
     const previous=controls.querySelector("select")?.value;
     select=el("select","");select.id="video-recipient";
     const initial=el("option","",nurses.length?"Select on-duty nurse":"No nurse is rostered on duty now");initial.value="";
     select.append(initial);
     for(const row of nurses){const opt=el("option","",row.name);opt.value=row.id;select.append(opt);}
     if(previous)select.value=previous;
     start.disabled=busy||permissionDenied||!select.value;
     select.addEventListener("change",()=>{start.disabled=busy||permissionDenied||!select.value;});
    }
    controls.replaceChildren(...[select?label("On-duty nurse","person",select):null,start].filter(Boolean));
   }else if(call.status==="ringing"){
    controls.replaceChildren(...(call.outgoing?
      [button("Cancel call",null,"button",()=>void action("end"))]:
      [button("Accept",null,"button primary",()=>void action("accept")),
       button("Decline",null,"button",()=>void action("decline"))]));
   }else{
    const join=phase==="idle"?button("Join with camera & mic","video-camera","button primary",()=>void joinMedia()):null;
    const flip=videoSender?button(flipping?"Switching…":"Flip camera",null,"button",()=>void flipCamera()):null;
    if(flip)flip.disabled=flipping;
    controls.replaceChildren(...[join,flip].filter(Boolean),button("End call",null,"button video-end",()=>{
     leave();display="You ended the call on this device.";draw();goSoon(600);
    }));
   }
  }
  const msg=display||(call?.status==="ringing"?(call.outgoing?"Calling "+call.name+"…":call.name+" is calling."):
   call?.status==="accepted"?(mediaStatus||call.name+" accepted. Join when you’re ready."):(state.member.role==="nurse"&&!available?"Video calling is available during your rostered shift.":"Both people must keep iCare open."));
  update(msg,Boolean(display&&display.startsWith("Couldn’t")));
 }
 async function joinMedia(){
  if(!call||call.status!=="accepted"||phase!=="idle"||document.visibilityState!=="visible")return;
  const s=scope,v=state.version;
  phase="permission";display="";mediaStatus="Waiting for camera and microphone permission…";draw();
  try{
   let iceServers=[];
   const isRemote=state.videoRemote;
   if(isRemote){
    mediaStatus="Getting a private video connection…";draw();
    try{
     const config=await api("video-relay",{method:"POST",data:{id:call.id}});
     if(!Array.isArray(config.iceServers)||!config.iceServers.length)throw new ApiError(502);
     iceServers=config.iceServers;
    }catch(e){
     if(s!==scope||v!==state.version)return;
     stopMedia();display=e.status===429?"Wait a moment before trying again.":"Couldn’t reach the video relay. Try again or call directly.";draw();return;
    }
    if(s!==scope||v!==state.version||document.visibilityState!=="visible"||call?.status!=="accepted")return;
    mediaStatus="Waiting for camera and microphone permission…";draw();
   }
   const obtained=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480},facingMode:{ideal:"user"}},audio:true});
   if(s!==scope||v!==state.version||document.visibilityState!=="visible"||call?.status!=="accepted"){
    obtained.getTracks().forEach(track=>track.stop());return;
   }
   stream=obtained;phase="ready";mediaStatus="Waiting for "+call.name+" to join…";
   pc=new RTCPeerConnection({iceServers,iceTransportPolicy:isRemote?"relay":"all",bundlePolicy:"max-bundle"});
   const connection=pc;
   local=el("video","");remote=el("video","");
   local.id="video-local";remote.id="video-remote";
   local.autoplay=remote.autoplay=true;local.playsInline=remote.playsInline=true;local.muted=true;
   local.setAttribute("aria-label","Your video");remote.setAttribute("aria-label","Other caller’s video");
   stage.replaceChildren(remote,local);
   local.srcObject=stream;stage.hidden=false;
   stream.getTracks().forEach(track=>{
    const sender=connection.addTrack(track,stream);
    if(track.kind==="video")videoSender=sender;
   });
   connection.ontrack=event=>{
    if(connection!==pc)return;
    remote.srcObject=event.streams[0]||new MediaStream([event.track]);
    play.hidden=false;
    void remote.play().catch(()=>{});
   };
   const couldNotConnect=()=>{
    if(connection!==pc)return;
    leave();display=isRemote?"Couldn’t connect. Check internet access or use a regular call.":"Couldn’t connect. Both devices need the same network for this pilot.";draw();
   };
   mediaDeadline=setTimeout(couldNotConnect,28000);
   connection.onconnectionstatechange=()=>{
    if(connection!==pc)return;
    if(connection.connectionState==="connected"){
     clearTimeout(mediaDeadline);mediaDeadline=null;
     mediaStatus="Connected to "+call.name+".";
     if(cutoff===null){
      const currentScope=scope,id=call.id;
      startCountdown(120000);
      void command("connected",{id}).then(out=>{if(out)sync(out,currentScope);}).catch(()=>{
       // The local deadline still ends this connection if signaling is delayed.
       if(pc===connection)goSoon(100);
      });
     }
    }else if(connection.connectionState==="disconnected"){
     clearTimeout(mediaDeadline);mediaDeadline=setTimeout(couldNotConnect,8000);
     mediaStatus="Connection interrupted…";
    }else if(connection.connectionState==="failed")couldNotConnect();
    draw();
   };
   draw();void advance();
  }catch{
   if(s!==scope||v!==state.version)return;
   stopMedia();display="Camera or microphone unavailable. Check browser permissions, then try joining again.";draw();goSoon(750);
  }
 }
 async function flipCamera(){
  if(flipping||!videoSender||!stream||!pc||call?.status!=="accepted"||document.visibilityState!=="visible")return;
  const epoch=scope,session=state.version,origin=stream,sender=videoSender,previous=facing;
  const current=()=>epoch===scope&&session===state.version&&stream===origin&&videoSender===sender&&document.visibilityState==="visible";
  flipping=true;display="";draw();
  // Some phones cannot open both cameras at once. Stop only video, leaving audio intact.
  for(const track of origin.getVideoTracks()){track.stop();origin.removeTrack(track);}
  async function activate(mode){
   const replacement=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:640},height:{ideal:480},facingMode:{exact:mode}},audio:false});
   const next=replacement.getVideoTracks()[0];
   let owned=false;
   try{
    if(!next||!current())return false;
    await sender.replaceTrack(next);
    if(!current())return false;
    origin.addTrack(next);owned=true;facing=mode;return true;
   }finally{for(const track of replacement.getTracks())if(!owned||track!==next)track.stop();}
  }
  try{await activate(previous==="user"?"environment":"user");}
  catch{
   if(current()){
    try{await activate(previous);if(current())display="Other camera unavailable. Your camera is back on.";}
    catch{if(current())display="Couldn’t switch cameras. Audio is still on. End and rejoin to restore video.";}
   }
  }finally{if(current()){flipping=false;draw();}}
 }
 async function advance(){
  if(negotiating||!call||!pc||phase==="permission")return;
  const c=call,connection=pc,s=scope,v=state.version;
  const current=()=>c.id===call?.id&&connection===pc&&s===scope&&v===state.version&&document.visibilityState==="visible";
  const run=async(kind)=>{
   if(kind==="offer")await connection.setLocalDescription(await connection.createOffer());
   else{
    await connection.setRemoteDescription({type:"offer",sdp:c.offer});
    await connection.setLocalDescription(await connection.createAnswer());
   }
   await waitForIce(connection);
   const sdp=connection.localDescription?.sdp;
   if(!current())return;
   if(!usableSdp(sdp))throw Error("Missing SDP");
   const result=await command(kind,{id:c.id,sdp});
   if(!current()||!result)return;
   phase=kind==="offer"?"offered":"answered";
  };
  if(!(c.outgoing?(phase==="ready"||(phase==="offered"&&usableSdp(c.answer))):(phase==="ready"&&usableSdp(c.offer))))return;
  negotiating=true;
  try{
   if(c.outgoing&&phase==="offered"){
    await connection.setRemoteDescription({type:"answer",sdp:c.answer});
    if(current()){phase="answered";void command("clear",{id:c.id}).catch(()=>{});}
   }else await run(c.outgoing?"offer":"answer");
  }catch{
   if(current()){leave();display="Couldn’t establish a video connection. Try again or contact each other directly.";}
  }finally{
   if(v===state.version){negotiating=false;draw();goSoon(150);}
  }
 }
 toggle.addEventListener("click",()=>{setExpanded(call?true:!expanded);if(expanded)goSoon(50);});
 play.addEventListener("click",()=>{if(remote)void remote.play().catch(()=>{});});
 return {
  start(){if(!eligible())return;panel.hidden=false;draw();goSoon(50);},
  reset,
  draw,
  onVisibility(){
   if(document.visibilityState==="visible")goSoon(50);
   else if(call){leave();display="Call ended when iCare left the screen.";draw();}
  }
 };
})();
for(const b of document.querySelectorAll("[data-route]"))b.addEventListener("click",()=>route(b.dataset.route));
$("toggle-nav").addEventListener("click",()=>{state.collapsed=!state.collapsed;shell();});
setInterval(()=>{
 syncClock();void pollPapaAlerts();
 if(state.route==="calendar"&&document.visibilityState==="visible")syncCalendarDone();
 if(state.appointmentsEnabled&&document.visibilityState==="visible"&&state.appointmentStatus==="ready"){
  if(state.route==="today")renderAppointmentPeek();
  if(state.route==="appointments"&&!$("record-dialog").open){
   const current=state.appointments.filter(a=>appointmentDue(a)).map(a=>a.id).join(",");
   if(current!==($("workspace").dataset.appointmentDue||"")&&!$("workspace").querySelector(".appointment-actions button:disabled"))render();
  }
 }
 if(state.messagesEnabled&&["messages","today"].includes(state.route)&&document.visibilityState==="visible")void loadMessages();
 if(state.staffPinAdmin&&state.route==="team"&&document.visibilityState==="visible")void staffSignins();
 if(state.member&&state.route==="calendar"&&!state.calendarLoading&&state.calendarDay!==now().day&&!$("record-dialog").open)void loadCalendar();
 if(state.member&&state.load==="ready"&&state.day!==now().day&&!$("record-dialog").open)void loadCare();
},15000);
document.addEventListener("visibilitychange",()=>{
 videoPilot?.onVisibility();
 if(document.visibilityState==="visible")void pollPapaAlerts();else {papaAlerts=[];renderPapaAlerts();}
 if(state.member&&document.visibilityState==="visible"){
  if(state.route==="calendar"&&!state.calendarLoading&&!$("record-dialog").open&&!$("workspace").querySelector(".calendar-mark-done:disabled"))void loadCalendar();
  void loadCare();
  if(["today","appointments"].includes(state.route))void loadAppointments();
  if(state.route==="today")void loadNurseCartoon();
  if(state.messagesEnabled&&["messages","today"].includes(state.route))void loadMessages();
 }
});
window.addEventListener("pagehide",()=>{if(state.member)signout();});
window.addEventListener("pageshow",event=>{if(event.persisted&&state.member)signout();});
shell();
})();
