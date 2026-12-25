import { test, expect } from '@playwright/test';

import { signIn, openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });
test('risk scores for the planted claim, agent and provider', async ({ page }) => {
  await page.goto('/checks',{waitUntil:'domcontentloaded'});
  for (const id of ['CLM-2026-00887','AGT-001','PRV-001']) await expect(page.getByTestId(`score-${id}`)).toBeVisible({timeout:30000});
  await expect(page.getByText('lead for review, not a finding').first()).toBeVisible();
  await expect(page.getByText('Innocent explanations to rule out first').first()).toBeVisible();
});
test('bank statement forensics and a real file fingerprint', async ({ page }) => {
  await page.goto('/checks',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Bank statement forensics'}).click();
  await expect(page.getByTestId('bank-findings')).toContainText('Consistent');
  await page.getByLabel('Sample statement').selectOption({index:1});
  await expect(page.getByTestId('bank-findings')).toContainText('Lead to check');
  await expect(page.getByTestId('bank-findings')).toContainText('Balance math');
  await page.getByLabel('Sample statement').selectOption({index:2});
  await expect(page.getByTestId('bank-findings')).toContainText('Data gap');
  await page.getByLabel('Choose a file').setInputFiles({name:'a.pdf',mimeType:'application/pdf',buffer:Buffer.from('abc')});
  await expect(page.getByTestId('file-result')).toContainText('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('class A B C totals, no double counting', async ({ page }) => {
  await page.goto('/checks',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:/Savings classes/}).click();
  const t=page.getByTestId('class-totals');
  await expect(t).toContainText('Class A');await expect(page.getByTestId('class-table')).toContainText('Not counted');
  await expect(t).toContainText(/creditable/i);
});
test('savings ledger: approve, reverse, freeze and sealed month', async ({ page }) => {
  await signIn(page, 'sipho@sample-insurer-a.test');
  await page.goto('/checks',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:/Savings approval/}).click();
  await page.getByRole('button',{name:'Add draft entry'}).click();
  await page.getByRole('button',{name:'Request approval'}).click();
  await page.getByRole('button',{name:'Approve',exact:true}).click();
  await expect(page.getByTestId('ledger-total')).toContainText('12');
  await page.getByRole('button',{name:'Reverse'}).click();
  await expect(page.getByTestId('ledger-msg')).toContainText('Write a reason');
  await page.getByLabel('Reason').fill('Wrong claim');
  await page.getByRole('button',{name:'Reverse'}).click();
  await expect(page.getByTestId('ledger-table')).toContainText('reversed');
  await page.getByRole('button',{name:'Freeze October 2026'}).click();
  await expect(page.getByTestId('ledger-total')).toContainText('frozen');
  await page.getByRole('button',{name:'Add draft entry'}).click();
  await expect(page.getByTestId('ledger-msg')).toContainText('frozen');
  await expect(page.getByTestId('ledger-audit').locator('li')).toHaveCount(5);
});
