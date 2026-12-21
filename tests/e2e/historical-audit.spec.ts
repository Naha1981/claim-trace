import { test, expect } from '@playwright/test';
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });
test('resumable synthetic historical audit completes through the existing UI and offers server review packs', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(String(error)));
  await page.goto('/leakage', { waitUntil: 'domcontentloaded' });
  const section = page.getByRole('region', { name: 'Resumable historical audit' });
  await expect(section).toBeVisible();
  await section.getByLabel('Synthetic historical source', { exact: true }).setInputFiles({ name:'synthetic-year.csv', mimeType:'text/csv', buffer:Buffer.from('claim_ref,insured_id,amount,claim_date,status\nSYN-A,SYN-I,100.01,2026-01-05,paid\nSYN-B,SYN-I,200.02,2026-12-05,paid\n') });
  await expect(section.getByRole('button',{name:'Upload or resume audit'})).toBeDisabled();
  await section.getByRole('checkbox').check(); await section.getByRole('button',{name:'Upload or resume audit'}).click();
  await expect(section.getByRole('status')).toContainText('Audit completed.', { timeout:30000 });
  const id = await section.getByLabel('Saved historical audit ID').inputValue(); expect(id).toMatch(/^[0-9a-f-]{36}$/);
  const downloadEvent = page.waitForEvent('download'); await section.getByRole('button',{name:'Download server PDF review pack'}).click();
  const download = await downloadEvent; expect(download.suggestedFilename()).toContain('.pdf');
  await expect(section.getByRole('status')).toContainText('Not Finance signed.');
  await section.getByRole('button',{name:'Reload saved historical audit'}).click();
  await expect(section.getByRole('status')).toContainText('Audit completed.'); expect(errors).toEqual([]);
});
