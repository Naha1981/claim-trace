import { test, expect, type APIRequestContext } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// Blocker A1 (13 Dec): a signed-in insurer admin uploads a claims file and the claims land in its own queue.
// Runs against the sign-in-on server (port 3101 locally, or CT_SIGNIN_URL / CT_URL when set), because adding
// claims needs a real sign-in. Fictional organisation and data only; nothing leaves the machine.
const BASE = process.env.CT_SIGNIN_URL || process.env.CT_URL || 'http://127.0.0.1:3101';
test.use({ baseURL: BASE });

const CSV = 'Claim No,Amount,Deceased Name,Funeral Parlour\nQA-CLM-001,45000,Sample Person One,Sample Parlour\n,1200,Sample Person Two,Sample Parlour\n';

async function signUp(request: APIRequestContext) {
  const email = `qa-${Date.now()}-${Math.floor(Math.random() * 1e6)}@qa.claimtrace.test`;
  const r = await request.post(`${BASE}/api/v1/auth/signup`, { headers: { origin: BASE }, data: { email, password: 'SampleQa#2026x', tenant_name: 'QA Insurer (synthetic)', display_name: 'QA admin' } });
  expect(r.status(), await r.text()).toBe(201);
  const b = await r.json();
  return { token: b.access_token as string, session: { token: b.access_token, userId: b.user.user_id, email, name: 'QA admin', role: b.user.role, expiresAt: Date.now() + b.expires_in * 1000 } };
}
async function queueCount(request: APIRequestContext, token: string) {
  const r = await request.get(`${BASE}/api/state`, { headers: { authorization: `Bearer ${token}` } });
  expect(r.ok()).toBeTruthy();
  return ((await r.json()).claims_preview as Array<{ claim_id: string }>);
}

test('insurer admin uploads a CSV: the queue count goes up and the bad row shows its reason', async ({ page, request }) => {
  const { token, session } = await signUp(request);
  expect(session.role).toBe('insurer_admin');
  const before = await queueCount(request, token);
  await page.addInitScript((s) => { localStorage.setItem('nahashield-auth-session', JSON.stringify(s)); }, session);
  await page.goto('/intake?view=connectors', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Upload claims file, PDF or scan').setInputFiles({ name: 'qa-claims.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  const add = page.getByTestId('add-to-queue-btn');
  await expect(add).toBeVisible({ timeout: 20_000 });
  await add.click();
  await expect(page.getByTestId('queue-summary')).toContainText('1 claim added to your queue');
  await expect(page.getByTestId('queue-row-saved')).toContainText('QA-CLM-001');
  await expect(page.getByTestId('queue-row-skipped')).toContainText(/No claim reference/);
  await expect(page.getByTestId('queue-mapping')).toBeVisible();
  const after = await queueCount(request, token);
  expect(after.length).toBe(before.length + 1);
  expect(after.some((c) => c.claim_id === 'QA-CLM-001')).toBeTruthy();
  if (process.env.CT_SHOT_DIR) await page.screenshot({ path: `${process.env.CT_SHOT_DIR}/a1-queue-result.png`, fullPage: true });
  // The claims queue says where the claim came from.
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('claim-stages')).toContainText('1 Added from your file', { timeout: 20_000 });
  await expect(page.getByTestId('claim-stages')).not.toContainText('Added from connector');
});

test('a file with no claim reference column is a visible error, and nothing is added', async ({ page, request }) => {
  const { token, session } = await signUp(request);
  const before = await queueCount(request, token);
  await page.addInitScript((s) => { localStorage.setItem('nahashield-auth-session', JSON.stringify(s)); }, session);
  await page.goto('/intake?view=connectors', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Upload claims file, PDF or scan').setInputFiles({ name: 'odd-headers.csv', mimeType: 'text/csv', buffer: Buffer.from('Colour,Shape\nred,round\n') });
  const add = page.getByTestId('add-to-queue-btn');
  const error = page.getByRole('alert').first();
  await expect(add.or(error)).toBeVisible({ timeout: 20_000 });
  if (await add.isVisible()) await add.click();
  await expect(page.getByRole('alert').filter({ hasText: /claim reference|claim number/i }).first()).toBeVisible();
  expect((await queueCount(request, token)).length).toBe(before.length);
});

// 15 Dec: "Pull claims" only showed an analysis, so pulled claims were never saved. The same
// "Add these claims to my queue" button now follows a pull; the server reads the connector again.
test('insurer admin pulls a connector and adds its claims to the queue: the queue count goes up', async ({ page, request }) => {
  const { token, session } = await signUp(request);
  const before = await queueCount(request, token);
  await page.addInitScript((s) => { localStorage.setItem('nahashield-auth-session', JSON.stringify(s)); }, session);
  await page.goto('/intake?view=connectors', { waitUntil: 'domcontentloaded' });
  const harbour = page.locator('article').filter({ hasText: 'Harbour Mutual' }).first();
  await harbour.getByRole('button', { name: 'Pull claims' }).click();
  const section = page.getByTestId('add-pull-to-queue');
  await expect(section).toBeVisible({ timeout: 20_000 });
  const add = section.getByTestId('add-to-queue-btn');
  await expect(add).toHaveText(/Add these 16 claims to my queue/);
  await add.click();
  // The feed holds LIB-SYN-013 twice (a planted duplicate payment): 15 are added, the repeat is listed.
  await expect(section.getByTestId('queue-summary')).toContainText('15 claims added to your queue');
  await expect(section.getByTestId('queue-row-skipped')).toContainText(/LIB-SYN-013.*Already in your queue/);
  const after = await queueCount(request, token);
  expect(after.length).toBe(before.length + 15);
  expect(after.some((c) => c.claim_id === 'LIB-SYN-001')).toBeTruthy();
  if (process.env.CT_SHOT_DIR) await page.screenshot({ path: `${process.env.CT_SHOT_DIR}/pull-queue-result.png`, fullPage: true });
  // 15 Dec: the claims queue labels them as coming from a connector, not from a file.
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  const stages = page.getByTestId('claim-stages');
  await expect(stages).toContainText('15 Added from connector', { timeout: 20_000 });
  await expect(stages).not.toContainText('Added from your file');
  if (process.env.CT_SHOT_DIR) await page.screenshot({ path: `${process.env.CT_SHOT_DIR}/pull-queue-label.png`, fullPage: true });
});
