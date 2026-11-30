import test from "node:test";
import assert from "node:assert/strict";
import {planAlerts} from "../tools/alert-planner.mjs";
const day="2026-11-25", teamId="fictional";
const time=(t,d=day)=>Date.parse(d+"T"+t+":00+07:00");
const event=(t)=>({day,teamId,scheduleKey:"slot",time:t,kind:"scheduled",reviewed:true,recorded:false});
const people=[{teamId,id:"p",role:"papa",active:true},{teamId,id:"n1",role:"nurse",active:true},{teamId,id:"n2",role:"nurse",active:true}];
const check=(nurseId)=>({teamId,day,confirmed:true,nurseId});
const plan=(o,now,opts={})=>planAlerts({now,occurrences:[o],caregivers:people,checkedIn:[check("n1")],previouslyClaimed:new Set(),...opts});
test("Papa always covers the morning; rejects early, expired, and already claimed",()=>{
 for(const t of ["06:00","09:00"]){
   const due=time(t);
   assert.equal(plan(event(t),due-600001).deliveries.length,0);
   const [sent]=plan(event(t),due-600000).deliveries;
   assert.equal(sent.recipientId,"p");
   assert.equal(sent.expiresAt,due);
   assert.equal(sent.ttlSeconds,599);
   assert.equal(plan(event(t),due).deliveries.length,0);
   assert.equal(plan(event(t),due-300000,{previouslyClaimed:new Set([sent.id])}).deliveries.length,0);
 }
});
test("roster swap sends to new confirmed nurse only and holds any ambiguity",()=>{
 const o=event("14:00"), now=time("13:50");
 assert.equal(plan(o,now).deliveries[0].recipientId,"n1");
 assert.equal(plan(o,now,{checkedIn:[check("n2")]}).deliveries[0].recipientId,"n2");
 for(const emptyOrMixed of [[],[check("n1"),check("n2")],[{...check("n1"),teamId:"outside"}]]){
   const r=plan(o,now,{checkedIn:emptyOrMixed});
   assert.equal(r.deliveries.length,0); assert.equal(r.held[0].reason,"no_unique_caregiver");
 }
});
test("unreviewed, already logged and standby entries never send; duplicate conflicting slots hold",()=>{
 const o=event("14:00"), now=time("13:50");
 for(const patch of [{kind:"standby"},{reviewed:false},{recorded:true},{recorded:null}]){
  assert.equal(plan({...o,...patch},now).deliveries.length,0);
 }
 assert.equal(plan(o,now,{occurrences:[o,{...o,time:"14:05"}]}).held[0].reason,"conflicting_occurrence");
 const payload=plan({...o,medicationName:"NOT FOR LOCK SCREEN"},now).deliveries[0];
 assert.ok(!JSON.stringify(payload).includes("NOT FOR LOCK SCREEN"));
});
test("Bangkok date boundary supports a slot just after midnight",()=>{
 const o={...event("00:02"),day:"2026-11-26"};
 const r=plan(o,time("23:52"),{checkedIn:[{...check("n2"),day:o.day}]});
 assert.equal(r.deliveries[0].recipientId,"n2");
});
