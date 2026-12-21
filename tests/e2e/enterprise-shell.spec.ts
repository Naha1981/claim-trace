import { test, expect } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });
test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
});

test('module search supports shortcuts, keyboard navigation and honest empty states', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: 'Search modules' });
  await expect(search).toBeVisible();
  // The global shortcut listener attaches during app boot, after first paint.
  // Retry the press until the listener is live; still proves Ctrl+K focuses search.
  await expect(async () => {
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused({ timeout: 500 });
  }).toPass({ timeout: 10000 });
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
  await search.fill('Connected accounts');
  await page.getByRole('option', { name: /Connected accounts/ }).click();
  await expect(page).toHaveURL(/\/tools$/);
  await search.focus();
  await search.fill('');
  await page.keyboard.type('/');
  await expect(search).toHaveValue('/');
  // Theme lives in the header's More options menu (header keeps at most four controls).
  await page.getByRole('button', { name: 'More options' }).click();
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
  // Collapsed, the rail shows one icon per menu group; the group holding the page stays marked.
  await expect(aside.locator('summary[title="Daily Triage"]')).toHaveAttribute('aria-current', 'location');
  await page.getByRole('button', { name: 'Expand navigation', exact: true }).click();
  await aside.getByRole('button', { name: 'Claims queue', exact: true }).click();
  await expect(page).toHaveURL(/\/claims$/);
  await expect(aside.locator('summary[title="Daily Triage"]')).toHaveAttribute('aria-current', 'location');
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
      if (await page.locator('html').getAttribute('data-theme') !== theme) {
        const sw = page.getByRole('button', { name: /Switch to .* mode/ });
        if (!(await sw.isVisible())) await page.getByRole('button', { name: 'More options' }).click();
        await sw.click();
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const rect = await board.boundingBox();
      expect(rect!.x).toBeGreaterThanOrEqual(0);
      expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath(`executive-${width}-${theme}.png`), fullPage: false });
    }
    if (width === 390) {
      await page.getByRole('button', { name: 'Toggle navigation menu' }).click();
      await page.locator('.ns-sidebar summary[title="Daily Triage"]').click();
      await page.locator('.ns-sidebar').getByRole('button', { name: 'Claims queue', exact: true }).click();
      await expect(page).toHaveURL(/\/claims$/);
      await expect(page.locator('.ns-sidebar')).toBeHidden();
    }
  });
}
