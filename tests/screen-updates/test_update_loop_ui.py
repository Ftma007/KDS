# The full loop: screens running from a copy the app downloaded (build B) know which build they are,
# ignore B itself, and take the next newer build. The copy is served on 4324 the way the app serves it.
import json, time
from playwright.sync_api import sync_playwright
fails = 0
def check(n, c, d=''):
    global fails
    print(('PASS' if c else 'FAIL'), '|', n, '|', d, flush=True); fails += (not c)
B = json.load(open('/tmp/build-b/update/manifest.json'))
SHIM = """window.__upd = { calls: [], remote: null };
window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: {
  KdsNative: { setImmersive: async () => ({}), keepScreenOn: async () => ({}), deviceInfo: async () => ({}) },
  KdsUpdate: { ready: async () => { __upd.calls.push(['ready']); return {}; }, status: async () => ({ stagedId: null }),
    check: async (o) => { __upd.calls.push(['check', o.url]); return { text: __upd.remote }; },
    download: async (o) => { __upd.calls.push(['download', o.id, o.manifest.length]); return { result: 'staged' }; } } } };"""
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1280, 'height': 800}); ctx.add_init_script(SHIM)
    pg = ctx.new_page(); errors = []; pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.clock.install(); pg.goto('http://127.0.0.1:4324/', wait_until='load')
    local = pg.evaluate("fetch('/update/manifest.json').then(r => r.json())")
    check('the downloaded copy has its own update list', local['id'] == B['id'], local.get('id'))
    pg.evaluate(f"__upd.remote = {json.dumps(json.dumps(B))}")
    pg.clock.run_for(64000); time.sleep(0.3)
    c = pg.evaluate('__upd.calls')
    check('screens from the copy start and confirm', ['ready'] in c and pg.locator('#root > *').count() > 0 and not errors, str(errors))
    check('build B (itself) on the live site: nothing downloaded', any(x[0] == 'check' and x[1].startswith('https://updates.test/update/manifest.json') for x in c) and not any(x[0] == 'download' for x in c), str(c))
    C = dict(B); C['id'] = 'c' * 32; C['builtAt'] = B['builtAt'] + 1000
    text = json.dumps(C)
    pg.evaluate(f"__upd.calls = []; __upd.remote = {json.dumps(text)}")
    pg.clock.run_for(30 * 60 * 1000 + 1000); time.sleep(0.3)
    c = pg.evaluate('__upd.calls')
    check('next newer build: downloaded, with its list', ['download', 'c' * 32, len(text)] in c, str(c))
    b.close()
print('\nALL PASSED' if fails == 0 else f'\n{fails} FAILED')
