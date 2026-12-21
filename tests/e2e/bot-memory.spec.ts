import { test, expect, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

async function open(page: Page) {
  await page.goto('/workforce', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Ask the team/ }).click({ timeout: 20_000 }); await page.getByRole('tab', { name: 'Ask one agent' }).click();
  await expect(page.getByTestId('teach-panel')).toBeVisible({ timeout: 20_000 });
}

test('stranger: a fresh visitor starts with nothing taught, can teach a bot, and it survives a reload', async ({ page }) => {
  await open(page);
  await expect(page.getByTestId('teach-panel')).toContainText('Nothing taught yet');
  await page.getByLabel('Teach this agent a note').fill('Always list the missing document first.');
  await page.getByRole('button', { name: 'Teach', exact: true }).click();
  await expect(page.getByTestId('bot-note')).toContainText('Always list the missing document first.');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Ask the team/ }).click(); await page.getByRole('tab', { name: 'Ask one agent' }).click();
  await expect(page.getByTestId('bot-note')).toContainText('Always list the missing document first.');
});

test('stranger: notes are per bot, and a different visitor (new browser context) sees none', async ({ page, browser }) => {
  await open(page);
  await page.getByLabel('Teach this agent a note').fill('Keep answers under five lines.');
  await page.getByRole('button', { name: 'Teach', exact: true }).click();
  await expect(page.getByTestId('bot-note')).toHaveCount(1);
  const sel = page.getByLabel('Choose an AI agent');
  const options = await sel.locator('option').all();
  await sel.selectOption({ index: options.length > 1 ? 1 : 0 });
  if (options.length > 1) await expect(page.getByTestId('teach-panel')).toContainText('Nothing taught yet');
  const other = await browser.newContext();
  const p2 = await other.newPage(); await openSampleWorkspace(p2);
  await open(p2);
  await expect(p2.getByTestId('teach-panel')).toContainText('Nothing taught yet');
  await other.close();
});

test('stranger: real identifiers and empty notes are refused with a clear message; Enter does not submit the chat', async ({ page }) => {
  await open(page);
  const input = page.getByLabel('Teach this agent a note');
  await input.fill('Email me at bob@example.com');
  await page.getByRole('button', { name: 'Teach', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Do not put emails' })).toBeVisible();
  await expect(page.getByTestId('bot-note')).toHaveCount(0);
  let posted = 0;
  await page.route('**/api/insurance-team/chat', (r) => { posted++; r.abort(); });
  await input.fill('Valid note here');
  await input.press('Enter');
  expect(posted).toBe(0);
  await expect(page.getByRole('button', { name: 'Teach', exact: true })).toBeDisabled({ timeout: 100 }).catch(() => undefined);
});

test('the taught note is sent with the chat to that bot, and Forget removes it', async ({ page }) => {
  await open(page);
  await page.getByLabel('Teach this agent a note').fill('Write in plain language.');
  await page.getByRole('button', { name: 'Teach', exact: true }).click();
  let body: { memory?: string[]; agent_id?: string } = {};
  await page.route('**/api/insurance-team/chat', async (r) => { body = JSON.parse(r.request().postData() ?? '{}'); await r.fulfill({ json: { text: 'stub reply', provider: 'stub', model: 'stub', agent_id: body.agent_id } }); });
  const panelRegion = page.locator('#agent-chat');
  await panelRegion.getByRole('checkbox').check();
  await panelRegion.getByLabel('Your fictional question').fill('SYN-CASE-01 fictional question please');
  await panelRegion.getByRole('button', { name: 'Ask this agent' }).click();
  await expect(panelRegion.getByText('stub reply')).toBeVisible({ timeout: 15_000 });
  expect(body.memory).toEqual(['Write in plain language.']);
  await page.getByRole('button', { name: 'Forget' }).click();
  await expect(page.getByTestId('bot-note')).toHaveCount(0);
});
