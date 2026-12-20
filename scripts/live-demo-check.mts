// Live demo check: the 13-step six-month check walkthrough, run in a real browser against a
// hosted copy of ClaimTrace, plus a visit to every menu page to confirm the SYNTHETIC DATA label.
// SYNTHETIC DATA only: it signs in with the public sample role and uploads a made-up file.
//
// Usage: npx tsx scripts/live-demo-check.mts https://claimtrace.nahalabs.co.za
// Env:   LIVE_OUT (folder for pictures and summary, default live-demo-check)
//        LIVE_CLAIMS (size of the uploaded synthetic file, default 20000)
//        CHROMIUM_PATH (optional browser path)
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { buildSizedBook } from '../src/lib/engine/patternLab';
import { BANNED_WORDS, PILOT_BANNER, SYNTHETIC_BANNER } from '../src/lib/lookbackReport';
import { MENU_PAGES, sectionFor } from '../src/navigation';

const BASE = (process.argv[2] || process.env.LIVE_URL || '').replace(/\/$/, '');
if (!/^https?:\/\//.test(BASE)) { console.error('Give the site address, for example https://claimtrace.nahalabs.co.za'); process.exit(2); }
const OUT = process.env.LIVE_OUT || 'live-demo-check';
const CLAIMS = Number(process.env.LIVE_CLAIMS || 20_000);
const LONG = 240_000; // a free hosting plan has a small share of one processor
fs.mkdirSync(OUT, { recursive: true });

// An insurer-style file: odd headings, and no bank account, phone or e-mail columns.
const RENAME: Record<string, string> = { claim_ref: 'Claim No', policy_ref: 'PolNum', insured_id: 'Deceased ID No', insured_name: 'Deceased Name', claimant_name: 'Claimant', claimant_id: 'Claimant ID', claimant_relationship: 'Relationship', policyholder_id: 'Policy Holder ID', address: 'Physical Address', funeral_parlour: 'Undertaker', doctor: 'Certifying Doctor', agent: 'Broker Code', province: 'Province', dha_office: 'DHA Office', claim_date: 'Date of Death', policy_inception_date: 'Inception Date', death_registered_date: 'Registration Date', amount_zar: 'Amount Paid', status: 'Status' };
const book = buildSizedBook({ claims: CLAIMS, seed: 77 });
const cols = book.columns.filter((c) => RENAME[c]);
const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csvPath = path.join(OUT, `synthetic-insurer-style-${CLAIMS}.csv`);
fs.writeFileSync(csvPath, [cols.map((c) => RENAME[c]).join(','), ...book.rows.map((r) => cols.map((c) => esc(String(r[c] ?? ''))).join(','))].join('\n'));

const steps: Array<[string, number, string]> = [];
const errs: string[] = [];
const notes: string[] = [];

// Wake the site (a free plan sleeps after about 15 minutes) and record which build it serves.
const wake0 = Date.now();
let health: Record<string, unknown> = {};
for (;;) {
  try { const r = await fetch(`${BASE}/api/health`); if (r.ok) { health = await r.json() as Record<string, unknown>; break; } } catch { /* asleep */ }
  if (Date.now() - wake0 > 300_000) { console.error('The site did not answer within 5 minutes.'); process.exit(1); }
  await new Promise((r) => setTimeout(r, 5000));
}
let agentsMenu = 'unknown';
try { agentsMenu = ((await (await fetch(`${BASE}/api/ui-settings`)).json()) as { ai_agents_menu?: string }).ai_agents_menu ?? 'unknown'; } catch { /* older build */ }
notes.push(`AI agents menu switch: ${agentsMenu}.`);
notes.push(`Site answered after ${((Date.now() - wake0) / 1000).toFixed(0)} s; build ${health.build_id}; data region ${health.residency_region}; sign-in ${health.login_on ? 'on' : 'off'}.`);

const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
ctx.setDefaultTimeout(60_000); // no step may hang the run
const p = await ctx.newPage();
p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
p.on('response', (r) => { if (r.status() >= 400 && !/analytics\/events/.test(r.url())) errs.push(`HTTP ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
const T0 = Date.now();
let missingPage = false;
async function step(name: string, fn: () => Promise<string | void>) {
  const t = Date.now();
  if (missingPage && name !== 'sign in (sample claims manager)') { steps.push([name, 0, 'FAILED skipped: the six-month check page is not on this site']); return; }
  try { const note = (await fn()) ?? ''; steps.push([name, Date.now() - t, `ok ${note}`]); }
  catch (e) { steps.push([name, Date.now() - t, `FAILED ${String(e).split('\n')[0].slice(0, 240)}`]); await shot(`failed-${steps.length}`, 'body').catch(() => {}); }
  // Progress so far, in case the run is stopped part-way.
  fs.writeFileSync(path.join(OUT, 'summary.md'), [`# Live demo check (in progress): ${BASE}`, '', ...notes, '', ...steps.map(([n, ms, r]) => `- ${n} (${(ms / 1000).toFixed(1)} s): ${r}`)].join('\n') + '\n');
}
async function shot(name: string, sel = '[data-testid="six-month-check"]') {
  await p.addStyleTag({ content: 'header.ct-top{position:static !important}' });
  const el = p.locator(sel).first();
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  const sy = await p.evaluate(() => window.scrollY);
  await p.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true, clip: box ? { x: box.x, y: box.y + sy, width: box.width, height: Math.min(box.height, 1150) } : undefined });
}
const tab = (label: RegExp) => p.getByRole('navigation', { name: 'Six-month check sections' }).getByRole('button', { name: label }).click();
async function labels(where: string) {
  const text = await p.locator('[data-testid="six-month-check"]').innerText();
  const m = text.match(BANNED_WORDS);
  if (m) throw new Error(`banned word "${m[0]}" on ${where}`);
  if (!text.includes(SYNTHETIC_BANNER)) throw new Error(`no synthetic label on ${where}`);
  if (!text.includes(PILOT_BANNER)) throw new Error(`no pilot banner on ${where}`);
}

await step('sign in (sample claims manager)', async () => {
  const roles = (await (await fetch(`${BASE}/api/auth/sample-roles`)).json()).roles as Array<{ role: string; label: string }>;
  await p.goto(`${BASE}/login`, { waitUntil: 'load' }); await p.waitForTimeout(1500);
  await p.getByText(/Sign in as a sample role/).click();
  await p.getByRole('button', { name: new RegExp(roles.find((r) => r.role === 'claims_manager')!.label) }).first().click();
  await p.getByRole('button', { name: 'Sign in with email' }).click();
  await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
});
await step('open Six-month check', async () => {
  await p.goto(`${BASE}/six-month-check`, { waitUntil: 'load' });
  try { await p.locator('[data-testid="lab-upload"]').waitFor({ timeout: 60000 }); }
  catch (e) { missingPage = true; await shot('00-what-the-site-shows', 'body').catch(() => {}); throw e; }
  await labels('upload tab');
  await shot('01-upload');
});
await step(`upload ${CLAIMS.toLocaleString('en-ZA')}-claim insurer-style CSV and see the mapping`, async () => {
  await p.locator('[data-testid="lab-file"]').setInputFiles(csvPath);
  await p.locator('[data-testid="lab-mapping"]').waitFor({ timeout: LONG });
  const plan = await p.locator('[data-testid="lab-plan"]').innerText();
  if (!/Rule d \(shared bank account, phone or e-mail\) skipped: no bank account, phone or e-mail column found\./.test(plan)) throw new Error('rule d skip message missing');
  await shot('02-mapping');
  return `policy column -> ${await p.locator('tr[data-field="policy_ref"] select').inputValue()}`;
});
await step('fix one column with the dropdown', async () => {
  const sel = p.locator('tr[data-field="status"] select');
  await sel.selectOption(''); await sel.selectOption('Status');
  return `status -> ${await sel.inputValue()}`;
});
await step('run the check and see board results', async () => {
  await p.locator('[data-testid="lab-run"]').click();
  await p.locator('[data-testid="lab-summary"]').waitFor({ timeout: LONG });
  if (!/Rule d/.test(await p.locator('[data-testid="lab-not-checked"]').innerText())) throw new Error('not-checked list lacks rule d');
  await labels('results');
  await shot('03-results');
  return (await p.locator('[data-testid="lab-summary"]').innerText()).replace(/\s+/g, ' ').slice(0, 160);
});
await step('export CSV and PDF', async () => {
  const [csv] = await Promise.all([p.waitForEvent('download'), p.locator('[data-testid="lab-export-csv"]').click()]);
  const [pdf] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.locator('[data-testid="lab-export-pdf"]').click()]);
  const csvText = fs.readFileSync((await csv.path())!, 'utf8');
  if (BANNED_WORDS.test(csvText)) throw new Error('banned word in CSV');
  const pp = (await pdf.path())!;
  if (fs.readFileSync(pp).subarray(0, 5).toString() !== '%PDF-') throw new Error('PDF did not start with %PDF-');
  return `${csvText.split('\n').length - 1} CSV rows, PDF ${fs.statSync(pp).size} bytes`;
});
await step('blind test (20,000 claims, random seed)', async () => {
  await tab(/Blind test/);
  await p.locator('[data-testid="run-blind"]').click();
  await p.locator('[data-testid="blind-scorecard"]').waitFor({ timeout: LONG });
  if (await p.locator('[data-testid="planted-list"]').count()) throw new Error('planted list visible before reveal');
  const sc = (await p.locator('[data-testid="blind-scorecard"]').innerText()).replace(/\s+/g, ' ');
  await p.locator('[data-testid="reveal-planted"]').click();
  await p.locator('[data-testid="planted-list"]').waitFor();
  await labels('blind test');
  await shot('04-blind');
  return sc.slice(0, 200);
});
await step('plant your own pattern (shared bank account)', async () => {
  await tab(/Plant a pattern/);
  const sel = p.locator('[data-testid="plant-kind"]');
  const pick = (await sel.locator('option').allInnerTexts()).find((o) => /bank/i.test(o))!;
  await sel.selectOption({ label: pick });
  await p.locator('[data-testid="plant-go"]').click();
  await p.locator('[data-testid="plant-result"]').waitFor({ timeout: LONG });
  const r = (await p.locator('[data-testid="plant-result"]').innerText()).replace(/\s+/g, ' ');
  if (!/found/i.test(r)) throw new Error('plant result: ' + r.slice(0, 200));
  await labels('plant');
  await shot('05-plant');
  return r.slice(0, 140);
});
await step('story case before / after', async () => {
  await tab(/Story case/);
  await p.locator('[data-testid="story-before"]').waitFor({ timeout: LONG });
  await p.locator('[data-testid="story-before"]').click();
  await p.locator('[data-testid="story-before-view"]').waitFor();
  await shot('06-story-before');
  await p.locator('[data-testid="story-after"]').click();
  await p.locator('[data-testid="story-graph"]').waitFor();
  await labels('story');
  await shot('07-story-after');
});
await step('fairness: look-alikes left alone, explain and release a hold', async () => {
  await tab(/Fairness/);
  const build = p.getByRole('button', { name: 'Build a test book' });
  if (await build.count()) await build.click();
  await p.locator('[data-testid="fair-mark-explained"], [data-testid="fair-build-hold"]').first().waitFor({ timeout: LONG });
  if (await p.locator('[data-testid="fair-build-hold"]').count()) await p.locator('[data-testid="fair-build-hold"]').click();
  await p.locator('[data-testid="fair-mark-explained"]').waitFor({ timeout: LONG });
  await p.locator('[data-testid="lab-fairness"]').getByLabel('Reason the lead is explained').fill('Family confirmed shared account; documents seen');
  await p.locator('[data-testid="fair-mark-explained"]').click();
  await p.locator('[data-testid="fair-release"]').waitFor();
  await labels('fairness');
  await shot('08-fairness');
});
await step('4-hour lane', async () => {
  await tab(/4-hour lane/);
  await p.locator('[data-testid="lab-lane"]').waitFor();
  await labels('lane');
  await shot('09-lane');
  return (await p.locator('[data-testid="lab-lane"]').innerText()).replace(/\s+/g, ' ').slice(0, 140);
});
await step('savings calculator: empty until filled', async () => {
  await tab(/Savings calculator/);
  await p.locator('[data-testid="sav-empty"]').waitFor();
  for (const id of ['sav-claims', 'sav-cost', 'sav-share']) if (await p.locator(`[data-testid="${id}"]`).inputValue() !== '') throw new Error(`${id} pre-filled`);
  await shot('10-savings');
  await p.locator('[data-testid="sav-claims"]').fill('1000');
  await p.locator('[data-testid="sav-cost"]').fill('50');
  await p.locator('[data-testid="sav-share"]').fill('10');
  await p.locator('[data-testid="sav-result"]').waitFor();
  await labels('savings');
});
await step('what this shows', async () => {
  await tab(/What this proves/);
  await p.locator('[data-testid="lab-proves"]').waitFor();
  await labels('what this shows');
  await shot('11-proves');
});
const walkErrors = errs.splice(0);

