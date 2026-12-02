import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../netlify/functions/care-api.mjs';
const id=i=>i+'0000000-0000-4000-8000-000000000000';
test('extra medication requires a caregiver, preserves zero confirmation writes and surfaces authority and duplicate failures',async()=>{
 const [papa,nurse,dose]=[1,2,3].map(id);let writes=0,simulated=null;
 const h=createHandler({env:{SUPABASE_URL:'https://db.example',SUPABASE_ANON_KEY:'test'},liveOwner:{id:papa},staffEnabled:true,
  transport:async(raw,opt)=>{
   const path=new URL(raw).pathname, parent=new Headers(opt.headers).get('authorization')==='Bearer papa', who=parent?papa:nurse;
   if(path==='/auth/v1/user')return Response.json({id:who,app_metadata:parent?{icare_schedule_admin:true}:{icare_live_staff:true,icare_staff_owner:papa}});
   if(path.endsWith('/care_members'))return Response.json([{user_id:who,role:parent?'papa':'nurse',display_name:'Example'}]);
   if(path.endsWith('/care_has_active_pin_account'))return Response.json(true);
   assert(path.endsWith('/care_add_one_time_medication'));writes++;
   assert.deepEqual(JSON.parse(opt.body),{p_id:dose,p_day:'2026-12-02',p_time:'14:00',p_name:'Example',p_amount:'1 example'});
   return simulated?Response.json({code:simulated},{status:400}):Response.json(dose);
  }});
 const send=(role,extra={})=>h(new Request('https://example.test/?action=add-extra-medication',{method:'POST',headers:{'Content-Type':'application/json',...(role?{Authorization:'Bearer '+role}:{})},body:JSON.stringify({id:dose,date:'2026-12-02',time:'14:00',name:' Example ',amount:'1 example',...extra})}));
 assert.equal((await send(null)).status,401);
 assert.equal((await send('nurse',{amount:''})).status,400);
 assert.equal(writes,0);
 for(const who of ['papa','nurse'])assert.deepEqual(await (await send(who)).json(),{id:dose,date:'2026-12-02'});
 simulated='42501';assert.equal((await send('nurse')).status,403);
 simulated='23505';assert.equal((await send('nurse')).status,409);
 assert.equal(writes,4);
});
