import { test, expect } from '@playwright/test';

// Restored entry screen: a signed-out visitor on / sees the boot splash while the host
// wakes, then the landing/auth screen itself — headline, trust chips, the visitor entry
// and the sign-in / create-organisation form on one screen. (Replaces the two-box
// skeleton asserted here before; see 40c706d for how it got in.)
test('signed-out visitors land on the landing/auth screen: headline, trust chips, form and visitor entry', async ({ page }) => {
  await page.route('**/api/workspace', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.fulfill({ status: 503, body: 'warming' });
  });
  await page.goto('/');
  // The splash holds while the warm-up answers; the landing follows well within 15 s.
  await expect(page.getByRole('heading', { name: /Catch costly claims leakage/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('POPIA-aligned tenant isolation')).toBeVisible();
  await expect(page.getByText('CIPC 2026/085731/07')).toBeVisible();
  await expect(page.getByText('SARS Good Standing (valid to 13 Dec 2027)')).toBeVisible();

  // The form is right there: both tabs work without leaving the screen.
  await page.getByRole('tab', { name: 'Create organisation' }).click();
  await expect(page.getByLabel('Organisation name')).toBeVisible();
  await page.getByRole('tab', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Work email')).toBeVisible();

  // Visitor entry: the safe sample path (ct_sample=1) into the Daily Triage dashboard.
  await page.getByRole('button', { name: 'Explore worked example (no sign-in)' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('triage-tiles')).toBeVisible({ timeout: 15_000 });
});
