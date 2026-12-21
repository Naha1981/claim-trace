import { test, expect } from '@playwright/test';
import { openSampleWorkspace } from './helpers';

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

test('value evidence opens from overview without removing the existing ledger or tools', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open evidence & value' }).click();
  await expect(page).toHaveURL(/\/value-evidence$/);
  await expect(page.getByRole('heading', { name: 'Evidence & value', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Actual recovered or protected value: not established' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download selected draft dossier' })).toHaveCount(0);
});
test('selected sample outcome yields a byte-verifiable draft, never a released proof statement', async ({ page }) => {
  await page.goto('/value-evidence');
  const list = page.getByRole('group', { name: 'Select a sample ledger entry' });
  await list.getByRole('button').filter({ hasText: 'Cash recovered' }).first().click();
  await expect(page.getByRole('heading', { name: 'Evidence still required' })).toBeVisible();
  const wait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download selected draft dossier' }).click();
  const file = await wait; expect(file.suggestedFilename()).toBe('claimtrace-value-evidence-SYNTHETIC-DRAFT.json');
  const envelope = JSON.parse(await fs.readFile((await file.path())!, 'utf8'));
  expect(envelope.payload_sha256).toBe(createHash('sha256').update(envelope.payload_json, 'utf8').digest('hex'));
  const payload = JSON.parse(envelope.payload_json); expect(payload.real_outcome_proven).toBe(false); expect(payload.release_authorised).toBe(false);
  expect(payload.classification).toBe('SYNTHETIC_DRAFT_NOT_RELEASED');
  expect(payload.required_outcome_evidence.every((r: { verification: string }) => r.verification === 'NOT_ESTABLISHED')).toBe(true);
  await expect(page.getByRole('status').filter({ hasText: 'Draft download requested' })).toBeVisible();
});
test('investigation journey keeps physical address, RICA SIM, agents and network accessible', async ({ page }) => {
  await page.goto('/value-evidence'); await page.getByRole('button', { name: 'Investigation team', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Investigation workflow' })).toBeVisible();
  for (const label of ['Maps & physical address', 'RICA & SIM checks', 'AI agents', 'Relationship graph']) await expect(page.getByRole('region', { name: 'Investigation workflow' }).getByRole('button', { name: label, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Maps & physical address', exact: true }).click();
  await expect(page).toHaveURL(/\/address-verification$/); await expect(page.getByRole('heading', { name: 'Address check', exact: true })).toBeVisible();
});
test('IT and Finance due diligence stays review-required rather than self-certified', async ({ page }) => {
  await page.goto('/value-evidence'); await page.getByRole('button', { name: 'IT & assurance', exact: true }).click();
  const checklist = page.getByRole('region', { name: 'Gatekeeper evidence checklist' });
  await expect(checklist.getByText('Review required · not assessed here', { exact: true })).toHaveCount(4);
  await expect(checklist).toContainText('restore tests'); await expect(checklist).toContainText('actual counsel review');
});
test('changing outcome category clears selected dossier and never displays backtests as live proof', async ({ page }) => {
  await page.goto('/value-evidence'); await page.getByRole('group', { name: 'Select a sample ledger entry' }).getByRole('button').first().click();
  await expect(page.getByRole('button', { name: 'Download selected draft dossier' })).toBeVisible();
  await page.getByLabel('Outcome type', { exact: true }).selectOption('not_an_outcome');
  await expect(page.getByRole('button', { name: 'Download selected draft dossier' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Start with one recorded outcome' })).toBeVisible();
});
test('phone and desktop layouts fit the viewport and remain keyboard navigable', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 950 }); await page.goto('/value-evidence');
    await expect(page.getByRole('heading', { name: 'Evidence & value', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'CFO & Finance', exact: true }).focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Investigation workflow' })).toBeVisible();
    await page.getByRole('group', { name: 'Select a sample ledger entry' }).getByRole('button').first().click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});
test('session change withholds previous selection until a fresh scoped server read arrives', async ({ page }) => {
  await page.goto('/value-evidence'); await page.getByRole('group', { name: 'Select a sample ledger entry' }).getByRole('button').first().click();
  await expect(page.getByRole('button', { name: 'Download selected draft dossier' })).toBeVisible();
  let resume!: () => void; const hold = new Promise<void>(resolve => { resume = resolve; });
  await page.route('**/api/state', async route => { await hold; await route.continue(); });
  await page.evaluate(() => window.dispatchEvent(new Event('ct-session')));
  await expect(page.getByRole('status').filter({ hasText: 'Reading the current server-authorised workspace' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download selected draft dossier' })).toHaveCount(0);
  resume(); await expect(page.getByRole('heading', { name: 'Start with one recorded outcome' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download selected draft dossier' })).toHaveCount(0);
});
test('an authenticated Finance actor is not denied by the forensics display role', async ({ page }) => {
  await page.route('**/api/state', async route => { const response = await route.fetch(); const body = await response.json(); body.active_actor.role = 'finance_cfo'; await route.fulfill({ response, json: body }); });
  await page.goto('/value-evidence');
  await expect(page.getByRole('group', { name: 'Select a sample ledger entry' })).toBeVisible();
  await expect(page.getByText(/Server actor role:/)).toContainText('Finance');
  await page.getByRole('group', { name: 'Select a sample ledger entry' }).getByRole('button').first().click();
  await expect(page.getByRole('button', { name: 'Download selected draft dossier' })).toBeVisible();
});
