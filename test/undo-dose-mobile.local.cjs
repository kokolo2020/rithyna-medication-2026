const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),http=require('node:http');
const id=i=>i+'0000000-0000-4000-8000-000000000000';
(async()=>{
 const host=http.createServer(async(req,res)=>{const p=new URL(req.url,'http://local').pathname,f=p==='/'?'index.html':p.slice(1);try{res.writeHead(200,{'Content-Type':f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'text/javascript'}).end(await fs.readFile('public/'+f));}catch{res.writeHead(404).end();}});
 await new Promise(r=>host.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.ICARE_CHROMIUM||'/tmp/icare-chrome',args:['--no-sandbox']});
 try{for(const role of ['papa','nurse','other']){
  const page=await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true});page.setDefaultTimeout(6000);
  page.on("pageerror",e=>console.error("PAGE ERROR",e));
  let undone=false,calls=0;const date='2026-12-02';let ts=Date.parse(date+'T06:50:00Z');const uid=id(role==='papa'?1:role==='nurse'?2:3);
  const slot={id:id(4),time:'14:00',label:'Example afternoon',items:[{name:'Fictional',amount:'1 sample'}]};
  const entry={id:id(5),slotId:slot.id,slotLabel:slot.label,scheduledTime:slot.time,actualTime:'13:45',scheduledDate:date,actualDate:date,revision:0,canAmend:role==='nurse',voided:false,loggedById:id(2),items:slot.items};
  await page.route('**/.netlify/functions/care-api?*',async r=>{
   const action=new URL(r.request().url()).searchParams.get('action');
   if(action==='undo-dose-confirmation'){assert.notEqual(role,'other');assert.deepEqual(r.request().postDataJSON(),{id:entry.id,revision:0,notGiven:true});calls++;undone=true;}
   return r.fulfill({json:{login:{accessToken:'test'},session:{member:{id:uid,name:'Example',role:role==='papa'?'papa':'nurse'},scheduleAdmin:role==='papa',amendmentsEnabled:role==='papa'},schedule:{date,serverNowMs:ts,slots:[slot]},history:{entries:[undone?{...entry,revision:1,voided:true,enteredInError:true,amendedBy:'Example',amendmentReason:'Accidental confirmation.'}:entry]},members:{members:[]},notes:{notes:[]},'undo-dose-confirmation':{revision:1}}[action]||{}});
  });
  await page.goto('http://127.0.0.1:'+host.address().port);
  await page.locator('#email').fill('Papa');await page.locator('#password').fill('123456789123451');await page.locator('#login-submit').click();
  await page.getByRole('button',{name:'View today’s progress'}).waitFor();
  await page.getByRole('button',{name:'View today’s progress'}).click();
  const undo=page.getByRole('button',{name:'Undo confirmation',exact:true});
  if(role==='other'){assert.equal(await undo.count(),0);await page.close();continue;}
  await undo.click().catch(async e=>{console.error(role,await page.locator('main').innerText());throw e;});
  const d=page.getByRole('dialog'),confirm=d.getByRole('button',{name:'Undo confirmation'});
  assert(await confirm.isDisabled());await d.getByRole('button',{name:'Cancel'}).click();assert.equal(calls,0);
  await undo.click().catch(async e=>{console.error(role,await page.locator('main').innerText());throw e;});await d.getByRole('checkbox').check();await confirm.click();
  const pending=page.getByRole('button',{name:'Given at 14:00'});await pending.waitFor();
  const different=page.getByRole('button',{name:'Log different time'});
  assert(await pending.isDisabled());assert(await different.isDisabled());assert.equal(calls,1);
  ts=Date.parse(date+'T07:05:00Z');
  await page.locator('#workspace').getByRole('button',{name:'Refresh',exact:true}).click();
  await pending.click();
  assert.equal(await d.locator('#actual-time').inputValue(),'14:00');
  assert.equal(await d.locator('#given-confirmed').isChecked(),false);
  await d.getByRole('button',{name:'Cancel',exact:true}).click();
  await different.click();
  assert.equal(await d.locator('#actual-time').inputValue(),'');
  await d.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.locator('#mobile-nav [data-route=records]').click();
  await page.getByText(/corrected medication records/).click();
  await page.getByText(/Confirmation undone by/).waitFor();
  await page.close();
 }}finally{await browser.close();host.close();}
 console.log('Mobile: Papa and owning nurse undo from Today’s Progress; other nurse excluded; slot and audit return.');
})().catch(e=>{console.error(e);process.exit(1)});
