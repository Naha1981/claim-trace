import { test, expect } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });
test('direct finding workspace does not bootstrap a sample case or invent signed access', async ({ page }) => {
  let coreReads = 0; let pickerReads = 0;
  await page.route('**/api/state', route => { coreReads++; return route.fulfill({ status: 503, json: { error: 'SYN core sample unavailable' } }); });
  page.on('request', r => { if (r.url().includes('/api/v1/finding-review-claims')) pickerReads++; });
  await page.goto('/finding-reviews', { waitUntil: 'domcontentloaded' });
  const workspace = page.getByRole('region', { name: 'Finding review workspace', exact: true });
  await expect(workspace.getByRole('heading', { name: 'Finding review workspace', exact: true })).toBeVisible();
  await expect(workspace).toContainText('No sample case is selected or linked'); await expect(workspace).toContainText('DRAFT outputs only'); await expect(workspace).not.toContainText('sample case above');
  await expect(page.getByRole('combobox', { name: 'Choose sample case', exact: true })).toHaveCount(0); expect(coreReads).toBe(0); expect(pickerReads).toBe(0);
  await workspace.getByRole('button', { name: 'Find permitted workspace records', exact: true }).click();
  await expect(workspace.getByRole('alert')).toContainText('Sign in to list workspace finding-review records.'); expect(pickerReads).toBe(1); expect(coreReads).toBe(0);
  await expect(workspace.getByRole('button', { name: 'Download DRAFT JSON', exact: true })).toHaveCount(0);
  await workspace.getByRole('button', { name: 'Sign in for workspace access', exact: true }).click(); await expect(page).toHaveURL(/\/login$/); await expect(page.getByRole('button', { name: 'Sign in with email', exact: true })).toBeVisible();
});

test('finding review module is searchable and retains direct URL and active navigation after reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto('/case-workspace', { waitUntil: 'domcontentloaded' });
  const search = page.getByRole('combobox', { name: 'Search modules', exact: true }); await search.fill('Finding reviews');
  await page.getByRole('option', { name: /Finding reviews Claims · Signed reviews/ }).click(); await expect(page).toHaveURL(/\/finding-reviews$/);
  await expect(page.locator('.ns-sidebar').getByRole('button', { name: 'Finding reviews', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.reload(); await expect(page.getByRole('heading', { name: 'Finding review workspace', exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: 'Find permitted workspace records', exact: true })).toBeVisible();
});

test('standalone desk uses explicit IDs and existing review APIs without claiming sample linkage', async ({ page }) => {
  await page.route('**/api/v1/finding-review-claims?*', route => route.fulfill({ json: { items: [{ claim_id: 'SYN-direct-record' }], page: 1, page_size: 10, total_count: 1, has_more: false } }));
  await page.route('**/api/v1/claims/*/document-finding-reviews', route => route.fulfill({ json: { items: [], can_record_review: false } }));
  await page.goto('/finding-reviews', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Find permitted workspace records', exact: true }).click(); await page.getByRole('button', { name: 'Select workspace record SYN-direct-record', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Workspace finding review desk', exact: true })).toContainText('Selected workspace record: SYN-direct-record');
  await expect(page.getByRole('region', { name: 'Document finding reviews', exact: true })).toContainText('No document findings recorded on this claim. This does not verify the documents.');
  await expect(page.getByRole('button', { name: 'Prepare draft worksheet', exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: 'Download DRAFT JSON', exact: true })).toHaveCount(0);
});

test('workspace guidance and controls stay readable in both themes on desktop and mobile', async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto('/finding-reviews', { waitUntil: 'domcontentloaded' });
    const workspace = page.getByRole('region', { name: 'Finding review workspace', exact: true });
    for (const theme of ['light', 'dark']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) {
        const toggle = page.getByRole('button', { name: /Switch to .* mode/ });
        if (!(await toggle.isVisible())) await page.getByRole('button', { name: 'More options', exact: true }).click();
        await toggle.click();
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      for (const sample of [workspace.locator('header > p').nth(1), workspace.locator('ol > li').first(), workspace.getByRole('button', { name: 'Sign in for workspace access', exact: true }), workspace.getByRole('button', { name: 'Find permitted workspace records', exact: true }), workspace.getByRole('button', { name: 'Open workspace finding reviews', exact: true })]) {
        const contrast = await sample.evaluate(el => {
          const rgb = (v: string) => (v.match(/[\d.]+/g) || []).map(Number);
          const lum = (v: number[]) => v.slice(0, 3).map(c => { const n = c / 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0);
          let bg = [255, 255, 255]; let node: Element | null = el;
          while (node) { const value = rgb(getComputedStyle(node).backgroundColor); if (value.length === 3 || value[3] === 1) { bg = value; break; } node = node.parentElement; }
          const fg = lum(rgb(getComputedStyle(el).color)); const back = lum(bg); return (Math.max(fg, back) + 0.05) / (Math.min(fg, back) + 0.05);
        });
        expect(contrast, `${width}px ${theme}: ${await sample.textContent()}`).toBeGreaterThanOrEqual(4.5);
      }
      const bounds = await workspace.boundingBox(); expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    }
  }
});
