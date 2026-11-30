import {getStore} from "@netlify/blobs";
import {createHandler} from "../lib/test-handler.mjs";
export default req=>createHandler({env:process.env, store:getStore({name:"fictional-phone-test",consistency:"strong"})})(req);
