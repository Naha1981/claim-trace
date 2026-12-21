import { test, expect, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// Verification cost optimisation page: fictional book, simulated providers.
// Request refs and IDs are fresh per run, so reruns against a persisted data folder stay valid.

/** A Luhn-valid, fictional 13-digit South African ID number. */
function fictionalId(): string {
  const body = `8${String(Math.floor(Math.random() * 1e11)).padStart(11, '0')}`;
  for (let d = 0; d <= 9; d++) {
    const s = body + d; let sum = 0;
    for (let i = 0; i < 13; i++) { let n = Number(s[12 - i]); if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; } sum += n; }
    if (sum % 10 === 0) return s;
  }
  throw Error('unreachable');
}
const uniq = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const API = '/api/verification-costs';

async function open(page: Page) {
  await page.goto('/verification-costs', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('verification-costs')).toBeVisible();
  await expect(page.getByTestId('vc-kpis')).toBeVisible();
}

test('page is in the menu, labelled fictional, and fits phone and desktop widths', async ({ page }) => {
  await open(page);
  await expect(page.getByText('Fictional policy book and simulated providers.')).toBeVisible();
  await expect(page.getByTestId('vc-legal')).toContainText('POPIA operator agreement');
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});

test('a live claim check routes real-time, a replay is not resent, and a bad checksum is never charged', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Run a check' }).click();
  await expect(page.getByTestId('vc-route')).toContainText('real-time');
  const id = fictionalId(); const ref = `E2E-${uniq()}`;
  await page.getByTestId('vc-id').fill(id); await page.getByTestId('vc-ref').fill(ref);
  await page.getByTestId('vc-run').click();
  await expect(page.getByTestId('vc-outcome')).toContainText('Done. Charged R 10');
  await page.getByTestId('vc-run').click();
  await expect(page.getByTestId('vc-outcome')).toContainText('Nothing was sent again');
  await page.getByTestId('vc-live').uncheck();
  await expect(page.getByTestId('vc-route')).toContainText('batch');
  await page.getByTestId('vc-id').fill(id.slice(0, 12) + String((Number(id[12]) + 1) % 10));
  await page.getByTestId('vc-ref').fill(`E2E-BAD-${uniq()}`);
  await page.getByTestId('vc-run').click();
  await expect(page.getByTestId('vc-outcome')).toContainText('fails its checksum. Not sent, not charged.');
  await expect(page.getByTestId('vc-recent')).toContainText(ref);
});

test('an uncertain timeout refuses a blind retry and a status check bills once', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Run a check' }).click();
  await page.getByTestId('vc-id').fill(fictionalId()); await page.getByTestId('vc-ref').fill(`E2E-TO-${uniq()}`);
  await page.getByTestId('vc-sim').selectOption('timeout_received');
  await page.getByTestId('vc-run').click();
  await expect(page.getByTestId('vc-outcome')).toContainText('Check status before any retry');
  await page.getByTestId('vc-retry').click();
  await expect(page.getByTestId('vc-error')).toContainText('Check status first');
  await page.getByTestId('vc-status-check').click();
  await expect(page.getByTestId('vc-outcome')).toContainText('billed once, not twice');
});

test('book sweep checks the death field at batch price and lists leads for a person to decide', async ({ page }) => {
  await open(page);
  await page.getByRole('tab', { name: 'Book sweep' }).click();
  await page.getByTestId('vc-size').fill('300');
  await page.getByTestId('vc-sweep').click();
  await expect(page.getByTestId('vc-sweep-result')).toBeVisible();
  await expect(page.getByTestId('vc-queue')).toBeVisible();
  await expect(page.getByText('A lead is not a finding.')).toBeVisible();
  await page.getByRole('tab', { name: 'Savings' }).click();
  await expect(page.getByTestId('vc-levers')).toContainText('Field minimisation');
  await page.getByRole('tab', { name: 'Ledger' }).click();
  await expect(page.getByTestId('vc-chain')).toContainText('Hash chain intact');
  expect(await page.getByTestId('vc-ledger').innerText()).not.toMatch(/\b\d{13}\b/);
});

