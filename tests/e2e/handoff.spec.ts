import { test, expect, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

async function open(page: Page) {
  await page.goto('/workforce', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Ask the team/ }).click({ timeout: 20_000 }); await page.getByRole('tab', { name: 'Ask one agent' }).click();
  await expect(page.getByTestId('teach-panel')).toBeVisible({ timeout: 20_000 });
}
const chat = (p: Page) => p.locator('#agent-chat');

test('stranger: hand a reply to another specialist, you approve it, the receiver answers with a handoff label, and it survives reload', async ({ page }) => {
  test.setTimeout(150_000);
  await open(page);
  const sel = page.getByLabel('Choose an AI agent');
  await sel.selectOption({ label: 'Document Evidence Analyst' });
  await chat(page).getByRole('checkbox').check();
  await chat(page).getByRole('button', { name: 'Ask this agent' }).click();
  await expect(chat(page).locator('article')).toHaveCount(2, { timeout: 90_000 });
  await expect(page.getByTestId('handoff-control')).toHaveCount(1);
  await page.getByLabel('Hand this draft to another specialist').selectOption({ label: 'Estate & Benefit Authority Analyst' });
  await page.getByRole('button', { name: 'Hand off for review' }).click();
  await expect(page.getByTestId('handoff-note')).toContainText('Handed off from Document Evidence Analyst to Estate & Benefit Authority Analyst', { timeout: 90_000 });
  await expect(sel).toHaveValue('857f1d50-8f48-429a-8101-11178fb93bc0');
  await expect(chat(page).locator('article')).toHaveCount(2);
  await expect(chat(page).locator('article').first()).toContainText('Handed off from Document Evidence Analyst (you approved)');
  await chat(page).getByText('Show the draft that was handed off (unverified)').click();
  await expect(page.getByTestId('handoff-draft')).toContainText(/\S{3}/);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Ask the team/ }).click(); await page.getByRole('tab', { name: 'Ask one agent' }).click();
  await sel.selectOption({ label: 'Estate & Benefit Authority Analyst' });
  await expect(chat(page).locator('article').first()).toContainText('Handed off from Document Evidence Analyst');
});

test('stranger: the handoff request carries the draft, the sender and hop 1, and needs the fictional-data tick', async ({ page }) => {
  await open(page);
  await page.getByLabel('Choose an AI agent').selectOption({ label: 'Document Evidence Analyst' });
  await chat(page).getByRole('checkbox').check();
  await chat(page).getByRole('button', { name: 'Ask this agent' }).click();
  await expect(chat(page).locator('article')).toHaveCount(2, { timeout: 90_000 });
  await page.getByLabel('Hand this draft to another specialist').selectOption({ label: 'Consent & Insurable-Interest Analyst' });
  await chat(page).getByRole('checkbox').uncheck();
  await page.getByRole('button', { name: 'Hand off for review' }).click();
  await expect(chat(page).getByRole('alert')).toContainText('Tick "I am using fictional data only"');
  await chat(page).getByRole('checkbox').check();
  const [req] = await Promise.all([
    page.waitForRequest((r) => r.url().includes('/api/insurance-team/chat') && r.method() === 'POST'),
    page.getByRole('button', { name: 'Hand off for review' }).click(),
  ]);
  const b = req.postDataJSON();
  expect(b.handoff.hops).toBe(1);
  expect(b.handoff.from_agent_id).toBe('1616c155-c61f-4deb-8aa1-c59da05042f0');
  expect(b.handoff.text.length).toBeGreaterThan(10);
  expect(b.agent_id).toBe('3197c01d-4023-4444-9cd7-89db2c0a4d65');
});

test('stranger: the handoff stops after 3 in a row with a clear message', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page);
  const names = ['Document Evidence Analyst', 'Estate & Benefit Authority Analyst', 'Consent & Insurable-Interest Analyst', 'Claims SLA & Completeness Coordinator', 'Agent Remuneration Auditor'];
  await page.getByLabel('Choose an AI agent').selectOption({ label: names[0] });
  await chat(page).getByRole('checkbox').check();
  await chat(page).getByRole('button', { name: 'Ask this agent' }).click();
  await expect(chat(page).locator('article')).toHaveCount(2, { timeout: 90_000 });
  for (let h = 1; h <= 3; h++) {
    await page.getByLabel('Hand this draft to another specialist').last().selectOption({ label: names[h] });
    await page.getByRole('button', { name: 'Hand off for review' }).last().click();
    await expect(page.getByTestId('handoff-note')).toContainText('to ' + names[h], { timeout: 90_000 });
    await expect(chat(page).locator('article')).toHaveCount(2, { timeout: 30_000 });
  }
  await page.getByLabel('Hand this draft to another specialist').last().selectOption({ label: names[4] });
  await page.getByRole('button', { name: 'Hand off for review' }).last().click();
  await expect(chat(page).getByRole('alert')).toContainText('Handoff limit reached');
});
