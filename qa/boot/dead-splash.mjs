// Acceptance check for the dead splash (17 Dec 2026). One of the app's own files fails, so React
// never mounts: after the watchdog's last automatic retry the splash must say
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
const SAY_BY_MS = 13_000; // the owner's call: an honest message at about 10 s, not after the whole ladder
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
  const loads = [];
  const t0 = Date.now();
  p.on('load', () => loads.push(Date.now() - t0));
  await p.goto(BASE + path);
  let s = null;
  try { await p.waitForSelector(LINK, { timeout: 120_000 }); s = await splash(p); } catch { s = await splash(p); }
  const shown = Date.now() - t0;
  ok(`${name}: message and reload link after the last retry`, !!s.splash && !s.react_mounted && s.text?.startsWith(MSG) && s.link?.text === 'Reload' && !s.bar && shown <= SAY_BY_MS,
    { shown_after_ms: shown, page_loads: loads.length, ...s });
  await p.screenshot({ path: (OUT ? OUT.replace(/\.json$/, '') : '/tmp/dead-splash') + `_${name.replace(/[^a-z0-9]+/gi, '-')}.png` });

  // The link reloads; the file is still failing, so the message must come straight back.
  const before = loads.length;
  await p.click(LINK);
  await p.waitForFunction((n) => performance.getEntriesByType('navigation').length > 0 && document.readyState === 'complete', before);
  await p.waitForSelector(LINK, { timeout: 15_000 }).catch(() => {});
  const again = await splash(p);
  ok(`${name}: reload link reloads, message back while still failing`, loads.length === before + 1 && again.text?.startsWith(MSG), { page_loads: loads.length, ...again });

  // Problem gone: the same link now brings the app up.
  blocked = false;
  await p.click(LINK);
  const t1 = Date.now();
  const up = await p.waitForFunction(MOUNTED, null, { timeout: 15_000 }).then(() => true, () => false);
  ok(`${name}: after the fault clears, the reload link opens the app`, up, { ms: Date.now() - t1 });
  await ctx.close();
}

const block = (r) => r.abort('blockedbyclient');
const fail500 = (r) => r.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' });
await failingRun('/ blocked', '/', block);
await failingRun('/executive blocked', '/executive', block);
await failingRun('/ 500', '/', fail500);
await failingRun('/executive 500', '/executive', fail500);
await failingRun('/ main script blocked', '/', block, ENTRY);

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
