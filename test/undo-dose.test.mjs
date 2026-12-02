import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../netlify/functions/care-api.mjs';
const id=i=>i+'0000000-0000-4000-8000-000000000000';
test('undo requires explicit not-given affirmation and honors server ownership and revisions',async()=>{
 const [papa,nurse,row]=[1,2,3].map(id);let calls=0, denied=false;
 const h=createHandler({env:{SUPABASE_URL:'https://db.example',SUPABASE_ANON_KEY:'test'},liveOwner:{id:papa},amendmentsEnabled:true,staffEnabled:true,
  transport:async(raw,opt)=>{
   const path=new URL(raw).pathname, token=new Headers(opt.headers).get('authorization')?.slice(7), parent=token==='papa', who=parent?papa:nurse;
   if(path==='/auth/v1/user')return Response.json({id:who,app_metadata:parent?{icare_schedule_admin:true}:{icare_live_staff:true,icare_staff_owner:papa}});
   if(path.endsWith('/care_members'))return Response.json([{user_id:who,role:parent?'papa':'nurse',display_name:'Fictional'}]);
   if(path.endsWith('/care_has_active_pin_account'))return Response.json(true);
   if(path.endsWith('/care_undo_dose_confirmation')){
    calls++;assert.deepEqual(JSON.parse(opt.body),{p_id:row,p_version:0,p_not_given:true});
    return denied?Response.json({code:'42501'},{status:403}):Response.json(1);
   }
   throw Error(path);
  }});
 const send=(role,notGiven)=>h(new Request('https://example.test/?action=undo-dose-confirmation',{method:'POST',headers:{'Content-Type':'application/json',...(role?{Authorization:'Bearer '+role}:{})},body:JSON.stringify({id:row,revision:0,notGiven})}));
 assert.equal((await send(null,true)).status,401);
 assert.equal((await send('nurse',false)).status,400);assert.equal(calls,0);
 for(const who of ['papa','nurse'])assert.deepEqual(await (await send(who,true)).json(),{revision:1});
 denied=true;assert.equal((await send('nurse',true)).status,403);assert.equal(calls,3);
});
