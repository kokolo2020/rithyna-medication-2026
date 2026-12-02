const {chromium}=require('playwright'), assert=require('node:assert/strict'), fs=require('node:fs/promises'),http=require('node:http');
const id=i=>i+'0000000-0000-4000-8000-000000000000';
(async()=>{
const srv=http.createServer(async(q,r)=>{const p=new URL(q.url,'http://t').pathname;const f=p==='/'?'index.html':p.slice(1);
 try{r.writeHead(200,{'Content-Type':f.endsWith('.html')?'text/html':f.endsWith('.css')?'text/css':'text/javascript'}).end(await fs.readFile('public/'+f));}
 catch{r.writeHead(404).end();}});
await new Promise(y=>srv.listen(0,'127.0.0.1',y));
const browser=await chromium.launch({executablePath:process.env.ICARE_CHROMIUM||'/tmp/icare-chrome',args:['--no-sandbox']});
try{
 let posted, fetched=0, deleted=false, papaPage, nurseSent=false;
 for(const [parent,width] of [[true,320],[false,390]]){
  const p=await browser.newPage({viewport:{width,height:800},isMobile:true,hasTouch:true});
  const row=()=>posted&&!deleted?{id:posted.id,sender_kind:nurseSent?'nurse':'papa',staff_name:'Example nurse',body:'Photo attached.',has_photo:true,message_sender:id(nurseSent?2:1),sent_at:'2026-12-01T08:00:00Z'}:null;
  await p.route('**/.netlify/functions/care-api?*',async r=>{
   const a=new URL(r.request().url()).searchParams.get('action');
   if(a==='send-message'){posted=r.request().postDataJSON();if(!parent){nurseSent=true;deleted=false;}}
   if(a==='delete-message-everyone'){assert(parent);assert.deepEqual(r.request().postDataJSON(),{message:posted.id,sender:id(1),kind:'papa'});deleted=true;}
   if(a==='message-photo'){fetched++;assert.deepEqual(r.request().postDataJSON(),{id:posted.id,sender:id(nurseSent?2:1)});}
   return r.fulfill({json:{login:{accessToken:'mock'},session:{member:{id:parent?id(1):id(2),name:parent?'Papa':'Example nurse',role:parent?'papa':'nurse'},scheduleAdmin:parent,messagesEnabled:true},schedule:{date:'2026-12-01',slots:[]},history:{entries:[]},
    'message-box':{messages:row()?[row()]:[],nurses:parent?[{id:id(2),name:'Example nurse'}]:[]},'send-message':{sent:true},'delete-message-everyone':{deleted:true},'message-photo':{photo:posted?.photo}}[a]||{}});
  });
  await p.clock.install();
  await p.goto('http://127.0.0.1:'+srv.address().port);
  await p.locator('#email').fill('Papa');await p.locator('#password').fill('123456789123451');await p.locator('#login-submit').click();
  await p.locator('#session-nav').getByRole('button',{name:'Messages',exact:true}).click();
  if(parent){
   await p.locator('#message-to option[value="'+id(2)+'"]').waitFor({state:'attached'});await p.locator('#message-to').selectOption(id(2));
   const file=p.locator('#message-photo');
   const bytes=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=16;c.height=16;const x=c.getContext('2d');x.fillStyle='#015ae0';x.fillRect(0,0,16,16);return c.toDataURL('image/png').split(',')[1];});
   const pick=()=>file.setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
   await pick();await p.getByAltText('Photo to attach').waitFor();
   await p.getByRole('button',{name:'Remove photo'}).click();assert.equal(await p.getByAltText('Photo to attach').count(),0);
   await pick();await p.getByAltText('Photo to attach').waitFor();await p.getByRole('button',{name:'Send',exact:true}).click();
   await p.getByText('Message sent.',{exact:true}).waitFor();assert.match(posted.photo,/^\/9j\//);assert.equal(posted.text,'');papaPage=p;
  }else{
   assert.equal(await p.locator('#message-photo').count(),1);
   const view=p.getByRole('button',{name:'View photo'}).last();await view.waitFor();assert.equal(fetched,0);await view.click();
   const image=p.getByAltText('Photo attached by Papa');await image.waitFor();assert(await image.evaluate(x=>x.complete&&x.naturalWidth===16));
   assert.equal(fetched,1);
   await p.getByRole('button',{name:'Delete for me',exact:true}).click();
   await p.getByRole('button',{name:'Cancel',exact:true}).click();
   await papaPage.getByRole('button',{name:'Delete for everyone',exact:true}).click();
   const confirmation=papaPage.getByRole('dialog');
   await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();assert(!deleted);
   await papaPage.getByRole('button',{name:'Delete for everyone',exact:true}).click();
   await confirmation.getByRole('button',{name:'Delete for everyone',exact:true}).click();
   await papaPage.getByText('Deleted for everyone.',{exact:true}).waitFor();
   await p.clock.fastForward(16000);
   await image.waitFor({state:'detached'});assert.equal(await view.count(),0);
   assert.equal(await p.getByText('Photo attached.',{exact:true}).count(),0);
   const bytes=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=12;c.getContext('2d').fillRect(0,0,12,12);return c.toDataURL('image/png').split(',')[1];});
   await p.locator('#message-photo').setInputFiles({name:'nurse-synthetic.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
   await p.getByAltText('Photo to attach').waitFor();
   await p.getByRole('button',{name:'Send',exact:true}).click();
   await p.getByText('Message sent.',{exact:true}).waitFor();assert.match(posted.photo,/^\/9j\//);assert.equal(posted.recipient,null);
   await papaPage.clock.fastForward(16000);
   const newView=papaPage.getByRole('button',{name:'View photo'}).last();await newView.click();
   const received=papaPage.getByAltText('Photo attached by nurse');await received.waitFor();
   assert(await received.evaluate(x=>x.complete&&x.naturalWidth===12));
  }
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(!parent)await p.close();
 }
 console.log('Mobile composer, private photo view, cancellation, Papa deletion and nurse refresh removal passed at 320/390px');
}finally{await browser.close();srv.close();}
})().catch(e=>{console.error(e);process.exit(1);});
