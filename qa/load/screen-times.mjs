// Time for each main screen to finish drawing in a real browser, signed in, with whatever claim book the
// server holds (the 17 Dec 2026 run used about 7,000 claims).
//   CT_CHROME=/path/to/chromium P2_BASE=http://127.0.0.1:3400 P2_STATE=state.json node qa/load/screen-times.mjs [out.json]
// "Drawn" = the loading placeholders are gone and the main thread has been idle for 300 ms. Also records
// the longest single blocking task (the browser cannot respond to a click or key during it).
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { loadState, PASSWORD, BASE } from '../phase2/lib.mjs';

const ROUTES = (process.env.ROUTES || '/ /needs-ok /claims /before-payout /finding-reviews /case-workspace /risk-radar /network /recovery /case-desk /savings-ledger /executive /value-board /finance /reports /ai-agents /compliance /settings').split(' ');
const u = loadState().tenants.alpha.users[process.env.ROLE || 'claims_manager'];
const b = await chromium.launch({ executablePath: process.env.CT_CHROME, args: ['--no-sandbox'] });
const page = await b.newPage({ viewport: { width: 1366, height: 800 } });
await page.addInitScript(() => {
  window.__longest = 0; window.__last = performance.now();
  new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__longest = Math.max(window.__longest, e.duration); window.__last = e.startTime + e.duration; } }).observe({ type: 'longtask', buffered: true });
});
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForSelector('input[type=email]');
await page.fill('input[type=email]', u.email);
await page.fill('input[type=password]', PASSWORD('alpha', u.role));
await page.keyboard.press('Enter');
await page.waitForSelector('text=Skip to content', { state: 'attached', timeout: 30000 });
const out = [];
for (const r of ROUTES) {
  const t0 = Date.now();
  await page.goto(BASE + r, { waitUntil: 'load' });
  let ms = -1;
  for (let i = 0; i < 120; i++) {
    const st = await page.evaluate(() => ({ sk: document.querySelectorAll('main .animate-pulse, [aria-busy="true"]').length, main: !!document.querySelector('main h1, main h2'), idle: performance.now() - window.__last }));
    if (st.sk === 0 && st.main && st.idle > 300) { ms = Date.now() - t0 - 300; break; }
    await page.waitForTimeout(250);
  }
  const longest = Math.round(await page.evaluate(() => window.__longest));
  const buttons = await page.locator('main button').count();
  out.push({ route: r, drawn_ms: ms, longest_block_ms: longest, buttons });
  console.log(r.padEnd(20), String(ms).padStart(6), 'ms   longest block', String(longest).padStart(5), 'ms   buttons', buttons);
}
await b.close();
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ base: BASE, at: new Date().toISOString(), routes: out }, null, 2));
