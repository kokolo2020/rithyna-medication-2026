const vm=require("node:vm"),assert=require("node:assert/strict"),fs=require("node:fs");
const source=fs.readFileSync(require("node:path").join(__dirname,"../assets/care.js"),"utf8");
class Node {
 constructor(tag,t=""){this.tagName=tag;this.children=[];this.dataset={};this.attrs={};this.listeners={};this.value="";this._t=t;this.hidden=false;this.disabled=false;this.open=false;this.classList={toggle:()=>{}};}
 append(...a){this.children.push(...a);}
 prepend(...a){this.children.unshift(...a);}
 get textContent(){return this._t+this.children.map(x=>x.textContent).join("");}
 set textContent(t){this._t=t;this.children=[];}
 get childElementCount(){return this.children.length;}
 replaceChildren(...a){this._t="";this.children=[...a];}
 setAttribute(k,v){this.attrs[k]=v;}
 removeAttribute(k){delete this.attrs[k];}
 addEventListener(k,fn){this.listeners[k]=fn;}
 emit(k){return this.listeners[k]?.({preventDefault(){}});}
 showModal(){this.open=true;}
 close(){this.open=false;}
 focus(){}
}
const list=["app-shell","sidebar","toggle-nav","session-nav","mobile-nav","workspace","signin","notice","record-dialog","login-form","email","password","login-error","login-submit"];
const walk=(node,fn)=>fn(node)?node:node?.children.map(x=>walk(x,fn)).find(Boolean);
const findText=(node,t,tag="button")=>walk(node,n=>n?.tagName===tag&&n.textContent.includes(t));
const tick=()=>new Promise(r=>setImmediate(r));
async function run(role,quick="",roster=false){
 const root=Object.fromEntries(list.map(id=>[id,new Node("div")]));
 const routes=["today","records","notes","roster"].map(route=>{const n=new Node("button");n.dataset.route=route;return n;});
 const listeners={};
 const doc={visibilityState:"visible",addEventListener:(name,fn)=>{listeners[name]=fn;},getElementById:id=>root[id],createElement:t=>new Node(t),createTextNode:t=>new Node("#text",t),createElementNS:(_,t)=>new Node(t),querySelector:()=>null,querySelectorAll:()=>routes};
 const member={id:"self",name:role==="papa"?"Demo Parent":"Demo Nurse",role};
 const slot={id:"slot-a",time:quick==="future"?"20:00:00":"06:00:00",label:"Morning care",items:[{name:"Fictional A",amount:"2 sample units"}]};
 let history=[],calls=[],recordRequests=[],simulateConflict=false, simulateNetwork=false;
 let notes=[], shift={day:"2042-08-06",revision:1,shifts:[{nurseId:"nurse-other",nurseName:"Another Nurse",start:"08:00",end:"18:00",confirmedAt:null}]}, rosterWrites=[];
 let server="2042-08-06T05:01:00Z",serverDay="2042-08-06";
 class TestDate extends Date { constructor(...a){super(...(a.length?a:["2042-08-05T15:01:00Z"]));} }
 doc.querySelectorAll=selector=>selector==="button[data-confirm-time]"?
  [findText(root.workspace,"Given at")].filter(Boolean):
  selector.includes('="notes"')?[routes[2]]:selector.includes('="roster"')?[routes[3]]:routes;
 const ctx={document:doc,window:{scrollTo(){},addEventListener(){}},URLSearchParams,Intl,Date:TestDate,Set,crypto:{randomUUID:()=>"12345678-abcd-49ab-9abc-123456789012"},performance:{now:()=>0},setInterval(){},fetch:async(url,opts)=>{
  const q=new URL(url,"https://local.invalid").searchParams, a=q.get("action");calls.push({a,day:q.get("date"),headers:opts.headers});
  const res=(out,status=200)=>({ok:status>=200&&status<300,status,json:async()=>out});
  if(a==="login"){const body=JSON.parse(opts.body);assert.equal(body.password,"synthetic-password");assert.equal(opts.headers.Authorization,undefined);return res({accessToken:"synthetic-token"});}
  assert.equal(opts.headers.Authorization,"Bearer synthetic-token");
  if(a==="session")return res({member,scheduleAdmin:role==="papa",rosterEnabled:roster});
  if(a==="roster"){assert(roster);return res({today:"2042-08-06",days:[shift]});}
  if(a==="roster-change"){
   assert(roster);
   const b=JSON.parse(opts.body);rosterWrites.push(b);
   shift={...shift,revision:b.revision+1,shifts:b.change==="assign"?b.shifts.map(z=>({...z,nurseName:"Another Nurse",confirmedAt:null})):shift.shifts.map(z=>({...z,confirmedAt:"2042-08-06T05:03:00Z"}))};
   return res({revision:shift.revision});
  }
  if(a==="notes"){assert.equal(role,"papa");return res({notes});}
  if(a==="add-note"){assert.equal(role,"papa");const saved={...JSON.parse(opts.body),createdAt:"2042-08-06T18:02:00Z",occurredAt:JSON.parse(opts.body).date==="2042-08-06"&&JSON.parse(opts.body).time==="12:02"?"2042-08-06T05:02:00Z":undefined};notes=[saved];return res({note:saved},201);}
  if(a==="schedule")return res({date:q.get("date")||serverDay,serverNowMs:Date.parse(server),slots:q.get("date")==="2042-08-05"?[{...slot,id:"historic-a",label:"Historical scheduled item"}]:quick==="remaining"?[slot,{...slot,id:"slot-b",time:"14:00",label:"Later care",items:[{name:"Fictional B",amount:"1 sample unit"}]}]:[slot]});
  if(a==="history")return res({entries:history});
  if(a==="members"){assert.equal(role,"papa");return res({members:[member,{id:"nurse-other",name:"Another Nurse",role:"nurse"}]});}
  if(a==="record"){
   const b=JSON.parse(opts.body);recordRequests.push(b);
   if(simulateConflict)return res({error:"duplicate",code:"duplicate"},409);
   if(simulateNetwork)throw Error("interrupted");
   const entry={id:"given-"+b.slotId, ...b, items:slot.items, givenBy:b.givenById?"Another Nurse":member.name,loggedBy:member.name,slotLabel:"Morning care"};
   history=[entry,...history];return res({entry},201);
  }
  throw Error("unexpected action");
 }};
 vm.runInNewContext(source,ctx);
 assert.equal(root["workspace"].hidden,true);
 root.email.value="fictional@example.invalid";root.password.value="synthetic-password";
 await root["login-form"].emit("submit");await tick();
 assert.equal(root.password.value,"");
 assert.equal(root["workspace"].hidden,false);
 assert.match(root["workspace"].textContent,/Fictional A/);
 assert.equal(calls.find(x=>x.a==="schedule").day,null);
 assert.match(root["workspace"].textContent,/6 Aug 2042/);
 assert.equal(walk(root.workspace,n=>n.className==="day-progress"),undefined);
 assert(!calls.some(x=>x.a==="notes"));
 const dialog=root["record-dialog"];
 function field(id){const e=walk(dialog,n=>n.id===id);assert(e,id);return e;}
 function form(){return walk(dialog,n=>n.tagName==="form");}
 if(roster){
  assert.equal(routes[3].hidden,false);
  routes[3].emit("click");await tick();
  assert.match(root.workspace.textContent,/Awaiting check-in/);
  if(role==="papa"){
   const currentDay=()=>walk(root.workspace,n=>n.tagName==="article"&&n.textContent.includes("6 Aug 2042"));
   const set=(id,value)=>{const node=walk(currentDay(),n=>n.id===id);assert(node);node.value=value;node.emit("change");};
   findText(currentDay(),"Add shift").emit("click");
   set("roster-nurse-2042-08-06-1","nurse-other");set("roster-from-2042-08-06-1","17:00");set("roster-to-2042-08-06-1","21:00");
   findText(currentDay(),"Save shifts").emit("click");
   assert.match(currentDay().textContent,/non-overlapping/);assert.equal(rosterWrites.length,0);
   set("roster-from-2042-08-06-1","18:00");
   findText(currentDay(),"Save shifts").emit("click");await tick();
   assert.deepEqual(rosterWrites[0],{day:"2042-08-06",revision:1,change:"assign",shifts:[
    {nurseId:"nurse-other",start:"08:00",end:"18:00"},{nurseId:"nurse-other",start:"18:00",end:"21:00"}]});
   findText(currentDay(),"Edit shift").emit("click");
   set("roster-from-2042-08-06-0","09:00");
   findText(currentDay(),"Save shifts").emit("click");await tick();
   assert.equal(rosterWrites[1].shifts[0].start,"09:00");
   findText(currentDay(),"Remove shift").emit("click");
   findText(currentDay(),"Save shifts").emit("click");await tick();
   assert.deepEqual(rosterWrites[2].shifts,[{nurseId:"nurse-other",start:"18:00",end:"21:00"}]);
  }else{
   const btn=findText(root.workspace,"Confirm shift");
   btn.emit("click");btn.emit("click");await tick();
   assert.match(root.workspace.textContent,/Shift confirmed/);
   assert.deepEqual(rosterWrites,[{day:"2042-08-06",revision:1,change:"check-in",start:"08:00"}]);
  }
  assert.equal(recordRequests.length,0);
  return;
 }
 if(role==="papa"){
  const count=calls.length;
  findText(root.workspace,"Manage schedule").emit("click");await tick();
  findText(dialog,"Add medication time").emit("click");
  assert(dialog.open);
  findText(dialog,"Open Care Notes instead").emit("click");await tick();
  assert(!dialog.open);
  assert.match(root.workspace.textContent,/Care Notes/);
  assert.deepEqual(calls.slice(count).map(x=>x.a),["schedule","notes"]);
  routes[0].emit("click");
 }
 if(quick){
  const confirm=findText(root.workspace,"Given at");
  assert(confirm);
  simulateConflict=quick==="duplicate";simulateNetwork=quick==="network";
  assert.equal(confirm.disabled,quick==="future");
  confirm.emit("click");
  confirm.emit("click"); // Even a stale DOM event cannot issue a second write.
  await tick();
  assert.equal(dialog.open,false);
  assert.equal(recordRequests.length,quick==="future"?0:1);
  if(quick==="future"){
   findText(root.workspace,"Log different time").emit("click");
   assert.equal(dialog.open,true);
   assert.equal(recordRequests.length,0);
  }else{
   assert.deepEqual(recordRequests[0],{slotId:"slot-a",scheduledDate:"2042-08-06",actualDate:"2042-08-06",actualTime:"06:00"});
   if(quick==="success"||quick==="remaining"){
    const pendingCards=walk(root.workspace,n=>n.className==="doses");
    assert.doesNotMatch(pendingCards?.textContent||"",/Fictional A/);
    assert.equal(walk(root.workspace,n=>n.className==="progress-timeline"),undefined);
    if(quick==="remaining"){
     assert.match(root.workspace.textContent,/Fictional B/);

    }else assert.match(root.workspace.textContent,/No doses left to record today/);
    assert.match(root.notice.textContent,/Given record saved/);
    if(role==="papa"){
     findText(root.workspace,"Manage schedule").emit("click");await tick();
     assert.match(dialog.textContent,/Morning care/);dialog.close();
    }else assert.equal(findText(root.workspace,"Manage schedule"),undefined);
    findText(root.workspace,"View today’s progress").emit("click");await tick();
    assert.match(walk(root.workspace,n=>n.className==="progress-timeline").textContent,/06:00.*Given.*Fictional A/);
    if(quick==="remaining")assert.match(root.workspace.textContent,/1 of 2 scheduled slots recorded/);
    assert.equal(findText(root.workspace,"Given at"),undefined);
    findText(root.workspace,"View records").emit("click");
    assert.match(root.workspace.textContent,/Fictional A/);
    assert(root.workspace.textContent.includes("Given by "+member.name+" · Confirmed by "+member.name));
   }else{
    assert.match(root.workspace.textContent,/Check status/);
    assert.equal(findText(root.workspace,"Given at"),undefined);
    assert.equal(findText(root.workspace,"Log different time"),undefined);
    assert.doesNotMatch(root.notice.textContent,/Given record saved/);
   }
  }
  return;
 }
 findText(root["workspace"],"Log different time").emit("click");
 field("actual-time").value="08:02";
 await form().emit("submit");assert.equal(recordRequests.length,0);assert.match(dialog.textContent,/already given before saving/);
 field("given-confirmed").checked=true;
 if(role==="papa")field("given-by").value="nurse-other";
 await form().emit("submit");await tick();
 assert.equal(recordRequests.length,1);
 assert.equal(recordRequests[0].actualDate,"2042-08-06");
 assert.equal(recordRequests[0].givenById,role==="papa"?"nurse-other":undefined);
 assert.equal(findText(root["workspace"],"Given at"),undefined);
 assert.equal(walk(root.workspace,n=>n.className==="progress-timeline"),undefined);
 assert.match(root["workspace"].textContent,/No doses left to record today/);
 findText(root.workspace,"View today’s progress").emit("click");await tick();
 assert.match(walk(root.workspace,n=>n.className==="progress-timeline").textContent,/08:02.*Given.*Fictional A/);
 assert.match(root["workspace"].textContent,/Today’s progress/);
 assert.match(root["workspace"].textContent,/1 of 1 scheduled slots recorded/);
 findText(root["workspace"],"View records").emit("click");
 assert.match(root["workspace"].textContent,role==="papa"?/Given by Another Nurse · Confirmed by Demo Parent/:/Given by Demo Nurse · Confirmed by Demo Nurse/);
 findText(root["workspace"],"Log past dose").emit("click");await tick();
 assert.equal(field("actual-date").value,"");
 field("actual-date").value="2042-08-06";
 field("scheduled-date").value="2042-08-05";field("scheduled-date").emit("change");await tick();
 assert.equal(field("actual-date").value,"2042-08-06");
 assert.equal(calls.filter(x=>x.a==="schedule").at(-1).day,"2042-08-05");
 field("scheduled-slot").value="historic-a";field("scheduled-slot").emit("change");
 field("actual-date").value="2042-08-06";field("actual-time").value="01:02";field("given-confirmed").checked=true;
 simulateConflict=true;await form().emit("submit");await tick();
 assert.equal(recordRequests.length,2);
 assert.equal(recordRequests[1].scheduledDate,"2042-08-05");assert.equal(recordRequests[1].actualDate,"2042-08-06");
 assert.match(dialog.textContent,/already exists/);await form().emit("submit");assert.equal(recordRequests.length,2);
 dialog.close();simulateConflict=false;
 findText(root["workspace"],"Log past dose").emit("click");await tick();
 field("scheduled-date").value="2042-08-05";field("scheduled-date").emit("change");await tick();
 field("scheduled-slot").value="historic-a";field("scheduled-slot").emit("change");
 assert.equal(findText(dialog,"Save given record").disabled,true);
 await form().emit("submit");assert.equal(recordRequests.length,2);
 const scheduledReads=()=>calls.filter(x=>x.a==="schedule"&&x.day===null).length;
 const before=scheduledReads();
 doc.visibilityState="hidden";listeners.visibilitychange();
 assert.equal(scheduledReads(),before);
 // Simulate sleep through Bangkok midnight: the browser monotonic clock remains at 0.
 server="2042-08-06T17:05:00Z";serverDay="2042-08-07";
 doc.visibilityState="visible";listeners.visibilitychange();await tick();
 assert.equal(scheduledReads(),before+1);
 routes[0].emit("click");
 assert.match(root["workspace"].textContent,/7 Aug 2042/);
 assert.equal(dialog.open,true);
 assert.equal(field("scheduled-date").value,"2042-08-05");
 dialog.close();
 if(role==="papa"){
   const originalPostCount=calls.filter(x=>x.a==="add-note").length;
   findText(root.workspace,"Add note").emit("click");await tick();
   assert.match(root.workspace.textContent,/Care Notes/);
   const box=walk(root.workspace,n=>n.id==="care-note");box.value="Synthetic care note";box.emit("input");
   const eventDate=walk(root.workspace,n=>n.id==="note-date"),eventTime=walk(root.workspace,n=>n.id==="note-time");
   assert.equal(eventDate.value,"2042-08-07");
   eventDate.value="2042-08-06";eventTime.value="12:02";
   eventDate.emit("change");eventTime.emit("change");
   await walk(root.workspace,n=>n.tagName==="form").emit("submit");await tick();
   assert.match(root.workspace.textContent,/Synthetic care note/);
   assert.match(root.workspace.textContent,/Happened.*12:02/);
   assert.equal(notes[0].text,"Synthetic care note");
   const field=id=>walk(root.workspace,n=>n.id===id);
   field("care-note").value="Another fictional note";
   field("note-med-name").value="Fictional medicine";
   await walk(root.workspace,n=>n.tagName==="form").emit("submit");await tick();
   assert.equal(calls.filter(x=>x.a==="add-note").length,originalPostCount+1);
   field("note-med-amount").value="Sample amount";
   await walk(root.workspace,n=>n.tagName==="form").emit("submit");await tick();
   assert.equal(notes[0].text,"Another fictional note\n\nMedication details: Fictional medicine · Sample amount");
   assert.equal(calls.filter(x=>x.a==="add-note").length,originalPostCount+2);
   assert(!calls.some(x=>x.a==="manage"));
 } else {
   routes[2].emit("click");assert(!calls.some(x=>x.a==="notes"));
 }
 findText(root["session-nav"],"","button").emit("click");
 assert.equal(root["workspace"].hidden,true);
 assert.equal(root["workspace"].textContent,"");
 assert.equal(root["record-dialog"].open,false);
 assert.equal(root["record-dialog"].textContent,"");
 if(role==="nurse")assert(!calls.some(x=>x.a==="members"));
}
(async()=>{
 await run("papa");await run("nurse");
 await run("papa","",true);await run("nurse","",true);
 for(const role of ["papa","nurse"])await run(role,"success");
 for(const quick of ["duplicate","network","future","remaining"])await run("papa",quick);
 console.log("Synthetic UI passed: one-tap Bangkok recording, double tap, duplicate, uncertain save, future slot, and existing manual logging and notes.");
})().catch(e=>{console.error(e);process.exitCode=1;});
