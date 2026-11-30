import re
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlparse,parse_qs
from datetime import datetime
root=str(Path(__file__).resolve().parents[1]/'public')
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=root,**kw)
 def log_message(self,*a):pass
httpd=ThreadingHTTPServer(('127.0.0.1',0),Handler);Thread(target=httpd.serve_forever,daemon=True).start()
day='2042-08-31';tomorrow='2042-09-01';now=int(datetime.fromisoformat(day+'T23:15:00+07:00').timestamp()*1000)
def row(day,label,starts=None,ends=None,kind='nurse'):return dict(day=day,label=label,starts=starts,ends=ends,kind=kind)
events=[row(tomorrow,'Sample Nurse A','08:00','18:00'),row('2042-09-04','Sample Nurse B','08:00','18:00'),row('2042-09-04','Sample Nurse C','18:00','21:00'),row('2042-09-04','Sample therapy visit','15:00',kind='pt'),row('2042-09-11','Sample Nurse A')]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox'])
 for width in (320,390,820):
  page=b.new_page(viewport={'width':width,'height':860},is_mobile=width<600,has_touch=width<600,timezone_id='America/Los_Angeles')
  photo=None
  therapist_photos={}
  def response(r):
   global photo
   req=parse_qs(urlparse(r.request.url).query);action=req['action'][0]
   if action=='calendar-photo':
    r.fulfill(json={'jpeg':photo if req['name'][0]=='Sample Nurse A' else None});return
   if action=='save-calendar-photo':
    assert r.request.post_data_json['name']=='Sample Nurse A'
    photo=r.request.post_data_json['jpeg'];r.fulfill(json={'saved':True});return
   if action=='therapist-photo':
    r.fulfill(json={'jpeg':therapist_photos.get(req['id'][0])});return
   if action=='save-therapist-photo':
    body=r.request.post_data_json;therapist_photos[body['id']]=body['jpeg'];r.fulfill(json={'saved':True});return
   if action=='calendar':
    month=req['date'][0];r.fulfill(json={'month':month,'tomorrow':tomorrow,'events':events if month=='2042-09-01' else [],'tomorrowEvents':events[:1]});return
   data={'login':{'accessToken':'fixture'},'session':{'member':{'id':'fixture-papa','name':'Sample caregiver','role':'papa'},'scheduleAdmin':True},
    'schedule':{'date':day,'serverNowMs':now,'slots':[]},'history':{'entries':[]},'members':{'members':[]},'directory':{'people':[{'id':'fixture-id','name':'Sample Nurse A','role':'nurse','archived':False,'revision':0}]+[{'id':role+'-id','name':'Sample Therapist','role':role,'archived':False,'revision':0} for role in ('pt','ot')]}}[action]
   r.fulfill(json=data)
  page.route('**/.netlify/functions/care-api?*',response)
  page.goto(f'http://127.0.0.1:{httpd.server_port}/')
  page.locator('#email').fill('Sample caregiver');page.locator('#password').fill('fictional');page.locator('#login-submit').click()
  page.locator('[data-route=team]:visible').click()
  teamImage=page.get_by_role('button',name='Edit nurse photo for Sample Nurse A')
  teamImage.click()
  from base64 import b64decode
  png=b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=')
  page.locator('#calendar-portrait').set_input_files({'name':'fixture.png','mimeType':'image/png','buffer':png})
  page.get_by_role('button',name='Save photo').click()
  expect(page.locator('.team-listing img.nurse-portrait')).to_be_visible()
  for role, heading in (('pt','Physical therapists'),('ot','Occupational therapists')):
   section=page.locator('section.card').filter(has=page.get_by_role('heading',name=heading,exact=True))
   edit=section.get_by_role('button',name='Edit therapist photo for Sample Therapist')
   edit.click()
   expect(page.get_by_role('heading',name='Therapist photo')).to_be_visible()
   page.locator('#calendar-portrait').set_input_files({'name':'fixture.png','mimeType':'image/png','buffer':png})
   page.get_by_role('button',name='Save photo').click()
   expect(section.locator('img.nurse-portrait')).to_be_visible()
   assert therapist_photos[role+'-id'].startswith('/9j/')
  pt=page.locator('section.card').filter(has=page.get_by_role('heading',name='Physical therapists',exact=True))
  ot=page.locator('section.card').filter(has=page.get_by_role('heading',name='Occupational therapists',exact=True))
  pt.get_by_role('button',name='Edit therapist photo for Sample Therapist').click()
  page.get_by_role('button',name='Remove photo').click()
  expect(pt.locator('.initials')).to_have_text('ST')
  expect(ot.locator('img.nurse-portrait')).to_be_visible()
  assert therapist_photos['pt-id'] is None

  page.locator('[data-route=calendar]:visible').click()
  expect(page.get_by_role('heading',name='September 2042')).to_be_visible()
  expect(page.locator('.care-plan-card').first).to_contain_text('Sample Nurse A')
  expect(page.locator('.care-plan-card').first).to_contain_text('08:00–18:00')
  box=page.locator('.care-plan-card').first
  expect(box.locator('img.nurse-portrait')).to_be_visible()
  box.get_by_role('button',name='Edit nurse photo for Sample Nurse A').click()
  from base64 import b64decode
  png=b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=')
  page.locator('#calendar-portrait').set_input_files({'name':'fixture.png','mimeType':'image/png','buffer':png})
  page.get_by_role('button',name='Save photo').click()
  expect(box.locator('img.nurse-portrait')).to_be_visible()
  assert photo.startswith('/9j/')
  box.get_by_role('button',name='Edit nurse photo for Sample Nurse A').click()
  page.get_by_role('button',name='Remove photo').click()
  expect(box.locator('.initials')).to_have_text('SN')
  assert photo is None
  page.locator('.month-grid .day-cell').nth(3).click()
  expect(page.locator('.calendar-day-details')).to_contain_text('Sample Nurse B')
  expect(page.locator('.calendar-day-details')).to_contain_text('Sample Nurse C')
  expect(page.locator('.calendar-day-details')).to_contain_text('Physical therapy')
  page.locator('.month-grid .day-cell').nth(10).click()
  expect(page.locator('.calendar-day-details')).to_contain_text('Hours not provided')
  page.get_by_role('button',name='Previous month').click()
  expect(page.get_by_role('heading',name='August 2042')).to_be_visible()
  expect(page.locator('.care-plan-card').first).to_contain_text('Sample Nurse A')
  page.get_by_role('button',name='Next month').click()
  expect(page.get_by_role('heading',name='September 2042')).to_be_visible()
  assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
  page.close()
 b.close()
httpd.shutdown()
print('PASS: private nurse, PT and OT upload/removal plus calendar navigation 320/390/820, Bangkok month boundary, tomorrow, split shift, upcoming therapy, hours unknown and month navigation; fictional values.')
