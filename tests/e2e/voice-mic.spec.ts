import { test, expect } from '@playwright/test';

// Top-bar mic: one tap, speak (typed here: the tester cannot use a real microphone), the app opens the page.
test.describe('top-bar voice mic', () => {
  test('mic icon is in the top bar, Voice commands is not in the menu, menu is grouped', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Speak a command' })).toBeVisible({ timeout: 30_000 });
    const nav = page.getByRole('navigation', { name: 'Primary modules' });
    await expect(nav.getByRole('button', { name: 'Voice commands' })).toHaveCount(0);
    expect(await nav.locator('summary').count()).toBeGreaterThanOrEqual(5);
  });

  test('"open documents" typed into the mic lands on the real documents tool', async ({ page }) => {
    await page.goto('/claims', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Speak a command' }).click();
    await page.getByLabel('Type a command').fill('open documents');
    await page.getByLabel('Type a command').press('Enter');
    await expect(page).toHaveURL(/\/workforce#workforce-tools$/);
    await expect(page.locator('#workforce-tools')).toBeVisible({ timeout: 20_000 });
  });

  test('blocked words do nothing', async ({ page }) => {
    await page.goto('/claims', { waitUntil: 'domcontentloaded' });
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
    expect(labels.length).toBeGreaterThanOrEqual(43);
    const spoken = (l: string) => (l === 'Connected Apps' ? 'Connected accounts' : l);
    // Phase 1: where does the menu click go?
    const viaMenu: Record<string, string> = {};
    for (const label of labels) {
      await expandAll();
      await nav.getByRole('button', { name: label, exact: true }).first().click();
      await page.waitForTimeout(150);
      viaMenu[label] = new URL(page.url()).pathname;
    }
    // Phase 2: does the typed voice command go to the same place?
    const bad: string[] = [];
    for (const label of labels) {
      await page.getByRole('button', { name: 'Speak a command' }).click();
      const box = page.getByLabel('Type a command');
      await box.fill('open ' + spoken(label));
      await box.press('Enter');
      await page.waitForTimeout(150);
      const v = new URL(page.url()).pathname;
      if (v !== viaMenu[label]) bad.push(`${label}: voice ${v} vs menu ${viaMenu[label]}`);
    }
    expect(bad).toEqual([]);
  });
});
