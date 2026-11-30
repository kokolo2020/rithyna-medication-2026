from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect
from urllib.parse import parse_qs,urlsplit

class Static(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(Path(__file__).resolve().parents[1]/'public'),**kw)
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Static)
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/'
key='11111111-1111-4111-8111-111111111111'
nurse_id='22222222-2222-4222-8222-222222222222'
now='2042-08-31T01:00:00Z'
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox'])
 for width in (320,390,820):
  sent=[]
  dismissed={'nurse':set(),'papa':set()}
  def route(r):
   action=parse_qs(urlsplit(r.request.url).query)['action'][0]
   if action=='therapist-message':
    assert 'authorization' not in r.request.headers
    body=r.request.post_data_json
    if body['code']!=key:r.fulfill(status=404,json={'code':'therapist_link_invalid'});return
    if 'text' in body:
     sent.insert(0,dict(body=body['text'],sender_kind='pt',staff_name='Fixture PT',sent_at=now))
     r.fulfill(json={'sent':True});return
    r.fulfill(json={'name':'Fixture PT','role':'pt'});return
   actor='nurse' if r.request.headers.get('authorization')=='Bearer fixture-nurse' else 'papa'
   if action=='login':
    actor=r.request.post_data_json.get('role','papa');r.fulfill(json={'accessToken':'fixture-'+actor});return
   if action=='therapist-link':
    b=r.request.post_data_json;assert actor=='papa' and b['id']==key
    r.fulfill(json={'revoked':True} if b['revoke'] else {'code':key});return
   if action=='therapist-photo':r.fulfill(json={'jpeg':None});return
   if action=='send-message':
    body=r.request.post_data_json
    assert body['recipient']==(nurse_id if actor=='papa' else None)
    sent.insert(0,dict(body=body['text'],sender_kind=actor,staff_name='Fixture Nurse',sent_at=now,id=body['id'],message_sender=key if actor=='papa' else None))
    r.fulfill(json={'sent':True});return
   if action=='respond-message':
    assert actor=='nurse'
    body=r.request.post_data_json
    original=next(m for m in sent if m.get('id')==body['message'])
    assert original['message_sender']==body['sender']
    if body['kind']=='ack':original['acknowledged']=True
    else:
     original['replied']=True
     sent.insert(0,dict(body=body['text'],sender_kind='nurse',staff_name='Fixture Nurse',sent_at=now,response_kind='reply',in_reply_to=original['body']))
    r.fulfill(json={'sent':True});return
   if action=='dismiss-message':
    body=r.request.post_data_json
    dismissed[actor].add(body['message'])
    r.fulfill(json={'dismissed':True});return
   if action=='message-box':
    rows=sent if actor=='papa' else [m for m in sent if m['sender_kind'] in ('papa','nurse')]
    rows=[m for m in rows if m.get('id') not in dismissed[actor]]
    r.fulfill(json={'messages':rows,'nurses':[{'id':nurse_id,'name':'Fixture Nurse'}] if actor=='papa' else []});return
   values={'session':{'member':{'id':actor,'name':'Fixture '+actor,'role':actor},'scheduleAdmin':actor=='papa','messagesEnabled':True},
    'schedule':{'date':'2042-08-31','serverNowMs':2293117200000,'slots':[]},'history':{'entries':[]},'members':{'members':[]},
    'directory':{'people':[{'id':key,'name':'Fixture PT','role':'pt','revision':0,'archived':False}]}}
   r.fulfill(json=values[action])
  page=browser.new_page(viewport={'width':width,'height':780},has_touch=width<=390,is_mobile=width<=390)
  page.route('**/.netlify/functions/care-api?*',route)
  def signin(role):
   page.goto(base)
   page.locator('#staff-role').select_option(role)
   page.locator('#email').fill('Fixture person')
   page.locator('#password').fill('123456')
   page.get_by_role('button',name='Sign in',exact=True).click()
   expect(page.get_by_role('button',name='Messages',exact=True)).to_be_visible()
   expect(page.get_by_role('combobox',name='Theme',exact=True)).to_have_value('christmas' if role=='nurse' else 'classic')
  signin('papa')
  page.locator('[data-route=team]:visible').click()
  page.get_by_role('button',name='Message link for Fixture PT').click()
  page.get_by_role('button',name='Create or replace link').click()
  expect(page.get_by_label('Private link')).to_have_value(base+'#therapist-message='+key)
  page.get_by_role('button',name='Revoke link').click()
  expect(page.get_by_text('Link revoked.',exact=True)).to_be_visible()
  page.get_by_role('button',name='Close').click()
  page.get_by_role('button',name='Messages',exact=True).click()
  page.get_by_label('To nurse').select_option(nurse_id)
  page.get_by_label('Message',exact=True).fill('Fixture message from Papa')
  page.get_by_role('button',name='Send',exact=True).click()
  expect(page.get_by_text('Message sent.',exact=True)).to_be_visible()
  assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
  signin('nurse')
  expect(page.locator('#message-peek')).to_contain_text('Fixture message from Papa')
  page.get_by_role('button',name='Confirm received',exact=True).click()
  expect(page.get_by_text('Confirmed received',exact=True)).to_be_visible()
  page.get_by_role('button',name='Reply',exact=True).click()
  page.get_by_label('Your reply',exact=True).fill('Fixture linked reply')
  page.get_by_role('button',name='Send reply',exact=True).click()
  expect(page.get_by_text('Reply sent.',exact=True)).to_be_visible()

  expect(page.locator('#message-peek')).to_be_hidden()
  page.get_by_role('button',name='Messages',exact=True).click()
  page.get_by_text('Archived (1)',exact=True).click()
  expect(page.locator('.message-archive')).to_contain_text('Fixture message from Papa')
  page.get_by_label('Message',exact=True).fill('Fixture message from Nurse')
  page.get_by_role('button',name='Send',exact=True).click()
  expect(page.get_by_text('Message sent.',exact=True)).to_be_visible()
  page.goto(base+'#therapist-message='+key)
  expect(page.get_by_text('Fixture PT · PT')).to_be_visible()
  expect(page.get_by_role('button',name='Messages',exact=True)).to_have_count(0)
  page.get_by_label('Message',exact=True).fill('Fixture message from Therapist')
  page.get_by_role('button',name='Send',exact=True).click()
  expect(page.get_by_text('Message sent.',exact=True)).to_be_visible()
  assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
  signin('papa')
  expect(page.locator('#message-peek')).to_contain_text('Fixture message from Therapist')
  page.get_by_role('button',name='Open inbox').click()
  expect(page.locator('.message-section')).to_contain_text('Fixture message from Nurse')
  expect(page.locator('.message-section')).to_contain_text('Fixture linked reply')
  page.get_by_text('Archived (1)',exact=True).click()
  expect(page.get_by_text('Confirmed received',exact=True)).to_be_visible()
  archived=page.locator('.message-archive')
  archived.get_by_role('button',name='Delete for me',exact=True).click()
  dialog=page.get_by_role('dialog')
  dialog.get_by_role('button',name='Cancel',exact=True).click()
  expect(archived).to_contain_text('Fixture message from Papa')
  archived.get_by_role('button',name='Delete for me',exact=True).click()
  dialog.get_by_role('button',name='Delete for me',exact=True).click()
  expect(archived).to_be_hidden()
  expect(page.locator('.message-section')).to_contain_text('Fixture linked reply')
  page.goto(base+'#therapist-message=aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa')
  expect(page.get_by_text('Message link unavailable')).to_be_visible()
  expect(page.get_by_role('button',name='Send',exact=True)).to_have_count(0)
  page.close()
 browser.close()
server.shutdown()
print('PASS: Papa → nurse, nurse → Papa, private therapist → Papa, and invalid link; 320/390/820 px')
