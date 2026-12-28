import { test, expect, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// The AI agents switch (CLAIMTRACE_AI_AGENTS_MENU). Synthetic sample workspace only.
// The hosted demo answers "off"; here the answer is set in the browser so both states are checked.
const setSwitch = (page: Page, value: 'on' | 'off') => page.route('**/api/ui-settings', (r) => r.fulfill({ json: { ai_agents_menu: value, switch: 'CLAIMTRACE_AI_AGENTS_MENU' } }));
const rail = (page: Page) => page.getByRole('navigation', { name: 'Main menu' });

test('switch off: agent tools disappear while Admin & Connections remains available', async ({ page }) => {
  await setSwitch(page, 'off');
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('v2-env')).toBeVisible({ timeout: 15_000 });
  await expect(rail(page).getByTestId('v2-nav-triage')).toBeVisible();
  await expect(rail(page).getByTestId('v2-nav-claims')).toBeVisible();
  await expect(rail(page).getByTestId('v2-nav-recoveries')).toBeVisible();
  await expect(rail(page).getByTestId('v2-nav-ai')).toContainText('(off)');
  await expect(rail(page).getByRole('link', { name: 'Settings' })).toBeVisible();

  await page.getByRole('button', { name: 'More options', exact: true }).click();
  await page.getByRole('button', { name: 'Speak a command' }).click();
  const voiceBox = page.getByLabel('Type a command');
  await voiceBox.fill('open Scheduled checks');
  await voiceBox.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Nothing was done' })).toBeVisible();

  // A saved link to a hidden screen shows a short notice, still labelled as synthetic.
  for (const route of ['/ai-agents', '/ai-agents/hub', '/ops', '/connected-agents']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('agents-switched-off')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'Not on this site' })).toBeVisible();
    await expect(page.getByTestId('v2-env')).toContainText(/Synthetic data, no real people/i);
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
  await expect(rail(page).getByTestId('v2-nav-ai')).toBeVisible({ timeout: 15_000 });
  await expect(rail(page).getByTestId('v2-nav-ai')).toHaveText('AI workforce');
  await page.goto('/ai-agents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('agents-switched-off')).toHaveCount(0);
  await expect(page.getByTestId('v2-ai-workforce')).toBeVisible();
  await expect(page.getByTestId('v2-ai-tools')).toBeVisible();
  await page.goto('/connected-agents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('agents-switched-off')).toHaveCount(0);
});
