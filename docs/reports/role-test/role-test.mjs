// End-to-end role test: visitor, a brand-new insurer (sign-up + invited user), and the 14 sample roles.
// Usage: node roletest.tmp.mjs [personaFilter]
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const B = 'http://127.0.0.1:3795';
const OUT = '.cache/roletest';
fs.mkdirSync(OUT + '/shots', { recursive: true });
const FILTER = process.argv[2] || '';
const CONC = Number(process.env.CONC || 4);

const MENU = ['/', '/needs-ok', '/claims', '/finding-reviews', '/inquiries', '/intake', '/leakage', '/retro-audit', '/case-workspace', '/rooms', '/risk-radar', '/network', '/document-forensics', '/address-verification', '/sim-rica', '/checks', '/rule-checks', '/recovery', '/legal-escalation', '/case-desk', '/bank-reconciliation', '/dispatch', '/savings-ledger', '/executive', '/value-evidence', '/rand-found', '/verification-costs', '/value-board', '/finance', '/reports', '/document-studio', '/ai-agents', '/ai-agents/hub', '/ops', '/connected-agents', '/compliance', '/vault', '/consent', '/settings', '/tools', '/login', '/see-worked-case-example', '/acceptance', '/tenant'];
const EXTRA = ['/hub', '/agent-operations', '/rooms/ct-10482', '/ai-agents/orchestrator', '/ai-agents/agents', '/ai-agents/bots', '/ai-agents/approvals', '/ai-agents/execution', '/ai-agents/research', '/document-intelligence', '/annotate', '/map-preview', '/forensic-desk', '/claim-intelligence', '/external-research'];
const PAGES = [...MENU, ...EXTRA];

