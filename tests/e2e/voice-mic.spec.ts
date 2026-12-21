import { test, expect } from '@playwright/test';
import { openSampleWorkspace } from './helpers';

import { EXPECTED_MENU } from './navigation-contract';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// Header mic (8 Dec 2026: inside the More menu so the header keeps four controls): one tap, speak (typed here: the tester cannot use a real microphone), the app opens the page.
test.describe('header voice mic', () => {
  test('mic is one tap away in the header More menu, Voice commands is not in the side menu, menu is grouped', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'More options', exact: true }).click({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Speak a command' })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Primary modules' });
    await expect(nav.getByRole('button', { name: 'Voice commands' })).toHaveCount(0);
    expect(await nav.locator('summary').count()).toBeGreaterThanOrEqual(5);
  });

  test('"open documents" typed into the mic lands on the real documents tool', async ({ page }) => {
    await page.goto('/claims', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('button', { name: 'Speak a command' }).click();
    await page.getByLabel('Type a command').fill('open documents');
    await page.getByLabel('Type a command').press('Enter');
    await expect(page).toHaveURL(/\/ai-agents\/team#workforce-tools$/);
    await expect(page.locator('#workforce-tools')).toBeVisible({ timeout: 20_000 });
  });

  test('blocked words do nothing', async ({ page }) => {
    await page.goto('/claims', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'More options', exact: true }).click();
    await page.getByRole('button', { name: 'Speak a command' }).click();
    await page.getByLabel('Type a command').fill('open claims and approve payment');
    await page.getByLabel('Type a command').press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'Nothing was done' })).toBeVisible();
    await expect(page).toHaveURL(/\/claims$/);
  });

  test('every menu page opens by its spoken name', async ({ page }) => {
    test.setTimeout(300_000);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const nav = page.getByRole('navigation', { name: 'Primary modules' });
    await expect(nav).toBeVisible({ timeout: 30_000 });
    const expandAll = () => page.evaluate(() => document.querySelectorAll('nav[aria-label="Primary modules"] details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
    await expandAll();
    const labels = await nav.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || ''));
    // Exact independently pinned names/paths, not a lower count bound or a
    // snapshot generated from whatever happens to render on this run.
    expect([...labels].sort()).toEqual(EXPECTED_MENU.map(p => p.label).sort());
    const spoken = (label: string) => label === 'Connected Apps' ? 'Connected accounts' : label;
    for (const { label, path } of EXPECTED_MENU) {
      await expandAll();
      await nav.getByRole('button', { name: label, exact: true }).click();
      await expect(page, `menu: ${label}`).toHaveURL(url => url.pathname === path);
    }
    for (const { label, path } of EXPECTED_MENU) {
      // Begin elsewhere so a command doing nothing cannot appear to pass.
      await page.goto('/voice', { waitUntil: 'domcontentloaded' });
      await expect(page.getByLabel('Your command')).toBeVisible();
      await page.getByRole('button', { name: 'More options', exact: true }).click();
      await page.getByRole('button', { name: 'Speak a command' }).click();
      const box = page.getByLabel('Type a command');
      await box.fill('open ' + spoken(label));
      await box.press('Enter');
      await expect(page, `voice: ${label}`).toHaveURL(url => url.pathname === path);
    }
  });
});
