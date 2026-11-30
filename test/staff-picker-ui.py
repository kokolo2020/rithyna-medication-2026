from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlparse,parse_qs
import os
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(Path(__file__).resolve().parents[1]/'public'),**kw)
 def log_message(self,*a):pass
httpd=ThreadingHTTPServer(('127.0.0.1',0),Handler);Thread(target=httpd.serve_forever,daemon=True).start()


with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox'])
 for width in (320,390,820):
  page=b.new_page(viewport={'width':width,'height':860},is_mobile=width<600,has_touch=width<600)
  sent=[]; code='12345678-1234-4234-8234-123456789abd'; replacement='456789ab-4567-4567-8567-456789abcdef'; active_code=[code]
  def route(r):
   act=parse_qs(urlparse(r.request.url).query)['action'][0]
   if act=='make-staff-picker':
    assert r.request.headers['authorization']=='Bearer papa-token'
    if r.request.post_data_json['rotate']:active_code[0]=replacement
    r.fulfill(json={'code':active_code[0]});return
   if act=='staff-signins':r.fulfill(json={'events':[]});return
   if act=='directory':r.fulfill(json={'people':[]});return
   if act=='members':r.fulfill(json={'members':[]});return
   if act=='staff-picker':
    assert r.request.post_data_json=={'code':active_code[0]};r.fulfill(json={'names':[{'key':'sample nurse','name':'Sample Nurse'},{'key':None,'name':'New Nurse'}]});return
   if act=='login':
    body=r.request.post_data_json
    if body.get('role')!='nurse':r.fulfill(json={'accessToken':'papa-token'});return
    sent.append(body);r.fulfill(json={'accessToken':'fixture','arrivalUpdated':True});return
   if act=='session' and r.request.headers.get('authorization')=='Bearer papa-token':
    r.fulfill(json={'member':{'id':'papa','name':'Sample parent','role':'papa'},'scheduleAdmin':True,'staffPinAdmin':True});return
   r.fulfill(json={'session':{'member':{'id':'sample','name':'Sample Nurse','role':'nurse'},'scheduleAdmin':False},'schedule':{'date':'2042-08-31','serverNowMs':2283130890000,'slots':[]},'history':{'entries':[]}}[act])
  page.route('**/.netlify/functions/care-api?*',route)
  url=f'http://127.0.0.1:{httpd.server_port}/'
  page.goto(url);expect(page.locator('#email')).to_be_visible();expect(page.get_by_role('combobox',name='Nurse name')).to_have_count(0)
  page.locator('#email').fill('Sample parent')
  page.locator('#password').fill('synthetic')
  page.locator('#login-submit').click()
  page.locator('[data-route=team]:visible').click()
  page.get_by_role('button',name='Share link',exact=True).click()
  qr=page.get_by_role('img',name='QR code for the private nurse sign-in link')
  expect(qr).to_be_visible()
  decoder=os.environ.get('ICARE_QR_DECODER_JS')
  if decoder:page.add_script_tag(path=decoder)
  def check(encoded):
   expected=url+'?staff=1#nurse-list='+encoded
   expect(page.locator('#share-nurse-url')).to_have_value(expected)
   expect(qr).to_be_visible()
   if decoder:
    assert qr.evaluate("(c)=>window.jsQR(c.getContext('2d').getImageData(0,0,c.width,c.height).data,c.width,c.height).data")==expected
   else:
    assert qr.evaluate("(c)=>c.width>=300 && c.getContext('2d').getImageData(32,32,1,1).data[0]<50")
  check(code)
  page.get_by_role('button',name='Replace link',exact=True).click()
  page.get_by_role('button',name='Replace link',exact=True).click()
  check(replacement)
  page.get_by_role('button',name='Close',exact=True).click()
  expect(qr).to_have_count(0)
  page.goto(url+'?staff=1#nurse-list='+active_code[0])
  expect(page.get_by_role('option',name='Sample Nurse')).to_have_count(1)
  expect(page.get_by_role("option",name="New Nurse (PIN not set)")).to_be_disabled()
  expect(page.locator('#email')).not_to_be_visible()
  page.get_by_role('combobox',name='Nurse name').select_option('sample nurse')
  page.locator('#password').fill('837441');page.locator('#login-submit').click()
  expect(page.get_by_role('heading',name='Today',exact=True)).to_be_visible()
  assert sent==[{'name':'sample nurse','role':'nurse','password':'837441'}]
  page.close()
 print('PASS: public typed sign-in, private nurse QR/rotation, picker, and selected identity payload at 320, 390, 820 px.')