const RAW = /Request failed \(|\b(AUTH_REQUIRED|ADMIN_REQUIRED|FORBIDDEN|ROLE_FORBIDDEN|INTERNAL_ERROR|NOT_FOUND|TENANT_MISMATCH|INVALID_TOKEN|UNAUTHORI[SZ]ED)\b|\b(401|403|500|502|503)\b(?= ?(error|status|\)))|\[object Object\]|undefined undefined|NaN/;
const SIGNIN = /Sign-in is required|Sign in (first|to (see|use|open|continue|record|run|view))|needs? (a )?sign-in|Please sign in/i;
const DENIED = /not allowed|not permitted|RBAC Denied|your role (cannot|can't|does not|is not)|not authori[sz]ed|Only an? [A-Za-z ]{3,30} (can|may)|access denied|forbidden/i;

const list = await (await fetch(B + '/api/auth/sample-roles')).json();
const PERSONAS = [{ id: 'visitor', label: 'Visitor (signed out)', kind: 'visitor' }, { id: 'new_insurer', label: 'New insurer (sign-up admin + invited user)', kind: 'new' },
  ...list.roles.map((r) => ({ id: r.role, label: r.label, kind: 'sample', email: r.email, password: list.password }))].filter((p) => !FILTER || FILTER.split(',').includes(p.id));

const browser = await chromium.launch({ executablePath: '/tmp/chromium', args: ['--no-sandbox'] });

async function settle(p, ms = 1400) { await p.waitForLoadState('load').catch(() => {}); await p.waitForTimeout(ms); }

async function audit(p, ctx, route) {
  ctx.bad.length = 0; ctx.errs.length = 0;
  const t0 = Date.now();
  let gotoErr = '';
  await p.goto(B + route, { waitUntil: 'load', timeout: 30000 }).catch((e) => { gotoErr = String(e).slice(0, 120); });
  await settle(p);
  // wait for boot splash to go
  for (let i = 0; i < 10; i++) { const busy = await p.evaluate(() => /Loading your workspace/.test(document.body.innerText)).catch(() => false); if (!busy) break; await p.waitForTimeout(800); }
  const ms = Date.now() - t0;
  const info = await p.evaluate(({ RAWs, SIGNs, DENs }) => {
    const RAW = new RegExp(RAWs), SIGN = new RegExp(SIGNs, 'i'), DEN = new RegExp(DENs, 'i');
    const vis = (e) => e.checkVisibility && e.checkVisibility();
    const main = document.querySelector('main') || document.body;
    const text = main.innerText || '';
    const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
    const pick = (re) => [...new Set(lines.filter((l) => re.test(l)).map((l) => l.slice(0, 140)))].slice(0, 4);
    return {
      path: location.pathname,
      h1: [...document.querySelectorAll('h1')].filter(vis).map((h) => h.textContent.trim().slice(0, 80)).slice(0, 3),
      alerts: [...document.querySelectorAll('[role=alert]')].filter(vis).map((h) => h.textContent.trim().slice(0, 160)).filter(Boolean).slice(0, 4),
      raw: pick(RAW), signin: pick(SIGN), denied: pick(DEN),
      crashed: /Something went wrong|This page could not load|Try again/.test(text) && text.length < 1500,
      loading: /Loading your workspace|^Loading…?$/m.test(text),
      textLen: text.length,
      buttons: [...main.querySelectorAll('button')].filter(vis).length,
      disabled: [...main.querySelectorAll('button:disabled')].filter(vis).length,
      overflowX: document.scrollingElement.scrollWidth > window.innerWidth + 4,
      headerCtl: [...document.querySelectorAll('.ct-top button, .ct-top input, header button, header input')].filter(vis).length,
      account: (document.querySelector('[data-testid=account-role], .ct-account, [aria-label*=ccount]')?.textContent || '').trim().slice(0, 60),
    };
  }, { RAWs: RAW.source, SIGNs: SIGNIN.source, DENs: DENIED.source }).catch((e) => ({ error: String(e).slice(0, 120) }));
  return { route, ms, gotoErr, ...info, api: [...new Set(ctx.bad)].slice(0, 8), pageErrors: [...new Set(ctx.errs)].slice(0, 4) };
}

async function textOf(p) { return p.evaluate(() => (document.querySelector('main') || document.body).innerText).catch(() => ''); }
async function visAlerts(p) { return p.evaluate(() => [...document.querySelectorAll('[role=alert],[role=status]')].filter((e) => e.checkVisibility()).map((e) => e.textContent.trim().slice(0, 160)).filter(Boolean)).catch(() => []); }

async function act(name, p, ctx, fn) {
  ctx.bad.length = 0; ctx.errs.length = 0;
  const r = { name, ok: false, detail: '' };
  try { const d = await fn(); r.ok = d.ok; r.detail = d.detail; r.expectedBlock = !!d.expectedBlock; }
  catch (e) { r.detail = 'Step failed: ' + String(e.message || e).split('\n')[0].slice(0, 160); }
  r.alerts = (await visAlerts(p)).slice(0, 3);
  r.api = [...new Set(ctx.bad)].slice(0, 5); r.pageErrors = [...new Set(ctx.errs)].slice(0, 3);
  const t = await textOf(p); r.raw = RAW.test(t) ? (t.match(RAW) || [''])[0] : '';
  const failedWrite = r.api.filter((x) => /^(4|5)\d\d (POST|PUT|PATCH|DELETE)/.test(x));
  if (failedWrite.length) { r.ok = false; r.failedWrite = failedWrite; }
  return r;
}

const ACTIONS = [
  ['Home: key card and "Review what needs you"', async (p) => {
    await p.goto(B + '/', { waitUntil: 'load' }); await settle(p);
    const t = await textOf(p); const net = (t.match(/R\s?[\d\s]{5,}/) || [''])[0].trim();
    const btn = p.getByRole('button', { name: /Review what needs you/ }).or(p.getByRole('link', { name: /Review what needs you/ })).first();
    await btn.click({ timeout: 5000 }); await settle(p, 1200);
    return { ok: new URL(p.url()).pathname === '/needs-ok', detail: `Money figure on Home: ${net || 'none'}. After click: ${new URL(p.url()).pathname}` };
  }],
  ['Look-back: "Load synthetic six-month book"', async (p) => {
    await p.goto(B + '/leakage', { waitUntil: 'load' }); await settle(p);
    await p.locator('main button', { hasText: 'Load synthetic six-month book' }).first().click({ timeout: 6000 });
    let t = ''; for (let i = 0; i < 20; i++) { await p.waitForTimeout(1000); t = await textOf(p); if (/High|Medium|Six-month review|Money to recover/.test(t) && !/Analysing/.test(t)) break; }
    const hi = (t.match(/High[^\n]{0,30}/) || [''])[0];
    return { ok: /Six-month review|Money to recover|Findings/.test(t) && !/No findings in this file/.test(t), detail: `Result: ${/Six-month review/.test(t) ? 'six-month review shown' : 'no review panel'}; ${hi}`.slice(0, 160) };
  }],
  ['Needs your OK: open a claim, tick checks, record "keep investigating"', async (p) => {
    await p.goto(B + '/needs-ok', { waitUntil: 'load' }); await settle(p);
    let t = await textOf(p);
    if (/Nothing waiting|No sample claims are waiting/.test(t)) return { ok: false, detail: 'Queue is empty for this user.' };
    const row = p.locator('main button, main [role=button], main a').filter({ hasText: /POL-SYN|SYN-/ }).first();
    if (await row.count()) { await row.click({ timeout: 4000 }).catch(() => {}); await p.waitForTimeout(800); }
    const boxes = p.locator('main input[type=checkbox]:visible');
    const n = await boxes.count(); for (let i = 0; i < n; i++) await boxes.nth(i).check({ timeout: 2000 }).catch(() => {});
    const ta = p.locator('main textarea:visible').first(); if (await ta.count()) await ta.fill('Role test: open documents first, then decide.').catch(() => {});
    const vo = p.locator('[data-testid=needs-ok-view-only]:visible');
    if (await vo.count()) return { ok: true, expectedBlock: true, detail: `Up front: "${(await vo.innerText()).slice(0, 150)}" No decision buttons shown.` };
    const keep = p.getByRole('button', { name: /keep investigating/i }).first();
    if (!(await keep.count())) return { ok: false, detail: `No "keep investigating" button (${n} checkboxes).` };
    const dis = await keep.isDisabled();
    if (dis) return { ok: false, detail: `"Record: keep investigating" stays disabled after ${n} checks.` };
    await keep.click({ timeout: 4000 }); await p.waitForTimeout(1500);
    t = await textOf(p);
    const m = (t.match(/[^\n]*(recorded|saved|decision)[^\n]*/i) || [''])[0];
    return { ok: !RAW.test(t), detail: `Ticked ${n} checks, clicked. Screen says: ${m.slice(0, 120) || 'no confirmation text'}` };
  }],
  ['Claims queue: open a claim, "Run agent analysis"', async (p) => {
    await p.goto(B + '/claims', { waitUntil: 'load' }); await settle(p);
    const row = p.locator('main').getByText(/SYN-CLM-0\d\d/).first();
    if (!(await row.count())) return { ok: false, detail: 'No claims listed.' };
    await row.click({ timeout: 4000 }); await p.waitForTimeout(1000);
    const tab = p.locator('[role=tab]', { hasText: /^Agent$/ }).first(); if (await tab.count()) { await tab.click().catch(() => {}); await p.waitForTimeout(600); }
    await p.waitForTimeout(800); const run = p.locator('button', { hasText: /Run agent analysis/i }).first();
    if (!(await run.count())) return { ok: false, detail: 'Claim opened; no "Run agent analysis" button.' };
    if (await run.isDisabled()) return { ok: false, detail: '"Run agent analysis" disabled.', expectedBlock: true };
    await run.click(); await p.waitForTimeout(3000);
    const a = await visAlerts(p);
    return { ok: !a.some((x) => /fail|error|denied/i.test(x)), detail: `Clicked. ${a.join(' | ').slice(0, 150) || 'No alert.'}` };
  }],
  ['Case workspace: open all 10 tabs', async (p) => {
    await p.goto(B + '/case-workspace', { waitUntil: 'load' }); await settle(p);
    const tabs = p.locator('main [role=tab]:visible'); const n = await tabs.count(); const bad = [];
    for (let i = 0; i < n; i++) { const name = (await tabs.nth(i).innerText()).trim().split('\n')[0]; await tabs.nth(i).click().catch(() => {}); await p.waitForTimeout(450);
      const t = await textOf(p); const a = await visAlerts(p); if (RAW.test(t) || a.some((x) => /fail|error|sign/i.test(x))) bad.push(`${name}: ${(a[0] || t.match(RAW)?.[0] || '').slice(0, 80)}`); }
    return { ok: n >= 10 && !bad.length, detail: `${n} tabs opened.${bad.length ? ' Problems: ' + bad.join('; ') : ' All rendered.'}` };
  }],
  ['Investigation room CT-10482: send "@fraud ..." and get a reply', async (p) => {
    await p.goto(B + '/rooms/ct-10482', { waitUntil: 'load' }); await settle(p, 1800);
    const join = p.getByRole('button', { name: /Join the room/ });
    if (await join.count()) { const ins = p.locator('main .ct-field input'); if (await ins.count()) await ins.first().fill('Role Tester'); if ((await ins.count()) > 1) await ins.nth(1).fill('Tester'); await join.click(); await p.waitForTimeout(1200); }
    const box = p.locator('#room-input-ct-10482');
    if (!(await box.count())) return { ok: false, detail: 'No message box.' };
    const tag = 'role-test ' + Math.random().toString(36).slice(2, 7);
    await box.fill(`@fraud has this certifier signed other claims? ${tag}`); await p.getByTestId('room-send').click();
    let got = false, mine = false; for (let i = 0; i < 12; i++) { await p.waitForTimeout(700); const t = await textOf(p); mine = t.includes(tag); got = /same beneficiary, bank account or certifier/.test(t); if (got && mine) break; }
    return { ok: got && mine, detail: `Own message shown: ${mine ? 'yes' : 'no'}. Fraud Bot reply: ${got ? 'yes' : 'no'}.` };
  }],
  ['Room: "Approve recommendation" then "Yes, record it"', async (p) => {
    const b = p.getByRole('button', { name: /Approve recommendation/ });
    if (!(await b.count())) return { ok: false, detail: 'No approve button in the room.' };
    await b.click(); await p.getByRole('button', { name: /Yes, record it/ }).click({ timeout: 3000 }); await p.waitForTimeout(1500);
    const t = await textOf(p); return { ok: /I approve the recommendation/.test(t), detail: /I approve the recommendation/.test(t) ? 'Approval message posted with the user name.' : 'Approval message not shown.' };
  }],
  ['Agent operations hub: counters and approvals', async (p) => {
    await p.goto(B + '/ai-agents/hub', { waitUntil: 'load' }); await settle(p, 1800);
    const t = await textOf(p); const k = ['Agents ready', 'Running now', 'Needs your OK', 'Done'].filter((x) => t.includes(x));
    const appr = await p.getByRole('button', { name: /^Approve$/ }).count();
    return { ok: k.length === 4, detail: `${k.length}/4 counters. Approve buttons: ${appr}. ${/Nothing is waiting for you/.test(t) ? 'Says nothing is waiting.' : ''}` };
  }],
  ['Browser agent: "Run step" 1 then step 2', async (p) => {
    await p.goto(B + '/ai-agents/execution', { waitUntil: 'load' }); await settle(p, 1500);
    const s1 = p.getByRole('button', { name: 'Run step 1' });
    if (!(await s1.count())) return { ok: false, detail: 'No "Run step 1" button.' };
    await s1.click(); await p.waitForTimeout(900);
    const s2 = p.getByRole('button', { name: /^(Run|Approve) step 2$/ }).first(); let two = '';
    if (await s2.count()) { two = (await s2.getAttribute('aria-label')) || ''; await s2.click().catch(() => {}); await p.waitForTimeout(900); }
    const t = await textOf(p); const submitBlocked = /Blocked, agent never submits/.test(t);
    return { ok: /Page opened/.test(t), detail: `Step 1 -> ${/Page opened/.test(t) ? 'Page opened' : 'no change'}; ${two || 'no step 2'}; Submit step shows "never submits": ${submitBlocked ? 'yes' : 'no'}` };
  }],
  ['Address check: "Use a sample address" then "Verify address"', async (p) => {
    await p.goto(B + '/address-verification', { waitUntil: 'load' }); await settle(p);
    const note = p.locator('[data-testid=address-role-note]:visible');
    if (await note.count()) { const off = await p.getByRole('button', { name: /Verify address/ }).first().isDisabled(); return { ok: off, expectedBlock: true, detail: `Up front: "${(await note.innerText()).slice(0, 150)}" Verify button ${off ? 'disabled' : 'still enabled'}.` }; }
    await p.getByRole('button', { name: /Use a sample address/ }).first().click({ timeout: 5000 });
    await p.getByRole('button', { name: /Verify address/ }).first().click({ timeout: 5000 });
    let a = []; for (let i = 0; i < 16; i++) { await p.waitForTimeout(1000); a = await visAlerts(p); if (a.length) break; }
    const t = await textOf(p);
    return { ok: !RAW.test(t) && !a.some((x) => /sign in|401|Request failed/i.test(x)), detail: `Result: ${(a.join(' | ') || 'no message').slice(0, 170)} (map data service is offline in the test sandbox)` };
  }],
  ['Evidence vault: "Run Tamper Check"', async (p) => {
    await p.goto(B + '/vault', { waitUntil: 'load' }); await settle(p);
    const b = p.getByRole('button', { name: /Run Tamper Check/i }).first();
    if (!(await b.count())) return { ok: false, detail: 'No "Run Tamper Check" button.' };
    await b.click(); await p.waitForTimeout(1500);
    const t = await textOf(p); const m = (t.match(/[^\n]*(intact|valid|verified|tamper)[^\n]*/i) || [''])[0];
    const ve = p.locator('[data-testid=vault-action-error]:visible'); const veT = (await ve.count()) ? (await ve.innerText()) : '';
    return { ok: !RAW.test(t), expectedBlock: !!veT, detail: veT ? `Shown on screen: "${veT.slice(0, 120)}"` : `Screen says: ${m.slice(0, 140)}` };
  }],
  ['Finance sign-off page: sign-off controls', async (p) => {
    await p.goto(B + '/value-board#ledger', { waitUntil: 'load' }); await settle(p, 1500);
    const btns = await p.locator('main button:visible').evaluateAll((bs) => bs.map((b) => (b.disabled ? '[off] ' : '') + b.textContent.trim().slice(0, 40)).filter((x) => /sign|approve|confirm|PDF|Export/i.test(x)));
    let t = await textOf(p); const pend = (t.match(/Awaiting[^\n]{0,60}/) || [''])[0];
    const on = p.locator('main button:visible:not([disabled])', { hasText: /^Finance sign-off/ }).first(); let did = '';
    if (await on.count()) { const label = (await on.innerText()).trim(); await on.click(); await p.waitForTimeout(1500); const al = await visAlerts(p); did = ` Clicked "${label}": ${al.length ? 'refused: ' + al.join(' | ').slice(0, 100) : 'signed'}.`; }
    const note = p.locator('[data-testid=signin-needed]:visible'); const nt = (await note.count()) ? ` Note: "${(await note.innerText()).split('\n')[0].slice(0, 110)}"` : '';
    await p.locator('main [role=tab]', { hasText: 'Board pack' }).first().click().catch(() => {}); await p.waitForTimeout(500);
    let pdf = ''; const g = p.locator('[data-testid=board-pdf-btn]');
    if (await g.count()) { await g.first().click(); await p.waitForTimeout(2500); pdf = ` Board PDF: ${((await textOf(p)).match(/[^\n]*(Board PDF made by the server[^\n.]*|cannot make the board pack|Sign in first|did not download)[^\n]*/) || ['no message'])[0].slice(0, 110)}`; }
    t = await textOf(p);
    return { ok: !RAW.test(t), detail: `Ledger buttons: ${btns.slice(0, 4).join(', ') || 'none'}. ${pend}${did}${nt}${pdf}` };
  }],
  ['Scheduled checks (/ops): jobs list', async (p) => {
    await p.goto(B + '/ops', { waitUntil: 'load' }); await settle(p, 1500);
    const t = await textOf(p); const jobs = await p.getByRole('button', { name: /^Run .* now$/ }).count();
    const signed = await p.evaluate(() => !!localStorage.getItem('nahashield-auth-session'));
    if (/Sign in to see and run scheduled checks/.test(t)) return signed ? { ok: false, detail: 'Says "Sign in to see and run scheduled checks" although signed in.' } : { ok: true, expectedBlock: true, detail: 'Signed out: asks to sign in (correct).' };
    const denied = (t.match(/Your role cannot view the scheduler[^\n]*/) || [''])[0];
    if (denied) return { ok: true, expectedBlock: true, detail: `Refused with a plain message: "${denied}"` };
    return { ok: jobs > 0 && !RAW.test(t), detail: `${jobs} jobs listed with "Run now".` };
  }],
  ['Recovery desk: open SYN-RC-001', async (p) => {
    await p.goto(B + '/recovery', { waitUntil: 'load' }); await settle(p, 1500);
    const r = p.locator('main').getByText(/SYN-RC-001/).first();
    if (!(await r.count())) { const t = await textOf(p); return { ok: false, detail: `No recovery cases listed. ${(t.match(SIGNIN) || t.match(DENIED) || [''])[0]}`, expectedBlock: SIGNIN.test(t) || DENIED.test(t) }; }
    await r.click(); await p.waitForTimeout(900);
    const tabs = await p.locator('main [role=tab]:visible').count();
    return { ok: true, detail: `Case opened, ${tabs} tabs.` };
  }],
  ['Settings: account card and admin tools', async (p) => {
    await p.goto(B + '/settings', { waitUntil: 'load' }); await settle(p, 1500);
    const t = await textOf(p);
    const signed = /Signed in/.test(t); const addUser = await p.getByRole('button', { name: /Add user/ }).count();
    const role = (t.match(/Role[:\s]+[^\n]{2,40}/) || [''])[0];
    return { ok: !RAW.test(t), detail: `Signed in shown: ${signed ? 'yes' : 'no'}. ${role}. "Add user" visible: ${addUser ? 'yes' : 'no'}.` };
  }],
];

async function signInSample(p, persona) {
  await p.goto(B + '/login', { waitUntil: 'load' }); await settle(p, 1200);
  await p.getByText(/Sign in as a sample role/).first().click();
  await p.getByRole('button', { name: new RegExp('^' + persona.label.replace(/[()]/g, '.') + '\\b') }).first().click({ timeout: 4000 }).catch(async () => { await p.getByRole('button', { name: new RegExp(persona.label) }).first().click(); });
  await p.getByRole('button', { name: 'Sign in with email' }).click();
  await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 10000 }).catch(() => {});
  return !new URL(p.url()).pathname.startsWith('/login');
}

