import { test, expect } from '@playwright/test';
import { openSampleWorkspace } from './helpers';

import { EXPECTED_MENU, EXPECTED_V2_MENU } from './navigation-contract';
import { legacyWorkforceRedirectHref, type NavRoute } from '../../src/routes';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// Header mic (inside the More menu so the header stays quiet): one tap, speak (typed here: the tester cannot use a real microphone), the app opens the page.
test.describe('header voice mic', () => {
  test('mic is one tap away in the header More menu, Voice commands is not in the side menu, menu is grouped', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'More options', exact: true }).click({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Speak a command' })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Main menu' });
    await expect(nav.getByRole('link', { name: 'Voice commands' })).toHaveCount(0);
    expect(await nav.locator('.v2-menu-group').count()).toBe(4);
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
    const nav = page.getByRole('navigation', { name: 'Main menu' });
    await expect(nav).toBeVisible({ timeout: 30_000 });
    const labels = await nav.locator('.v2-menu a.v2-menu-item .v2-menu-label').allInnerTexts();
    expect([...labels.map((s) => s.trim())].sort()).toEqual([...EXPECTED_V2_MENU.map((p) => p.label)].sort());
    for (const { id, label, path } of EXPECTED_V2_MENU) {
      await nav.getByTestId(`v2-nav-${id}`).click();
      await expect(page, `menu: ${label}`).toHaveURL((url) => url.pathname === path);
    }
    const spoken = (label: string) => label === 'Connected Apps' ? 'Connected accounts' : label;
    for (const { label, path } of EXPECTED_MENU) {
      await page.goto('/voice', { waitUntil: 'domcontentloaded' });
      await expect(page.getByLabel('Your command')).toBeVisible();
      await page.getByRole('button', { name: 'More options', exact: true }).click();
      await page.getByRole('button', { name: 'Speak a command' }).click();
      const box = page.getByLabel('Type a command');
      await box.fill('open ' + spoken(label));
      await box.press('Enter');
      const expectedPath = legacyWorkforceRedirectHref(path as NavRoute, '', '') ?? path;
      await expect(page, `voice: ${label}`).toHaveURL((url) => url.pathname === expectedPath);
    }
  });
});
