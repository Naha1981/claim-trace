import { test, expect } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// Navigation only. No account creation, uploads, model calls or external actions.
test('legacy document link preserves its query and tool through redirect, reload and Back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.goto('/voice', { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Your command')).toBeVisible();
  await page.goto('/workforce?source=SYN-bookmark#workforce-tools', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/ai-agents\/team\?source=SYN-bookmark#workforce-tools$/);
  await expect(page.locator('#workforce-tools')).toBeVisible();
  await expect(page.getByRole('heading', { name: '1. Read a fictional claim PDF', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /All tasks/ })).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.locator('#workforce-tools')).toBeVisible();
  await expect(page).toHaveURL(/\/ai-agents\/team\?source=SYN-bookmark#workforce-tools$/);
  await page.goBack({ waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/voice$/);
  await expect(page.getByLabel('Your command')).toBeVisible();
  expect(errors).toEqual([]);
});

test('legacy chat bookmark opens the chat tool without sending a message', async ({ page }) => {
  await page.goto('/workforce#agent-chat', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/ai-agents\/team#agent-chat$/);
  await expect(page.getByRole('region', { name: 'Group room' })).toBeVisible();
  await expect(page.getByRole('button', { name: /All tasks/ })).toBeVisible();
});

test('legacy command bookmark opens the command input, never executes a command', async ({ page }) => {
  await page.goto('/workforce#commands', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/ai-agents\/team#commands$/);
  await expect(page.getByLabel('Your command')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Check command', exact: true })).toBeVisible();
});

test('consolidated AI menu retains the retired chat, activity and browser destinations', async ({ page }) => {
  for (const [legacy, path, tab] of [
    ['/ai-chat', '/ai-agents/chat', 'New task'],
    ['/ai-ops', '/ai-agents/ops', 'Needs you'],
    ['/browser-agent', '/ai-agents/browser', 'Activity'],
  ]) {
    await page.goto(legacy, { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(url => url.pathname === path);
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'New task', exact: true }).click();
    await expect(page).toHaveURL(/\/ai-agents\/team$/);
    await expect(page.getByRole('heading', { name: 'What should we check?', exact: true })).toBeVisible();
  }
});