// Every menu page: the SYNTHETIC DATA label must be on screen.
const missing: string[] = [];
const hidden: string[] = [];
if (agentsMenu === 'off') {
  await p.goto(`${BASE}/`, { waitUntil: 'load', timeout: 60000 });
  await p.locator('[data-testid="synthetic-pill"]').waitFor({ timeout: 20000 }).catch(() => {});
  const adminArea = p.locator('nav[aria-label="Primary modules"] [data-section="admin"]');
  if (!(await adminArea.count())) missing.push('Admin & Connections disappeared although only the AI tools switch is off');
  const adminLinks = (await adminArea.locator('.ct-nav-item').allTextContents()).join(' ');
  if (/AI agents|Agent operations hub|Scheduled checks|Agent connections/.test(adminLinks)) missing.push('AI agent pages remain in the menu although the switch is off');
}
for (const page of MENU_PAGES) {
  try {
    if (agentsMenu === 'off' && sectionFor(page.route).id === 'agents') {
      await p.goto(`${BASE}${page.route}`, { waitUntil: 'load', timeout: 60000 });
      await p.locator('[data-testid="agents-switched-off"]').waitFor({ timeout: 20000 });
      if (!/SYNTHETIC DATA/.test(await p.locator('body').innerText())) missing.push(page.route);
      hidden.push(page.route);
      continue;
    }
    await p.goto(`${BASE}${page.route}`, { waitUntil: 'load', timeout: 60000 });
    await p.locator('[data-testid="synthetic-pill"]').waitFor({ timeout: missingPage ? 3000 : 20000 });
    const text = await p.locator('body').innerText();
    if (!/SYNTHETIC DATA/.test(text)) missing.push(page.route);
  } catch (e) { missing.push(`${page.route} (${String(e).split('\n')[0].slice(0, 80)})`); }
}
await b.close();

