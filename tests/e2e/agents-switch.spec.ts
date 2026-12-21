import { test, expect, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// The AI agents switch (CLAIMTRACE_AI_AGENTS_MENU). Synthetic sample workspace only.
// The hosted demo answers "off"; here the answer is set in the browser so both states are checked.
const AGENT_PAGES = ['AI agents', 'Agent operations hub', 'Scheduled checks', 'Agent connections'];
const setSwitch = (page: Page, value: 'on' | 'off') => page.route('**/api/ui-settings', (r) => r.fulfill({ json: { ai_agents_menu: value, switch: 'CLAIMTRACE_AI_AGENTS_MENU' } }));
const rail = (page: Page) => page.getByRole('navigation', { name: 'Primary modules' });

test('switch off: agent tools disappear while Admin & Connections remains available', async ({ page }) => {
  await setSwitch(page, 'off');
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('synthetic-pill')).toBeVisible({ timeout: 15_000 });
  await expect(rail(page).locator('[data-section="daily"]')).toBeVisible();
  await expect(rail(page).locator('[data-section="portfolio"]')).toBeVisible();
  await expect(rail(page).locator('[data-section="recovery"]')).toBeVisible();
  await expect(rail(page).locator('[data-section="admin"]')).toBeVisible();
  await rail(page).locator('summary[title="Admin & Connections"]').click();
  await expect(rail(page).getByRole('button', { name: 'AI agents', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Your agents' })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('button', { name: /Run a look-back/ })).toBeVisible();

  const search = page.getByRole('combobox', { name: 'Search modules' });
  for (const label of AGENT_PAGES) {
    await search.fill(label);
    await expect(page.getByRole('listbox', { name: 'Matching modules' }).getByRole('option', { name: new RegExp(`^${label}`) })).toHaveCount(0);
  }
  await search.fill('Six-month check');
  await expect(page.getByRole('listbox', { name: 'Matching modules' }).getByRole('option', { name: /^Six-month check/ })).toHaveCount(1);
  await search.fill('');

  // A saved link to a hidden screen shows a short notice, still labelled as synthetic.
  for (const route of ['/ai-agents', '/ai-agents/hub', '/ops', '/connected-agents']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('agents-switched-off')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'Not on this site' })).toBeVisible();
    await expect(page.getByTestId('synthetic-pill')).toContainText('SYNTHETIC DATA');
  }
  await page.getByTestId('agents-switched-off').getByRole('button', { name: 'Go to Home' }).click();
  await expect(page).toHaveURL(/\/$/);

  // The six-month check is untouched.
  await page.goto('/six-month-check', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-testid="lab-upload"]')).toBeVisible({ timeout: 15_000 });
});

test('switch on: AI agent tools return inside Admin & Connections', async ({ page }) => {
  await setSwitch(page, 'on');
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(rail(page).locator('[data-section="admin"]')).toBeVisible({ timeout: 15_000 });
  await rail(page).locator('summary[title="Admin & Connections"]').click();
  await expect(page.getByRole('heading', { name: 'Your agents' })).toBeVisible();
  await page.goto('/connected-agents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('agents-switched-off')).toHaveCount(0);
  const tabs = page.getByRole('navigation', { name: 'Admin & Connections pages' });
  for (const label of ['Connections', 'Data sources', 'AI agents', 'POPIA & audit']) {
    await expect(tabs.getByRole('link', { name: label, exact: true })).toBeVisible();
  }
  const search = page.getByRole('combobox', { name: 'Search modules' });
  for (const label of ['Agent operations hub', 'Scheduled checks']) {
    await search.fill(label);
    await expect(page.getByRole('listbox', { name: 'Matching modules' }).getByRole('option', { name: new RegExp(`^${label}`) })).toHaveCount(1);
  }
});
