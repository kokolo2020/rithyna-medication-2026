import test from "node:test";
import assert from "node:assert/strict";
import {validateDay,resolveCoverage} from "../tools/shift-policy.mjs";
const day="2042-08-06", first={day,nurseId:"nurse-a",start:"08:00",end:"18:00",confirmed:true}, second={day,nurseId:"nurse-b",start:"18:00",end:"21:00",confirmed:true};
const check=(dueTime,roster=[first,second])=>resolveCoverage({day,dueTime,roster,papaId:"parent",activeNurseIds:new Set(["nurse-a","nurse-b"])});
test("adjacent shifts share no overlapping instant and select the nurse at dose time",()=>{
 assert.deepEqual(validateDay([second,first]),[{nurseId:"nurse-a",start:"08:00",end:"18:00"},{nurseId:"nurse-b",start:"18:00",end:"21:00"}]);
 assert.deepEqual(check("17:00"),{recipientId:"nurse-a"});
 assert.deepEqual(check("18:00"),{recipientId:"nurse-b"});
 assert.deepEqual(check("20:15"),{recipientId:"nurse-b"});
 assert.deepEqual(check("21:00"),{held:"no_unique_coverage"});
});
test("preserve Papa morning ownership; hold gaps, ambiguous or unchecked-in shifts",()=>{
 for(const t of ["06:00","09:00"])assert.deepEqual(check(t),{recipientId:"parent"});
 assert.deepEqual(check("14:00",[]),{held:"no_unique_coverage"});
 assert.deepEqual(check("20:15",[first,{...second,confirmed:false}]),{held:"shift_not_confirmed"});
 assert.deepEqual(check("17:00",[first,{...second,start:"17:00"}]),{held:"no_unique_coverage"});
 assert.throws(()=>validateDay([first,{...second,start:"17:00"}]),/overlap/);
 assert.throws(()=>validateDay([{...second,start:""}]),/Complete/);
});

import {planRosterImport} from "../tools/roster-import-dry-run.mjs";
test("roster import dry run preserves existing shifts and refuses to guess unknown hours or names",()=>{
 const shift={name:"Sample",start:"08:00",end:"18:00"};
 const result=planRosterImport({month:"2042-08",verifiedNurses:new Map([["Sample","account-a"]]),
  existing:[{day:"2042-08-02",revision:2,shifts:[{nurseId:"account-b",start:"09:00",end:"18:00"}]}],
  draft:[{day:"2042-08-01",shifts:[shift,{...shift,start:"18:00",end:"21:00"}]},
   {day:"2042-08-02",shifts:[shift]},{day:"2042-08-03",shifts:[]},
   {day:"2042-08-04",shifts:[{name:"Sample"}]},{day:"2042-08-05",shifts:[{...shift,name:"Unverified"}]}]});
 assert.deepEqual(result.writes,[{day:"2042-08-01",revision:0,change:"assign",shifts:[
  {nurseId:"account-a",start:"08:00",end:"18:00"},{nurseId:"account-a",start:"18:00",end:"21:00"}]}]);
 assert.deepEqual(result.held.map(x=>x.reason),["existing_shifts_require_review","blank_not_a_deletion","hours_missing","identity_not_verified"]);
});
