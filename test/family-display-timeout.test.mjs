import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
test('Family Display request times out during JSON parsing without AbortSignal.timeout',async()=>{
 const js=await readFile(new URL('../display/screen.js',import.meta.url),'utf8');
 const apiCode=js.slice(js.indexOf('async function api('),js.indexOf('const RING_INTERVAL_MS='));
 let fire,cleared=false,observed;
 const api=vm.runInNewContext(apiCode+'\napi',{
  AbortController,
  setTimeout:(f,n)=>{assert.equal(n,10000);fire=f;return 5;},
  clearTimeout:id=>{assert.equal(id,5);cleared=true;},
  fetch:async(_,{signal})=>({ok:true,json:()=>new Promise((res,rej)=>{
   observed=signal;signal.addEventListener('abort',()=>rej(signal.reason),{once:true});})})
 });
 const pending=api('display-data',{key:'test'});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(cleared,false);assert.equal(observed.aborted,false);
 fire();await assert.rejects(pending,{name:'AbortError'});assert.equal(cleared,true);
});