async function newInsurer(p, ctx, log) {
  const email = `admin.${Date.now()}@pilot-insurer.test`;
  await p.goto(B + '/login', { waitUntil: 'load' }); await settle(p, 1200);
  await p.getByRole('tab', { name: 'Sign up' }).click();
  const org = p.locator('form', { has: p.getByLabel('Work email') });
  await org.getByLabel('Organisation name').fill('Ubuntu Life (pilot)');
  await org.getByLabel('Work email').fill(email);
  await org.locator('input[type=password]').fill('PilotPass#2026');
  await p.getByRole('button', { name: 'Create organisation account' }).click();
  await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 10000 }).catch(() => {});
  const ok = !new URL(p.url()).pathname.startsWith('/login');
  const a = await visAlerts(p);
  log.push({ name: 'Sign up: create organisation "Ubuntu Life (pilot)"', ok, detail: ok ? `Account ${email} created, landed on ${new URL(p.url()).pathname}.` : `Still on sign-in. ${a.join(' | ')}`, alerts: a, api: [...ctx.bad] });
  await settle(p, 1200);
  const fr = await textOf(p); log.push({ name: 'Home after sign-up: first-run checklist', ok: /Invite|first|checklist|Get started|Set up/i.test(fr), detail: (fr.match(/[^\n]*(Get started|Set up|checklist|first steps)[^\n]*/i) || ['no first-run checklist text'])[0].slice(0, 140) });
  // Invite a claims manager
  await p.goto(B + '/settings', { waitUntil: 'load' }); await settle(p, 1500);
  const inv = `cm.${Date.now()}@pilot-insurer.test`; let invited = false, invDetail = '';
  try {
    await p.getByPlaceholder('email').fill(inv); await p.getByPlaceholder(/temporary password/).fill('TempPass#2026');
    await p.getByLabel('Role for new user').selectOption('claims_manager'); await p.getByRole('button', { name: /Add user/ }).click(); await p.waitForTimeout(1500);
    const t = await textOf(p); invited = t.includes(inv); invDetail = invited ? `${inv} added as Claims manager.` : `Not listed after Add user. ${(await visAlerts(p)).join(' | ')}`;
  } catch (e) { invDetail = 'Add user form not usable: ' + String(e.message).split('\n')[0].slice(0, 120); }
  log.push({ name: 'Settings: invite a Claims manager', ok: invited, detail: invDetail, api: [...ctx.bad] });
  return { email, inv, invited };
}

