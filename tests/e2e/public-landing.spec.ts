import { test, expect } from '@playwright/test';

test('signed-out visitors can choose the worked example or account screen from the landing page', async ({ page }) => {
  await page.route('**/api/workspace', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.fulfill({ status: 503, body: 'warming' });
  });
  await page.goto('/');
  await expect(page.getByTestId('public-landing')).toBeVisible({ timeout: 1500 });
  await expect(page.getByRole('button', { name: 'Explore a worked example (no sign-in)' })).toBeVisible();

  await page.getByRole('button', { name: 'Explore a worked example (no sign-in)' }).click();
  await expect(page).toHaveURL(/\/see-worked-case-example$/);
  await expect(page.getByRole('heading', { name: /See worked-out case example/ })).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in or create an insurer workspace' }).click();
  await expect(page).toHaveURL(/\/login$/);
  const createWorkspace = page.getByRole('tab', { name: /Create organisation|Sign up/ });
  await expect(createWorkspace).toBeVisible();
  await createWorkspace.click();
  await expect(page.getByLabel('Organisation name')).toBeVisible();
});
