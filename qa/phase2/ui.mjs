// UI journeys + UX/a11y capture (Phase 2 steps 5, 7). Each fixture role signs in through the real login form,
// visits every registered route at 1440x900, and the key routes at four viewports.
// Records per page: final URL, heading, role block, console errors, failing API calls, axe (WCAG 2.x A/AA)
// violations, any JavaScript dialog (would mean injected script ran), horizontal overflow. Screenshots as JPEG.
// Env: P2_AXE=/path/to/axe.min.js, CHROME=/path/to/chromium. Local disposable env only.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '../../node_modules/playwright-core/index.mjs';
import { BASE, loadState, HERE, PASSWORD } from './lib.mjs';

const S = loadState();
const A = S.tenants.alpha;
const AXE = fs.readFileSync(process.env.P2_AXE || '/tmp/axe/node_modules/axe-core/axe.min.js', 'utf8');
const SHOTS = process.env.P2_SHOTS || '/tmp/p2ui/shots';
const routesSrc = fs.readFileSync(path.join(HERE, '..', '..', 'src', 'routes.ts'), 'utf8');
const ROUTES = [...new Set([...routesSrc.slice(0, routesSrc.indexOf(';')).matchAll(/'(\/[a-z0-9-]*)'/g)].map((m) => m[1]))].filter((r) => r !== '/login');
const ROLES = (process.env.P2_ROLES || 'tenant_admin,claims_handler,investigator,finance_auditor,read_only').split(',');
const KEY = ['/', '/claims', '/case-workspace', '/before-payout', '/needs-ok', '/savings-ledger', '/vault', '/reports', '/investigator', '/settings'];
const VIEWPORTS = [[1440, 900], [1366, 768], [768, 1024], [390, 844]];

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/tmp/chromium', args: ['--no-sandbox'] });
const results = { base: BASE, routes: ROUTES.length, pages: [], journeys: [] };

async function signIn(ctx, fx) {
  const u = A.users[fx];
  const p = await ctx.newPage();
  const t0 = Date.now();
  await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await p.locator('input[type=email]').fill(u.email);
  await p.locator('input[type=password]').fill(PASSWORD('alpha', u.role));
  await p.getByRole('button', { name: 'Log in to organisation' }).click();
  await p.waitForFunction(() => !document.querySelector('input[type=password]'), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const ok = !(await p.locator('input[type=password]').count());
  results.journeys.push({ role: fx, product_role: u.role, step: 'sign in through the login form', ok, ms: Date.now() - t0, url: p.url() });
  return p;
}

async function visit(p, fx, route, vp, axe) {
  const consoleErrors = [], apiFails = [], dialogs = [];
  const onConsole = (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); };
  const onResp = (r) => { const u = r.url(); if (u.includes('/api/') && (r.status() >= 500 || r.status() === 401)) apiFails.push(`${r.status()} ${new URL(u).pathname}`); };
  const onDialog = async (d) => { dialogs.push(d.message().slice(0, 100)); await d.dismiss().catch(() => {}); };
  p.on('console', onConsole); p.on('response', onResp); p.on('dialog', onDialog);
  const t0 = Date.now();
  let err = null;
  try { await p.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 30000 }); await p.waitForTimeout(2200); } catch (e) { err = String(e).slice(0, 160); }
  const ms = Date.now() - t0;
  const info = await p.evaluate(() => {
    const text = document.body?.innerText ?? '';
    return {
      h1: (document.querySelector('h1')?.textContent ?? '').trim().slice(0, 90),
      notForRole: /not for your role|not available for your role|your role cannot|not for this role/i.test(text),
      signIn: Boolean(document.querySelector('input[type=password]')),
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 2,
      words: text.split(/\s+/).filter(Boolean).length,
      rawXssVisible: text.includes('<img src=x onerror'),
      buttons: document.querySelectorAll('button').length,
    };
  }).catch(() => ({}));
  let axeOut = null;
  if (axe && !err) {
    await p.addScriptTag({ content: AXE }).catch(() => {});
    axeOut = await p.evaluate(async () => {
      // eslint-disable-next-line no-undef
      const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, resultTypes: ['violations'] });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help, sample: v.nodes[0]?.target?.join(' ') }));
    }).catch((e) => [{ id: 'axe-error', impact: 'n/a', nodes: 0, help: String(e).slice(0, 100) }]);
  }
  const dir = path.join(SHOTS, `${vp[0]}x${vp[1]}`, fx);
  fs.mkdirSync(dir, { recursive: true });
  const shot = path.join(dir, `${route === '/' ? 'home' : route.slice(1)}.jpg`);
  await p.screenshot({ path: shot, type: 'jpeg', quality: 55, fullPage: false }).catch(() => {});
  p.off('console', onConsole); p.off('response', onResp); p.off('dialog', onDialog);
  results.pages.push({ role: fx, route, viewport: `${vp[0]}x${vp[1]}`, ms, err, ...info, consoleErrors: consoleErrors.slice(0, 5), apiFails: [...new Set(apiFails)].slice(0, 8), dialogs, axe: axeOut, shot });
}

for (const fx of ROLES) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await signIn(ctx, fx);
  for (const r of ROUTES) await visit(p, fx, r, [1440, 900], true);
  if (fx === 'claims_handler' || fx === 'read_only') {
    for (const vp of VIEWPORTS.slice(1)) { await p.setViewportSize({ width: vp[0], height: vp[1] }); for (const r of KEY) await visit(p, fx, r, vp, vp[0] === 390); }
  }
  // Expired / revoked session journey (read-only only): sign out server-side, then navigate.
  if (fx === 'read_only') {
    await p.setViewportSize({ width: 1440, height: 900 });
    const before = p.url();
    await ctx.clearCookies();
    await p.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* */ } });
    await p.goto(BASE + '/claims', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1500);
    results.journeys.push({ role: fx, step: 'session cleared, open /claims', ok: Boolean(await p.locator('input[type=password]').count()), detail: `from ${before} -> sign-in form shown=${Boolean(await p.locator('input[type=password]').count())}` });
  }
  await ctx.close();
  console.log(`${fx}: ${results.pages.filter((x) => x.role === fx).length} pages`);
}
await browser.close();
fs.mkdirSync(path.join(HERE, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(HERE, 'evidence', 'ui.json'), JSON.stringify(results, null, 1));
console.log('done', results.pages.length, 'pages');
