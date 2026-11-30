// Draft validation and routing only. No communication or database side effects.
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const validDay = day => date.test(day ?? "") && Number.isFinite(Date.parse(day)) &&
 new Date(Date.parse(day)).toISOString().slice(0,10)===day;
export function validateDay(shifts) {
 if (!Array.isArray(shifts) || shifts.length>8) throw new TypeError("Invalid shift list");
 const result=shifts.map(s=>{
   if(typeof s?.nurseId!=="string"||!s.nurseId||s.nurseId.length>128||
      !time.test(s.start??"")||!time.test(s.end??"")||s.start>=s.end)throw new TypeError("Complete each shift with a nurse, start, and end");
   return {nurseId:s.nurseId,start:s.start,end:s.end};
 }).sort((a,b)=>a.start.localeCompare(b.start));
 if(result.some((s,i)=>i&&result[i-1].end>s.start))throw new TypeError("Shifts cannot overlap");
 return result;
}
export function resolveCoverage({day,dueTime,roster,papaId,activeNurseIds}) {
 if(!validDay(day)||!time.test(dueTime??"")||!Array.isArray(roster)||!(activeNurseIds instanceof Set))throw new TypeError("Invalid routing snapshot");
 if(dueTime==="06:00"||dueTime==="09:00")return papaId?{recipientId:papaId}:{held:"papa_unavailable"};
 const shifts=roster.filter(s=>s?.day===day&&time.test(s.start??"")&&time.test(s.end??"")&&s.start<=dueTime&&dueTime<s.end);
 if(shifts.length!==1)return {held:"no_unique_coverage"};
 const s=shifts[0];
 if(!activeNurseIds.has(s.nurseId)||s.confirmed!==true)return {held:"shift_not_confirmed"};
 return {recipientId:s.nurseId};
}
