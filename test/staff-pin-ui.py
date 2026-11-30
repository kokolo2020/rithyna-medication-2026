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
  current=['papa']; pins=[]
  def route(r):
   act=parse_qs(urlparse(r.request.url).query)['action'][0]
   if act=='login':
    current[0]=r.request.post_data_json.get('role','papa')
    r.fulfill(json={'accessToken':'demo-nurse' if current[0]=='nurse' else 'demo-papa','arrivalUpdated':True});return
   if act=='set-staff-pin':
    assert current[0]=='papa';pins.append(r.request.post_data_json)
    r.fulfill(json={'created':True});return
   is_papa=current[0]=='papa'
   r.fulfill(json={'session':{'member':{'id':'synthetic','name':'Sample','role':current[0]},'scheduleAdmin':is_papa,'staffPinAdmin':is_papa},
   'schedule':{'date':'2042-08-31','serverNowMs':2283130890000,'slots':[]},'history':{'entries':[]},'members':{'members':[]},
   'directory':{'people':[{'id':'synthetic-directory','name':'Sample Nurse','role':'nurse','archived':False,'revision':0}]},
   'calendar-photo':{'jpeg':None},'staff-signins':{'events':[{'name':'Sample Nurse','signedInAt':'2042-08-31T01:02:00Z'}]}}[act])
  page.route('**/.netlify/functions/care-api?*',route)
  page.goto(f'http://127.0.0.1:{httpd.server_port}/')
  page.locator('#email').fill('Papa');page.locator('#password').fill('synthetic');page.locator('#login-submit').click()
  page.locator('[data-route=team]:visible').click()
  expect(page.get_by_text('Sample Nurse signed in at',exact=False)).to_be_visible()
  page.get_by_role('button',name='Set PIN',exact=True).click()
  page.get_by_label('Six-digit PIN',exact=True).fill('837441')
  page.get_by_label('Repeat PIN',exact=True).fill('837443')
  page.get_by_role('dialog').get_by_role('button',name='Set PIN',exact=True).click()
  expect(page.get_by_text('The two PINs don’t match.')).to_be_visible();assert not pins
  page.get_by_label('Repeat PIN',exact=True).fill('837441')
  page.get_by_role('dialog').get_by_role('button',name='Set PIN',exact=True).click()
  expect(page.get_by_text('Sample Nurse can now sign in',exact=False)).to_be_visible()
  assert pins==[{'id':'synthetic-directory','pin':'837441'}]
  page.get_by_role('button',name='Sign out',exact=True).click()
  page.get_by_label('Role',exact=True).select_option('nurse')
  page.locator('#email').fill('Sample Nurse');page.locator('#password').fill('837441');page.locator('#login-submit').click()
  expect(page.get_by_role('heading',name='Today',exact=True)).to_be_visible()
  expect(page.locator('[data-route=team]:visible')).to_have_count(0)
  expect(page.get_by_role('button',name='Set PIN',exact=True)).to_have_count(0)
  assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
  page.close()
 print("PASS: Papa PIN assignment, staff message, nurse sign-in and no nurse access to admin UI at 320/390/820.")
