"""Browser integration smoke test with entirely synthetic care data."""
from datetime import datetime
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = str(Path(__file__).resolve().parents[1] / 'public')
MESSAGING='id="message-peek"' in (Path(ROOT)/'index.html').read_text()
LINK='123e4567-e89b-42d3-a456-426614174000'
DAY = '2042-08-06'
STAMP = int(datetime.fromisoformat(DAY+'T08:15:00+07:00').timestamp()*1000)

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw): super().__init__(*a, directory=ROOT, **kw)
    def log_message(self, *a): pass

httpd=ThreadingHTTPServer(('127.0.0.1', 0), Handler)
Thread(target=httpd.serve_forever, daemon=True).start()

def fixture(r):
    q = parse_qs(urlparse(r.request.url).query)
    action = q['action'][0]
    data = {
        'login': {'accessToken':'test-token'},
        'session': {'member':{'id':'test-papa','name':'Sample Long Caregiver Name','role':'papa'},'scheduleAdmin':True,'messagesEnabled':MESSAGING},
        'schedule': {'date':DAY,'serverNowMs':STAMP,'slots':[{'id':'test-slot','time':'08:30','label':'Example dose','items':[{'name':'Example medication 500 mg','amount':'1 test unit'}]}]},
        'history': {'entries':[]},
        'members': {'members':[]},
        'notes': {'notes':[]},
        'directory': {'people':[]},
        'calendar': {'month':q.get('date',['2042-08-01'])[0],'tomorrow':'2042-08-07','events':[],'tomorrowEvents':[]},
        'message-box': {'messages':[], 'nurses':[]},
        'therapist-message': {'name':'Sample therapist','role':'pt'},
    }
    r.fulfill(json=data.get(action,{}))

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/tmp/chromium', args=['--no-sandbox'])
    for width,motion in [(320,'reduce'), (390,'no-preference'), (820,'no-preference')]:
        page = browser.new_page(viewport={'width':width,'height':860},is_mobile=width<600,has_touch=width<600,reduced_motion=motion)
        page.route('**/.netlify/functions/care-api?*', fixture)
        page.goto(f'http://127.0.0.1:{httpd.server_port}/')
        control = page.get_by_role('combobox',name='Theme',exact=True)
        expect(control).to_have_value('classic')
        for theme,color in [('winter','rgb(23, 72, 111)'),('christmas','rgb(116, 28, 52)')]:
            control.select_option(theme)
            expect(page.locator('html')).to_have_attribute('data-care-theme',theme)
            assert page.locator('#login-submit').evaluate('(e)=>getComputedStyle(e).backgroundColor') == color
            duration = page.locator('.welcome').evaluate("(e)=>getComputedStyle(e,'::after').animationDuration")
            assert duration == ('0s' if motion=='reduce' else '4s')
            overlay = page.locator('.seasonal-overlay')
            assert overlay.get_attribute('aria-hidden') == 'true'
            assert overlay.evaluate('(e)=>getComputedStyle(e).pointerEvents') == 'none'
            if motion == 'reduce':
                expect(overlay).to_be_hidden()
            else:
                active_fx=page.locator('.seasonal-'+theme+' svg').first
                props=active_fx.evaluate("""e=>{const s=getComputedStyle(e);return [s.animationName,s.animationDuration,s.animationIterationCount,s.pointerEvents]}""")
                assert props == ['icare-edge-'+('flurry' if theme=='winter' else 'twinkle'),'4.1s','1','none']
                expect(page.locator('.seasonal-'+('winter' if theme=='christmas' else 'christmas'))).to_be_hidden()
            assert page.locator('audio,video').count() == 0
        page.reload()
        expect(control).to_have_value('christmas')
        page.locator('#email').fill('Sample caregiver')
        page.locator('#password').fill('synthetic')
        page.locator('#login-submit').click()
        expect(page.get_by_text('Example dose',exact=True)).to_be_visible()
        assert page.locator('.dose-list').evaluate('(e)=>getComputedStyle(e).backgroundColor') == 'rgb(252, 242, 239)'
        for route,heading in [('records','Records'), ('notes','Care Notes'), ('calendar','Care calendar'), ('team','Care Team'), ('today','Today')]:
            page.locator('[data-route='+route+']:visible').click()
            expect(page.get_by_role('heading',name=heading,exact=True).first).to_be_visible()
            expect(control).to_have_value('christmas')
        if MESSAGING:
            page.get_by_role('button',name='Messages',exact=True).click()
            expect(page.get_by_role('heading',name='Messages',exact=True)).to_be_visible()
            expect(control).to_have_value('christmas')
            page.locator('[data-route=today]:visible').click()
        control.select_option('winter')
        expect(page.locator('html')).to_have_attribute('data-care-theme','winter')
        assert page.locator('.dose-list').evaluate('(e)=>getComputedStyle(e).backgroundColor') == 'rgb(240, 247, 252)'
        assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
        page.get_by_role('button',name='Sign out',exact=True).click()
        expect(control).to_have_value('winter')
        control.select_option('classic')
        expect(page.locator('html')).to_have_attribute('data-care-theme','classic')
        if MESSAGING:
            page.goto(f'http://127.0.0.1:{httpd.server_port}/#therapist-message={LINK}')
            expect(page.get_by_role('heading',name='Message Papa',exact=True)).to_be_visible()
            expect(control).to_have_value('christmas')
            expect(page.locator('html')).to_have_attribute('data-care-theme-scope','staff')
            if motion != 'reduce':
                assert page.locator('.seasonal-winter svg').first.evaluate('(e)=>getComputedStyle(e).animationName') == 'icare-christmas-drift'
                expect(page.locator('.seasonal-christmas')).to_be_hidden()
            control.select_option('christmas')
            assert page.locator('.therapist-entry').evaluate('(e)=>getComputedStyle(e).backgroundColor') == 'rgb(255, 253, 251)'
        page.goto(f'http://127.0.0.1:{httpd.server_port}/')
        expect(control).to_have_value('classic')
        role=page.locator('#staff-role')
        for name in ('pt','ot','nurse'):
            role.select_option(name)
            expect(control).to_have_value('christmas')
        control.select_option('winter')
        role.select_option('papa')
        expect(control).to_have_value('classic')
        role.select_option('nurse')
        expect(control).to_have_value('winter')
        page.close()
    browser.close()
httpd.shutdown()
print('PASS: Classic, Winter, Christmas pre-login and signed-in screens; reload persistence; 320/390/820px; reduced motion and no audio.')
