import test from "node:test";import assert from "node:assert/strict";
const original=globalThis.fetch;
const mocked={SUPABASE_URL:"https://fixture.invalid",SUPABASE_SERVICE_ROLE_KEY:"fixture-key",SUPABASE_ANON_KEY:"fixture-anon"};
let h;globalThis.Deno={env:{get:key=>mocked[key]},serve:handler=>{h=handler;}};
await import("../supabase/functions/icare-nurse-signin/index.ts");
const parent="00000000-0000-0000-0000-000000000001";
const user="00000000-0000-0000-0000-000000000002";
const team="00000000-0000-0000-0000-000000000003";
const directory="00000000-0000-0000-0000-000000000004";
const reply=(body,status=200)=>Response.json(body,{status});
const req=(body,token)=>h(new Request("https://edge.invalid",{method:"POST",headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},body:JSON.stringify(body)}));
test("trusted owner, derived login secrets, rate cap, unattributed caller denied",async()=>{
 let record=null,used=0,block=false;
 globalThis.fetch=async (url,opts)=>{
  const u=new URL(url), b=opts.body?JSON.parse(opts.body):undefined;
  switch(u.pathname){
   case "/auth/v1/user":return opts.headers.authorization==="Bearer owner-token"?reply({id:parent,app_metadata:{icare_schedule_admin:true}}):reply({id:user,app_metadata:{icare_schedule_admin:false}});
   case "/rest/v1/care_members":assert.equal(u.searchParams.get("user_id"),"eq."+parent);return reply([{team_id:team}]);
   case "/rest/v1/care_directory":assert.equal(u.searchParams.get("team_id"),"eq."+team);return reply([{id:directory,name:"Fixture Nurse"}]);
   case "/rest/v1/care_staff_pin_accounts":return reply(record?[{user_id:user}]:[]);
   case "/auth/v1/admin/users":
    assert.equal(opts.headers.apikey,mocked.SUPABASE_SERVICE_ROLE_KEY);
    assert.match(b.password,/^[0-9a-f]{64}$/);assert(!b.email.includes("fixture nurse"));
    assert.deepEqual(b.app_metadata,{icare_live_staff:true,icare_staff_owner:parent});
    record=b;return reply({id:user});
   case "/rest/v1/rpc/care_register_pin_member":
    assert.deepEqual(b,{p_user:user,p_owner:parent,p_directory:directory,p_key:"fixture nurse"});return reply(true);
   case "/rest/v1/rpc/care_consume_staff_pin_attempt":assert.equal(b.p_key,"fixture nurse");used++;return reply(!block);
   case "/rest/v1/rpc/care_note_staff_signin":assert.deepEqual(b,{p_key:"fixture nurse",p_user:user});return reply(true);
   case "/auth/v1/token":assert.equal(opts.headers.apikey,mocked.SUPABASE_ANON_KEY);
    assert.equal(b.email,record.email);return b.password===record.password?reply({access_token:"fixture-access",refresh_token:"not-returned",user:{id:user}}):reply({},400);
   default:throw Error("Unexpected path");
  }
 };
 try{
 const set={action:"set-pin",id:directory,pin:"837441"};
 assert.equal((await req(set)).status,401);
 assert.equal((await req(set,"nurse-token")).status,403);
 assert.equal((await req({...set,pin:"111111"},"owner-token")).status,400);
 assert.equal((await req(set,"owner-token")).status,201);
 assert.equal((await req(set,"owner-token")).status,409);
 assert.equal((await req({action:"sign-in",name:"Fixture Nurse",pin:"837442"})).status,401);
 const ok=await req({action:"sign-in",name:"Fixture Nurse",pin:"837441"});
 assert.deepEqual(await ok.json(),{accessToken:"fixture-access",arrivalUpdated:true});
 block=true;assert.equal((await req({action:"sign-in",name:"Fixture Nurse",pin:"837441"})).status,401);
 assert.equal(used,3);
 } finally {globalThis.fetch=original;}
});
