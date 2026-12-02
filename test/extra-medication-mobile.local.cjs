const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),http=require('node:http');
(async()=>{
 const host=http.createServer(async(req,res)=>{const p=new URL(req.url,'http://local').pathname,f=p==='/'?'index.html':p.slice(1);try{res.writeHead(200,{'Content-Type':f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'text/javascript'}).end(await fs.readFile('public/'+f));}catch{res.writeHead(404).end();}});
 await new Promise(r=>host.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({executablePath:process.env.ICARE_CHROMIUM||'/tmp/icare-chrome',args:['--no-sandbox']});
 try{for(const role of ['papa','nurse']){
  const page=await browser.newPage({viewport:{width:role==='nurse'?320:390,height:800},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(6000);
  let slot=null,calls=0,removals=0,empty=false;const date='2026-12-02',serverNowMs=Date.parse(date+'T06:45:00Z');
  await page.route('**/.netlify/functions/care-api?*',async r=>{
   const a=new URL(r.request().url()).searchParams.get('action');
   assert.notEqual(a,'record','adding an extra must not confirm it');
   if(a==='remove-extra-medication'){
    const id=slot.id;assert.deepEqual(r.request().postDataJSON(),{id,notGiven:true});
    removals++;slot=null;return r.fulfill({json:{id}});
   }
   if(a==='add-extra-medication'){
    const v=r.request().postDataJSON();
    assert.deepEqual({date:v.date,time:v.time,name:v.name,amount:v.amount},{date,time:'14:00',name:'Example only',amount:'1 example'});
    calls++;slot={id:v.id,time:v.time,label:'Extra medication',items:[{name:v.name,amount:v.amount}],oneTime:true,canRemoveExtra:true};
    return r.fulfill({json:{id:v.id,date}});
   }
   return r.fulfill({json:{login:{accessToken:'test'},session:{member:{id:role,name:'Example',role},scheduleAdmin:role==='papa'},schedule:{date,serverNowMs,slots:empty?[]:[{id:'regular',time:'14:00',label:'Ordinary dose',items:[{name:'Regular',amount:'2 examples'}]},...(slot?[slot]:[])]},history:{entries:[]},members:{members:[]}}[a]||{}});
  });
  await page.goto('http://127.0.0.1:'+host.address().port);
  await page.locator('#email').fill('Papa');await page.locator('#password').fill('123456');await page.locator('#login-submit').click();
  const regular=page.locator('.dose').filter({has:page.getByRole('heading',{name:'Ordinary dose'})});
  const add=regular.getByRole('button',{name:'Add medication',exact:true}), log=regular.getByRole('button',{name:'Log different time'});
  await add.waitFor();
  assert.equal(await page.locator('.section-head').getByRole('button',{name:'Add medication',exact:true}).count(),0);
  const [addBox,logBox]=await Promise.all([add.boundingBox(),log.boundingBox()]);
  assert(addBox.width>=44&&addBox.height>=44);
  assert(addBox.x>=logBox.x+logBox.width&&Math.abs(addBox.y-logBox.y)<2);
  assert.deepEqual(await add.locator('use').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))),['#pill','#plus']);
  assert.deepEqual(await log.locator('use').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href'))),['#clock']);
  assert.equal(await add.innerText(),'');
  assert.equal(await log.innerText(),'');
  assert(await regular.getByRole('button',{name:'Given at 14:00'}).isVisible());
  await add.click();
  const d=page.getByRole('dialog');
  assert.equal(await d.locator('#extra-med-date').inputValue(),date);
  assert.equal(await d.locator('#extra-med-date').evaluate(el=>el.readOnly),role==='nurse');
  await d.locator('#extra-med-time').fill('14:00');
  await d.getByLabel('Medication name and strength').fill('Example only');
  await d.getByLabel('Amount as prescribed').fill('1 example');
  await d.getByRole('button',{name:'Add one-time dose'}).click();
  await page.getByRole('heading',{name:'Extra medication'}).waitFor();
  const card=page.locator('.dose').filter({has:page.getByRole('heading',{name:'Extra medication'})});
  assert(await card.getByRole('button',{name:'Given at 14:00'}).isDisabled());
  assert(await card.getByRole('button',{name:'Log different time'}).isDisabled());
  assert.equal(calls,1);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const discard=card.getByRole('button',{name:'Remove one-time dose'});
  assert.equal(await regular.getByRole('button',{name:'Remove one-time dose'}).count(),0);
  await discard.click();
  const remove=d.getByRole('button',{name:'Remove dose',exact:true});
  assert(await remove.isDisabled());
  await d.getByRole('button',{name:'Keep dose'}).click();
  assert.equal(removals,0);
  await discard.click();await d.getByRole('checkbox').check();await remove.click();
  await card.waitFor({state:'detached'});
  assert.equal(removals,1);
  assert(await regular.isVisible());
  empty=true;
  await page.locator('#workspace').getByRole('button',{name:'Refresh',exact:true}).click();
  await page.getByText('No medications scheduled',{exact:true}).waitFor();
  await page.locator('.section-head').getByRole('button',{name:'Add medication',exact:true}).click();
  assert(await d.isVisible());
  await d.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(calls,1);
  await page.close();
 }}finally{await browser.close();host.close();}
 console.log('Mobile: Papa and nurse can add an extra alongside a recurring dose without confirmation.');
})().catch(e=>{console.error(e);process.exit(1)});
