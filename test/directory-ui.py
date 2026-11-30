from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlparse,parse_qs
from time import time
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(Path(__file__).resolve().parents[1]/'public'),**kw)
 def log_message(self,*a):pass
httpd=ThreadingHTTPServer(('127.0.0.1',0),Handler);Thread(target=httpd.serve_forever,daemon=True).start()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox'])
 for width in (320,390,820):
  page=b.new_page(viewport={'width':width,'height':860},is_mobile=width<600,has_touch=width<600)
  people=[]
  def route(r):
   act=parse_qs(urlparse(r.request.url).query)['action'][0]
   if act=='save-directory':
    d=r.request.post_data_json; op=d['operation']
    if op=='add':
     person=dict(id=str(len(people)),name=d['name'],role=d['role'],archived=False,revision=0)
     people.append(person)
    else:
     person=next(x for x in people if x['id']==d['id']);assert d['revision']==person['revision']
     if op=='edit':person.update(name=d['name'],role=d['role'])
     else:person['archived']=op=='archive'
     person['revision']+=1
    r.fulfill(json={'person':person});return
   r.fulfill(json={'login':{'accessToken':'test'},'session':{'member':{'id':'test','name':'Test Papa','role':'papa'},'scheduleAdmin':True},'schedule':{'date':'2026-12-01','serverNowMs':int(time()*1000),'slots':[]},'history':{'entries':[]},'members':{'members':[]},'directory':{'people':people}}[act])
  page.route('**/.netlify/functions/care-api?*',route)
  page.goto(f'http://127.0.0.1:{httpd.server_port}/')
  page.locator('#email').fill('Papa');page.locator('#password').fill('synthetic');page.locator('#login-submit').click()
  page.locator('[data-route=team]:visible').click()
  expect(page.get_by_role('heading',name='Care Team',exact=True)).to_be_visible()
  for n,name in enumerate(('Sample Nurse','Sample PT','Sample OT')):
   page.get_by_role('button',name='Add',exact=True).nth(n).click()
   page.get_by_label('Name',exact=True).fill(name)
   page.get_by_role('button',name='Save',exact=True).click()
   expect(page.get_by_text(name,exact=True)).to_be_visible()
  assert [x['role'] for x in people]==['nurse','pt','ot']
  page.get_by_role('button',name='Edit Sample PT',exact=True).click()
  page.get_by_label('Name',exact=True).fill('Edited PT')
  page.get_by_role('button',name='Save',exact=True).click()
  page.get_by_role('button',name='Remove Edited PT',exact=True).click()
  page.get_by_role('dialog').get_by_role('button',name='Remove',exact=True).click()
  expect(page.get_by_text('Removed listings (1)')).to_be_visible()
  page.get_by_text('Removed listings (1)').click()
  page.get_by_role('button',name='Restore',exact=True).click()
  page.get_by_role('dialog').get_by_role('button',name='Restore',exact=True).click()
  expect(page.get_by_role('button',name='Edit Edited PT',exact=True)).to_be_visible()
  assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
  page.close()
 print('PASS: actual browser directory add/rename/archive/restore at 320, 390, 820 px')