async function runPersona(persona) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const p = await context.newPage();
  const ctx = { bad: [], errs: [] };
  p.on('pageerror', (e) => ctx.errs.push(String(e).slice(0, 140)));
  p.on('response', (x) => { const u = x.url(); if (x.status() >= 400 && u.includes('/api/') && !/analytics|\/errors|bug-reports/.test(u)) ctx.bad.push(x.status() + ' ' + x.request().method() + ' ' + u.replace(B, '').split('?')[0]); });
  const res = { persona, signedIn: false, setup: [], pages: [], actions: [], started: new Date().toISOString() };
  const shots = `${OUT}/shots/${persona.id}`; fs.mkdirSync(shots, { recursive: true });
  try {
    if (persona.kind === 'sample') res.signedIn = await signInSample(p, persona);
    if (persona.kind === 'new') { const r = await newInsurer(p, ctx, res.setup); res.signedIn = res.setup[0].ok; res.invite = r; }
    for (const route of PAGES) {
      const a = await audit(p, ctx, route); res.pages.push(a);
      if (['/', '/needs-ok', '/rooms/ct-10482', '/ai-agents/hub', '/settings', '/claims', '/value-board'].includes(route)) await p.screenshot({ path: `${shots}/${route.replace(/\//g, '_') || '_'}.jpg`, type: 'jpeg', quality: 60 }).catch(() => {});
    }
    for (const [name, fn] of ACTIONS) res.actions.push(await act(name, p, ctx, () => fn(p)));
    if (persona.kind === 'new' && res.invite?.invited) {
      // log out, log in as the invited user, re-run the key pages
      const c2 = await browser.newContext({ viewport: { width: 1366, height: 900 } }); const p2 = await c2.newPage(); const k2 = { bad: [], errs: [] };
      p2.on('response', (x) => { const u = x.url(); if (x.status() >= 400 && u.includes('/api/') && !/analytics|\/errors|bug-reports/.test(u)) k2.bad.push(x.status() + ' ' + x.request().method() + ' ' + u.replace(B, '').split('?')[0]); });
      p2.on('pageerror', (e) => k2.errs.push(String(e).slice(0, 140)));
      await p2.goto(B + '/login', { waitUntil: 'load' }); await settle(p2, 1200);
      const org2 = p2.locator('form', { has: p2.getByLabel('Work email') }); await org2.getByLabel('Work email').fill(res.invite.inv); await org2.locator('input[type=password]').fill('TempPass#2026');
      await p2.getByRole('button', { name: 'Log in to organisation' }).click();
      await p2.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 10000 }).catch(() => {});
      const ok = !new URL(p2.url()).pathname.startsWith('/login');
      res.setup.push({ name: 'Invited Claims manager logs in to the organisation', ok, detail: ok ? `Landed on ${new URL(p2.url()).pathname}.` : `Still on sign-in. ${(await visAlerts(p2)).join(' | ')}` });
      res.invited = { pages: [], actions: [] };
      if (ok) {
        for (const route of ['/', '/needs-ok', '/claims', '/leakage', '/case-workspace', '/rooms/ct-10482', '/ai-agents/hub', '/recovery', '/value-board', '/settings']) res.invited.pages.push(await audit(p2, k2, route));
        for (const [name, fn] of ACTIONS.filter(([n]) => /Needs your OK|Look-back|room CT|Settings/.test(n))) res.invited.actions.push(await act(name, p2, k2, () => fn(p2)));
      }
      await c2.close();
    }
  } catch (e) { res.fatal = String(e).slice(0, 300); }
  await p.screenshot({ path: `${shots}/last.jpg`, type: 'jpeg', quality: 60 }).catch(() => {});
  res.finished = new Date().toISOString();
  fs.writeFileSync(`${OUT}/${persona.id}.json`, JSON.stringify(res, null, 1));
  console.log(`${persona.id}: signedIn=${res.signedIn} pages=${res.pages.length} actionsOk=${res.actions.filter((a) => a.ok).length}/${res.actions.length}${res.fatal ? ' FATAL ' + res.fatal : ''}`);
  await context.close();
}

const queue = [...PERSONAS];
await Promise.all(Array.from({ length: CONC }, async () => { while (queue.length) await runPersona(queue.shift()); }));
await browser.close();
console.log('ALL DONE');
