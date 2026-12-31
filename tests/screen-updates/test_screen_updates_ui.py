# Screen updates (screens' side): with the app's update helper present, the screens confirm their
# start, then download only a newer build for the same server. Same, older, other-server, broken
# or unreachable update lists change nothing. Without the helper (older APK, browser) nothing runs.
import json, time
from playwright.sync_api import sync_playwright
fails = 0
def check(n, c, d=''):
    global fails
    print(('PASS' if c else 'FAIL'), '|', n, '|', d, flush=True); fails += (not c)
local = json.load(open('/tmp/live-build/update/manifest.json'))
API = local['apiUrl']
SHIM = """window.__upd = { calls: [], remote: null, status: { stagedId: null }, fail: false };
window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
  KdsNative: { setImmersive: async () => ({}), keepScreenOn: async () => ({}), deviceInfo: async () => ({}) },
  KdsUpdate: {
    ready: async () => { __upd.calls.push(['ready']); return { confirmed: false }; },
    status: async () => { __upd.calls.push(['status']); return __upd.status; },
    check: async (o) => { __upd.calls.push(['check', o.url]); if (__upd.fail) throw new Error('offline'); return { text: __upd.remote }; },
    download: async (o) => { __upd.calls.push(['download', o.baseUrl, o.id, o.files.length]); return { result: 'staged' }; } } } };"""
OLD_APK = """window.__upd = { calls: [] }; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
  KdsNative: { setImmersive: async () => ({}), keepScreenOn: async () => ({}), deviceInfo: async () => ({}) } } };"""
def remote(**over):
    m = dict(local); m.update(over); return json.dumps(m)
newer = lambda **o: remote(id='f' * 32, builtAt=local['builtAt'] + 60000, **o)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}); ctx.add_init_script(SHIM)
    pg = ctx.new_page(); pg.clock.install(); pg.goto('http://127.0.0.1:4320/', wait_until='load')
    calls = lambda: pg.evaluate('__upd.calls')
    pg.clock.run_for(5000)
    check('screens confirm their start', ['ready'] in calls(), str(calls()))
    check('no check before the first minute', not any(c[0] == 'check' for c in calls()))
    check('the screens are showing', pg.locator('#root > *').count() > 0)

    def round_(setup, label):
        pg.evaluate(f'__upd.calls = []; {setup}')
        pg.clock.run_for(30 * 60 * 1000 + 1000)
        time.sleep(0.3)
        return calls()
    pg.evaluate(f"__upd.remote = {json.dumps(newer())}")
    pg.clock.run_for(60000); time.sleep(0.3)
    c = calls()
    dl = [x for x in c if x[0] == 'download']
    check('after a minute: checks the live site', ['check', 'https://updates.test/update/manifest.json'] in c, str(c))
    check('newer build for this server: downloaded', len(dl) == 1 and dl[0][1] == 'https://updates.test/' and dl[0][2] == 'f' * 32 and dl[0][3] == len(local['files']), str(dl))

    cases = [
        (f"__upd.remote = {json.dumps(remote())}", 'same build as running'),
        (f"__upd.remote = {json.dumps(remote(id='e'*32, builtAt=local['builtAt'] - 1000))}", 'older build'),
        (f"__upd.remote = {json.dumps(newer(apiUrl='https://other-server.example/api'))}", 'build for another server'),
        (f"__upd.remote = {json.dumps(newer(format=2))}", 'unknown list format'),
        (f"__upd.remote = {json.dumps(newer(files=[{'path':'a.js','sha256':'0'*64,'size':1}]))}", 'list without index.html'),
        ("__upd.remote = '<html>not a list</html>'", 'a web page instead of a list'),
        ("__upd.fail = true", 'live site unreachable'),
        (f"__upd.fail = false; __upd.remote = {json.dumps(newer())}; __upd.status = {{ stagedId: '{'f'*32}' }}", 'already downloaded and waiting'),
    ]
    for setup, label in cases:
        c = round_(setup, label)
        check(f'{label}: nothing downloaded', any(x[0] == 'check' for x in c) and not any(x[0] == 'download' for x in c), str(c))
    c = round_("__upd.status = { stagedId: null }", 'again')
    check('every 30 minutes it checks again, and takes a newer build', any(x[0] == 'download' for x in c), str(c))
    check('the screens kept working throughout', pg.locator('#root > *').count() > 0)

    ctx2 = b.new_context(viewport={'width': 1280, 'height': 800}); ctx2.add_init_script(OLD_APK)
    pg2 = ctx2.new_page(); errors = []; pg2.on('pageerror', lambda e: errors.append(str(e)))
    pg2.clock.install(); pg2.goto('http://127.0.0.1:4320/', wait_until='load'); pg2.clock.run_for(70000); time.sleep(0.3)
    check('older APK (no update helper): screens fine, nothing runs, no errors', pg2.locator('#root > *').count() > 0 and pg2.evaluate('__upd.calls') == [] and not errors, str(errors))
    pg3 = b.new_page(); errors3 = []; pg3.on('pageerror', lambda e: errors3.append(str(e)))
    pg3.goto('http://127.0.0.1:4320/', wait_until='load'); pg3.wait_for_timeout(4000)
    check('plain browser: screens fine, no errors', pg3.locator('#root > *').count() > 0 and not errors3, str(errors3))
    b.close()
print('\nALL PASSED' if fails == 0 else f'\n{fails} FAILED')
