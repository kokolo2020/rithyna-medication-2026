import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../netlify/functions/care-api.mjs';
const base='https://icare.example/.netlify/functions/care-api';
const papa='11111111-1111-4111-8111-111111111111',nurse='22222222-2222-4222-8222-222222222222', other='33333333-3333-4333-8333-333333333333';
const appt='44444444-4444-4444-8444-444444444444';
const get=(action,token,body)=> new Request(base+'?action='+action,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
function handler({actor=nurse, linked=true, failPatch=false, staffEnabled=true, hasLive=true, rows, completionStatus="done", requests=[]}={}){
 const transport=async (raw,opt)=>{
  const u=new URL(raw);
  if(u.pathname==='/auth/v1/user')return Response.json({id:actor,app_metadata:actor===papa?{icare_schedule_admin:true}:{icare_live_staff:true,icare_staff_owner:papa}});
  if(u.pathname.endsWith('/care_members'))return Response.json([{user_id:actor,display_name:'Synthetic user',role:actor===papa?'papa':'nurse'}]);
  if(u.pathname.endsWith('/care_has_active_pin_account'))return Response.json(linked);
  if(u.pathname.endsWith('/care_complete_appointment')){requests.push({u,opt});return Response.json({status:completionStatus});}
  if(u.pathname.endsWith('/care_calendar_plans')){
   requests.push({u,opt});
   if(failPatch)return Response.json([]);
   if(opt.method!=='GET')return Response.json([{id:appt}]);
   return Response.json(rows??[{id:appt,day:'2027-01-01',kind:'pt',label:'Synthetic PT',starts:'08:15:00',ends:null,created_by:nurse,revision:1}]);
  }
  throw Error('Unexpected stub path: '+u.pathname);
 };
 return createHandler({env:{SUPABASE_URL:'https://db.example',SUPABASE_ANON_KEY:'sb_publishable_fictional'},liveOwner:hasLive?{id:papa}:null,transport,staffEnabled,clock:()=>Date.parse('2026-12-31T17:10:00Z')});
}
test('requires a live authorized nurse or Papa; no anonymous reads, writes, disabled accounts or pilot access',async()=>{
 const h=handler();
 assert.equal((await h(get('appointments'))).status,401);
 assert.equal((await h(get('save-appointment',undefined,{operation:'add'}))).status,401);
 assert.equal((await handler({linked:false})(get('appointments','test'))).status,403);
 assert.equal((await handler({staffEnabled:false})(get('appointments','test'))).status,403);
 assert.equal((await handler({hasLive:false})(get('appointments','test'))).status,403);
});
test('Bangkok date and time at UTC rollover, read only appointment types, do not expose creator',async()=>{
 const requests=[];
 const r=await handler({actor:other,requests})(get('appointments','test'));
 assert.equal(r.status,200);
 assert.equal(r.headers.get('cache-control'),'no-store, private');
 const [e]=(await r.json()).events;
 assert.deepEqual(e,{id:appt,day:'2027-01-01',kind:'pt',label:'Synthetic PT',starts:'08:15',ends:null,revision:1,editable:false,completedAt:null,completedBy:null});
 const u=requests[0].u;
 assert.equal(u.searchParams.get('day'),'gte.2027-01-01');
 assert.equal(u.searchParams.get('or'),null);
 assert.equal(u.searchParams.get('kind'),'in.(appointment,pt,ot)');
 assert.equal(u.searchParams.get('cancelled_at'),'is.null');
});
test('nurse can add and update only through ownership and revision checks; Papa scope differs',async()=>{
 const requests=[];
 const h=handler({requests});
 const data={day:'2027-01-01',label:' Synthetic follow-up ',kind:'appointment',starts:'08:00',ends:null};
 assert.equal((await h(get('save-appointment','test',{...data,operation:'add',created_by:other,team_id:other}))).status,201);
 assert.deepEqual(JSON.parse(requests[0].opt.body),{...data,label:'Synthetic follow-up'});
 assert.equal((await h(get('save-appointment','test',{...data,id:appt,revision:1,operation:'edit'}))).status,200);
 assert.equal(requests[1].u.searchParams.get('revision'),'eq.1');assert.equal(requests[1].u.searchParams.get('created_by'),'eq.'+nurse);
 assert.equal(JSON.parse(requests[1].opt.body).revision,2);
 assert.equal((await handler({failPatch:true})(get('save-appointment','test',{id:appt,revision:1,operation:'cancel'}))).status,409);
 assert.equal((await handler({actor:papa,requests})(get('save-appointment','test',{id:appt,revision:2,operation:'cancel'}))).status,200);
 assert.equal(requests[2].u.searchParams.get('created_by'),null);
 assert.equal(requests[2].opt.method,'PATCH');
 assert.equal(JSON.parse(requests[2].opt.body).cancelled_at,'2026-12-31T17:10:00.000Z');
 for(const input of [{...data,kind:'nurse'},{...data,day:'2026-12-31'},{...data,starts:'00:01'},{...data,ends:'07:00'}])
   assert.equal((await h(get('save-appointment','test',{...input,operation:'add'}))).status,400);
});

test('completion is available to an authorized nurse without edit ownership, but never without an active session',async()=>{
 const requests=[];
 const data={id:appt,revision:1,completedBy:'Cannot spoof'};
 const h=handler({actor:other,requests});
 assert.equal((await h(get('complete-appointment',undefined,data))).status,401);
 assert.equal((await handler({linked:false})(get('complete-appointment','test',data))).status,403);
 const r=await h(get('complete-appointment','test',data));
 assert.deepEqual(await r.json(),{done:true});
 assert.deepEqual(JSON.parse(requests[0].opt.body),{p_id:appt,p_revision:1});
 assert.equal((await h(get('complete-appointment','test',{...data,revision:0}))).status,400);
 for(const [value,code] of [['not_due','appointment_not_due'],['conflict','appointment_conflict']]){
  const r=await handler({completionStatus:value})(get('complete-appointment','test',data));
  assert.equal(r.status,409);assert.equal((await r.json()).code,code);
 }
});

test('only Papa can load the calendar, with completion coordinates for appointments but never nurse shifts',async()=>{
 const rows=[{id:appt,revision:2,day:'2027-01-01',kind:'pt',label:'PT',starts:'00:01:00',ends:'00:02:00',completed_at:'2026-12-31T17:08:00Z',completed_by_name:'Example Nurse'},
  {id:nurse,revision:1,day:'2027-01-01',kind:'nurse',label:'Shift',starts:'08:00:00',ends:'20:00:00'}];
 const req=get('calendar&date=2027-01-01','test');
 assert.equal((await handler()(req)).status,403);
 const r=await handler({actor:papa,rows})(req);
 assert.equal(r.status,200);
 const [pt,shift]=(await r.json()).events;
 assert.equal(pt.id,appt);assert.equal(pt.revision,2);assert.equal(pt.completedBy,'Example Nurse');
 assert.equal(shift.id,undefined);assert.equal(shift.revision,undefined);
});
