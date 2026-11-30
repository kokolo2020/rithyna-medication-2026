import {validateDay} from "./shift-policy.mjs";

// A private caller supplies an explicit name-to-member mapping and the
// current month roster from the same team. Never import real fixtures from Git.
export function planRosterImport({month,draft,verifiedNurses,existing}) {
 if(!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(month??"")||
    !Array.isArray(draft)||!(verifiedNurses instanceof Map)||!Array.isArray(existing))
   throw new TypeError("A month, a roster draft, verified nurse identities, and current roster are required");
 const input=new Map(), current=new Map(), result={writes:[],held:[],unchanged:[]};
 const valid=day=>typeof day==="string"&&day.startsWith(month+"-")&&day.length===10&&
  Number.isFinite(Date.parse(day))&&new Date(Date.parse(day)).toISOString().slice(0,10)===day;
 for(const row of existing){
  if(!valid(row?.day)||!Number.isInteger(row.revision)||row.revision<1||current.has(row.day))
   throw new TypeError("Invalid current roster");
  current.set(row.day,row);
 }
 for(const row of draft){
  if(!valid(row?.day)||!Array.isArray(row.shifts)||input.has(row.day))throw new TypeError("Invalid roster draft");
  input.set(row.day,row.shifts);
 }
 for(const [day,draftShifts] of [...input.entries()].sort()){
  const found=current.get(day);
  if(!draftShifts.length){result.held.push({day,reason:"blank_not_a_deletion"});continue;}
  const proposed=[];
  let reason;
  for(const z of draftShifts){
   const id=verifiedNurses.get(z?.name);
   if(typeof id!=="string"||!id){reason="identity_not_verified";break;}
   if(!z.start||!z.end){reason="hours_missing";break;}
   proposed.push({nurseId:id,start:z.start,end:z.end});
  }
  if(reason){result.held.push({day,reason});continue;}
  let planned;
  try{planned=validateDay(proposed);}catch{result.held.push({day,reason:"invalid_shift_times"});continue;}
  if(found?.shifts?.length){
   if(JSON.stringify(planned)===JSON.stringify(validateDay(found.shifts)))result.unchanged.push(day);
   else result.held.push({day,reason:"existing_shifts_require_review"});
  }else result.writes.push({day,revision:found?.revision??0,change:"assign",shifts:planned});
 }
 return result;
}
