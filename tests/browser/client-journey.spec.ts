import { test, expect } from '@playwright/test';

const routes = ['/risk-radar', '/inquiries', '/bank-reconciliation', '/legal-escalation', '/dispatch', '/finance', '/document-studio', '/', '/needs-ok', '/case-workspace', '/savings-ledger', '/rand-found', '/recovery', '/vault', '/consent', '/claims', '/compliance', '/ai-ops', '/reports', '/intake', '/investigator', '/network', '/leakage', '/workforce', '/tools', '/login', '/see-worked-case-example'];

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width}px new visitor`, () => {
    test.use({ viewport });
    for (const route of routes) {
      test(`${route} renders and survives refresh without a runtime error`, async ({ page }) => {
        const errors: string[] = [];
        const serverErrors: string[] = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('response', r => { if (r.url().includes('/api/') && !r.url().includes('/api/ai/regulatory-feed') && r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`); });
        // External providers are not part of a synthetic acceptance run.
        await page.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort());
        await page.goto(route);
        await expect(page.locator('h1,h2').first()).toBeVisible();
        await expect(page.getByRole('button', { name: 'Retry Connection' })).toHaveCount(0);
        await page.reload();
        await expect(page.locator('h1,h2').first()).toBeVisible();
        await expect(page.getByRole('button', { name: 'Retry Connection' })).toHaveCount(0);
        expect(errors).toEqual([]);
        expect(serverErrors).toEqual([]);
      });
    }
  });
}

test('visitor can check, quarantine and restore their own synthetic vault', async ({ page }) => {
  await page.goto('/vault');
  await expect(page.getByText(/All \d+ of \d+ records intact/)).toBeVisible();
  await page.getByRole('button', { name: 'Run Tamper Check', exact: true }).click();
  await expect(page.getByText(/All \d+ of \d+ records intact/)).toBeVisible();
  await page.getByRole('button', { name: /Simulate Tamper/ }).click();
  await expect(page.getByText(/Change detected - record quarantined/)).toBeVisible();
  await page.getByRole('button', { name: 'Restore Valid Chain', exact: true }).click();
  await expect(page.getByText(/All \d+ of \d+ records intact/)).toBeVisible();
});

test('CSV intake produces findings, opens leakage results and does not send messages', async ({ page }) => {
  const outgoing: string[] = [];
  page.on('request', r => { if (!r.url().startsWith('http://127.0.0.1:3100')) outgoing.push(r.url()); });
  await page.goto('/intake');
  await page.getByLabel('Upload claims file, PDF or scan').setInputFiles('public/samples/sample-payment-register.csv');
  await expect(page.getByRole('heading', { name: 'What came in', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open findings in Leakage check' }).click();
  await expect(page).toHaveURL(/\/leakage$/);
  await expect(page.locator('h1,h2').first()).toBeVisible();
  expect(outgoing.filter(u => /send|messages|payments\/execute/.test(u))).toEqual([]);
});

test('theme switches and persists after a refresh', async ({ page }) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: /Switch to .* mode/ });
  await expect(button).toBeVisible();
  const before = await page.locator('html').getAttribute('data-theme');
  await button.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', before === 'dark' ? 'light' : 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', before === 'dark' ? 'light' : 'dark');
});


test('unavailable external regulatory search is visibly unavailable, never replaced by invented news', async ({ page }) => {
  await page.route('**/api/ai/regulatory-feed*', route => route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'External search unavailable in synthetic acceptance test.' }) }));
  await page.goto('/');
  await expect(page.getByText('Live Regulatory Search Unavailable', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry Sync' })).toBeVisible();
});

test('email sign-in is retained and authorizes a stable account workspace after refresh', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill('synthetic-admin@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('SYNTHETIC-browser-test-only');
  await page.getByRole('button', { name: /Sign in with email/ }).click();
  await expect(page).toHaveURL(/\/tools$/);
  const session = await page.evaluate(() => JSON.parse(localStorage.getItem('nahashield-auth-session')!));
  expect(session.userId).toBe('synthetic-admin');
  const workspace = await page.evaluate(async token => {
    const r = await fetch('/api/workspace', { headers: { authorization: 'Bearer ' + token } });
    return r.json();
  }, session.token);
  await page.goto('/vault');
  await expect(page.getByText(/All \d+ of \d+ records intact/)).toBeVisible();
  await page.reload();
  const state = await page.evaluate(async token => {
    const r = await fetch('/api/state', { headers: { authorization: 'Bearer ' + token, 'x-nahashield-role': 'finance_cfo' } });
    return r.json();
  }, session.token);
  expect(state.org_id).toBe(workspace.id);
  expect(state.active_actor.userId).toBe('synthetic-admin');
  expect(state.active_actor.role).toBe('head_of_forensics');
});

test('document upload seals original bytes and verified download returns the exact file', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const bytes = Buffer.from('SYNTHETIC / FICTIONAL TEST DATA\nSYN-RELEASE-01 document for browser acceptance.');
  await page.goto('/vault');
  await page.getByLabel('Evidence file upload', { exact: true }).setInputFiles({ name: 'synthetic-release.txt', mimeType: 'text/plain', buffer: bytes });
  await expect(page.locator('#ingest-evidence-tag')).toBeVisible();
  await page.locator('#ingest-evidence-tag').selectOption('Unknown');
  const response = page.waitForResponse(r => r.url().endsWith('/api/vault/ingest') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Process & Seal to SHA-256 Vault', exact: true }).click();
  const saved = await response;
  expect(saved.status()).toBe(201);
  const payload = await saved.json();
  expect(payload.verification.valid).toBe(true);
  expect(payload.item.seal_version).toBe(2);
  expect(payload.item.original_stored).toBe(true);
  await page.getByLabel('Search Evidence', { exact: true }).fill('synthetic-release.txt');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download verified original', exact: true }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks = []; for await (const chunk of stream) chunks.push(chunk);
  expect(Buffer.concat(chunks)).toEqual(bytes);
  expect(errors).toEqual([]);
});
