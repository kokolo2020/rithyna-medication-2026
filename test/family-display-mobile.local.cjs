const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),http=require('node:http');
(async()=>{
 const host=http.createServer(async(req,res)=>{let p=new URL(req.url,'http://local').pathname;if(p.endsWith('/'))p+='index.html';try{res.writeHead(200,{'Content-Type':p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':'text/javascript'}).end(await fs.readFile('public'+p));}catch{res.writeHead(404).end();}});
 await new Promise(r=>host.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.ICARE_CHROMIUM||'/tmp/icare-chrome',args:['--no-sandbox']});
 try{
 const page=await browser.newPage({viewport:{width:768,height:1024},isMobile:true,hasTouch:true});
 await page.addInitScript(()=>{delete AbortSignal.timeout;});
 await page.clock.install();
 await page.addInitScript(()=>{window.chimes=0;window.AudioContext=class {constructor(){this.state='suspended';this.currentTime=0;this.destination={};}async resume(){this.state='running';}createOscillator(){return {frequency:{},connect(){},start(){window.chimes++;},stop(){}};}createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};}};});
 let revoked=false,failed=false,claimed=false,alert=null;
 let server=Date.parse('2026-12-02T06:50:00Z');
 await page.route('**/.netlify/functions/care-api?*',async route=>{
  const req=route.request(), body=req.postDataJSON(), action=new URL(req.url()).searchParams.get('action');
  assert.equal(req.headers().authorization,undefined);
  if(action==='display-pair'){assert(!claimed);assert.deepEqual(body,{code:'a'.repeat(16)});claimed=true;return route.fulfill({json:{key:'b'.repeat(64)}});}
  assert.equal(action,'display-data');assert.deepEqual(body,{key:'b'.repeat(64)});
  if(revoked||failed)return route.fulfill({status:revoked?404:503,json:{}});
  return route.fulfill({json:{day:'2026-12-02',serverNowMs:server,doses:[{time:'09:00',status:'recorded',recordedTime:'09:03',recordedDay:'2026-12-02'},{time:'14:00',status:'pending'}],appointments:[{day:'2026-12-02',type:'ot',time:null,done:false}],alertAt:alert,private:'NOT VISIBLE'}});
 });
 const url='http://127.0.0.1:'+host.address().port+'/display/';
 await page.goto(url+'#pair='+'a'.repeat(16));assert.equal(await page.getByLabel('Pairing code').inputValue(),'a'.repeat(16));assert(!page.url().includes('#pair='));await page.getByRole('button',{name:'Pair iPad'}).click();
 await page.getByText('Coming up in 10 min • 14:00').waitFor();
 await page.getByText('Recorded • 09:03').waitFor();await page.getByText('Occupational therapy · Time pending').waitFor();
 assert.equal(await page.getByText('NOT VISIBLE').count(),0);assert.equal(await page.getByRole('button',{name:/Confirm|Edit|Delete/}).count(),0);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.reload();await page.getByText('Recorded • 09:03').waitFor();
 await page.getByRole('button',{name:'Test sound'}).click();await page.getByText('Chime enabled while this display is open.').waitFor();assert.equal(await page.evaluate(()=>chimes),3);
 alert='2026-12-02T06:49:56Z';await page.getByRole('button',{name:'Refresh'}).click();
 const notice=page.getByText('Papa requests your attention');await notice.waitFor();
 assert.equal(await page.evaluate(()=>chimes),6);
 assert(await page.locator('#papa-alert').evaluate(el=>el.classList.contains('is-active')));
 await page.clock.runFor(2800);assert.equal(await page.evaluate(()=>chimes),6);
 await page.clock.runFor(300);assert.equal(await page.evaluate(()=>chimes),9);
 await page.getByRole('button',{name:'Acknowledge on iPad'}).click();assert.equal(await notice.isVisible(),false);
 await page.clock.runFor(3500);assert.equal(await page.evaluate(()=>chimes),9);
 // A distinct alert first reaches this display a few seconds before its five-minute cutoff.
 alert='2026-12-02T06:50:05Z';server=Date.parse('2026-12-02T06:55:00Z');
 await page.getByRole('button',{name:'Refresh'}).click();await notice.waitFor();
 assert.equal(await page.evaluate(()=>chimes),12);
 await page.clock.runFor(3100);assert.equal(await page.evaluate(()=>chimes),15);
 await page.clock.runFor(2500);assert.equal(await page.evaluate(()=>chimes),15);
 assert(await notice.isVisible());assert.equal(await page.locator('#papa-alert').evaluate(el=>el.classList.contains('is-active')),false);
 await page.getByRole('button',{name:'Acknowledge on iPad'}).click();
 failed=true;
 await page.getByRole('button',{name:'Refresh'}).click();await page.getByText('No live status. Check with the care team.').waitFor();
 assert.equal(await page.getByText('Recorded • 09:03').count(),0);failed=false;revoked=true;
 await page.getByRole('button',{name:'Refresh'}).click();await page.getByText('This iPad has been unpaired. Ask Papa for a new pairing code.').waitFor();
 console.log('iPad-size browser: pairing, automatic status, appointment calendar, offline concealment and revocation passed');
 }finally{await browser.close();host.close();}
})().catch(e=>{console.error(e);process.exit(1)});
