(() => {
"use strict";
const byId=id=>document.getElementById(id);
const views={login:byId("therapy-login"),session:byId("therapy-session"),feed:byId("therapy-visits"),notice:byId("therapy-notice")};
const dt=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const stamp=v=>Number.isFinite(Date.parse(v))?dt.format(new Date(v)):"";
let token=null,generation=0,read=0;
function el(tag, cls, ...children){const n=document.createElement(tag);n.className=cls;n.append(...children.filter(x=>x!=null));return n;}
function button(text, cls, callback){const b=el("button",cls,text);b.type="button";b.onclick=callback;return b;}
function say(text=""){views.notice.textContent=text;views.notice.hidden=!text;}
function close(text=""){generation++;token=null;views.feed.replaceChildren();views.session.hidden=true;views.login.hidden=false;byId("therapy-password").value="";say(text);}
async function api(action,data,auth=token){
 const response=await fetch("/.netlify/functions/care-api?action="+action,{method:data?"POST":"GET",cache:"no-store",credentials:"same-origin",
   headers:{...(auth?{Authorization:"Bearer "+auth}:{}),...(data?{"Content-Type":"application/json"}:{})},body:data?JSON.stringify(data):undefined});
 if(!response.ok){const e=new Error();e.status=response.status;throw e;}
 return response.json();
}
async function load(){
 if(!token)return;
 const v=generation,r=++read;
 views.feed.replaceChildren(el("p","muted","Loading today’s appointments…"));
 try{
  const data=await api("therapy");
  if(v!==generation||r!==read)return;
  if(!Array.isArray(data.visits)||!["papa","therapist"].includes(data.role))throw new Error();
  for(const visit of data.visits){
   const status={scheduled:"Expected",on_way:"On the way",arrived:"Arrived"}[visit.status]||"Status unavailable";
   const badge=el("strong","therapy-status "+(visit.status==="arrived"?"is-arrived":visit.status==="on_way"?"is-on-way":""),status);
   const card=el("article","card therapy-card",
    el("div","therapy-card-head",el("div","",
      el("time","therapy-visit-time",stamp(visit.startsAt)),
      el("h3","",visit.discipline==="OT"?"Occupational therapy":"Physical therapy"),
      el("p","muted",String(visit.therapist))),badge));
   if(visit.statusAt)card.append(el("p","therapy-status-time","Updated "+stamp(visit.statusAt)+" · Bangkok"));
   if(visit.note)card.append(el("p","entry-note",String(visit.note)+(visit.noteAt?" · "+stamp(visit.noteAt):"")));
   if(data.role==="therapist"){
    const controls=el("div","therapy-actions");
    const memo=el("input","");memo.maxLength=160;memo.placeholder="e.g. @lobby";memo.setAttribute("aria-label","Short check-in note");
    let busy=false;
    const save=async kind=>{
     if(busy||v!==generation||r!==read)return;
     const note=memo.value.trim();
     if(kind==="note"&&!note){say("Type a short note first.");memo.focus();return;}
     busy=true;
     for(const b of card.querySelectorAll("button,input"))b.disabled=true;
     try{
      const saved=await api("therapy-update",{visitId:visit.id,version:visit.version,kind,note});
      if(v!==generation||r!==read)return;
      if(saved.version!==visit.version+1)throw new Error();
      say("Check-in saved.");await load();
     }catch(e){
      if(v!==generation||r!==read)return;
      if([401,403].includes(e.status)){close("This check-in is not available with your current sign-in.");return;}
      say("Save wasn’t confirmed. Check the refreshed status before trying again.");await load();
     }
    };
    if(visit.status!=="arrived")controls.append(button("Arrived","button primary",()=>void save("arrived")));
    if(visit.status==="scheduled")controls.append(button("On the way","button",()=>void save("on_way")));
    if(controls.childElementCount)card.append(controls);
    const noteLabel=el("label","therapy-note-label","Short check-in note");
    memo.id="therapy-note-"+visit.id;noteLabel.htmlFor=memo.id;
    card.append(noteLabel,el("div","therapy-note",memo,button("Send note","button",()=>void save("note"))));
   }
   views.feed.append(card);
  }
  views.feed.firstChild.remove();
  if(!data.visits.length)views.feed.append(el("div","card therapy-card","No appointments scheduled for today."));
 }catch(e){
  if(v!==generation||r!==read)return;
  if([401,403].includes(e.status)){close("Therapy access is not available with this sign-in.");return;}
  views.feed.replaceChildren(el("div","card therapy-card","Appointments couldn’t load. Tap Refresh to try again."));
 }
}
views.login.addEventListener("submit",async e=>{
 e.preventDefault();
 const submit=byId("therapy-submit");
 if(submit.disabled)return;
 const v=++generation;
 const credentials={email:byId("therapy-email").value,password:byId("therapy-password").value};
 byId("therapy-password").value="";submit.disabled=true;say();
 try{
  const response=await api("therapy-login",credentials,null);
  if(v!==generation||typeof response.accessToken!=="string"||!response.accessToken)throw new Error();
  token=response.accessToken;byId("therapy-email").value="";
  views.login.hidden=true;views.session.hidden=false;await load();
 }catch{if(v===generation)say("Sign-in did not succeed. This screen is for approved test accounts.");}
 finally{credentials.password="";submit.disabled=false;}
});
byId("therapy-refresh").onclick=()=>{say();void load();};
byId("therapy-signout").onclick=()=>close();
})();
