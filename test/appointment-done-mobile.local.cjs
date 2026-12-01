const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),http=require('node:http');
const id=n=>n+'0000000-0000-4000-8000-000000000000';
(async()=>{
const srv=http.createServer(async(q,r)=>{
 const pathname=new URL(q.url,'http://local').pathname;
 const f=pathname==='/'?'index.html':pathname.slice(1);
 try{const body=await fs.readFile('public/'+f);r.writeHead(200,{'Content-Type':f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'text/javascript'}).end(body);}
 catch{r.writeHead(404).end();}
});
await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.ICARE_CHROMIUM||'/tmp/icare-chrome',args:['--no-sandbox']});
try{
 for(const [calendar,width] of [[false,390],[true,320]]){
 const p=await browser.newPage({viewport:{width,height:800},isMobile:true,hasTouch:true});
 await p.clock.install({time:new Date('2026-12-01T02:59:50Z')});
 let confirmed=false,called=0;
 const row=(n,label,starts,ends)=>({id:id(n),day:'2026-12-01',kind:'pt',label,starts,ends,editable:false,revision:1});
 await p.route('**/.netlify/functions/care-api?*',async r=>{
  const action=new URL(r.request().url()).searchParams.get('action');
  if(action==='complete-appointment'){called++;assert.deepEqual(r.request().postDataJSON(),{id:id(1),revision:1});confirmed=true;}
  const first=row(1,'Example PT','09:00','10:00');
  if(confirmed)Object.assign(first,{completedAt:'2026-12-01T03:00:01Z',completedBy:'Example Nurse',revision:2});
  return r.fulfill({json:{login:{accessToken:'test'},session:{member:{id:id(7),name:calendar?'Papa':'Example Nurse',role:calendar?'papa':'nurse'},scheduleAdmin:calendar,appointmentsEnabled:true},schedule:{date:'2026-12-01',slots:[]},history:{entries:[]},appointments:{events:[first,row(2,'No time',null,null),row(3,'Later','14:00',null)],more:false},calendar:{month:'2026-12-01',tomorrow:'2026-12-02',events:[first,row(2,'No time',null,null),row(3,'Later','14:00',null),{...row(4,'Shift','07:00','08:00'),kind:'nurse'}],tomorrowEvents:[]},'complete-appointment':{done:true}}[action]||{}});
 });
 await p.goto('http://127.0.0.1:'+srv.address().port);
 await p.locator('#email').fill('Papa');await p.locator('#password').fill('123456789123451');await p.locator('#login-submit').click();
 if(calendar)await p.locator('#mobile-nav [data-route=calendar]').click();
 else await p.getByRole('button',{name:'Appointments',exact:true}).first().click();
 await p.getByText('Example PT',{exact:true}).waitFor();
 assert.equal(await p.getByRole('button',{name:/^Mark .* Done$/}).count(),0);
 await p.clock.fastForward(20000);
 await p.getByRole('button',{name:'Mark Example PT Done',exact:true}).click();
 const status=p.getByText('Done · Example Nurse',{exact:true});
 await status.waitFor();
 const tick=status.locator('svg');
 assert.equal(await tick.locator('use').getAttribute('href'),'#check');
 assert.equal(await tick.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(21, 128, 61)');
 assert.equal(await tick.evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
 assert.equal(called,1);
 assert.equal(await p.getByRole('button',{name:/^Mark .* Done$/}).count(),0);
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 if(calendar)assert.equal(await p.getByRole('heading',{name:'Today',exact:true}).count(),1);
 console.log((calendar?'Papa calendar':'Nurse appointments')+' at '+width+'px: Done appears without reload at Bangkok end time; tap persists green tick and attribution; untimed visits and shifts excluded.');
 await p.close();
 }
}finally{await browser.close();srv.close();}
})().catch(e=>{console.error(e);process.exit(1);});
