import { test, expect } from '@playwright/test';
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// Requires the isolated production field-shell fixture described in the desk
// deployment guide; never login to an arbitrary configured real deployment.
test.skip(process.env.CT_FIELD_SHELL !== 'synthetic-local-production-fixture', 'Needs explicitly prepared local synthetic production-shell server.');
test('actual desk + IndexedDB encryption + offline cold tab + lost-response receipt reconciliation', async ({ page, context, request }) => {
  const base = process.env.CT_URL!;
  expect(new URL(base).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  const login = await request.post(base + '/api/auth/login', { data: { email: 'maker@synthetic.invalid', password: 'local-fixture-password-only' } }); expect(login.ok()).toBeTruthy(); const signed = await login.json();
  await page.addInitScript(session => localStorage.setItem('nahashield-auth-session', JSON.stringify(session)), { token: signed.access_token, userId: signed.user.user_id, email: signed.user.email, role: signed.user.role, name: 'Synthetic investigator', expiresAt: Date.now() + 3600000 });
  await page.goto(base + '/forensic-desk'); await expect(page.locator('.forensic-desk').getByRole('heading', { name: 'Forensic Intelligence Desk', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open signed workspace', exact: true }).click(); await expect(page.getByRole('combobox', { name: 'Claim', exact: true })).toBeVisible();
  await page.getByLabel('Lawful investigation purpose').fill('Synthetic end-to-end evidence preservation and offline note test.'); await page.getByRole('button', { name: 'Start linked investigation' }).click();
  await expect(page.getByRole('button', { name: 'Export evidence report' })).toBeVisible();
  const info = await page.evaluate(async () => { const a = JSON.parse(localStorage.getItem('nahashield-auth-session')!); return (await fetch('/api/forensic-desk/context', { headers: { authorization: 'Bearer ' + a.token } })).json(); });
  const investigation = info.investigations.at(-1).id;
  await page.getByRole('button', { name: 'Documents', exact: true }).click(); await page.getByLabel('Preserve and extract original').setInputFiles({ name: 'synthetic-evidence.txt', mimeType: 'text/plain', buffer: Buffer.from('Synthetic document content; no real personal information.') }); await expect(page.getByRole('heading', { name: 'synthetic-evidence.txt' })).toBeVisible();
  for (const width of [390, 1440]) { await page.setViewportSize({ width, height: 950 }); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1); }
  await page.getByRole('button', { name: 'Field capture', exact: true }).click(); await page.getByLabel('Offline passphrase').fill('synthetic offline capture phrase'); await page.getByRole('button', { name: 'Unlock / prepare vault' }).click(); await expect(page.getByRole('status').filter({ hasText: 'Vault unlocked' })).toBeVisible();
  await page.getByRole('button', { name: 'Prepare offline app shell' }).click(); await expect(page.getByRole('status').filter({ hasText: 'Static field shell installed' })).toBeVisible();
  await context.setOffline(true); await page.goto(base + '/forensic-desk'); await expect(page.locator('.forensic-desk').getByRole('heading', { name: 'Forensic Intelligence Desk', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Field capture', exact: true }).click(); await page.getByLabel('Prepared vault').selectOption(info.binding); await page.getByLabel('Offline passphrase').fill('synthetic offline capture phrase'); await page.getByRole('button', { name: 'Unlock / prepare vault' }).click();
  await page.getByLabel('Existing investigation reference').fill(investigation); await page.getByLabel('Field note', { exact: true }).fill('SYNTHETIC_OFFLINE_PRIVATE_NOTE_4d8a'); await page.getByRole('button', { name: 'Save encrypted capture' }).click(); await expect(page.getByRole('status').filter({ hasText: 'Encrypted capture stored' })).toBeVisible();
  const disk = await page.evaluate(() => new Promise<string>((resolve, reject) => { const r = indexedDB.open('claimtrace-field-capture-v1'); r.onsuccess = () => { const db = r.result; const q = db.transaction('encrypted').objectStore('encrypted').getAll(); q.onsuccess = () => { resolve(JSON.stringify(q.result)); db.close(); }; q.onerror = reject; }; r.onerror = reject; })); expect(disk).not.toContain('SYNTHETIC_OFFLINE_PRIVATE_NOTE_4d8a'); expect(disk).not.toContain('synthetic offline capture phrase');
  // New tab has no in-memory key; the stored shell and encrypted queue survive.
  const next = await context.newPage(); await page.close(); await next.goto(base + '/forensic-desk'); await next.getByRole('button', { name: 'Field capture', exact: true }).click(); await expect(next.getByText('SYNTHETIC_OFFLINE_PRIVATE_NOTE_4d8a', { exact: false })).toHaveCount(0);
  await next.getByLabel('Prepared vault').selectOption(info.binding); await next.getByLabel('Offline passphrase').fill('synthetic offline capture phrase'); await next.getByRole('button', { name: 'Unlock / prepare vault' }).click(); await expect(next.locator('.fd-main li').filter({ hasText: 'SYNTHETIC_OFFLINE_PRIVATE_NOTE_4d8a' })).toBeVisible();
  await context.setOffline(false);
  let posted = 0;
  await next.route('**/api/forensic-desk/captures', async route => { posted++; const committed = await route.fetch(); expect(committed.ok()).toBeTruthy(); await route.abort('connectionreset'); });
  await next.getByRole('button', { name: 'Reconcile & upload notes' }).click(); await expect(next.locator('.fd-main li').filter({ hasText: 'uncertain' })).toBeVisible(); expect(posted).toBe(1);
  await next.unroute('**/api/forensic-desk/captures'); await next.getByRole('button', { name: 'Reconcile & upload notes' }).click(); await expect(next.locator('.fd-main li').filter({ hasText: 'acknowledged' })).toBeVisible(); expect(posted).toBe(1);
  const report = await next.evaluate(async id => { const a = JSON.parse(localStorage.getItem('nahashield-auth-session')!); return (await fetch('/api/forensic-desk/investigations/' + id + '/report', { headers: { authorization: 'Bearer ' + a.token } })).json(); }, investigation);
  expect(report.notes.filter((n: any) => n.note === 'SYNTHETIC_OFFLINE_PRIVATE_NOTE_4d8a')).toHaveLength(1); expect(report.analysis.financial.verified_saved_zar).toBeNull();
});
test('two named users review the exact displayed finding through the real SDK without changing claim money', async ({ page, request, browser }) => {
  const base = process.env.CT_URL!; expect(new URL(base).hostname).toMatch(/^(127\.0\.0\.1|localhost)$/);
  const signed = await (await request.post(base + '/api/auth/login', { data: { email: 'maker@synthetic.invalid', password: 'local-fixture-password-only' } })).json();
  const session = (s: any) => ({ token: s.access_token, userId: s.user.user_id, email: s.user.email, role: s.user.role, name: 'Synthetic named user', expiresAt: Date.now() + 3600000 });
  await page.addInitScript(s => localStorage.setItem('nahashield-auth-session', JSON.stringify(s)), session(signed));
  await page.goto(base + '/forensic-desk'); await page.getByRole('button', { name: 'Open signed workspace', exact: true }).click();
  await page.getByLabel('Lawful investigation purpose').fill('Synthetic independent exact-finding review exercise.'); await page.getByRole('button', { name: 'Start linked investigation' }).click(); await expect(page.getByRole('button', { name: 'Export evidence report' })).toBeVisible();
  await page.getByRole('button', { name: 'Findings & review', exact: true }).click(); await page.getByLabel('Proposed finding / local-draft question').fill('Synthetic finding: original records still require issuer corroboration.'); await page.getByRole('button', { name: 'Propose unverified finding' }).click();
  await expect(page.getByRole('button', { name: 'Review this exact result with SDK approval' })).toBeDisabled();
  const records = await (await request.get(base + '/api/forensic-desk/context', { headers: { authorization: 'Bearer ' + signed.access_token } })).json(); const id = records.investigations.at(-1).id;
  const reviewer = await (await request.post(base + '/api/auth/login', { data: { email: 'checker@synthetic.invalid', password: 'local-fixture-password-only' } })).json();
  const other = await browser.newContext();
  try {
    await other.addInitScript(s => localStorage.setItem('nahashield-auth-session', JSON.stringify(s)), session(reviewer)); const check = await other.newPage();
    await check.goto(base + '/forensic-desk'); await check.getByRole('button', { name: 'Open signed workspace', exact: true }).click(); await check.locator('.fd-case-list button').filter({ hasText: id.slice(0, 8) }).click();
    await check.getByRole('button', { name: 'Findings & review', exact: true }).click(); await check.getByLabel('Independent review status').selectOption('INCONCLUSIVE'); await check.getByLabel('Review reason', { exact: true }).fill('Independent reviewer verified the exact displayed text and source limitations.');
    await check.getByRole('button', { name: 'Review this exact result with SDK approval' }).click(); await expect(check.locator('.fd-record .fd-badge').filter({ hasText: 'INCONCLUSIVE' })).toBeVisible(); await expect(check.getByText(/SDK outcome audit acknowledged/)).toBeVisible();
    const report = await (await request.get(base + '/api/forensic-desk/investigations/' + id + '/report', { headers: { authorization: 'Bearer ' + reviewer.access_token } })).json(); expect(report.findings[0].review.audit_complete).toBe(true); expect(report.findings[0].review.reviewer).toBe('SYN-DESK-CHECKER'); expect(report.analysis.financial.verified_saved_zar).toBeNull();
  } finally { await other.close(); }
});
