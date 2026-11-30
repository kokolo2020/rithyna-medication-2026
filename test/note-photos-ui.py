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

from base64 import b64decode
from datetime import datetime
png=b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=')
fixture=[{'name':f'fixture{i}.png','mimeType':'image/png','buffer':png} for i in range(4)]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox'])
 for width in (320,390,820):
  page=b.new_page(viewport={'width':width,'height':860},is_mobile=width<600,has_touch=width<600)
  notes=[]; images=[]
  def route(r):
   act=parse_qs(urlparse(r.request.url).query)['action'][0]
   if act=='add-note':
    d=r.request.post_data_json;images[:]=d.get('photos',[])
    note=dict(id=d['id'],text=d['text'],createdAt='2042-08-31T10:00:00Z',photoCount=len(images))
    notes.append(note);r.fulfill(json={'note':note});return
   server_time=int(datetime.fromisoformat('2042-08-31T17:00:00+07:00').timestamp()*1000)
   r.fulfill(json={'login':{'accessToken':'test'},'session':{'member':{'id':'test','name':'Test Papa','role':'papa'},'scheduleAdmin':True},'schedule':{'date':'2042-08-31','serverNowMs':server_time,'slots':[]},'history':{'entries':[]},'members':{'members':[]},'notes':{'notes':notes},'note-photos':{'photos':images}}[act])
  page.route('**/.netlify/functions/care-api?*',route)
  page.goto(f'http://127.0.0.1:{httpd.server_port}/')
  page.locator('#email').fill('Papa');page.locator('#password').fill('synthetic');page.locator('#login-submit').click()
  page.locator('[data-route=notes]:visible').click()
  page.locator('#care-note').fill('Synthetic test note')
  page.locator('#note-photos-input').set_input_files(fixture)
  expect(page.get_by_text('You can attach up to three photos per note.')).to_be_visible()
  page.locator('#note-photos-input').set_input_files(fixture[:3])
  expect(page.get_by_text('3 of 3 photos attached')).to_be_visible()
  page.get_by_role('button',name='Remove attachment 3').click()
  expect(page.get_by_text('2 of 3 photos attached')).to_be_visible()
  page.locator('#note-photos-input').set_input_files(fixture[2:3])
  expect(page.get_by_text('3 of 3 photos attached')).to_be_visible()
  page.get_by_role('button',name='Save note').click()
  page.get_by_role('button',name='View 3 photos').click()
  expect(page.locator('.care-note-gallery img')).to_have_count(3)
  assert len(images)==3 and all(i.startswith('/9j/') for i in images)
  page.get_by_role('button',name='Close',exact=True).click()
  expect(page.locator('#care-note')).to_have_value('')
  page.locator('#care-note').fill('Plain note')
  page.get_by_role('button',name='Save note').click()
  expect(page.get_by_text('Plain note',exact=True)).to_be_visible()
  assert len(images)==0
  assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
  page.close()
 print('PASS: note photo limit, preview, remove, save, reopen, and plain note at 320, 390, 820 px.')
