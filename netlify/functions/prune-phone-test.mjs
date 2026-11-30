import {getStore} from "@netlify/blobs";
import {storeKey} from "../lib/test-handler.mjs";
export const config={schedule:"*/10 * * * *"};
export default async (_req, context)=>{
 if(!context?.next_run)return new Response(null,{status:404});
 const store=getStore({name:"fictional-phone-test",consistency:"strong"});
 const row=await store.getWithMetadata(storeKey,{type:"json"});
 if(row?.data?.exp<Date.now()&&(row.data.offer||row.data.answer))
  await store.setJSON(storeKey,{...row.data,offer:null,answer:null},{onlyIfMatch:row.etag});
 return new Response(null,{status:204});
};
