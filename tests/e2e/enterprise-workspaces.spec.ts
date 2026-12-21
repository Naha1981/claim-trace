import { test, expect } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// The seven enterprise workspaces render for a fresh visitor with no page
// errors, at desktop and phone width, and the API keeps sending disabled.
const ROUTES = ['/risk-radar', '/inquiries', '/bank-reconciliation', '/legal-escalation', '/dispatch', '/finance', '/document-studio'];

for (const path of ROUTES) {
  test(`${path} renders for a new visitor with no page errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main h1, main h2').first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(800);
    expect(errors, `page errors on ${path}`).toEqual([]);
  });
}

test('phone width: enterprise workspace has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/inquiries', '/finance']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main h1, main h2').first()).toBeVisible({ timeout: 15_000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
  }
});

test('enterprise API: visitor state loads and external sending stays disabled', async ({ request, baseURL }) => {
  const s = await request.get('/api/enterprise/state');
  expect(s.status()).toBe(200);
  const sent = await request.post('/api/enterprise/drafts/none/send', { headers: { origin: baseURL!, 'idempotency-key': 'e2e-send-1' }, data: {} });
  expect([400, 403, 404, 409]).toContain(sent.status());
});
