// Pure iCare reminder policy. No notification, network, database write, or scheduler.
export const LEAD_MINUTES = 10;
const DAY_MS = 86400000;
const MINUTE = 60000;
const validDate = day => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(Date.parse(day)) && new Date(Date.parse(day)).toISOString().slice(0,10) === day;
const validTime = time => typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const goodId = id => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const bangkokDate = ms => new Date(ms + 7*60*MINUTE).toISOString().slice(0,10);
const generic = "A scheduled care check is coming up. Open iCare to review.";
export function planAlerts({ now, occurrences, caregivers, checkedIn, previouslyClaimed }) {
  if (!Number.isSafeInteger(now) || Math.abs(now) > 8.63e15 ||
      !Array.isArray(occurrences) || !Array.isArray(caregivers) || !Array.isArray(checkedIn) ||
      !(previouslyClaimed instanceof Set)) throw new TypeError("Provide a complete alert snapshot");
  const deliveries = [], held = [];
  const seen = new Set(previouslyClaimed);
  const slots = new Map();
  const today = bangkokDate(now), tomorrow = bangkokDate(now + DAY_MS);
  for (const o of occurrences) {
    if (!o || !goodId(o.teamId) || !goodId(o.scheduleKey) || !validTime(o.time) ||
        !validDate(o.day) || ![today,tomorrow].includes(o.day)) continue;
    const id = [o.teamId,o.scheduleKey,o.day].join(":");
    if (slots.has(id)) { slots.set(id,null); continue; }
    slots.set(id,o);
  }
  for (const [id,o] of slots) {
    if (seen.has(id)) continue;
    if (o === null) { held.push({id,reason:"conflicting_occurrence"}); continue; }
    if (o.kind !== "scheduled" || o.reviewed !== true || o.recorded !== false) continue;
    const due = Date.parse(o.day+"T"+o.time+":00+07:00");
    if (now < due-LEAD_MINUTES*MINUTE || now >= due) continue;
    const role = o.time === "06:00" || o.time === "09:00" ? "papa" : "nurse";
    const eligible = caregivers.filter(c=>c?.teamId===o.teamId && c.active===true && c.role===role && goodId(c.id));
    const checked = checkedIn.filter(c=>c?.teamId===o.teamId && c.day===o.day &&
      c.confirmed===true && goodId(c.nurseId));
    const candidates = role === "papa" ? eligible :
      checked.length === 1 ? eligible.filter(c=>c.id===checked[0].nurseId) : [];
    if (candidates.length !== 1) { held.push({id,reason:"no_unique_caregiver"}); continue; }
    deliveries.push({id,recipientId:candidates[0].id,expiresAt:due,ttlSeconds:Math.floor((due-now-1)/1000),body:generic});
    seen.add(id);
  }
  return {deliveries,held};
}
