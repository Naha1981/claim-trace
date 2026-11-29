import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

test('module search supports shortcuts, keyboard navigation and honest empty states', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: 'Search modules' });
  await expect(search).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  await search.fill('POPIA');
  await expect(page.getByRole('listbox', { name: 'Matching modules' }).getByRole('option')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/compliance$/);
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await search.fill('does-not-exist-claim-887');
  await expect(page.getByRole('status').filter({ hasText: 'No matching module' })).toBeVisible();
  await expect(page.getByRole('listbox', { name: 'Matching modules' }).getByRole('option')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await search.fill('Connected Apps');
  await page.getByRole('option', { name: /Connected Apps/ }).click();
  await expect(page).toHaveURL(/\/tools$/);
  await search.focus();
  await search.fill('');
  await page.keyboard.type('/');
  await expect(search).toHaveValue('/');
  await page.getByRole('button', { name: /Switch to .* mode/ }).click();
  await expect(search).toHaveAttribute('aria-expanded', 'false');
});

test('sidebar collapses to an accessible icon rail and retains the active destination', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const aside = page.locator('.ns-sidebar');
  await expect(aside).toHaveCSS('width', '240px');
  await page.getByRole('button', { name: 'Collapse navigation', exact: true }).click();
  await expect(aside).toHaveCSS('width', '52px');
  const active = aside.getByRole('button', { name: 'Executive Value Board', exact: true });
  await expect(active).toHaveAttribute('aria-current', 'page');
  await aside.getByRole('button', { name: 'Claims', exact: true }).click();
  await expect(page).toHaveURL(/\/claims$/);
  await expect(aside.getByRole('button', { name: 'Claims', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Expand navigation', exact: true }).click();
  await expect(aside).toHaveCSS('width', '240px');
});

for (const width of [390, 1440]) {
  test(`executive board at ${width}px keeps financial states distinct in both themes`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/');
    const board = page.getByRole('region', { name: 'Executive intelligence board' });
    await expect(board).toBeVisible();
    await expect(board.getByTestId('executive-net')).toContainText('R');
    await expect(board.getByTestId('executive-cash')).toContainText('R');
    await expect(board.getByText('Not added to net attributable value', { exact: true })).toBeVisible();
    await expect(board.getByText('Still held', { exact: true })).toHaveCount(0);
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await page.getByRole('button', { name: /Switch to .* mode/ }).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const rect = await board.boundingBox();
      expect(rect!.x).toBeGreaterThanOrEqual(0);
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath(`executive-${width}-${theme}.png`), fullPage: false });
    }
    if (width === 390) {
      await page.getByRole('button', { name: 'Toggle navigation menu' }).click();
      await page.locator('.ns-sidebar').getByRole('button', { name: 'Claims', exact: true }).click();
      await expect(page).toHaveURL(/\/claims$/);
      await expect(page.locator('.ns-sidebar')).toBeHidden();
    }
  });
}

test('map entry point uses the app shell and is reachable through command search', async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await page.goto('/map-preview');
  await expect(page.locator('.enterprise-shell')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Maps & Address Evidence', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to AI Workforce', exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Physical address review', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export overview', exact: true })).toBeHidden();
  await page.goto('/');
  const search = page.getByRole('combobox', { name: 'Search modules' });
  await search.fill('Maps & Address');
  await page.getByRole('option', { name: /Maps & Address Evidence/ }).click();
  await expect(page).toHaveURL(/\/map-preview$/);
  await expect(page.getByRole('region', { name: 'Physical address review', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.enterprise-shell')).toBeVisible();
});
