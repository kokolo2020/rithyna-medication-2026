"""Two isolated Chromium contexts using synthetic cameras and microphone. No real call."""
from datetime import datetime, timezone, timedelta
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4
import os
REMOTE=os.environ.get("ICARE_TEST_REMOTE_MODE")=="1"
from playwright.sync_api import sync_playwright, expect

PAPA='11111111-1111-4111-8111-111111111111'
NURSE='22222222-2222-4222-8222-222222222222'
TEAM={'papa':PAPA,'nurse':NURSE}
STAMP=int(datetime.fromisoformat('2042-08-06T08:15:00+07:00').timestamp()*1000)
class Static(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw): super().__init__(*a,directory=str(Path(__file__).resolve().parents[1]/'public'),**kw)
 def log_message(self,*args):pass
 def end_headers(self):
  self.send_header('Permissions-Policy','camera=(self), microphone=(self), geolocation=()')
  return super().end_headers()
server=ThreadingHTTPServer(('127.0.0.1',0),Static)
Thread(target=server.serve_forever,daemon=True).start()
base=f'http://127.0.0.1:{server.server_port}/'
call=None
seen=[]
def call_for(actor, active_only=False):
 if not call or active_only and call['status'] not in ('ringing','accepted'):return None
 return dict(id=call["id"],status=call['status'],outgoing=actor==call['caller'],name='Fixture Nurse' if actor=='papa' else 'Papa',
  offer=call['offer'] if actor!=call['caller'] and call['status']=='accepted' else None,
  answer=call['answer'] if actor==call['caller'] and call['status']=='accepted' else None,
  expiresAt=(datetime.now(timezone.utc)+timedelta(minutes=1)).isoformat())
def serve(r):
 global call
 op=parse_qs(urlsplit(r.request.url).query)['action'][0]
 auth=r.request.headers.get('authorization','')
 actor='nurse' if auth=='Bearer fixture-nurse' else 'papa'
 if op=='login':
  actor=r.request.post_data_json.get('role','papa')
  r.fulfill(json={'accessToken':'fixture-'+actor});return
 assert auth=='Bearer fixture-'+actor
 if op=='video-relay':
  assert REMOTE and call and call['status']=='accepted' and r.request.post_data_json=={'id':call['id']}
  r.fulfill(json={'iceServers':[{'urls':['turns:fixture.invalid:443?transport=tcp'],'username':'fixture-user','credential':'fixture-password'}]})
  return
 if op=='video-state':
  r.fulfill(json={'call':call_for(actor,True),'nurses':[{'id':NURSE,'name':'Fixture Nurse'}] if actor=='papa' else []});return
 if op=='video-command':
  b=r.request.post_data_json; command=b['action']; seen.append((actor,command))
  if command=='start':
   assert actor=='nurse' or b['recipient']==NURSE
   call={'id':str(uuid4()),'caller':actor,'status':'ringing','offer':None,'answer':None}
  else:
   assert b['id']==call['id']
   if command=='accept': assert actor!=call['caller'] and call['status']=='ringing';call['status']='accepted'
   if command=='offer':
    assert actor==call['caller'] and call['status']=='accepted'
    assert b['sdp'].startswith('v=0\r\n');call['offer']=b['sdp']
   if command=='answer':
    assert actor!=call['caller'] and call['status']=='accepted' and call['offer']
    assert b['sdp'].startswith('v=0\r\n');call['answer']=b['sdp']
   if command=='clear': call['offer']=call['answer']=None
   if command in ('end','decline'):call['status']='ended';call['offer']=call['answer']=None
  r.fulfill(json={'call':call_for(actor),'nurses':[]});return
 values={'session':{'member':{'id':TEAM[actor],'name':'Fixture '+actor,'role':actor},'scheduleAdmin':actor=='papa','videoEnabled':True,'videoRemote':REMOTE},
   'schedule':{'date':'2042-08-06','serverNowMs':STAMP,'slots':[]},'history':{'entries':[]},'members':{'members':[]}}
 r.fulfill(json=values[op])

