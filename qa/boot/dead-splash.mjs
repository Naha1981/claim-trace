// Acceptance check for deploy-time boot recovery (20 Dec 2026). One of the app's own files fails, so React
// never mounts: after five retries or 20 seconds (whichever comes first) the splash must say
// "ClaimTrace did not finish loading." with a working reload link, never stay frozen.
//
//   CT_CHROME=/path/to/chromium node qa/boot/dead-splash.mjs http://127.0.0.1:3400 [out.json]
//
// 1. clientAuth-*.js blocked (as DevTools request blocking does): message and link appear.
// 2. The reload link really reloads (and the message comes back while the file is still blocked).
// 3. Block lifted, click the link: the app loads.
// 4. Same check with the file answering 500 (what was seen during a deploy restart).
// 5. Normal load in a clean profile reaches the app in under 2 s.
// Both first paints are covered: / (and the other main addresses) get a server-rendered copy of the
// splash; other addresses (here /executive) keep the static block (data-ct-static-boot).
// "Reached the app" means React has mounted: it marks #root with a __reactContainer key.
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://127.0.0.1:3400';
const OUT = process.argv[3];
const CHUNK = /\/assets\/clientAuth-[^/]*\.js(\?|$)/;
const ENTRY = /\/assets\/index-[^/]*\.js(\?|$)/; // one failing file per load (clientAuth fails twice: preload and import)
const SAY_BY_MS = 25_000; // watchdog is silent while retries run; show the message at the 20-second deadline.
const MSG = 'ClaimTrace did not finish loading.';
const b = await chromium.launch({ executablePath: process.env.CT_CHROME, args: ['--no-sandbox'] });
const results = {};
const ok = (name, pass, detail) => { results[name] = { pass, ...detail }; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${JSON.stringify(detail)}`); };

const MOUNTED = () => { const r = document.getElementById('root'); return !!r && Object.keys(r).some((k) => k.startsWith('__reactContainer')); };
const splash = (p) => p.evaluate((mountedSrc) => {
  const mounted = eval(mountedSrc);
  const box = document.querySelector('#root [data-ct-static-boot]') || document.querySelector('#root .ct-boot');
  const m = box && box.querySelector('.ct-boot-msg');
  const a = m && m.querySelector('a');
  return { splash: box ? (box.hasAttribute('data-ct-static-boot') ? 'static' : 'server') : null, text: m ? m.textContent : null, link: a ? { text: a.textContent, href: a.getAttribute('href') } : null, bar: !!document.querySelector('.ct-boot-bar'), react_mounted: mounted() };
}, `(${MOUNTED})`);
const LINK = '#root .ct-boot-msg a';

async function failingRun(name, path, handler, pattern = CHUNK) {
  const ctx = await b.newContext();
  let blocked = true;
  await ctx.route(pattern, (r) => (blocked ? handler(r) : r.continue()));
  const p = await ctx.newPage();
  const events = [];
  const loads = [];
  const t0 = Date.now();
  p.on('load', () => loads.push(Date.now() - t0));
  p.on('load', () => events.push({ at_ms: Date.now() - t0, event: 'load' }));
  p.on('request', (request) => events.push({ at_ms: Date.now() - t0, event: 'request', method: request.method(), url: request.url() }));
  p.on('response', (response) => events.push({ at_ms: Date.now() - t0, event: 'response', status: response.status(), url: response.url() }));
  p.on('requestfailed', (request) => events.push({ at_ms: Date.now() - t0, event: 'request_failed', url: request.url(), failure: request.failure()?.errorText ?? null }));
  await p.goto(BASE + path);
  let s = null;
  try { await p.waitForSelector(LINK, { timeout: 120_000 }); s = await splash(p); } catch { s = await splash(p); }
  const shown = Date.now() - t0;
  ok(`${name}: message and reload link after the 20-second deadline`, !!s.splash && !s.react_mounted && s.text?.startsWith(MSG) && s.link?.text === 'Reload' && !s.bar && shown <= SAY_BY_MS,
    { shown_after_ms: shown, page_loads: loads.length, ...s, timeline: [...events] });
  const shotBase = (OUT ? OUT.replace('.json', '') : '/tmp/dead-splash') + `_${name.replace(/[^a-z0-9]+/gi, '-')}`;
  await p.screenshot({ path: shotBase + '_fatal-message.png' });

  // The link reloads; the file is still failing, so the message must come straight back.
  const before = loads.length;
  await p.click(LINK);
  await p.waitForFunction((n) => performance.getEntriesByType('navigation').length > 0 && document.readyState === 'complete', before);
  await p.waitForSelector(LINK, { timeout: 15_000 }).catch(() => {});
  const again = await splash(p);
  await p.screenshot({ path: shotBase + '_reload-message.png' });
  ok(`${name}: reload link reloads with a fresh v query, message back while still failing`, loads.length === before + 1 && again.text?.startsWith(MSG) && new URL(p.url()).searchParams.has('v'), { page_loads: loads.length, ...again, url: p.url(), timeline: [...events] });

  // Problem gone: the same cache-busted link now brings the app up.
  blocked = false;
  await p.click(LINK);
  const t1 = Date.now();
  const up = await p.waitForFunction(MOUNTED, null, { timeout: 15_000 }).then(() => true, () => false);
  await p.screenshot({ path: shotBase + '_recovered.png' });
  ok(`${name}: after the fault clears, the cache-busted reload link opens the app`, up && new URL(p.url()).searchParams.has('v'), { ms: Date.now() - t1, url: p.url(), timeline: [...events] });
  await ctx.close();
}

const block = (r) => r.abort('blockedbyclient');
const fail500 = (r) => r.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' });
await failingRun('/ blocked', '/', block);
await failingRun('/executive blocked', '/executive', block);
await failingRun('/ 500', '/', fail500);
await failingRun('/executive 500', '/executive', fail500);
await failingRun('/ main script blocked', '/', block, ENTRY);

// A missing built asset must be a plain 404, while an app route still receives the HTML shell.
// Simulate a sleeping host by holding only the pre-mount /api/workspace warm-up open for 15 seconds.
async function coldWarmupRun() {
  const ctx = await b.newContext();
  const events = [];
  await ctx.route('**/api/workspace', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    try { await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); } catch { /* fetch was aborted by the app after 10s */ }
  });
  const p = await ctx.newPage();
  const t0 = Date.now();
  p.on('requestfailed', (request) => events.push({ at_ms: Date.now() - t0, event: 'request_failed', url: request.url(), failure: request.failure()?.errorText ?? null }));
  await p.goto(BASE + '/executive', { waitUntil: 'domcontentloaded' });
  const mounted = await p.waitForFunction(MOUNTED, null, { timeout: 12_000 }).then(() => true, () => false);
  const elapsed = Date.now() - t0;
  const warmupAborted = events.some((event) => event.url.includes('/api/workspace'));
  const fatal = await p.locator('body').innerText().then((x) => x.includes(MSG)).catch(() => false);
  const screenshot = (OUT ? OUT.replace('.json', '') : '/tmp/dead-splash') + '_cold-warmup-abort.png';
  await p.screenshot({ path: screenshot });
  ok('cold/waking host: hanging workspace warm-up aborts at 10s and React mounts', mounted && warmupAborted && elapsed >= 9_000 && elapsed <= 12_000 && !fatal, {
    ms: elapsed, react_mounted: mounted, warmup_aborted: warmupAborted, fatal_message: fatal, screenshot, timeline: events,
    note: 'Simulates an unresponsive 15-second warm-up route; it does not simulate 15 minutes of provider idle time.',
  });
  await ctx.close();
}
await coldWarmupRun();

async function assetFallbackRun() {
  const ctx = await b.newContext();
  const checks = [];
  for (const path of ['/assets/index-00000000.js', '/voice-models/nope.bin', '/vendor/nope.js']) {
    const response = await ctx.request.get(BASE + path);
    const headers = response.headers();
    const body = await response.text();
    checks.push({
      path,
      status: response.status(),
      content_type: headers['content-type'] ?? null,
      cache_control: headers['cache-control'] ?? null,
      body,
    });
  }
  const appRoute = await ctx.request.get(BASE + '/executive');
  const appType = appRoute.headers()['content-type'] ?? '';
  ok('missing built files are plain 404s and app routes still receive the shell',
    checks.every((x) => x.status === 404 && String(x.content_type).startsWith('text/plain') && x.cache_control === 'no-store' && x.body === 'Not found')
      && appRoute.status() === 200 && appType.includes('text/html'),
    { checks, app_route: { status: appRoute.status(), content_type: appType } });
  await ctx.close();
}
await assetFallbackRun();

// Recreate a stale shell from an older deploy. Its old entry hash is missing (404); /api/health
// supplies the active build id and the watchdog must navigate to ?v=<build_id> without user input.
async function staleShellRun() {
  const ctx = await b.newContext();
  let rewriteFirstShell = true;
  const events = [];
  const t0 = Date.now();
  await ctx.route('**/executive*', async (route) => {
    const url = new URL(route.request().url());
    if (route.request().isNavigationRequest() && url.pathname.endsWith('/executive') && !url.searchParams.has('v') && rewriteFirstShell) {
      const upstream = await route.fetch();
      const html = await upstream.text();
      const entryTag = html.match(/<script[^>]*src="[^"]*index-[^"]*"/);
      const entrySrc = entryTag?.[0].split('src="')[1]?.replace('"', '');
      if (!entrySrc || !entrySrc.endsWith('.js')) {
        rewriteFirstShell = false;
        events.push({ at_ms: Date.now() - t0, event: 'stale_shell_rewrite_failed' });
        return route.fulfill({ response: upstream, body: html });
      }
      const staleHtml = html.replace(entrySrc, '/assets/index-00000000.js');
      rewriteFirstShell = false;
      events.push({ at_ms: Date.now() - t0, event: 'stale_shell_served', entry: '/assets/index-00000000.js' });
      return route.fulfill({ response: upstream, body: staleHtml });
    }
    return route.continue();
  });
  const p = await ctx.newPage();
  p.on('response', (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith('/assets/index-') || url.pathname === '/api/health' || url.pathname === '/executive') {
      events.push({ at_ms: Date.now() - t0, event: 'response', path: url.pathname, status: response.status(), content_type: response.headers()['content-type'] ?? null });
    }
  });
  p.on('console', (message) => {
    if (message.type() === 'error') events.push({ at_ms: Date.now() - t0, event: 'console_error', text: message.text() });
  });
  await p.goto(BASE + '/executive?from=stale-shell#evidence', { waitUntil: 'domcontentloaded' });
  const healthResponse = await ctx.request.get(BASE + '/api/health', { timeout: 5000 });
  const health = await healthResponse.json();
  const mounted = await p.waitForFunction(MOUNTED, null, { timeout: 5000 }).then(() => true, () => false);
  const finalUrl = new URL(p.url());
  const screenshot = (OUT ? OUT.replace('.json', '') : '/tmp/dead-splash') + '_stale-shell-self-heal.png';
  await p.screenshot({ path: screenshot, fullPage: false });
  const old404 = events.some((e) => e.path === '/assets/index-00000000.js' && e.status === 404);
  const mimeError = events.some((e) => /Expected a JavaScript-or-Wasm module script/.test(e.text ?? ''));
  const fatal = await p.locator('body').innerText().then((x) => x.includes(MSG)).catch(() => false);
  const passed = mounted && old404 && !mimeError && !fatal && finalUrl.searchParams.get('v') === String(health.build_id);
  ok('stale shell self-heals to the active build within five seconds', passed, {
    ms: Date.now() - t0,
    build_id: health.build_id ?? null,
    final_url: p.url(),
    old_entry_404: old404,
    module_mime_error: mimeError,
    fatal_message: fatal,
    react_mounted: mounted,
    screenshot,
    timeline: events,
  });
  await ctx.close();
}
await staleShellRun();

// Normal load, clean profile, nothing blocked.
const times = [];
for (let i = 0; i < 3; i++) {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  const t0 = Date.now();
  await p.goto(BASE + '/', { waitUntil: 'commit' });
  await p.waitForFunction(MOUNTED, null, { timeout: 15_000 });
  times.push(Date.now() - t0);
  const retries = await p.evaluate(() => sessionStorage.getItem('claimtrace-boot-retries'));
  if (retries) times.push(`retries:${retries}`);
  await ctx.close();
}
ok('normal load reaches the app in under 2 s, no retries', times.every((t) => typeof t === 'number' && t < 2000), { ms: times });

await b.close();
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ base: BASE, at: new Date().toISOString(), results }, null, 1));
process.exit(Object.values(results).every((r) => r.pass) ? 0 : 1);
