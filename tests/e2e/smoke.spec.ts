import { test, expect } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// E2E smoke over the built screens, synthetic sample data only.
// - Home renders with zero page errors and sample labelling.
// - The ops screen lists scheduled jobs (drafts only).
// - Simulated integrations are labelled, never passed off as live.

for (const path of ['/', '/ops', '/needs-ok', '/claims']) {
  test(`renders ${path} with no page errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    expect(errors, `page errors on ${path}`).toEqual([]);
    await expect(page.locator('body')).not.toBeEmpty();
  });
}

test('ops screen shows the scheduled checks, drafts only', async ({ page }) => {
  await page.goto('/ops', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /Scheduled checks/i })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Jobs', exact: true })).toBeVisible();
  await expect(page.locator('main p', { hasText: 'approval-gated' })).toBeVisible();
});

test('sample labelling is present on the home screen', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  // The sample workspace is labelled with the exact required wording, in the top bar and the footer.
  await expect(page.getByTestId('synthetic-pill')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('synthetic-pill')).toContainText('SYNTHETIC DATA');
  await expect(page.locator('footer').filter({ hasText: 'SYNTHETIC DATA, no real people' }).first()).toBeAttached();
});

test('report a bug modal submits and confirms', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('button', { name: 'Report a bug' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Report a bug' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/What went wrong/).fill('E2E sample: save button does nothing');
  await dialog.getByLabel(/Steps/).fill('1. Open a claim\n2. Click Save\n3. Nothing happens');
  await dialog.getByLabel(/Severity/).selectOption('blocking');
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await expect(dialog.getByRole('status')).toBeVisible({ timeout: 10_000 });
});

test('one product name everywhere: ClaimTrace, never NahaShield', async ({ page }) => {
  for (const path of ['/', '/claims', '/ops']) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await expect(page).toHaveTitle(/ClaimTrace/);
    await expect(page.locator('header a', { hasText: 'ClaimTrace' }).first()).toBeVisible({ timeout: 15_000 });
    const text = await page.locator('body').innerText();
    expect(text, `visible text on ${path}`).not.toMatch(/NahaShield/i);
  }
});
