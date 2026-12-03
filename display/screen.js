"use strict";
const $=s=>document.getElementById(s), STORAGE="icare.family.display.key.v1", valid=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const hhmm=s=>typeof s==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s), dateOK=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s);
const zone="Asia/Bangkok", fmtDate=new Intl.DateTimeFormat("en-GB",{timeZone:zone,weekday:"short",day:"numeric",month:"short",year:"numeric"});
const fmtTime=new Intl.DateTimeFormat("en-GB",{timeZone:zone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const fmtDay=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
const isoDay=stamp=>{const t=Object.fromEntries(fmtDay.formatToParts(stamp).map(p=>[p.type,p.value]));return t.year+"-"+t.month+"-"+t.day};
const getStored=()=>{try{return localStorage.getItem(STORAGE)}catch{return null}};
let key=getStored(), snapshot=null, receipt=0, requestSeq=0, seen=null;
let reminderKeys=[], reminderAck=new Set(), reminderPlayed=new Set();
const ACK_STORE="icare.family.reminder.ack.v1";
try{const stored=JSON.parse(localStorage.getItem(ACK_STORE)||"[]");if(Array.isArray(stored))reminderAck=new Set(stored.filter(valid).slice(-50));}catch{}
function renderReminders(){
 const display=$("personal-alert");
 if(!display)return;
 const keys=key&&snapshot&&performance.now()-receipt<=45000&&document.visibilityState==="visible"?
  reminderKeys.filter(k=>!reminderAck.has(k)):[];
 display.hidden=!keys.length;
 if(!keys.length)return;
 const face=keys.length===1?"A reminder for Papa is coming up.":"Reminders for Papa are coming up.";
 if($("personal-alert-text").textContent!==face)$("personal-alert-text").textContent=face;
 if(!audibleAlert()&&audio?.state==="running"&&keys.some(k=>!reminderPlayed.has(k))){
  for(const k of keys)reminderPlayed.add(k);
  chime();
 }
}
$("personal-alert-dismiss").onclick=()=>{
 for(const k of reminderKeys)reminderAck.add(k);
 try{localStorage.setItem(ACK_STORE,JSON.stringify([...reminderAck].slice(-50)));}catch{}
 renderReminders();
};
function el(tag,txt,cls){const n=document.createElement(tag);if(txt)n.textContent=txt;if(cls)n.className=cls;return n;}
function row(a,b,cls){const li=el("li");li.append(el("strong",a),el("span",b,"pill"+(cls?" "+cls:"")));return li;}
async function api(action,body){
 const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),10000);
 try{
  const res=await fetch("/.netlify/functions/care-api?action="+action,{method:"POST",credentials:"omit",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:controller.signal});
  if(!res.ok)throw Object.assign(new Error("Request failed"),{status:res.status});
  return await res.json();
 }finally{clearTimeout(timer);}
}
const RING_INTERVAL_MS=3000, RING_LIMIT_MS=5*60*1000;
let audio=null, ringing=null, repeat=null, tones=new Set();
function stopSound(){
 if(repeat!==null)clearTimeout(repeat);
 repeat=null;ringing=null;
 for(const node of tones){try{node.stop();}catch{}}
 tones.clear();
}
function audibleAlert(){
 if(document.visibilityState!=="visible" || !snapshot || performance.now()-receipt>45000)return null;
 const now=snapshot.serverNowMs+Math.max(0,performance.now()-receipt), instant=Date.parse(snapshot.alertAt||"");
 return isoDay(now)===snapshot.day&&Number.isFinite(instant)&&instant<=now&&now-instant<RING_LIMIT_MS&&snapshot.alertAt!==seen?{id:snapshot.alertAt,remaining:RING_LIMIT_MS-(now-instant)}:null;
}
function chime(){
 if(audio?.state!=="running")return;
 [784,1047,1175].forEach((hz,index)=>{
  const osc=audio.createOscillator(),level=audio.createGain(),t=audio.currentTime+index*.19;
  osc.type="triangle";osc.frequency.value=hz;
  level.gain.setValueAtTime(.001,t);level.gain.exponentialRampToValueAtTime(.26,t+.025);
  level.gain.exponentialRampToValueAtTime(.001,t+.165);
  osc.connect(level);level.connect(audio.destination);tones.add(osc);
  osc.onended=()=>{osc.disconnect();level.disconnect();tones.delete(osc);};
  osc.start(t);osc.stop(t+.18);
 });
}
function syncAlertSound(){
 const id=audibleAlert()?.id;
 if(!id||audio?.state!=="running"){if(ringing)stopSound();return;}
 if(ringing===id)return;
 stopSound();ringing=id;
 const ring=()=>{
  const active=audibleAlert();
  if(active?.id!==id||audio?.state!=="running"){
   stopSound();$("papa-alert").classList.toggle("is-active",Boolean(active));return;
  }
  if(active.remaining>=600)chime();
  repeat=setTimeout(ring,Math.min(RING_INTERVAL_MS,Math.ceil(active.remaining)));
 };
 ring();
}
function soundStatus(){
 const n=$("sound-status");if(!n)return;
 n.textContent=audio?.state==="running"?"Chime enabled while this display is open.":"Tap Test sound to enable the chime while this display is open.";
}
$("test-sound")?.addEventListener("click",async()=>{
 try{
  const Context=window.AudioContext||window.webkitAudioContext;
  if(!Context)throw Error("No audio");
  if(!audio){
   audio=new Context();
   audio.onstatechange=()=>{soundStatus();syncAlertSound();};
  }
  await audio.resume();
  if(audio.state!=="running")throw Error("Audio still paused");
  if(ringing||!audibleAlert())chime();
  syncAlertSound();renderReminders();soundStatus();
 }catch{$("sound-status").textContent="Sound didn’t start. Check the iPad volume, then tap Test sound again.";}
});
function render(includeReminders=true){
 $("clock").textContent=fmtTime.format(new Date());
 if(includeReminders)renderReminders();
 if(!key)return;
 const now=snapshot?snapshot.serverNowMs+Math.max(0,performance.now()-receipt):Date.now();
 $("clock").textContent=fmtTime.format(now);$("date").textContent=fmtDate.format(now);
 if(!snapshot||performance.now()-receipt>45000||isoDay(now)!==snapshot.day){
  if(snapshot)$("sync").textContent="Status isn’t current. Tap Refresh.";
  $("papa-alert").hidden=true;syncAlertSound();
  $("next").textContent="No live status. Check with the care team.";
  $("next").classList.add("attention");$("doses").replaceChildren();$("appointments").replaceChildren();return;
 }
 const alertTime=Date.parse(snapshot.alertAt||"");
 const banner=$("papa-alert");
 banner.hidden=!Number.isFinite(alertTime)||alertTime>now||now-alertTime>=600000||snapshot.alertAt===seen;
 banner.classList.toggle("is-active",!banner.hidden&&now-alertTime<RING_LIMIT_MS);
 syncAlertSound();
 const time=fmtTime.format(now), doses=snapshot.doses.filter(d=>hhmm(d?.time)&&["pending","recorded","check"].includes(d.status));
 const due=doses.find(d=>d.status==="pending"&&d.time<=time);
 const upcoming=doses.find(d=>d.status==="pending"&&d.time>time);
 const minute=s=>Number(s.slice(0,2))*60+Number(s.slice(3));
 const soon=upcoming&&minute(upcoming.time)-minute(time)<=10;
 const check=doses.find(d=>d.status==="check");
 $("next").textContent=due?due.time+" • Not recorded. Check with the care team.":check?check.time+" • Record needs checking.":
 upcoming?(soon?"Coming up in "+(minute(upcoming.time)-minute(time))+" min • ":"Next scheduled time • ")+upcoming.time:
 doses.length?"All scheduled doses have been recorded.":"No doses scheduled today.";
 $("next").classList.toggle("attention",!!(due||soon||check));
 $("doses").replaceChildren(...(doses.length?doses.map(d=>{
  const given=d.status==="recorded", stamp=hhmm(d.recordedTime)?(dateOK(d.recordedDay)&&d.recordedDay!==snapshot.day?fmtDate.format(new Date(d.recordedDay+"T00:00:00+07:00"))+" ":"")+d.recordedTime:"";
  return row(d.time,given?(stamp?"Recorded • "+stamp:"Recorded"):d.status==="check"?"Check with team":d.time<=time?"Not recorded":"Upcoming",given?"good":d.status==="check"||d.time<=time?"wait":"");
 }):[el("li","Nothing scheduled today.")]));
 const visits=snapshot.appointments.filter(a=>dateOK(a?.day)&&["pt","ot","appointment"].includes(a.type));
 const lines=[];let prev;
 for(const a of visits){
  if(a.day!==prev){lines.push(el("li",a.day===snapshot.day?"Today":fmtDate.format(new Date(a.day+"T00:00:00+07:00")),"date-line"));prev=a.day;}
  lines.push(row(({pt:"Physical therapy",ot:"Occupational therapy",appointment:"Appointment"})[a.type]+" · "+(hhmm(a.time)?a.time:"Time pending"),a.done?"Done":"Scheduled",a.done?"good":""));
 }
 $("appointments").replaceChildren(...(lines.length?lines:[el("li","No upcoming appointments.")]));
}
const scanned=/^#pair=([a-f0-9]{16})$/.exec(location.hash)?.[1];
if(location.hash.startsWith("#pair="))history.replaceState(null,"",location.pathname+location.search);
if(scanned&&!valid(key)){
 $("code").value=scanned;
 $("pair-status").textContent="Code loaded. Tap Pair iPad to use Safari, or add this page to the Home Screen first and enter the code in the new icon.";
}
function showPaired(on){$("pair").hidden=on;$("board").hidden=!on;}
function disconnect(message){
 ++requestSeq;key=null;snapshot=null;seen=null;reminderKeys=[];reminderPlayed.clear();reminderAck.clear();renderReminders();stopSound();try{localStorage.removeItem(STORAGE);localStorage.removeItem(ACK_STORE);}catch{}
 $("doses").replaceChildren();$("appointments").replaceChildren();$("date").textContent="";showPaired(false);$("pair-status").textContent=message;
}
async function refresh(){
 if(!valid(key))return;
 const seq=++requestSeq;
 try{
  const data=await api("display-data",{key});if(seq!==requestSeq)return;
  if(!Number.isFinite(data.serverNowMs)||!dateOK(data.day)||!Array.isArray(data.doses)||!Array.isArray(data.appointments))throw Error("Invalid response");
  snapshot=data;receipt=performance.now();$("sync").textContent="Live · Updated "+fmtTime.format(data.serverNowMs);
  render(false);
  try{
   const result=await api("display-reminder-alerts",{key});
   if(seq!==requestSeq)return;
   reminderKeys=Array.isArray(result.alerts)?result.alerts.map(a=>a?.key).filter(valid).slice(0,50):[];
   const live=new Set(reminderKeys);
   for(const k of reminderPlayed)if(!live.has(k))reminderPlayed.delete(k);
  }catch{if(seq!==requestSeq)return;reminderKeys=[];}
 }catch(e){
  if(seq!==requestSeq)return;
  if(e.status===404){disconnect("This iPad has been unpaired. Ask Papa for a new pairing code.");return;}
  snapshot=null;$("sync").textContent="Not connected. Tap Refresh.";
 }
 render();
}
$("pair-button").onclick=async()=>{
 const code=$("code").value.replace(/[\s-]/g,"").toLowerCase();
 if(!/^[a-f0-9]{16}$/.test(code)){$("pair-status").textContent="Paste the complete pairing code from Papa.";return;}
 $("pair-button").disabled=true;
 try{
  try{
   const probe=STORAGE+".probe";localStorage.setItem(probe,"1");localStorage.removeItem(probe);
  }catch{$("pair-status").textContent="This browser can’t save the pairing. Open iCare Display in Safari or from the Home Screen.";return;}
  const data=await api("display-pair",{code});
  if(!valid(data.key))throw Error("Invalid pairing");
  try{localStorage.setItem(STORAGE,data.key);}catch{$("pair-status").textContent="This browser can’t save the pairing. Open the installed iCare Display app and use a new code.";return;}
  key=data.key;$("code").value="";$("sync").textContent="Connecting…";showPaired(true);render();void refresh();
 }catch(e){$("pair-status").textContent=e.status===404?"That code expired or was used. Ask Papa for a new one.":"Couldn’t connect. Check Wi-Fi, then try again.";}
 finally{$("pair-button").disabled=false;}
};
$("seen").onclick=()=>{seen=snapshot?.alertAt??null;render();};
$("refresh").onclick=()=>void refresh();
$("forget").onclick=()=>{if(confirm("Disconnect the Family Display on this iPad?"))disconnect("Disconnected. Ask Papa for a new pairing code to reconnect.");};
showPaired(valid(key));render();if(valid(key))void refresh();
setInterval(()=>{render();},30000);
setInterval(()=>{if(document.visibilityState==="visible")void refresh();},15000);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"){snapshot=null;render();void refresh();}else {stopSound();renderReminders();}});
window.addEventListener("online",()=>void refresh());
window.addEventListener("offline",()=>{snapshot=null;$("sync").textContent="Not connected. Tap Refresh.";render();});
