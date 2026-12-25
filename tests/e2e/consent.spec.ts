import { test, expect } from '@playwright/test';

// Step 13 (P-Consent, F72): the ONE consent review screen — five clickable KPI filter
// cards with aria-pressed at the top, one clean table (Policy | Product | Consent Status |
// Contact Independence | Exposure | Open ->) whose rows open consent & duress detail
// in place, no simulator or alert queue in the default view, no inner scroll trap, and
// honest zeroes for a fresh empty organisation.
// Runs against the sign-in-on, UX-v2 server (port 3102, see playwright.config).
// SYNTHETIC DATA, fictional organisations only; no real people.

const BASE = process.env.CT_V2_URL || 'http://127.0.0.1:3102';
test.use({ baseURL: BASE });

async function enterSampleConsent(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Explore worked example (no sign-in)' }).click();
  await page.goto('/consent', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('v2-consent')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('v2-con-row').first()).toBeVisible({ timeout: 20_000 });
}

test('consent review: five clickable KPI filters, one table, in-row duress detail, no simulator, no scroll trap', async ({ page }) => {
  test.setTimeout(180_000);
  await enterSampleConsent(page);

  // ONE table with the agreed columns; no second table, no classic "Full tools" strip.
  await expect(page.locator('table')).toHaveCount(1);
  await expect(page.getByTestId('v2-classic-tools')).toHaveCount(0);
  expect(await page.locator('thead th').allTextContents()).toEqual([
    'Policy', 'Product', 'Consent Status', 'Contact Independence', 'Exposure', 'Open ->',
  ]);

  // Exactly five KPI cards, each a real <button> with aria-pressed, in the agreed order.
  await expect(page.locator('.v2-kpis button')).toHaveCount(5);
  expect(await page.locator('.v2-kpis .v2-kpi-label').allTextContents()).toEqual([
    'Third-Party Policies', 'Missing Consent', 'Unverified Contact', 'Escalated', 'Exposure at Gap',
  ]);
  const missing = page.getByTestId('v2-con-kpi-missing');
  await expect(missing).toHaveAttribute('aria-pressed', 'false');
  await expect(missing).toHaveAttribute('type', 'button');

  // Clicking a card filters the ONE table to exactly the number printed on the card.
  const missingValue = Number((await missing.locator('.v2-kpi-value').textContent())?.trim());
  expect(missingValue).toBeGreaterThan(0);
  await missing.click();
  await expect(missing).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('v2-con-row')).toHaveCount(missingValue);
  await expect(page.getByTestId('v2-con-showing')).toContainText(`Showing ${missingValue} of`);

  // The Show all reset clears the filter back to every policy.
  await page.getByTestId('v2-con-show-all').click();
  await expect(page.getByTestId('v2-con-show-all')).toHaveAttribute('aria-pressed', 'true');
  const showing = (await page.getByTestId('v2-con-showing').textContent()) ?? '';
  const total = Number(showing.match(/of (\d+) policies/)?.[1]);
  expect(total).toBeGreaterThan(missingValue);
  await expect(page.getByTestId('v2-con-row')).toHaveCount(total);

  // Row click / Open -> opens that policy's consent & duress detail inside the row.
  const open006 = page.getByRole('button', { name: 'Open SYN-POL-006' });
  await open006.click();
  await expect(page.getByTestId('v2-consent-detail')).toBeVisible();
  await expect(page.getByTestId('v2-duress-alert')).toContainText('SILENT DURESS ALERT · SYN-POL-006');
  await expect(page.getByTestId('v2-duress-alert')).toContainText('HIGH PRIORITY');
  await expect(page.getByTestId('v2-consent-detail')).toContainText('Policyholder Verification Tier');
  await open006.click();
  await expect(page.getByTestId('v2-consent-detail')).toHaveCount(0);

  // The default view carries no simulator, no alert queue, no old panels, no jargon.
  const text = await page.getByTestId('v2-consent').innerText();
  for (const banned of [
    'Silent Duress Simulator', 'Underwriter Alert Queue', 'Needs a person to look',
    'Tier (Age-Free)', 'Age-Free',
  ]) {
    expect(text).not.toContain(banned);
  }

  // No inner scroll trap inside the consent screen: nothing scrolls vertically on its own.
  const trapped = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="v2-consent"]');
    if (!root) return ['consent root missing'];
    return [...root.querySelectorAll('*')]
      .filter((el) => {
        const s = getComputedStyle(el);
        return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20;
      })
      .map((el) => `${el.tagName}.${(el as HTMLElement).className}`);
  });
  expect(trapped).toEqual([]);
});

test('a fresh empty organisation shows honest zeroes and no sample data on consent review', async ({ page }) => {
  test.setTimeout(180_000);
  const email = `consent-${Date.now()}-${Math.floor(Math.random() * 1e6)}@qa.claimtrace.test`;

  // Create organisation through the real UX-v2 form.
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Create organisation' }).click();
  await page.getByLabel('Organisation name').fill('Consent Empty Org (fictional)');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('ConsentEmpty#2026');
  await page.getByLabel('Confirm password').fill('ConsentEmpty#2026');
  await page.locator('.v2-check input[type="checkbox"]').check();
  await page.getByRole('button', { name: 'Create isolated workspace' }).click();
  await expect
    .poll(async () => page.evaluate(() => localStorage.getItem('nahashield-auth-session')), { timeout: 20_000 })
    .toContain(email);

  // Honest zeroes: 0 / 0, 0, 0, 0, R 0, no table, no sample policy, no simulator.
  await page.goto('/consent', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('v2-consent')).toBeVisible({ timeout: 20_000 });
  const values = await page.locator('.v2-kpi-value').allTextContents();
  expect(values.map((v) => v.trim())).toEqual(['0 / 0', '0', '0', '0', 'R 0']);
  await expect(page.getByTestId('v2-con-empty')).toContainText('No policies loaded for consent review yet.');
  await expect(page.locator('table')).toHaveCount(0);
  const text = await page.getByTestId('v2-consent').innerText();
  expect(text).not.toContain('SYN-POL');
  expect(text).not.toContain('SILENT DURESS');
  expect(text).not.toContain('Simulator');
});
