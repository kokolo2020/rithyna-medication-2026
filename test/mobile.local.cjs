const { chromium }=require('playwright'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path');
const stamp=Date.parse('2026-12-01T00:30:00Z');
(async()=>{
 const srv=http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://local'),p=u.pathname==='/'?'index.html':u.pathname.slice(1);
  try{const body=await fs.readFile(path.join('public',p));
   res.writeHead(200,{'content-type':p.endsWith('.html')?'text/html':p.endsWith('.css')?'text/css':'text/javascript',
    'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; form-action 'none'"});res.end(body);
  }catch{res.writeHead(404).end();}
 });
 await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+srv.address().port;
 const browser=await chromium.launch({executablePath:'/tmp/icare-chrome',args:['--no-sandbox']});
 try{
 const jpeg=(await fs.readFile('/tmp/icare-demo-avatar.jpg')).toString('base64');
 for(const width of [320,390,820]){
  const p=await browser.newPage({viewport:{width,height:900},timezoneId:"Pacific/Honolulu"});
  const errors=[];p.on('pageerror',e=>errors.push(String(e)));
  let role='nurse', updatedPortrait=null, items=[
   {id:'p',day:'2026-12-01',kind:'pt',label:'Synthetic physio',starts:'09:00',ends:'09:30',revision:1,editable:false},
   {id:'n',day:'2026-12-02',kind:'ot',label:'Synthetic OT',starts:'10:00',ends:null,revision:1,editable:true}];
  await p.route('**/.netlify/functions/care-api?*',async r=>{
   const a=new URL(r.request().url()).searchParams.get('action');
   const data={
    login:{accessToken:'sample'},session:{member:{id:'sample',name:role==='nurse'?'Example nurse':'Papa',role},appointmentsEnabled:true,scheduleAdmin:role==='papa', messagesEnabled:true},
    schedule:{date:'2026-12-01',serverNowMs:stamp,slots:[]},history:{entries:[]},members:{members:[]},
    appointments:{events:items.map(x=>({...x,editable:role==='papa'||x.editable}))}, 'nurse-cartoon':{jpeg:updatedPortrait||jpeg},
    calendar:{month:new URL(r.request().url()).searchParams.get('date'),tomorrow:'2026-12-02',events:[{day:'2026-12-01',kind:'pt',label:'Today fixture',starts:'11:00'},{day:'2026-12-02',kind:'ot',label:'Tomorrow fixture',starts:'15:30'}],tomorrowEvents:[{day:'2026-12-02',kind:'ot',label:'Tomorrow fixture',starts:'15:30'}]},
    'message-box':{messages:[]}
   }[a];
   if(a==='save-appointment'){
    const b=r.request().postDataJSON();
    if(b.operation==='add') items.push({...b,id:'new',revision:1,editable:true});
    if(b.operation==='edit') items=items.map(x=>x.id===b.id?{...x,...b,revision:x.revision+1}:x);
    if(b.operation==='cancel') items=items.filter(x=>x.id!==b.id);
    return r.fulfill({json:{saved:true}});
   }
   await r.fulfill({json:data||{}});
  });
  async function login(who){
    role=who;await p.locator('#staff-role').selectOption(who);
    await p.locator('#email').fill(who==='nurse'?'Example nurse':'Papa');
    await p.locator('#password').fill('000001');await p.locator('#login-submit').click();
  }
  await p.goto(url);
  assert.equal(await p.locator('nav [data-route=appointments]:visible').count(),0);
  await login('nurse');
  await p.locator('.schedule-portrait img').waitFor();
  await p.getByText('Synthetic physio',{exact:false}).waitFor();
  assert.equal(await p.locator('.compact-hero .eyebrow').count(),0);
  assert.equal(await p.getByText('Not recorded does not mean not given.',{exact:false}).count(),0);
  assert((await p.locator('.compact-hero').boundingBox()).height<88);p.setDefaultTimeout(5000);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
  assert(await p.locator('.schedule-portrait img').evaluate(i=>i.complete&&i.naturalWidth>0));
  updatedPortrait=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=24;const x=c.getContext('2d');x.fillStyle='#099';x.fillRect(0,0,24,24);return c.toDataURL('image/jpeg').split(',')[1];});
  await p.locator('#workspace').getByRole('button',{name:'Refresh',exact:true}).click();
  await p.locator('.schedule-portrait img[src="data:image/jpeg;base64,'+updatedPortrait+'"]').waitFor();
  assert.equal(await p.locator('.schedule-portrait img').getAttribute('src'),'data:image/jpeg;base64,'+updatedPortrait);
  assert((await p.locator('.schedule-portrait').boundingBox()).x>(await p.locator('.nurse-medication-heading .hero-inline').boundingBox()).x);
  const nav=p.locator(`${width<761?'#mobile-nav':'#sidebar'} [data-route=appointments]`);
  assert.equal(await nav.locator('xpath=preceding-sibling::button[1]').getAttribute('data-route'),'records');
  await nav.click();await p.locator('.appointment-row').first().waitFor();
  assert.equal(await p.locator('.appointment-row').first().getByRole('button',{name:'Edit'}).count(),0);
  assert.equal(await p.locator('.appointment-row').nth(1).getByRole('button',{name:'Edit'}).count(),1);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
  await p.getByRole('button',{name:'Add appointment'}).click();
  await p.locator('#appointment-title').fill('Synthetic check');
  await p.locator('#appointment-date').fill('2026-12-04');
  await p.locator('#appointment-time').fill('11:10');
  await p.getByRole('button',{name:'Save appointment'}).click();
  const added=p.locator('.appointment-row').filter({hasText:'Synthetic check'});
  await added.getByRole('button',{name:'Edit'}).click();
  await p.locator('#appointment-title').fill('Synthetic revised');
  await p.getByRole('button',{name:'Save appointment'}).click();
  const revised=p.locator('.appointment-row').filter({hasText:'Synthetic revised'});
  await revised.getByRole('button',{name:'Delete',exact:true}).click();
  await p.getByRole('button',{name:'Keep appointment'}).click();
  await revised.getByRole('button',{name:'Delete',exact:true}).click();
  await p.getByRole('button',{name:'Delete appointment'}).click();
  await revised.waitFor({state:'detached'});
  await p.getByRole('button',{name:'Sign out'}).click();assert.equal(await p.locator('.schedule-portrait').count(),0);
  assert.equal(await p.locator('nav [data-route=appointments]:visible').count(),0);
  await login('papa');
  const calendar=p.locator(`${width<761?'#mobile-nav':'#sidebar'} [data-route=calendar]`);
  await calendar.click();
  const today=p.locator('.calendar-day-card');
  await today.getByText('Today fixture',{exact:true}).waitFor();
  assert.equal(await today.getByRole('heading',{name:'Today',exact:true}).count(),1);
  assert(await p.getByRole('heading',{name:'Tomorrow',exact:true}).evaluate(e=>Boolean(document.querySelector('.calendar-day-card').compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING)));
  assert((await p.locator('.month-grid').boundingBox()).y>(await today.boundingBox()).y);
  await p.getByRole('button',{name:/Wed, 2 Dec 2026/}).click();
  await today.getByText('Tomorrow fixture',{exact:true}).waitFor();
  assert.equal(await today.getByRole('heading',{name:'Today',exact:true}).count(),0);
  await p.getByRole('button',{name:'Manage appointments'}).click();
  const card=p.locator('.appointment-row').filter({hasText:'Synthetic physio'});await card.waitFor();
  assert.equal(await card.getByRole('button',{name:'Edit'}).count(),1);
  assert.equal(await p.locator('.schedule-portrait').count(),0);
  assert.deepEqual(errors,[]);console.log('Mobile flow and Papa calendar passed at '+width+' px.');
  await p.close();
 }
 }finally{await browser.close();srv.close();}
})().catch(e=>{console.error(e);process.exit(1);});
