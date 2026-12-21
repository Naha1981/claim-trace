import { test, expect, type Page } from '@playwright/test';
import { openSampleWorkspace } from './helpers';

import fs from 'node:fs';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

async function open(page: Page) {
  await page.goto('/workforce', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Ask the team/ }).click({ timeout: 20_000 }); await page.getByRole('tab', { name: 'Meeting notes' }).click();
  await expect(page.getByTestId('meeting-actions')).toBeVisible({ timeout: 20_000 });
}

test('stranger: the fictional example gives owners, due text as written, a decision and a question with line numbers', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Use a fictional example' }).click();
  await page.getByRole('button', { name: 'Find action points' }).click();
  const actions = page.getByTestId('meeting-action');
  await expect(actions).toHaveCount(4);
  await expect(actions.nth(0)).toContainText('Bongani');
  await expect(actions.nth(0)).toContainText('Due as said: by 15 December');
  await expect(actions.nth(1)).toContainText('Zanele');
  await expect(actions.nth(2)).toContainText('Due as said: today');
  await expect(actions.nth(3)).toContainText('Naledi');
  await expect(actions.nth(3)).toContainText('Due as said: not stated');
  await expect(page.getByTestId('meeting-decisions')).toContainText('escalate to the investigator lead');
  await expect(page.getByTestId('meeting-questions')).toContainText('Should we also escalate');
  await expect(actions.nth(0)).toContainText('Line 2');
});

test('stranger: a missing owner or date is shown as not stated, chatter gives none, and real identifiers are refused', async ({ page }) => {
  await open(page);
  const box = page.getByLabel('Fictional transcript');
  await box.fill('Action: confirm the issuer reply for SYN-CASE-02, nobody owns it yet.');
  await page.getByRole('button', { name: 'Find action points' }).click();
  await expect(page.getByTestId('meeting-action')).toContainText('owner not stated');
  await expect(page.getByTestId('meeting-action')).toContainText('Due as said: not stated');
  await box.fill('Thandi: Good morning everyone, lovely weather today.');
  await page.getByRole('button', { name: 'Find action points' }).click();
  await expect(page.getByTestId('meeting-result')).toContainText('None found');
  await box.fill('Sipho: please email me at bob@example.com about the form');
  await page.getByRole('button', { name: 'Find action points' }).click();
  await expect(page.getByTestId('meeting-error')).toContainText('Remove emails');
  await expect(page.getByTestId('meeting-result')).toHaveCount(0);
});

test('stranger: Download CSV gives a real file with the quote and line, and Copy as text reports what happened', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await open(page);
  await page.getByRole('button', { name: 'Use a fictional example' }).click();
  await page.getByRole('button', { name: 'Find action points' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), page.getByRole('button', { name: 'Download CSV' }).click()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  expect(dl.suggestedFilename()).toMatch(/^claimtrace-meeting-actions-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(csv.split('\n')[0]).toContain('"type","owner","item"');
  expect(csv).toContain('"action","Bongani"');
  expect(csv).toContain('"decision"');
  expect(csv.split('\n').length).toBe(7); // header + 4 actions + 1 decision + 1 question
  await page.getByRole('button', { name: 'Copy as text' }).click();
  await expect(page.getByTestId('meeting-copied')).toContainText(/Copied|blocked/);
});

test('stranger: nothing is sent to the server when reading a transcript', async ({ page }) => {
  await open(page);
  const calls: string[] = []; page.on('request', (r) => { if (r.method() === 'POST') calls.push(r.url()); });
  await page.getByRole('button', { name: 'Use a fictional example' }).click();
  await page.getByRole('button', { name: 'Find action points' }).click();
  await expect(page.getByTestId('meeting-action')).toHaveCount(4);
  expect(calls).toEqual([]);
});
