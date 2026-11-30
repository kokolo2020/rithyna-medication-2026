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
  sent=[]; code='12345678-1234-4234-8234-123456789abd'
  def route(r):
   act=parse_qs(urlparse(r.request.url).query)['action'][0]
   if act=='staff-picker':
    assert r.request.post_data_json=={'code':code};r.fulfill(json={'names':[{'key':'sample nurse','name':'Sample Nurse'},{'key':None,'name':'New Nurse'}]});return
   if act=='login':
    sent.append(r.request.post_data_json);r.fulfill(json={'accessToken':'fixture','arrivalUpdated':True});return
   r.fulfill(json={'session':{'member':{'id':'sample','name':'Sample Nurse','role':'nurse'},'scheduleAdmin':False},'schedule':{'date':'2042-08-31','serverNowMs':2283130890000,'slots':[]},'history':{'entries':[]}}[act])
  page.route('**/.netlify/functions/care-api?*',route)
  url=f'http://127.0.0.1:{httpd.server_port}/'
  page.goto(url);expect(page.locator('#email')).to_be_visible();expect(page.get_by_role('combobox',name='Nurse name')).to_have_count(0)
  page.goto(url+'#nurse-list='+code)
  expect(page.get_by_role('option',name='Sample Nurse')).to_have_count(1)
  expect(page.get_by_role("option",name="New Nurse (PIN not set)")).to_be_disabled()
  expect(page.locator('#email')).not_to_be_visible()
  page.get_by_role('combobox',name='Nurse name').select_option('sample nurse')
  page.locator('#password').fill('837441');page.locator('#login-submit').click()
  expect(page.get_by_role('heading',name='Today',exact=True)).to_be_visible()
  assert sent==[{'name':'sample nurse','role':'nurse','password':'837441'}]
  page.close()
 print('PASS: public typed sign-in, private nurse picker, and selected identity payload at 320, 390, 820 px.')