instrument = '''
window.fixtureCaptures=0;window.fixtureTracks=[];window.fixtureFacing=null;
const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
navigator.mediaDevices.getUserMedia=async opts=>{
 window.fixtureCaptures++;
 if(opts.video?.facingMode?.exact){
  window.fixtureFacing=opts.video.facingMode.exact;
  // Chromium's synthetic device has no facing label; emulate a second camera, not Safari hardware.
  opts={...opts,video:{...opts.video,facingMode:undefined}};
 }
 const stream=await original(opts);
 window.fixtureTracks.push(...stream.getTracks());
 return stream;
};'''
if REMOTE:
 instrument += '''
window.fixtureRelayConfigs=[];
const NativeRTC=window.RTCPeerConnection;
window.RTCPeerConnection=class extends NativeRTC{
 constructor(options){
  // Exercise the production configuration handoff without contacting a real relay.
  window.fixtureRelayConfigs.push(options);
  super({...options,iceServers:[],iceTransportPolicy:"all"});
 }
};'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_BIN','/usr/bin/chromium'),args=['--no-sandbox','--allow-loopback-in-peer-connection','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'])
 contexts=[browser.new_context(permissions=['camera','microphone'],viewport={'width':w,'height':860},is_mobile=w<500,has_touch=w<500) for w in (390,820)]
 papa,nurse=[context.new_page() for context in contexts]
 for page,actor in [(papa,'papa'),(nurse,'nurse')]:
  page.add_init_script(instrument)
  page.route('**/.netlify/functions/care-api?*',serve)
  page.goto(base)
  expect(page.locator('#video-panel')).to_be_hidden()
  page.locator('#staff-role').select_option(actor)
  page.locator('#email').fill('Fixture person')
  page.locator('#password').fill('123456789013' if actor=='nurse' else '123456789012')
  page.get_by_role('button',name='Sign in',exact=True).click()
  expect(page.get_by_role('button',name='Video call (pilot)',exact=True)).to_be_visible()
  assert page.evaluate('fixtureCaptures')==0
 papa.get_by_role('button',name='Video call (pilot)',exact=True).click()
 papa.get_by_label('Nurse',exact=True).select_option(NURSE)
 papa.get_by_role('button',name='Call nurse',exact=True).click()
 expect(nurse.locator('#video-status')).to_have_text('Papa is calling.',timeout=12000)
 for page in (papa,nurse): assert page.evaluate('fixtureCaptures')==0
 nurse.get_by_role('button',name='Accept',exact=True).click()
 join='Join with camera & mic'
 for page in (papa,nurse):
  expect(page.get_by_role('button',name=join,exact=True)).to_be_visible(timeout=12000)
  assert page.evaluate('fixtureCaptures')==0
 papa.get_by_role('button',name=join,exact=True).click()
 expect(papa.locator('#video-stage')).to_be_visible()
 assert nurse.evaluate('fixtureCaptures')==0
 nurse.get_by_role('button',name=join,exact=True).click()
 for page in (papa,nurse):
  expect(page.locator('#video-status')).to_contain_text('Connected to',timeout=19000)
  page.wait_for_function("""()=>{const v=document.querySelector('#video-remote');return v.videoWidth>0 &&
   v.srcObject.getAudioTracks().length===1 && v.srcObject.getVideoTracks().length===1}""",timeout=12000)
  assert page.evaluate('fixtureCaptures')==1
  if REMOTE:
   assert page.evaluate("fixtureRelayConfigs[0].iceTransportPolicy")== 'relay'
   assert page.evaluate("fixtureRelayConfigs[0].iceServers[0].username")== 'fixture-user'
  assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
 papa.wait_for_function('()=>document.querySelector("#video-status").textContent.includes("Connected to")')
 assert call['offer'] is None and call['answer'] is None
 papa.get_by_role('button',name='Flip camera',exact=True).click()
 expect(papa.get_by_role('button',name='Flip camera',exact=True)).to_be_enabled()
 assert papa.evaluate("fixtureFacing==='environment' && fixtureTracks.filter(t=>t.kind==='audio' && t.readyState==='live').length===1")
 assert papa.evaluate("fixtureTracks.filter(t=>t.kind==='video').map(t=>t.readyState).join(',')==='ended,live'")
 nurse.get_by_role('button',name='End call',exact=True).click()
 for page in (papa,nurse):
  expect(page.locator('#video-stage')).to_be_hidden(timeout=12000)
  page.wait_for_function('()=>fixtureTracks.every(t=>t.readyState==="ended")')
 nurse.get_by_role('button',name='Call Papa',exact=True).click()
 expect(papa.locator('#video-status')).to_have_text('Fixture Nurse is calling.',timeout=12000)
 papa.get_by_role('button',name='Decline',exact=True).click()
 expect(nurse.get_by_role('button',name='Call Papa',exact=True)).to_be_enabled(timeout=12000)
 for page in (papa,nurse):
  assert page.evaluate('fixtureCaptures')==(2 if page is papa else 1)
  page.get_by_role('button',name='Sign out',exact=True).click()
  expect(page.locator('#video-panel')).to_be_hidden()
 assert seen[:4]==[('papa','start'),('nurse','accept'),('papa','offer'),('nurse','answer')]
 browser.close()
server.shutdown()
print('PASS: two isolated browsers, incoming invitation, both explicit join taps, live synthetic bidirectional video/audio, SDP clear, remote hangup, and camera stop.')
