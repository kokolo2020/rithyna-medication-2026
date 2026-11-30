(() => {
"use strict";
const $ = id => document.getElementById(id);
const state = {
  token:null, member:null, scheduleAdmin:false, amendmentsEnabled:false, rosterEnabled:false, rosterRead:0, members:[], slots:[], rows:[], historyOpenDays:null, progressOrder:"scheduled", route:"today",
  load:"idle", notes:[], noteStatus:"idle", noteDraft:"", noteMedName:"", noteMedAmount:"", noteMedOpen:false, noteWhen:null, noteRetry:null, noteBusy:false, noteRead:0, day:"", version:0, read:0, collapsed:false, uncertain:new Set(), confirming:new Set()
};
const tz = "Asia/Bangkok";
const dateFmt = new Intl.DateTimeFormat("en-CA",{timeZone:tz,year:"numeric",month:"2-digit",day:"2-digit"});
const timeFmt = new Intl.DateTimeFormat("en-GB",{timeZone:tz,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const niceDay = new Intl.DateTimeFormat("en-GB",{timeZone:"UTC",weekday:"short",day:"numeric",month:"short",year:"numeric"});
const showDate = x => /^\d{4}-\d{2}-\d{2}$/.test(x||"") ? niceDay.format(new Date(x+"T12:00:00Z")) : "Unknown date";
let clockAnchor=null, nurseCardRead=0, nurseCardChecked=0, nurseCardEnd="";
function clearNoteDraft(){state.noteDraft="";state.noteMedName="";state.noteMedAmount="";state.noteMedOpen=false;state.noteWhen=null;state.noteRetry=null;}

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
const recorded=(slotId,day)=>state.rows.find(e=>String(e.slotId)===String(slotId)&&e.scheduledDate===day);
function say(message="",problem=false) {
 const n=$("notice");n.className="notice"+(problem?" problem":"");n.textContent=message;n.hidden=!message;
}
class ApiError extends Error {
 constructor(status,code=""){super("Request failed");this.status=status;this.code=code;}
}
async function api(action,{method="GET",data,token=state.token,date}={}) {
 const q = new URLSearchParams({action}); if(date)q.set("date",date);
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
 if(loginParent&&!loginForm.parentNode)loginParent.append(loginForm);
 clockAnchor=null;clearNurseCard();clearNoteDraft();state.notes=[];state.noteStatus="idle";state.noteBusy=false;state.noteRead++;
 state.version++;state.read++;state.token=null;state.member=null;state.scheduleAdmin=false;state.amendmentsEnabled=false;state.members=[];state.slots=[];state.rows=[];state.historyOpenDays=null;state.progressOrder="scheduled";state.route="today";state.load="idle";state.day="";state.rosterEnabled=false;state.rosterRead++;state.uncertain=new Set();state.confirming=new Set();
 if($("record-dialog").open)$("record-dialog").close();
 $("record-dialog").replaceChildren();$("workspace").replaceChildren();$("password").value="";
 $("login-error").textContent="";$("login-error").hidden=true;
 shell();say(message,!!message);
}
function shell(){
 const ready=!!state.member;
 for(const n of document.querySelectorAll('[data-route="notes"]'))n.hidden=!state.scheduleAdmin;
 for(const n of document.querySelectorAll('[data-route="roster"]'))n.hidden=!state.rosterEnabled;
 $("app-shell").classList.toggle("signed",ready);$("app-shell").classList.toggle("collapsed",state.collapsed);
 for(const id of ["sidebar","toggle-nav","session-nav","mobile-nav","workspace"])$(id).hidden=!ready;
 $("signin").hidden=ready;
 const header=$("session-nav");header.replaceChildren();
 if(ready){
  const b=button("", "logout","icon-button",()=>signout());
  b.title="Sign out";b.setAttribute("aria-label","Sign out");
  header.append(el("div","session-name",el("strong","",state.member.name),el("small","",state.member.role==="papa"?"Parent":"Nurse")),b);
 }
 const toggle=$("toggle-nav");
 toggle.setAttribute("aria-expanded",String(!state.collapsed));toggle.setAttribute("aria-label",state.collapsed?"Show menu":"Hide menu");toggle.title=state.collapsed?"Show menu":"Hide menu";
}
function route(to){if(!state.member||(!["today","records","progress"].includes(to)&&!(state.scheduleAdmin&&to==="notes")&&!(state.rosterEnabled&&to==="roster")))return;state.route=to;render();if(to==="notes"||to==="progress")void loadNotes();if(to==="roster")void loadRoster();window.scrollTo(0,0);}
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
  for(const row of state.rows)state.uncertain.delete(requestKey(row.slotId,row.scheduledDate));
  render();if(!silent)void loadCurrentNurse();return true;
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
function hero(title,description){
 const t=el("strong","","");
 t.dataset.liveClock="true";
 return el("div","hero",el("div","",el("span","eyebrow",state.scheduleAdmin?"ICARE · PRIVATE WORKSPACE":"ICARE · TEST WORKSPACE"),el("h1","",title),el("p","",description)),
   el("div","clock",icon("clock"),el("div","",el("small","","Bangkok time"),t)));
}
function syncClock(){
 const stamp=now(),e=document.querySelector("[data-live-clock]");if(e)e.textContent=stamp.time;
 for(const b of document.querySelectorAll("button[data-confirm-time]")){
  if(b.dataset.confirmTime)b.disabled=stamp.day!==state.day||stamp.time<b.dataset.confirmTime;
 }
}
function refreshButton(){
 return button("Refresh","refresh","button",()=>{say();void loadCare();});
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
     el("span","progress-type",badge)),isNote?el("p","entry-note",val(r.text)):medList(r.items),
     e.scheduled?el("p","meta","Recorded time given: "+(hm(r.actualTime)||"Time unavailable")):null,
     isNote?null:confirmationDetails(r))));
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

function render(){
 if(!state.member)return;
 for(const n of document.querySelectorAll("[data-route]")){
  if(n.dataset.route===state.route||(state.route==="progress"&&n.dataset.route==="today"))n.setAttribute("aria-current","page");else n.removeAttribute("aria-current");
 }
 const root=$("workspace");
 if(state.route==="roster"&&state.rosterEnabled){if(!root.querySelector?.("#roster-view"))root.replaceChildren(el("div","", "Loading roster…"));return;}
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
 const head=hero(today?"Today":"Records",today?showDate(state.day||now().day):"Medication administration history");
 const caption=el("div","",el("h2","",today?"Medication schedule":"Administration log"),
  today?el("small","","Use “Given at” only if all items were given at that time. Otherwise, tap “Log different time.” Not recorded does not mean not given."):null);
 const actions=el("div","hero-inline",refreshButton());
 if(today)actions.append(button("View today’s progress","history","button",()=>route("progress")));
 if(today&&state.scheduleAdmin)actions.prepend(button("Add note","plus","button primary",()=>route("notes")));
 if(today&&state.load==="ready"&&state.scheduleAdmin)
  actions.append(button("Manage schedule","calendar","button",showScheduleSettings));
 if(!today&&state.load==="ready")actions.prepend(button("Log past dose","plus","button primary",()=>openRecord()));
 const section=el("div","section-head",caption,actions);
 root.replaceChildren(head,section);
 if(state.load==="loading"){root.append(empty("Loading care workspace","Retrieving the schedule and records.","clock"));syncClock();return;}
 if(state.load!=="ready"){root.append(empty("Care information couldn’t load","No new record can be made until the schedule and history load. "+emptyMessage,"shield"));syncClock();return;}
 if(today){
  if(!state.slots.length){root.append(empty("No medications scheduled","There are no schedule entries for this date."));syncClock();return;}
  const pending=state.slots.filter(s=>{const row=recorded(s.id,state.day);return !row||row.voided;});
  if(!pending.length){root.append(empty("No doses left to record today","Confirmed doses are in Records.","check"));syncClock();return;}
  const collection=el("div","doses");
  for(const s of pending.sort((a,b)=>hm(a.time).localeCompare(hm(b.time)))){
   const day=state.day,key=requestKey(s.id,day);
   const voided=recorded(s.id,day)?.voided===true;
   const unknown=state.uncertain.has(key),saving=state.confirming.has(key);
   const heading=el("div","dose-heading",tile("pill","coral"),
    el("div","dose-title",el("time","",hm(s.time)||"Time unavailable"),el("h3","",val(s.label,"Scheduled dose"))),
    status(false,voided?"Record deleted":unknown?"Check status":saving?"Saving…":""));
   const body=el("div","dose-list",medList(s.items));
   if(unknown)body.append(el("p","meta","Save status is uncertain. Check with your team before logging again."));
   const hasItems=Array.isArray(s.items)&&s.items.length>0;
   const a=el("div","actions");
   if(voided)body.append(el("p","meta","The record was deleted. Check with the care team; this is not a prompt to give the dose again."));
   if(!voided&&!unknown&&!saving&&hasItems){
    if(hm(s.time)){
     const confirm=button("Given at "+hm(s.time),"check","button primary",()=>void confirmAtScheduledTime(s,day));
     confirm.dataset.confirmTime=hm(s.time);a.append(confirm);
    }
    a.append(button("Log different time","clock","button",()=>{if(state.day===day)openRecord(s);}));
   }
   collection.append(el("article","card dose",heading,body,a.childElementCount?a:null));
  }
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

function clearNurseCard(){
 nurseCardRead++;nurseCardChecked=0;nurseCardEnd="";
 const panel=$("current-nurse-card");if(panel){panel.hidden=true;panel.replaceChildren();}
}
async function loadCurrentNurse(){
 const panel=$("current-nurse-card");
 if(!panel||!state.rosterEnabled||state.member?.role!=="papa")return;
 const session=state.version,request=++nurseCardRead;
 nurseCardChecked=performance.now();nurseCardEnd="";
 panel.hidden=true;panel.replaceChildren();
 try{
  const {card}=await api("current-nurse-card");
  if(session!==state.version||request!==nurseCardRead)return;
  if(!card){panel.replaceChildren(el("strong","","Nurse on duty"),el("p","muted","No confirmed shift right now"));panel.hidden=false;return;}
  if(!card.name||!hm(card.ends)||card.ends<=now().time)return;
  const portrait=el("div","nurse-initials",card.name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join("").toUpperCase());
  if(typeof card.jpeg==="string"&&card.jpeg.length<=60000&&/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(card.jpeg)){
   const photo=el("img","nurse-photo");photo.alt="";photo.src="data:image/jpeg;base64,"+card.jpeg;
   photo.addEventListener("load",()=>{if(portrait.isConnected)portrait.replaceChildren(photo);},{once:true});
  }
  panel.replaceChildren(el("strong","","Nurse on duty"),el("div","nurse-sidebar-person",portrait,
    el("div","",el("strong","",card.name),el("p","muted","Until "+card.ends+" · Bangkok"))));
  nurseCardEnd=card.ends;panel.hidden=false;
 }catch{/* Do not display stale coverage when the service is unreachable. */}
}

async function shrinkNursePhoto(file){
 if(!file||file.size>10000000||!["image/jpeg","image/png","image/webp","image/heic","image/heif"].includes(file.type))
   throw new Error("Choose a supported image under 10 MB.");
 const src=await new Promise((resolve,reject)=>{const f=new FileReader();f.onload=()=>resolve(f.result);f.onerror=reject;f.readAsDataURL(file);});
 const im=await new Promise((resolve,reject)=>{const e=new Image();e.onload=()=>resolve(e);e.onerror=reject;e.src=src;});
 const edge=Math.min(im.naturalWidth,im.naturalHeight);
 if(edge<16||im.naturalWidth*im.naturalHeight>80000000)throw new Error("Choose a smaller photo.");
 const canvas=document.createElement("canvas");canvas.width=canvas.height=Math.min(224,edge);
 const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.drawImage(im,(im.naturalWidth-edge)/2,(im.naturalHeight-edge)/2,edge,edge,0,0,canvas.width,canvas.height);
 const jpeg=canvas.toDataURL("image/jpeg",.78).split(",")[1];
 if(!jpeg||jpeg.length>60000)throw new Error("Choose a smaller photo.");
 return jpeg;
}
function nursePhotoManager(staff,current){
 if(!staff.length)return null;
 const box=el("details","card nurse-photo-manager"),select=el("select"),file=input("file","nurse-portrait");
 select.id="photo-nurse";file.accept="image/*";
 for(const m of staff){const o=el("option","",m.name);o.value=m.id;select.append(o);}
 let busy=false;
 const submit=button("Save photo","check","button primary",()=>void save(false));
 const remove=button("Remove photo",null,"button",()=>{if(window.confirm("Remove this nurse’s photo?"))void save(true);});
 async function save(deleting){
  if(busy||!current())return;
  const nurseId=select.value;busy=true;submit.disabled=remove.disabled=select.disabled=file.disabled=true;
  try{
   if(!deleting&&!file.files?.[0]){say("Choose a nurse photo first.",true);return;}
   const jpeg=deleting?null:await shrinkNursePhoto(file.files[0]);
   if(!current())return;
   const res=await api("nurse-photo",{method:"POST",data:{nurseId,jpeg}});
   if(!current())return;
   if(res?.saved!==true)throw new Error();
   file.value="";say(deleting?"Nurse photo removed.":"Nurse photo saved.");void loadCurrentNurse();
  }catch(e){if(current())say(e.message&&e.message!=="Request failed"?e.message:"Photo could not be saved. Try a JPEG or PNG.",true);}
  finally{busy=false;submit.disabled=remove.disabled=select.disabled=file.disabled=false;}
 }
 box.append(el("summary","","Manage nurse photos"),
  el("p","muted","Use a photo the nurse agrees to share. It is shown in the private sidebar during their confirmed shift."),
  label("Nurse","person",select),label("Portrait photo","person",file),el("div","actions",submit,remove));
 return box;
}

async function loadRoster(start=now().day.slice(0,7)+"-01"){
 const root=$("workspace"),v=state.version,r=++state.rosterRead;
 const current=()=>v===state.version&&r===state.rosterRead&&state.route==="roster";
 if(!current()||!state.rosterEnabled)return;
 const base=hero("Roster","Bangkok coverage · automatic alerts are off");
 base.id="roster-view";
 const month=input("month","roster-month",start.slice(0,7));month.required=true;month.min="2000-01";month.max="2099-12";
 month.addEventListener("change",()=>{if(/^[0-9]{4}-[0-9]{2}$/.test(month.value))void loadRoster(month.value+"-01");});
 const feed=el("div","entries",empty("Loading roster","Getting the latest coverage.","clock"));
 root.replaceChildren(base,el("div","actions",label("Month","calendar",month),button("Refresh roster","refresh","button",()=>void loadRoster(start))),feed);
 syncClock();
 try{
  const data=await api("roster",{date:start});
  if(!current())return;
  const days=dataShape(data,"days"), today=data.today;
  if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(today))throw new ApiError(502);
  const papa=state.member.role==="papa";
  const staff=papa ? dataShape(await api("members"),"members").filter(x=>x.role==="nurse") : [];
  if(!current())return;
  const photos=papa?nursePhotoManager(staff,current):null;if(photos)feed.before?.(photos);
  const list=[];
  const limit=new Date(Date.parse(today)+62*864e5).toISOString().slice(0,10);
  const d=new Date(start+"T00:00:00Z");
  for(;d.toISOString().slice(0,7)===start.slice(0,7);d.setUTCDate(d.getUTCDate()+1)){
   const day=d.toISOString().slice(0,10), row=days.find(x=>x.day===day), revision=row?.revision??0;
   if(!papa&&!row)continue;
   const shifts=Array.isArray(row?.shifts)?row.shifts:[];
   const details=el("div","",el("strong","",showDate(day)));
   const shiftList=el("div","roster-shifts");
   details.append(shiftList);
   const card=el("article","card entry roster-card"+(papa?"":" nurse-shift-card"),tile("calendar"),details);
   const editable=papa&&day>=today&&day<=limit;
   const draft=shifts.map(z=>({...z,editing:false}));
   const feedback=el("p","meta");feedback.setAttribute("aria-live","polite");
   const actions=el("div","actions");
   let busy=false,dirty=false;
   const save=async(change,payload)=>{
    if(busy||!current())return;
    busy=true;paint();
    try{await api("roster-change",{method:"POST",data:{day,revision,change,...payload}});
      if(current()){say(change==="assign"?"Shifts saved.":"Shift confirmed.");void loadCurrentNurse();void loadRoster(start);}
    }catch(e){
      if(!current())return;if(e.status===401){signout("Your session expired. Sign in again.");return;}
      if(e.status===400){busy=false;feedback.textContent="Check the shift times and try again.";paint();return;}
      say("Change not confirmed. Review the refreshed roster before retrying.",true);void loadRoster(start);
    }
   };
   function paint(){
    shiftList.replaceChildren();
    actions.replaceChildren();
    if(!draft.length)shiftList.append(el("p","muted","Unassigned"));
    for(const z of draft){
     const item=el("div","roster-shift");
     if(editable&&z.editing){
      const key=day+"-"+draft.indexOf(z);
      const choice=el("select");choice.id="roster-nurse-"+key;
      for(const [id,name] of [["","Choose a nurse"],...staff.map(m=>[m.id,m.name])]){
       const o=el("option","",name);o.value=id;choice.append(o);
      }
      choice.value=z.nurseId;
      const from=input("time","roster-from-"+key,z.start),through=input("time","roster-to-"+key,z.end);
      for(const [node,field] of [[choice,"nurseId"],[from,"start"],[through,"end"]]){
       node.disabled=busy;node.addEventListener("change",()=>{z[field]=node.value;dirty=true;});
      }
      item.append(el("div","roster-fields",label("Nurse","calendar",choice),label("Start","clock",from),label("End","clock",through)));
     }else{
      item.append(el("div","roster-shift-head",
       el("div","",el("strong","shift-hours",z.start+"–"+z.end),el("p","muted",z.nurseName||"Assigned nurse")),
       status(Boolean(z.confirmedAt),z.confirmedAt?"Shift confirmed":"Awaiting check-in")));
     }
     if(editable&&!busy){
      if(!z.editing)item.append(button("Edit shift","note","button",()=>{z.editing=true;paint();}));
      item.append(button("Remove shift",null,"button",()=>{draft.splice(draft.indexOf(z),1);dirty=true;paint();}));
     }else if(!papa&&!busy&&day===today&&!z.confirmedAt){
      item.append(button("Confirm shift","check","button primary",()=>void save("check-in",{start:z.start})));
     }
     shiftList.append(item);
    }
    if(editable&&!busy){
     if(draft.length<8)actions.append(button("Add shift","plus","button",()=>{draft.push({nurseId:"",start:"",end:"",editing:true});paint();}));
     actions.append(button("Save shifts","check","button primary",()=>{
      if(!dirty)return;
      const planned=draft.map(({nurseId,start,end})=>({nurseId,start,end})).sort((a,b)=>a.start.localeCompare(b.start));
      if(planned.some((z,k)=>!z.nurseId||!hm(z.start)||!hm(z.end)||z.start>=z.end||(k&&planned[k-1].end>z.start))){
       feedback.textContent="Choose a nurse and enter valid, non-overlapping shift times.";return;
      }
      feedback.textContent="";void save("assign",{shifts:planned});
     }));
    }
   }
   details.append(actions,feedback);
   paint();
   list.push(card);
  }
  feed.replaceChildren(...(list.length?list:[empty("No assignments this month","Ask Papa to check the roster.","calendar")]));
 }catch(e){
  if(!current())return;
  if(e.status===401){signout("Your session expired. Sign in again.");return;}
  feed.replaceChildren(empty("Roster unavailable","Refresh to try again. No shift or reminder has been confirmed.","calendar"));
 }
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
   const body=el("div","",el("h3","",val(e.slotLabel,"Scheduled dose")),el("time","",hm(e.actualTime)||"Time unavailable"),
     el("p","meta","Scheduled: "+showDate(e.scheduledDate)+(hm(e.scheduledTime)?" · "+hm(e.scheduledTime):"")),medList(e.items),
     confirmationDetails(e),e.note?el("p","entry-note",val(e.note)):null,amendmentAudit(e),amendmentActions(e,"dose"));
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
 save.type="submit";save.disabled=state.noteBusy;
 const tip=state.noteRetry?"Save wasn’t confirmed. Retry this same note to avoid a duplicate.":"Medication details are optional.";
 form.append(el("h2","","Add a note"),
   el("div","fields",label("Date (Bangkok)","calendar",date),label("Time (Bangkok)","clock",time)),useNow,
   label("Care note","note",field),medication,el("p","muted",tip),save);
 form.addEventListener("submit",async event=>{
  event.preventDefault();if(state.noteBusy||!state.scheduleAdmin||!field.value.trim())return;
  const med=medName.value.trim(),amount=medAmount.value.trim();
  if(!state.noteRetry&&Boolean(med)!==Boolean(amount)){say("Enter both medication name and amount, or leave both blank.",true);return;}
  const body=field.value.trim()+(med&&amount?"\n\nMedication details: "+med+" · "+amount:"");
  if(!state.noteRetry&&Array.from(body).length>1000){say("Shorten the note and medication details to 1,000 characters total.",true);return;}
  const v=state.version, payload=state.noteRetry||{id:crypto.randomUUID(),text:body,date:date.value,time:time.value};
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
   el("p","meta",(item.occurredAt?"Happened ":"Saved ")+noteStamp(item.occurredAt||item.createdAt)),el("p","entry-note",item.text),
   item.occurredAt?el("small","muted","Saved "+noteStamp(item.createdAt)):null,amendmentAudit(item),amendmentActions(item,"note"))));
 root.replaceChildren(hero("Care Notes","Daily updates and observations"),form,
   el("div","section-head",el("h2","","Saved notes"),button("Refresh notes","refresh","button",()=>void loadNotes())),list);
 const archive=amendmentArchive(state.notes,"note");if(archive)root.append(archive);
 syncClock();
}

function amendmentAudit(row){
 if(!row.revision)return null;
 return el("div","record-audit",el("p","meta",(row.voided?"Deleted by ":"Edited by ")+val(row.amendedBy,"Unknown")+
  (row.amendedAt?" · "+noteStamp(row.amendedAt):"")),row.amendmentReason?el("p","meta","Reason: "+row.amendmentReason):null);
}
function amendmentActions(row,kind){
 if(!state.amendmentsEnabled||!Number.isInteger(row.revision)||row.voided)return null;
 return el("div","record-amend-actions",button("Edit","note","button",()=>editCareRecord(row,kind,"edit")),
  button("Delete",null,"button",()=>editCareRecord(row,kind,"void")));
}
function amendmentArchive(rows,kind){
 const removed=rows.filter(r=>r.voided);
 if(!removed.length||!state.amendmentsEnabled)return null;
 const section=el("details","card deleted-records",el("summary","","Deleted "+(kind==="note"?"care notes":"medication records")+" ("+removed.length+")"));
 for(const row of removed){
  const text=kind==="note"?row.text:val(row.slotLabel,"Medication record");
  section.append(el("div","deleted-entry",el("strong","",text),kind==="dose"?
   el("p","meta",showDate(row.actualDate)+" · "+(hm(row.actualTime)||"Time unavailable")):null,amendmentAudit(row)));
 }
 return section;
}
function editCareRecord(row,kind,operation){
 const dialog=$("record-dialog"),session=state.version;
 if(dialog.open||!state.amendmentsEnabled||row.voided||!Number.isInteger(row.revision))return;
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
  e.preventDefault();if(busy||session!==state.version||!state.amendmentsEnabled)return;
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
   warn(ex.status===400?"Check the date, time, note, and reason.":
    "This change could not be confirmed. Close this form and refresh before trying again.");
   if(ex.status===400)save.disabled=false;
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
  const future=dataShape(result,"slots");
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
 const title=el("h2","",remove?"Remove medication time":existing?"Edit medication time":"Add medication time");title.id="record-title";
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
  if(!existing)form.append(button("Open Care Notes instead","note","button",()=>{
   dialog.close();dialog.replaceChildren();route("notes");
  }));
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

function openRecord(initialSlot){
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
 const actualTime=input("time","actual-time");actualTime.required=true;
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
const loginForm=$("login-form"),loginParent=loginForm.parentNode;
loginForm.addEventListener("submit",async e=>{
 e.preventDefault();
 const err=$("login-error"),submit=$("login-submit"),pwd=$("password"),name=$("email");
 if(submit.disabled)return;
 const v=++state.version;
 err.hidden=true;submit.disabled=true;submit.textContent="Signing in…";
 const request={name:name.value.trim(),password:pwd.value};
 try{
  const auth=await api("login",{method:"POST",data:request,token:null});
  request.password="";
  if(v!==state.version)return;
  if(typeof auth?.accessToken!=="string"||!auth.accessToken)throw new ApiError(502);
  const session=await api("session",{token:auth.accessToken});
  if(v!==state.version)return;
  if(!session.member?.id||!session.member?.name||!["papa","nurse"].includes(session.member.role))throw new ApiError(403);
  state.token=auth.accessToken;state.member=session.member;state.scheduleAdmin=session.scheduleAdmin===true&&session.member.role==="papa";state.rosterEnabled=session.rosterEnabled===true;state.amendmentsEnabled=session.amendmentsEnabled===true&&session.member.role==="papa";state.route="today";
  // Removing the successful form lets the browser offer to save the PIN.
  // The app itself never stores it. The same cleared form returns at sign-out.
  loginForm.remove?.();name.value="";say();shell();void loadCare();
 }catch(ex){
  if(v!==state.version)return;
  err.textContent=ex.status===401?"Name or PIN wasn’t accepted.":ex.status===403?"This account does not have care-team access.":"Sign-in is unavailable. Try again or contact your care-team administrator.";
  err.hidden=false;
 }finally{
  request.password="";pwd.value="";submit.disabled=false;submit.textContent="Sign in";
 }
});
for(const b of document.querySelectorAll("[data-route]"))b.addEventListener("click",()=>route(b.dataset.route));
$("toggle-nav").addEventListener("click",()=>{state.collapsed=!state.collapsed;shell();});
setInterval(()=>{
 syncClock();
 if(state.member&&state.rosterEnabled&&state.member.role==="papa"&&
   (nurseCardEnd&&nurseCardEnd<=now().time||performance.now()-nurseCardChecked>=60000))void loadCurrentNurse();
 if(state.member&&state.load==="ready"&&state.day!==now().day&&!$("record-dialog").open)void loadCare();
},15000);
document.addEventListener("visibilitychange",()=>{
 if(state.member&&document.visibilityState==="visible")void loadCare();
});
window.addEventListener("pagehide",()=>{if(state.member)signout();});
window.addEventListener("pageshow",event=>{if(event.persisted&&state.member)signout();});
shell();
})();
