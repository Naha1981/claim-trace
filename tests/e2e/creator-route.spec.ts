import { test, expect } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// Stranger pass, 19 Dec 2026 (live build 1e8f824): sign up a brand-new organisation, land as insurer
// admin, open the Claims queue, and every row said "Not shown for your role" under Route. The creator now
// holds the view-only routing_viewer grant on top of insurer_admin (granted at sign-up only; viewing only,
// no decisions or payment records). Runs against the sign-in-on
// server (port 3101 locally, or CT_SIGNIN_URL / CT_URL). Fictional organisations and data only.
const BASE = process.env.CT_SIGNIN_URL || process.env.CT_URL || 'http://127.0.0.1:3101';
test.use({ baseURL: BASE });

const CSV = 'Claim No,Amount,Deceased Name,Funeral Parlour\nCR-CLM-001,45000,Fictional Person One,Fictional Parlour\nCR-CLM-002,12000,Fictional Person Two,Fictional Parlour\n';

test('a brand-new sign-up keeps admin controls, starts blank, and sees real route text on its own queue', async ({ page, request }) => {
  test.setTimeout(120_000);
  const email = `creator-${Date.now()}-${Math.floor(Math.random() * 1e6)}@qa.claimtrace.test`;

  // 1. Sign up through the real form.
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Create organisation' }).click();
  await page.getByLabel('Organisation name').fill('Creator QA Mutual (fictional)');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('CreatorQa#2026x');
  await page.getByLabel('Confirm password').fill('CreatorQa#2026x');
  await page.locator('.v2-check input[type="checkbox"]').check();
  await page.getByRole('button', { name: 'Create isolated workspace' }).click();
  await expect.poll(async () => page.evaluate(() => localStorage.getItem('nahashield-auth-session')), { timeout: 20_000 }).toContain('"extraRoles":["routing_viewer"]');
  const session = JSON.parse((await page.evaluate(() => localStorage.getItem('nahashield-auth-session')))!);
  expect(session.role).toBe('insurer_admin');

  // 2. A new organisation starts blank, with a clear next step, and no role note.
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('claims-empty')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('claims-empty').getByRole('button', { name: 'Import a claims file' })).toBeVisible();
  await expect(page.getByTestId('routing-not-for-role')).toHaveCount(0);

  // 3. Import fictional claims: they land in this organisation's own queue.
  await page.goto('/intake', { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="file"]').setInputFiles({ name: 'creator-claims.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await page.getByRole('button', { name: 'Confirm and run checks' }).click();
  await expect(page.getByTestId('v2-import-summary')).toContainText('2 claims added to your queue', { timeout: 20_000 });

  // 4. The Route column shows real route text on every row: never "Not shown for your role".
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  const rows = page.locator('[data-testid="claims-table-container"] tbody tr');
  await expect(rows).toHaveCount(2, { timeout: 20_000 });
  await expect(page.locator('tbody tr[data-route-row="pending"]')).toHaveCount(0, { timeout: 20_000 });
  for (const light of await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-route-row')))) expect(['red', 'amber', 'green', 'not_assessed']).toContain(light);
  await expect(page.getByTestId('risk-light-hidden')).toHaveCount(0);
  await expect(page.getByText('Not shown for your role')).toHaveCount(0);
  await expect(page.getByTestId('routing-not-for-role')).toHaveCount(0);

  // 5. Admin controls intact for the creator.
  const users = await request.get(`${BASE}/api/v1/auth/users`, { headers: { authorization: `Bearer ${session.token}` } });
  expect(users.status()).toBe(200);

  // 5b. Viewing only: no routing action is offered, and recording a payment is refused.
  const mine = await request.get(`${BASE}/api/v1/claim-routing/overview`, { headers: { authorization: `Bearer ${session.token}` } });
  expect(mine.status()).toBe(200);
  const view = await mine.json();
  expect(view.permissions).toEqual({ red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false });
  const ref = view.claims[0].claim_ref as string;
  const pay = await request.post(`${BASE}/api/v1/claim-routing/claims/${encodeURIComponent(ref)}/payment-recorded`, { headers: { origin: BASE, authorization: `Bearer ${session.token}`, 'idempotency-key': `creator-pay-${Date.now()}` }, data: { payment_ref: 'PAY-CR-1', amount_paid_cents: 100, paid_at: new Date().toISOString() } });
  expect(pay.status(), await pay.text()).toBe(403);

  // 6. Tenant isolation: another new organisation sees none of these claims.
  const other = await request.post(`${BASE}/api/v1/auth/signup`, { headers: { origin: BASE }, data: { email: `other-${email}`, password: 'CreatorQa#2026y', tenant_name: 'Other QA Mutual (fictional)' } });
  expect(other.status()).toBe(201);
  const otherToken = (await other.json()).access_token as string;
  const state = await request.get(`${BASE}/api/state`, { headers: { authorization: `Bearer ${otherToken}` } });
  expect(JSON.stringify(await state.json())).not.toContain('CR-CLM-00');
  const ov = await request.get(`${BASE}/api/v1/claim-routing/overview`, { headers: { authorization: `Bearer ${otherToken}` } });
  expect(ov.status()).toBe(200);
  expect(JSON.stringify(await ov.json())).not.toContain('CR-CLM-00');
});

test('an admin invited later stays admin-only: the Route column keeps the calm role note', async ({ page, request }) => {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const s = await request.post(`${BASE}/api/v1/auth/signup`, { headers: { origin: BASE }, data: { email: `owner-${stamp}@qa.claimtrace.test`, password: 'CreatorQa#2026z', tenant_name: 'Invite QA Mutual (fictional)' } });
  expect(s.status()).toBe(201);
  const owner = await s.json();
  const made = await request.post(`${BASE}/api/v1/auth/users`, { headers: { origin: BASE, authorization: `Bearer ${owner.access_token}` }, data: { email: `it-${stamp}@qa.claimtrace.test`, password: 'CreatorQa#2026w', role: 'insurer_admin' } });
  expect(made.status(), await made.text()).toBe(201);
  const login = await request.post(`${BASE}/api/v1/auth/login`, { headers: { origin: BASE }, data: { email: `it-${stamp}@qa.claimtrace.test`, password: 'CreatorQa#2026w' } });
  const it = await login.json();
  expect(it.user.extra_roles).toBeUndefined();
  expect((await request.get(`${BASE}/api/v1/claim-routing/overview`, { headers: { authorization: `Bearer ${it.access_token}` } })).status()).toBe(403);
});