/** Call the API from inside the page: same origin, same workspace cookie, as the app does. */
async function call(page: Page, method: string, url: string, role: string, body?: unknown) {
  return page.evaluate(async ({ method, url, role, body }) => {
    const r = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-nahashield-role': role, 'Idempotency-Key': crypto.randomUUID() }, body: body === undefined ? undefined : JSON.stringify(body) });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, ct, json: ct.includes('json') ? await r.json() : null, text: ct.includes('json') ? '' : (ct.includes('pdf') ? (await r.text()).slice(0, 5) : await r.text()) };
  }, { method, url, role, body });
}

test('roles: Finance reconciles invoices and edits rates; Forensics cannot; the CFO PDF downloads', async ({ page }) => {
  await open(page);
  // Fresh context = fresh workspace: create billable spend first (batch sweep + one real-time check).
  const sw = await call(page, 'POST', `${API}/sweeps`, 'head_of_forensics', { portfolio: 'funeral', size: 120 });
  expect(sw.status, JSON.stringify(sw.json)).toBe(200);
  const rt = await call(page, 'POST', `${API}/lookups`, 'head_of_forensics', { workflow: 'claim_check', id_number: fictionalId(), request_ref: `E2E-RT-${uniq()}`, reason_code: 'CLAIM_DEATH_CONFIRMATION', live_claim: true });
  expect(rt.json.status).toBe('completed');
  await page.reload(); await expect(page.getByTestId('vc-kpis')).toBeVisible();

  await page.getByRole('tab', { name: 'Invoices' }).click();
  await page.getByTestId('vc-sample-invoice').click();
  await expect(page.getByTestId('vc-csv')).toHaveValue(/^invoice_ref,provider_id,batch_ref/);
  await expect(page.getByTestId('vc-import')).toBeDisabled();
  await expect(page.getByText('Finance imports invoices.')).toBeVisible();
  const csv = await page.getByTestId('vc-csv').inputValue();
  expect(csv.trim().split('\n').length).toBe(3);
  const denied = await call(page, 'POST', `${API}/invoices`, 'head_of_forensics', { csv });
  expect(denied.status).toBe(403); expect(denied.json.code).toBe('ROLE_DENIED');

  await page.getByTestId('vc-view-as').selectOption('finance_cfo');
  await expect(page.getByTestId('vc-kpis')).toBeVisible();
  await page.getByRole('tab', { name: 'Run a check' }).click();
  await expect(page.getByTestId('vc-run')).toBeDisabled();
  await page.getByRole('tab', { name: 'Rate card' }).click();
  await page.getByTestId('vc-contract').fill(`MSA-E2E-${uniq()}`);
  await page.getByTestId('vc-add-rate').click();
  await expect(page.getByTestId('vc-rates')).toContainText('Contract MSA-E2E-');

  await page.getByRole('tab', { name: 'Invoices' }).click();
  await page.getByTestId('vc-csv').fill(csv);
  await page.getByTestId('vc-import').click();
  await expect(page.getByTestId('vc-matches')).toContainText('Extra inputs billed');
  await expect(page.getByTestId('vc-matches')).toContainText('Matched');
  await expect(page.getByText('Only matched, paid lines count as verified saving.')).toBeVisible();
  await page.getByRole('tab', { name: 'Savings' }).click();
  await expect(page.getByTestId('vc-verified')).not.toHaveText('R 0');

  for (const role of ['underwriter', 'compliance_dpo', 'legal_recoveries']) {
    const r = await call(page, 'GET', `${API}/overview`, role);
    expect(r.status).toBe(200); expect(r.json.actor_role).toBe(role);
  }
  const pdf = await call(page, 'GET', `${API}/report.pdf`, 'finance_cfo');
  expect(pdf.ct).toBe('application/pdf'); expect(pdf.text).toBe('%PDF-');
});
