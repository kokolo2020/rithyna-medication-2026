import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const output = new URL('public/', root);
const assets = ['index.html','assets/care.css','assets/care.js','assets/qrcode-4445225.mjs'];
await mkdir(new URL('assets/',output), { recursive:true });
for (const [folder, allowed] of [['',new Set(['assets','index.html'])],['assets/',new Set(['care.css','care.js','qrcode-4445225.mjs'])]]) {
  for (const existing of await readdir(new URL(folder,output), {withFileTypes:true})) {
    if (!allowed.has(existing.name) || (existing.name==='assets' ? !existing.isDirectory() : !existing.isFile())) {
      throw Error('Unexpected item in public output: '+folder+existing.name);
    }
  }
}
const version=async path=>createHash("sha256").update(await readFile(new URL(path,root))).digest("hex").slice(0,12);
const jsVersion=await version("assets/care.js"),cssVersion=await version("assets/care.css");
for(const name of assets){
  let content=await readFile(new URL(name,root),"utf8");
  if(name==="index.html" && process.env.ICARE_BUILD_LIVE==="true")content=content
    .replace("<body>","<body data-private-workspace>")
    .replace("iCare · Sign-in test","iCare · Private care workspace")
    .replace("v20 · Test workspace","v20 · Private workspace")
    .replace("Test workspace only. Use your test name and PIN. Do not enter real care information.","Sign in with your private name and PIN. Automatic reminders are not enabled.");
  if(name==="index.html" && process.env.ICARE_BUILD_LIVE==="true")
    content=content.replace('id="staff-role-field" hidden','id="staff-role-field"')
      .replace("Sign in with your private name and PIN. Automatic reminders are not enabled.","Papa and nurses use a name and PIN. Therapists use their private message link.");
  if(name==="index.html")content=content
   .replace("./assets/care.js","./assets/care.js?v="+jsVersion)
   .replace("./assets/care.css","./assets/care.css?v="+cssVersion);
  await writeFile(new URL(name,output),content);
}
console.log('Static assets prepared. Server code, schema and tests are not in public output.');