const failed = steps.filter((s) => s[2].startsWith('FAILED')).length;
const lines = [
  `# Live demo check: ${BASE}`,
  '',
  ...notes,
  '',
  `**Walkthrough: ${steps.length - failed} of ${steps.length} steps working, ${((Date.now() - T0) / 1000).toFixed(0)} s, ${walkErrors.length} page errors.**`,
  '',
  '| Step | Time | Result |', '|---|---|---|',
  ...steps.map(([n, ms, r]) => `| ${n} | ${(ms / 1000).toFixed(1)} s | ${r.replace(/\|/g, '/')} |`),
  '',
  ...walkErrors.map((e) => `- page error: ${e}`),
  `**SYNTHETIC DATA label: on ${MENU_PAGES.length - missing.length} of ${MENU_PAGES.length} menu pages.**`,
  ...(hidden.length ? [`Hidden by the AI agents switch (show a short "switched off" notice): ${hidden.join(', ')}.`] : []),
  ...missing.map((m) => `- missing: ${m}`),
  ...errs.map((e) => `- page error while visiting menu pages: ${e}`),
];
fs.writeFileSync(path.join(OUT, 'summary.md'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
fs.rmSync(csvPath, { force: true });
process.exit(failed || walkErrors.length || missing.length ? 1 : 0);
