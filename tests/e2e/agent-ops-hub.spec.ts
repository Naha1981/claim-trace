import { test, expect } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// Agent Operations Hub on fictional data. No sending, submitting or model calls.
test('hub: insurer bot needs a second person; browser task waits for approval and never submits', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/ai-agents/bots', { waitUntil: 'domcontentloaded' });
  // Sub-menu: New task · My agents · Needs you · Activity; each groups the existing areas.
  await expect(page.getByRole('tab', { name: 'My agents', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Bot builder', exact: true })).toHaveAttribute('aria-selected', 'true');

  // Build from a template; the same person cannot switch it on.
  await page.getByTestId('ao-template-letter-drafter').click();
  await page.getByTestId('ao-bot-create').click();
  await expect(page.getByTestId('ao-bot-activate').first()).toBeVisible();
  await page.getByTestId('ao-bot-activate').first().click();
  await expect(page.getByTestId('ao-error')).toContainText('different person');

  // A second person activates it.
  await page.getByTestId('ao-view-as').selectOption('compliance_dpo');
  await page.getByTestId('ao-bot-activate').first().click();
  await expect(page.getByTestId('ao-bots')).toContainText('Active');

  // A browser task queues for approval instead of running.
  await page.getByTestId('ao-view-as').selectOption('head_of_forensics');
  await page.getByRole('tab', { name: 'New task', exact: true }).click();
  await page.getByRole('tab', { name: 'Run an agent', exact: true }).click();
  await page.getByTestId('ao-agent').selectOption('browser_agent');
  await page.getByTestId('ao-input-query').fill('SYN Eternal Rest Funerals');
  await page.getByTestId('ao-dispatch').click();
  await expect(page.getByTestId('ao-task-detail')).toContainText('Needs approval');
  await expect(page.getByRole('button', { name: /submit/i })).toHaveCount(0);

  // A different approver signs it off; the audit chains stay verified.
  await page.getByRole('tab', { name: /Needs you/ }).click();
  await expect(page.getByTestId('ao-pending')).toHaveText('1');
  await page.getByTestId('ao-view-as').selectOption('legal_recoveries');
  await page.getByTestId('ao-approve').click();
  await expect(page.getByTestId('ao-pending')).toHaveText('0');
  await expect(page.getByText('Verified', { exact: true })).toHaveCount(2);

  // Scheduler jobs and research sources are visible in the same hub.
  await page.getByRole('tab', { name: 'Activity', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Running now', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('ao-jobs').locator('li')).toHaveCount(9);
  await page.getByRole('tab', { name: 'Research sources', exact: true }).click();
  await expect(page.getByTestId('ao-source-osint_worker')).toBeVisible();
  expect(errors).toEqual([]);
});
