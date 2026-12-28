import { test, expect } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });
test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

test('module search supports shortcuts, keyboard navigation and honest empty states', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('searchbox', { name: 'Search claim ref, policy, ID, bank' });
  await expect(search).toBeVisible();
  await search.fill('does-not-exist-claim-887');
  await search.press('Enter');
  await expect(page).toHaveURL(/\/claims\?q=does-not-exist-claim-887$/);
  await expect(page.getByText('No claims match.')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'More options', exact: true })).toHaveAttribute('aria-expanded', 'false');

  await page.getByTestId('v2-theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByTestId('v2-theme').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('sidebar collapses to an accessible icon rail and retains the active destination', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const app = page.locator('.v2-app');
  const nav = page.getByRole('navigation', { name: 'Main menu' });
  await expect(nav).toBeVisible();
  await expect(app).not.toHaveClass(/is-rail/);
  await page.getByRole('button', { name: 'Collapse the menu', exact: true }).click();
  await expect(app).toHaveClass(/is-rail/);
  await expect(nav.getByTestId('v2-nav-triage')).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Show the full menu', exact: true }).click();
  await expect(app).not.toHaveClass(/is-rail/);
  await nav.getByTestId('v2-nav-claims').click();
  await expect(page).toHaveURL(/\/claims$/);
  await expect(nav.getByTestId('v2-nav-claims')).toHaveAttribute('aria-current', 'page');
});

for (const width of [390, 1440]) {
  test(`executive board at ${width}px keeps financial states distinct in both themes`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/');
    const board = page.getByTestId('v2-lookback');
    await expect(board).toBeVisible({ timeout: 20_000 });
    await expect(board.getByTestId('v2-net')).toContainText('R');
    await expect(board.getByTestId('v2-net-formula')).toContainText('Protected');
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) {
        await page.getByTestId('v2-theme').click();
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const rect = await board.boundingBox();
      expect(rect!.x).toBeGreaterThanOrEqual(0);
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width + 1);
      await page.screenshot({ path: testInfo.outputPath(`executive-${width}-${theme}.png`), fullPage: false });
    }
    if (width === 390) {
      await page.getByTestId('v2-nav-claims').click();
      await expect(page).toHaveURL(/\/claims$/);
    }
  });
}
