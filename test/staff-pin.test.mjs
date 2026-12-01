import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHandler} from '../netlify/functions/care-api.mjs';
const papa='11111111-1111-4111-8111-111111111111', nurse='22222222-2222-4222-8222-222222222222',
  team='33333333-3333-4333-8333-333333333333', directory='44444444-4444-4444-8444-444444444444';
const secret='synthetic-service-key', oldPIN='574103', nextPIN='642857';
let edge;
globalThis.Deno={env:{get:key=>({SUPABASE_URL:'https://db.example',SUPABASE_SERVICE_ROLE_KEY:secret,SUPABASE_ANON_KEY:'anon'})[key]},serve:cb=>{edge=cb;}};
await import('../supabase/functions/icare-nurse-signin/index.ts');
const req=(url,data,token)=>new Request(url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
const res=(value,status=200)=>Response.json(value,{status});
async function digest(value){
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Buffer.from(await crypto.subtle.sign('HMAC',key,enc.encode(value))).toString('hex');
}
const alias='n-'+(await digest('icare-nurse-email-v1:fictional nurse')).slice(0,40)+'@staff.icare-private-care.netlify.app';
const passwd=pin=>digest('icare-nurse-pin-v1:fictional nurse:'+pin);
test('Papa replaces the PIN on the same identity, old PIN fails and new PIN signs in, with no production calls',async()=>{
 let password=await passwd(oldPIN), updates=0, creates=0, archived=false, active=true, mismatch=false, wrongAlias=false, existing=true;
 const staffMeta={icare_live_staff:true,icare_staff_owner:papa};
 const transport=async (raw,opt)=>{
  const u=new URL(raw), b=opt.body?JSON.parse(opt.body):null, h=new Headers(opt.headers), bearer=h.get('authorization');
  if(u.pathname.endsWith('/icare-nurse-signin'))return edge(req(u,b,bearer?.slice(7)));
  if(u.pathname==='/auth/v1/user')return bearer==='Bearer papa-token'?res({id:papa,app_metadata:{icare_schedule_admin:true}}):
   bearer==='Bearer nurse-token'?res({id:nurse,app_metadata:staffMeta}):res({},401);
  if(u.pathname.endsWith('/care_members')){
   if(u.searchParams.get('role')==='eq.papa')return res([{team_id:team}]);
   if(u.searchParams.get('role')==='eq.nurse'){
    assert.equal(bearer,'Bearer papa-token');
    assert.equal(u.searchParams.get('team_id'),'eq.'+team);
    assert.equal(u.searchParams.get('user_id'),'eq.'+nurse);
    return res(active?[{user_id:nurse}]:[]);
   }
   return res([{user_id:bearer==='Bearer papa-token'?papa:nurse,display_name:'Fictional',role:bearer==='Bearer papa-token'?'papa':'nurse'}]);
  }
  if(u.pathname.endsWith('/care_directory')){
   assert.equal(u.searchParams.get('team_id'),'eq.'+team);
   assert.equal(u.searchParams.get('archived'),'eq.false');
   return res(!archived&&u.searchParams.get('id')==='eq.'+directory?[{id:directory,name:'Fictional Nurse'}]:[]);
  }
  if(u.pathname.endsWith('/care_staff_pin_accounts')){
   assert.equal(bearer,'Bearer '+secret);
   return res(existing?[{user_id:nurse,nurse_key:mismatch?'another name':'fictional nurse'}]:[]);
  }
  if(u.pathname.endsWith('/care_consume_staff_pin_attempt')||u.pathname.endsWith('/care_has_active_pin_account')||
     u.pathname.endsWith('/care_note_staff_signin')||u.pathname.endsWith('/care_register_pin_member'))return res(true);
  if(u.pathname.endsWith('/token'))return b.email===alias&&b.password===password?res({access_token:'nurse-token',user:{id:nurse}}):res({},400);
  if(u.pathname==='/auth/v1/admin/users'){
   assert.equal(opt.method,'POST');assert.equal(b.email,alias);assert.equal(bearer,'Bearer '+secret);
   creates++;return res({id:nurse},201);
  }
  if(u.pathname==='/auth/v1/admin/users/'+nurse){
   assert.equal(bearer,'Bearer '+secret);
   if(opt.method==='GET')return res({id:nurse,email:wrongAlias?'wrong@example.com':alias,app_metadata:staffMeta});
   assert.equal(opt.method,'PUT'); assert.deepEqual(Object.keys(b),['password']);
   assert.match(b.password,/^[a-f0-9]{64}$/); password=b.password;updates++;return res({id:nurse});
  }
  throw Error('Unexpected transport: '+u.pathname);
 };
 const previous=globalThis.fetch;globalThis.fetch=transport;
 try{
  const h=createHandler({env:{SUPABASE_URL:'https://db.example',SUPABASE_ANON_KEY:'anon'},transport,liveOwner:{id:papa},staffEnabled:true});
  const api=(extra={},token='papa-token')=>h(req('https://app.example/.netlify/functions/care-api?action=set-staff-pin',{id:directory,pin:nextPIN,...extra},token));
  const direct=(data,token)=>edge(req('https://db.example/functions/v1/icare-nurse-signin',data,token));
  const signin=pin=>direct({action:'sign-in',name:'Fictional Nurse',pin});
  assert.equal((await signin(oldPIN)).status,200);
  assert.equal((await api({replace:true},'')).status,401);
  assert.equal((await api({replace:true},'nurse-token')).status,403);
  assert.equal((await direct({action:'save-pin',id:directory,pin:nextPIN},'nurse-token')).status,403);
  assert.equal((await api({replace:true,id:team})).status,403);
  assert.equal((await api({replace:true,pin:'123456'})).status,400);
  assert.equal((await api({replace:'yes'})).status,400);
  assert.equal((await api()).status,409);
  archived=true;assert.equal((await api({replace:true})).status,403);archived=false;
  active=false;assert.equal((await api({replace:true})).status,403);active=true;
  wrongAlias=true;assert.equal((await api({replace:true})).status,403);wrongAlias=false;
  mismatch=true;const conflict=await api({replace:true});assert.equal(conflict.status,409);
  assert.equal((await conflict.json()).code,'nurse_name_changed');mismatch=false;
  assert.equal(updates,0);
  const reset=await api({replace:true});assert.equal(reset.status,200);
  assert.deepEqual(await reset.json(),{reset:true});assert.equal(reset.headers.get('cache-control'),'no-store, private');
  assert.equal(password,await passwd(nextPIN)); assert.equal(updates,1);assert.equal(creates,0);
  assert.equal((await signin(oldPIN)).status,401);assert.equal((await signin(nextPIN)).status,200);
  existing=false;const create=await api({replace:true});assert.equal(create.status,201);assert.deepEqual(await create.json(),{created:true});
  assert.equal(creates,1);assert.equal(updates,1);
 }finally{globalThis.fetch=previous;}
});
