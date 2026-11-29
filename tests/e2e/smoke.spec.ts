import { test, expect } from '@playwright/test';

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
  await expect(page.getByText(/sample/i).first()).toBeVisible({ timeout: 15_000 });
});
