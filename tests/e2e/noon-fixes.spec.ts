import { test, expect } from '@playwright/test';

// Noon-test defects, 30 Nov 2026: CSV upload, ledger stages, address labels and external map links. Synthetic data only.

const header = 'dataset_label,payment_id,claim_id,supplier_alias,invoice_ref,invoice_total_cents,approved_gross_cents,contractual_excess_cents,paid_cents,payment_date,notification_date,loss_date,required_documents,received_documents';
function sixMonthCsv(): string {
  const rows: string[] = [];
  for (let i = 0; i < 12; i++) {
    const month = String((i % 6) + 5).padStart(2, '0');
    const supplier = ['Highveld Dignity Funerals', 'Ubuntu Care Parlour', 'Mthatha Müller & Söhne', 'Sipho’s Ngwenya Funerals'][i % 4];
    rows.push(`SYNTHETIC / FICTIONAL TEST DATA,PAY-${2000 + i},CLM-${9100 + i},${supplier},INV-${i},5800000,6000000,500000,5800000,2026-${month}-14,2026-${month}-02,2026-${month}-01,death_certificate|claim_form,death_certificate|claim_form`);
  }
  return [header, ...rows].join('\n') + '\n';
}

test('/intake: a plain 12-row UTF-8 CSV chosen through the file input is read and imported', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/intake', { waitUntil: 'domcontentloaded' });
  const input = page.getByLabel('Upload claims file, PDF or scan');
  await expect(input).toBeVisible({ timeout: 20_000 });
  await input.setInputFiles({ name: 'six-month-claims.csv', mimeType: 'text/csv', buffer: Buffer.from(sixMonthCsv(), 'utf8') });
  await expect(page.getByRole('status').filter({ hasText: '12 rows imported' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Could not read the file from this device')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'What came in' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('/intake: a CSV with no data rows says so, not "could not read"', async ({ page }) => {
  await page.goto('/intake', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Upload claims file, PDF or scan').setInputFiles({ name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.from(header + '\n') });
  await expect(page.getByRole('alert')).toContainText('no data rows');
  await expect(page.getByRole('alert')).not.toContainText('Could not read');
});

test('/savings-ledger: Cash received is above zero and not below Bank reconciled', async ({ page }) => {
  await page.goto('/savings-ledger', { waitUntil: 'domcontentloaded' });
  const cash = page.locator('li:has(p:text-is("State 4"))');
  await expect(cash).toContainText('Cash received', { timeout: 20_000 });
  await expect(cash.locator('p').nth(2)).not.toHaveText(/^R\s0$/);
  await expect(cash.locator('p').nth(2)).toHaveText(/240\W000/);
  await expect(page.locator('li:has(p:text-is("State 5"))')).toContainText(/201\W500/);
});

test('/address-verification: simulated evidence is not called a Verified Fact, Google links shown', async ({ page }) => {
  await page.goto('/address-verification', { waitUntil: 'domcontentloaded' });
  await page.getByPlaceholder('Street address to verify').fill('1 Kotze Street, Constitution Hill, Johannesburg');
  await page.getByRole('button', { name: /Verify address/i }).click();
  await expect(page.getByTestId('external-map-links')).toBeVisible({ timeout: 30_000 });
  const link = page.getByRole('link', { name: /Open in Google Maps/ });
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=-?\d+\.\d+,-?\d+\.\d+$/);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);
  await expect(page.getByRole('link', { name: /Street View/ })).toHaveAttribute('href', /map_action=pano&viewpoint=/);
  await expect(page.getByText(/coverage gap/)).toBeVisible();
  const body = await page.locator('body').innerText();
  if (/SIMULATED/.test(body)) expect(body).toContain('not real imagery of the address');
  if (/SIMULATED/.test(body)) expect(body).not.toMatch(/image date [^\n]*Verified Fact/);
});
