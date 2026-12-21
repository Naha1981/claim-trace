import { test, expect, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

async function open(page: Page) {
  await page.goto('/workforce', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Ask the team/ }).click({ timeout: 20_000 }); await page.getByRole('tab', { name: 'Ask one agent' }).click();
  await expect(page.getByTestId('template-marketplace')).toBeVisible({ timeout: 20_000 });
}

test('stranger: marketplace shows life and funeral templates and the filter works', async ({ page }) => {
  await open(page);
  const cards = page.getByTestId('template-card');
  const all = await cards.count();
  expect(all).toBeGreaterThanOrEqual(6);
  await page.getByRole('button', { name: 'Life insurance' }).click();
  const life = await cards.count();
  await page.getByRole('button', { name: 'Funeral insurance' }).click();
  const funeral = await cards.count();
  expect(life).toBeGreaterThanOrEqual(3); expect(funeral).toBeGreaterThanOrEqual(3); expect(life + funeral).toBe(all);
  await expect(cards.first()).toContainText('Funeral insurance');
});

test('stranger: Add to my team copies the notes to that bot, fills the sample question, survives reload, adding twice does not duplicate', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Funeral insurance' }).click();
  const card = page.getByTestId('template-card').filter({ hasText: 'parlour and payout patterns' });
  await card.getByText('Preview the notes').click();
  await expect(card).toContainText('count claims per funeral parlour');
  await card.getByRole('button', { name: 'Add to my team' }).click();
  await expect(page.getByTestId('template-added')).toContainText('3 new notes');
  await expect(page.getByLabel('Choose an AI agent')).toHaveValue('50830a36-635e-4059-8dc6-4880576130c5');
  await expect(page.getByTestId('bot-note')).toHaveCount(3);
  await expect(page.locator('#agent-chat').getByLabel('Your fictional question')).toHaveValue(/SYN-PARLOUR-A/);
  await card.getByRole('button', { name: 'Add to my team' }).click();
  await expect(page.getByTestId('template-added')).toContainText('Already on');
  await expect(page.getByTestId('bot-note')).toHaveCount(3);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Ask the team/ }).click(); await page.getByRole('tab', { name: 'Ask one agent' }).click();
  await page.getByLabel('Choose an AI agent').selectOption('50830a36-635e-4059-8dc6-4880576130c5');
  await expect(page.getByTestId('bot-note')).toHaveCount(3);
});

test('stranger: a template note can be forgotten, other bots stay empty, a new visitor starts empty', async ({ page, browser }) => {
  await open(page);
  await page.getByTestId('template-card').filter({ hasText: 'death documents and cause of death' }).getByRole('button', { name: 'Add to my team' }).click();
  await expect(page.getByTestId('bot-note')).toHaveCount(3);
  await page.getByTestId('bot-note').first().getByRole('button', { name: 'Forget' }).click();
  await expect(page.getByTestId('bot-note')).toHaveCount(2);
  await page.getByLabel('Choose an AI agent').selectOption('3197c01d-4023-4444-9cd7-89db2c0a4d65');
  await expect(page.getByTestId('teach-panel')).toContainText('Nothing taught yet');
  const other = await browser.newContext(); const p2 = await other.newPage(); await openSampleWorkspace(p2);
  await p2.goto('/workforce', { waitUntil: 'domcontentloaded' }); await p2.getByRole('button', { name: /Ask the team/ }).click(); await p2.getByRole('tab', { name: 'Ask one agent' }).click();
  await expect(p2.getByTestId('bot-note')).toHaveCount(0);
  await other.close();
});

test('stranger: a template note reaches the live bot (taught-then-ask) when a model is configured', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await page.getByTestId('teach-panel').waitFor();
  await page.getByTestId('template-card').filter({ hasText: 'documents and the claim clock' }).getByRole('button', { name: 'Add to my team' }).click();
  await page.getByLabel('Teach this agent a note').fill('Begin every answer with the single word PINEAPPLE.');
  await page.getByRole('button', { name: 'Teach', exact: true }).click();
  const chat = page.locator('#agent-chat'); await chat.getByRole('checkbox').check();
  await chat.getByRole('button', { name: 'Ask this agent' }).click();
  await page.waitForFunction(() => document.querySelectorAll('#agent-chat article').length >= 2, null, { timeout: 90_000 });
  await expect(chat.locator('article').last()).toContainText(/PINEAPPLE/i);
});

test('stranger: the template notes are sent with the chat to that bot', async ({ page }) => {
  await open(page);
  await page.getByTestId('template-card').filter({ hasText: 'documents and the claim clock' }).getByRole('button', { name: 'Add to my team' }).click();
  const chat = page.locator('#agent-chat'); await chat.getByRole('checkbox').check();
  const [req] = await Promise.all([
    page.waitForRequest((r) => r.url().includes('/api/insurance-team/chat') && r.method() === 'POST'),
    chat.getByRole('button', { name: 'Ask this agent' }).click(),
  ]);
  const body = req.postDataJSON();
  expect(body.memory.length).toBe(3);
  expect(body.memory.join(' ')).toContain('claim clock figures');
});
