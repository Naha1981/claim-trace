import { test, expect } from '@playwright/test';

import { SAMPLE as SEEDED_VALUE_ENTRIES } from '../../src/lib/engine/valueBoard';
import { signIn, resetLedger, openValueTab, openSampleWorkspace } from './helpers';
import { demoCsv } from '../../src/lib/engine/leakageEngine';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

// 54a9655 intentionally aligned the practice ledger with the workspace seed.
// Independently add bank-matched seed entries and this case's R30,000; never
// take the expected amount from the displayed board or production totals().
const seededBankCash = SEEDED_VALUE_ENTRIES.filter(e => e.kind === 'recovered' && e.bankMatched).reduce((sum, e) => sum + e.amount, 0);
const cashAfterSampleRecovery = seededBankCash + 30_000;
const boardCashLine = `Recovered (bank-matched only): R ${cashAfterSampleRecovery.toLocaleString('en-ZA')}`;

test('sample sign-in with MFA, RBAC and tenant isolation', async ({ page }) => {
  await page.goto('/tenant',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Password').fill('wrong'); await page.getByTestId('tenant-lab').getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('tenant-msg')).toContainText('Wrong email or password');
  await page.getByLabel('Email').fill('maria@sample-insurer-a.test');
  await page.getByLabel('Password').fill('Sample#2026'); await page.getByTestId('tenant-lab').getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Authenticator code').fill('000000'); await page.getByRole('button', { name: 'Verify code' }).click();
  await expect(page.getByTestId('tenant-msg')).toContainText('Wrong or expired code');
  const code = await page.getByTestId('sample-code').innerText();
  await page.getByLabel('Authenticator code').fill(code); await page.getByRole('button', { name: 'Verify code' }).click();
  await expect(page.getByTestId('signed-in')).toContainText('handler');
  await page.getByRole('button', { name: 'Approve savings' }).click();
  await expect(page.getByTestId('tenant-msg')).toContainText('denied');
  await page.getByRole('button', { name: 'Open claim' }).click();
  await expect(page.getByTestId('tenant-msg')).toContainText('another tenant');
  await expect(page.getByTestId('signed-in')).not.toContainText('B-CLM-101:');
  await expect(page.getByText('Denied: role handler cannot view the audit trail.')).toBeVisible();
});
test('connector panels, approval gate, cross-tool', async ({ page }) => {
  await page.goto('/connected-agents',{waitUntil:'domcontentloaded'});
  for (const k of ['gmail','calendar','whatsapp','drive','slack','teams','outlook','onedrive','salesforce','hubspot','jira','trello','notion']) {
    await page.getByTestId(`conn-${k}`).click(); await expect(page.getByTestId('conn-hits').locator('li').first()).toBeVisible();
  }
  await page.getByTestId('conn-gmail').click();
  await page.getByRole('button', { name: 'Hash attachment' }).first().click();
  await expect(page.getByTestId('vault')).toBeVisible();
  await page.getByRole('button', { name: /^Draft:/ }).click();
  await expect(page.getByTestId('drafts')).toContainText('awaiting approval');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByTestId('drafts')).toContainText('nothing sent');
  await page.getByRole('button', { name: 'Correlate' }).click();
  await expect(page.getByTestId('cross-out')).toContainText('Human review recommended');
});
test('browser agent: allow list, approval gates, never submits', async ({ page }) => {
  await page.goto('/browser-agent',{waitUntil:'domcontentloaded'});
  await expect(page.getByTestId('shots').locator('img')).toHaveCount(2); // two sample entries, never empty
  await expect(page.getByTestId('ba-log').locator('tbody tr')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Approve step 3' })).toBeDisabled();
  await page.getByRole('button', { name: 'Run step 1' }).click();
  await page.getByRole('button', { name: 'Run step 2' }).click();
  await expect(page.getByTestId('found')).toContainText('Eternal Rest Funeral Parlours');
  await page.getByRole('button', { name: 'Approve step 3' }).click();
  await page.getByRole('button', { name: 'Approve step 4' }).click();
  await expect(page.getByTestId('shots').locator('img')).toHaveCount(6);
  await expect(page.getByTestId('shots').locator('code').first()).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.getByTestId('step-4')).toContainText('Done');
  await expect(page.getByRole('button', { name: /submit/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'About this screen and safety' }).click();
  await expect(page.getByRole('dialog')).toContainText('never submits a form');
  await page.keyboard.press('Escape');
  await page.getByLabel('Site').fill('evil.example');
  await page.getByRole('button', { name: 'Run step 1' }).click();
  await expect(page.getByTestId('ba-msg')).toContainText('allow list');
});
test('value board: separate metrics, visitor blocked, dual finance sign-off, PPR clock with holidays', async ({ page }) => {
  await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await expect(page.getByTestId('m-flagged')).toContainText('80');
  await expect(page.getByTestId('verdict')).toContainText('would not pay for this yet');
  await openValueTab(page, 'Ledger');
  await expect(page.getByRole('button', { name: 'Finance sign-off V4' })).toBeDisabled();
  await expect(page.getByTestId('signin-needed')).toBeVisible();
  await signIn(page, 'maria@sample-insurer-a.test'); await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await openValueTab(page, 'Ledger');
  await expect(page.getByRole('button', { name: 'Finance sign-off V4' })).toBeDisabled();
  await signIn(page, 'sipho@sample-insurer-a.test'); await resetLedger(page);
  await page.getByRole('button', { name: 'Finance sign-off V4' }).click();
  await expect(page.getByTestId('verdict')).toContainText('V4');
  await expect(page.getByTestId('ledger')).toContainText('1 of 2 signatures');
  await expect(page.getByRole('button', { name: 'Finance sign-off V4' })).toBeVisible();
  await page.getByRole('button', { name: 'Finance sign-off V4' }).click();
  await expect(page.getByTestId('ledger')).toContainText('1 of 2 signatures');
  await signIn(page, 'finance@sample-insurer-a.test'); await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await openValueTab(page, 'Ledger');
  await page.getByRole('button', { name: 'Finance sign-off V4' }).click();
  await expect(page.getByTestId('verdict')).not.toContainText('V4');
  await expect(page.getByTestId('ledger')).toContainText('signed by 2');
  await expect(page.getByTestId('m-flagged')).toContainText('80');
  await openValueTab(page, 'Deadline clock');
  await page.getByLabel('Last document received').fill('2026-12-15'); await page.getByLabel('Today').fill('2026-12-15');
  await expect(page.getByTestId('ppr-out')).toContainText('2026-12-18');
  await page.getByLabel('Last document received').fill('2026-12-24'); await page.getByLabel('Today').fill('2026-12-24');
  await expect(page.getByTestId('ppr-out')).toContainText('2026-12-29');
});
test('light is the default, sign-in reaches the nav and gates approvals, lockout stops audit', async ({ page }) => {
  await signIn(page, 'finance@sample-insurer-a.test'); await resetLedger(page);
  await page.goto('/tenant',{waitUntil:'domcontentloaded'}); await page.getByRole('button', { name: 'Switch sample account' }).click();
  await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.goto('/tenant',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Email').fill('maria@sample-insurer-a.test');
  for (let i = 0; i < 5; i++) { await page.getByLabel('Password').fill('bad'); await page.getByTestId('tenant-lab').getByRole('button', { name: 'Sign in' }).click(); }
  await expect(page.getByTestId('tenant-msg')).toContainText('Locked');
  await expect(page.getByTestId('audit').locator('tbody tr')).toHaveCount(3);
  await page.reload();
  await page.getByLabel('Email').fill('maria@sample-insurer-a.test');
  await page.getByLabel('Password').fill('Sample#2026'); await page.getByTestId('tenant-lab').getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Authenticator code').fill(await page.getByTestId('sample-code').innerText()); await page.getByRole('button', { name: 'Verify code' }).click();
  await expect(page.getByTestId('signed-in')).toBeVisible();
  // Unified shell: the signed-in identity (name and role) sits in the sidebar foot.
  await expect(page.getByTestId('v2-user')).toContainText(/handler/i, { timeout: 15000 });
  await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await openValueTab(page, 'Ledger');
  await expect(page.getByRole('button', { name: 'Finance sign-off V4' })).toBeDisabled();
});
test('six-month retrospective in 5,000-row chunks with class A, B, C', async ({ page }) => {
  await page.goto('/retro-audit',{waitUntil:'domcontentloaded'});
  await page.getByRole('button', { name: 'Run the six-month audit' }).click();
  await expect(page.getByTestId('retro-out')).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId('retro-out')).toContainText('5,000');
  await expect(page.getByTestId('retro-classes')).toContainText('15%');
  await expect(page.getByTestId('retro-out')).toContainText('Protected R 0');
  await expect(page.getByTestId('retro-recall')).toContainText('of');
});
test('document forensics: sample edited PDF, dates, ID checksum, serial', async ({ page }) => {
  await page.goto('/document-forensics',{waitUntil:'domcontentloaded'});
  await page.getByRole('button', { name: 'Use the sample edited PDF' }).click();
  await expect(page.getByTestId('pdf-out')).toContainText(/Incremental updates: [1-9]/);
  await expect(page.getByTestId('pdf-out')).toContainText('SHA-256');
  await expect(page.getByTestId('date-findings')).toContainText('inconsistency to review');
  await expect(page.getByTestId('serial-findings')).toContainText('Innocent explanations');
  await expect(page.getByTestId('id-out')).toContainText('consistent');
  await page.getByLabel('ID number').fill('8001015009088');
  await expect(page.getByTestId('id-out')).toContainText('does not match');
  await expect(page.getByTestId('sig-findings')).toContainText('Innocent explanations');
});
test('dual sign-off is shared on the server across two browsers', async ({ browser }) => {
  test.setTimeout(120000);
  const a = await (await browser.newContext()).newPage(); await openSampleWorkspace(a); const b = await (await browser.newContext()).newPage(); await openSampleWorkspace(b);
  await signIn(a, 'sipho@sample-insurer-a.test'); await resetLedger(a);
  const id = 'V4';
  await a.getByRole('button', { name: `Finance sign-off ${id}` }).click();
  await expect(a.getByTestId('ledger')).toContainText('1 of 2 signatures');
  await signIn(b, 'finance@sample-insurer-a.test'); await b.goto('/value-board',{waitUntil:'domcontentloaded'});
  await expect(b.getByTestId('ledger')).toContainText('1 of 2 signatures');
  await openValueTab(b, 'Ledger');
  await b.getByRole('button', { name: `Finance sign-off ${id}` }).click();
  await expect(b.getByTestId('ledger')).toContainText('signed by 2');
  await expect(a.getByTestId('ledger')).toContainText('signed by 2', { timeout: 15000 });
  const c = await (await browser.newContext()).newPage(); await openSampleWorkspace(c); await signIn(c, 'lerato@sample-insurer-b.test'); await c.goto('/value-board',{waitUntil:'domcontentloaded'});
  await expect(c.getByTestId('ledger').locator('tbody tr')).toHaveCount(0);
});
test('acceptance map lists all 50 tests and claims no pass', async ({ page }) => {
  await page.goto('/acceptance',{waitUntil:'domcontentloaded'});
  await expect(page.getByTestId('acceptance').locator('tbody tr')).toHaveCount(50);
  await expect(page.getByText('It does not mark any test as passed')).toBeVisible();
});
test('SIM timing rules at the boundary, RICA match, mule rules, paid split', async ({ page }) => {
  await page.goto('/rule-checks',{waitUntil:'domcontentloaded'});
  await expect(page.getByTestId('sim-rules')).toContainText('Lead for review');
  await page.getByLabel('Bank change').fill('2026-10-04T10:01'); await page.getByLabel('Claim time').fill('2026-10-08T10:01');
  await page.getByLabel('SIM age').fill('30'); await page.getByLabel('Numbers', { exact: true }).fill('1');
  await expect(page.getByTestId('sim-rules')).not.toContainText('Lead for review');
  await page.getByRole('tab', { name: 'RICA' }).click(); await page.getByLabel('RICA address').fill('9 Hill St, Soweto');
  await expect(page.getByTestId('rica-out')).toContainText('Address: match');
  await page.getByRole('tab', { name: 'Mule accounts' }).click(); await expect(page.getByTestId('mule-rules')).toContainText('Lead for review');
  await page.getByLabel('Account age').fill('90'); await page.getByLabel('Credits').fill('4'); await page.getByLabel('Payers').fill('2');
  await page.getByRole('checkbox', { name: 'Paid out within 48 hours' }).uncheck();
  await expect(page.getByTestId('mule-rules')).not.toContainText('Lead for review');
  await page.getByRole('tab', { name: 'Payments' }).click(); await expect(page.getByTestId('split')).toContainText('Paid above approved');
});
test('every role signs in: handler, admin, finance, auditor, tenant B manager', async ({ page }) => {
  for (const [email, role, tenant] of [['maria@sample-insurer-a.test', 'handler', 'A'], ['admin@sample-insurer-a.test', 'admin', 'A'], ['finance@sample-insurer-a.test', 'finance', 'A'], ['thandi@sample-insurer-a.test', 'auditor', 'A'], ['lerato@sample-insurer-b.test', 'manager', 'B']]) {
    await signIn(page, email);
    await expect(page.getByTestId('signed-in')).toContainText(`Tenant ${tenant}`);
    await expect(page.getByTestId('signed-in')).toContainText(`role ${role}`);
    await page.getByLabel('Claim id').fill(tenant === 'A' ? 'B-CLM-101' : 'A-CLM-001'); await page.getByRole('button', { name: 'Open claim' }).click();
    await expect(page.getByTestId('tenant-msg')).toContainText('another tenant');
  }
});
test('wrong MFA code refused; retro export downloads a CSV', async ({ page }) => {
  await page.goto('/tenant',{waitUntil:'domcontentloaded'});
  await page.getByLabel('Email').fill('maria@sample-insurer-a.test');
  await page.getByLabel('Password').fill('Sample#2026'); await page.getByTestId('tenant-lab').getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Authenticator code').fill('123456'); await page.getByRole('button', { name: 'Verify code' }).click();
  await expect(page.getByTestId('tenant-msg')).toContainText('Wrong or expired code');
  await page.goto('/retro-audit',{waitUntil:'domcontentloaded'}); await page.getByRole('button', { name: 'Run the six-month audit' }).click();
  await expect(page.getByTestId('retro-out')).toBeVisible({ timeout: 30000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export candidates CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('claimtrace-retro-candidates.csv');
});
test('real file upload: a generated PDF is fingerprinted and scanned', async ({ page }) => {
  await page.goto('/document-forensics',{waitUntil:'domcontentloaded'});
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Producer (Test Editor)/CreationDate (D:20261001090000)/ModDate (D:20261002090000)>>endobj\n%%EOF\nx\n%%EOF\n');
  await page.getByLabel('Upload a PDF').setInputFiles({ name: 'uploaded.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(page.getByTestId('pdf-out')).toContainText('uploaded.pdf');
  await expect(page.getByTestId('pdf-out')).toContainText(/Incremental updates: [1-9]/);
  await expect(page.getByTestId('pdf-out').locator('code')).toHaveText(/[0-9a-f]{64}/);
});
test('case desk: filter, assign, note, hold, escalate, export', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Agent filter').selectOption('AG-07');
  await expect(page.getByTestId('cases').locator('tbody tr')).toHaveCount(1);
  await page.getByLabel('Agent filter').selectOption('all');
  await page.getByRole('button', { name: 'Add note C1' }).click();
  await expect(page.getByTestId('case-msg')).toContainText('Write a note first');
  await page.getByLabel('Case note').fill('Asked for bank letter');
  await page.getByRole('button', { name: 'Add note C1' }).click(); await page.getByRole('button', { name: 'Assign C1' }).click();
  await page.getByRole('button', { name: 'Hold C2' }).click(); await page.getByRole('button', { name: 'Escalate C3' }).click();
  await expect(page.getByTestId('cases')).toContainText('Asked for bank letter'); await expect(page.getByTestId('cases')).toContainText('Maria');
  await page.getByLabel('Status filter').selectOption('escalated');
  await expect(page.getByTestId('cases').locator('tbody tr')).toHaveCount(1);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export cases CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('claimtrace-cases.csv');
  const [d2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export network report CSV' }).click()]);
  expect(d2.suggestedFilename()).toBe('claimtrace-network-report.csv');
});
test('recovery desk: payment needs a bank ref, close only when recovered, write-off needs a reason', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Close recovery' }).click();
  await expect(page.getByTestId('rec-msg')).toContainText('fully recovered');
  await page.getByLabel('Bank reference').fill(''); await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByTestId('rec-msg')).toContainText('bank reference');
  await page.getByLabel('Bank reference').fill('BNK-1'); await page.getByLabel('Payment amount').fill('30000'); await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByTestId('rec-state')).toContainText('state recovered');
  await page.getByRole('button', { name: 'Close recovery' }).click();
  await expect(page.getByTestId('rec-state')).toContainText('state closed');
  await page.getByRole('button', { name: 'Write off', exact: true }).click();
  await expect(page.getByTestId('rec-msg')).toContainText('already closed');
});
test('death, murder-for-hire and consent rules; server board PDF', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Death, consent & property' }).click();
  await expect(page.getByTestId('death-rules')).toContainText('Lead for review');
  await page.getByLabel('Registry confirmed').check(); await page.getByLabel('Police report on file').check(); await page.getByLabel('Phone active after death').uncheck();
  await expect(page.getByTestId('death-rules')).not.toContainText('Lead for review');
  await expect(page.getByTestId('risk-rules')).toContainText('Death within 48 hours of policy issue');
  await page.getByLabel('Date and time of death').fill('2026-10-03T10:01');
  await expect(page.getByTestId('risk-rules').locator('tr', { hasText: 'within 48 hours' })).toContainText('Not triggered');
  await page.getByLabel('Consent on file').check(); await expect(page.getByTestId('risk-rules').locator('tr', { hasText: 'consent missing' })).toContainText('Not triggered');
  await page.getByRole('tab', { name: 'POPIA & integrations' }).click(); await expect(page.getByTestId('integ')).toContainText('Sample only, not connected');
  await page.getByRole('tab', { name: 'Cases & recovery' }).click(); await page.getByRole('button', { name: 'Download board PDF from the server' }).click();
  await expect(page.getByTestId('pdf-msg')).toContainText('Sign in at /tenant');
  await signIn(page, 'finance@sample-insurer-a.test'); await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download board PDF from the server' }).click()]);
  expect(dl.suggestedFilename()).toBe('claimtrace-board-report.pdf');
  const fs = await import('node:fs'); const buf = fs.readFileSync(await dl.path()!); expect(buf.subarray(0, 5).toString()).toBe('%PDF-'); expect(buf.length).toBeGreaterThan(1500);
});
test('property existence rules: radius, imagery, vacant land, rural safeguard', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Death, consent & property' }).click();
  const row = (t: string) => page.getByTestId('prop-rules').locator('tr', { hasText: t });
  await expect(row('more than 50 m')).toContainText('Lead for review'); await expect(row('older than 24')).toContainText('Lead for review');
  await page.getByLabel('Footprint distance').fill('50'); await page.getByLabel('Imagery age').fill('24');
  await expect(page.getByTestId('prop-rules')).not.toContainText('Lead for review');
  await page.getByLabel('Land use').selectOption('farm'); await page.getByLabel('Building found').uncheck();
  await expect(page.getByTestId('prop-rules')).toContainText('safeguard applies'); await expect(page.getByTestId('prop-rules')).not.toContainText('Lead for review');
  await page.getByLabel('Land use').selectOption('vacant'); await expect(row('vacant land')).toContainText('Lead for review');
});
test('one-click sample PDF and photo uploads, hashes shown', async ({ page }) => {
  await page.goto('/document-forensics', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Upload the sample PDF file' }).click();
  await expect(page.getByTestId('pdf-out')).toContainText('claim-sample-edited.pdf'); await expect(page.getByTestId('pdf-out')).toContainText(/Incremental updates: [1-9]/);
  await page.getByRole('button', { name: 'Upload the sample photo file' }).click();
  await expect(page.getByTestId('photo-hash-out').locator('code')).toHaveText(/^[0-9a-f]{64}$/);
  await page.getByLabel('Upload a photo').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from('abc') });
  await expect(page.getByTestId('photo-hash-out')).toContainText('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('session expiry is enforced by the server', async ({ page }) => {
  await signIn(page, 'maria@sample-insurer-a.test');
  await page.getByRole('button', { name: 'Check my session' }).click(); await expect(page.getByTestId('tenant-msg')).toContainText('Session is valid');
  await page.getByRole('button', { name: 'Expire my session now (demo)' }).click();
  await expect(page.getByTestId('tenant-msg')).toContainText('Session expired on the server');
  await page.getByRole('button', { name: 'Check my session' }).click();
  await expect(page.getByTestId('tenant-msg')).toContainText('Session expired');
  await expect(page.getByLabel('Email')).toBeVisible();
});
test('POPIA sample controls: masking, consent, requests, breach alert', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'POPIA & integrations' }).click();
  const out = page.getByTestId('pii-out'); await expect(out).toContainText('Masked: Call Thandi'); await expect(out).not.toContainText('8001015009088'); await expect(out).not.toContainText('0821234567'); await expect(out).not.toContainText('thandi@example.com');
  await expect(page.getByTestId('consent-out')).toContainText('No consent recorded'); await page.getByLabel('Claimant consent').check(); await expect(page.getByTestId('consent-out')).toContainText('Consent captured');
  await page.getByRole('button', { name: 'Log deletion request' }).click(); await expect(page.getByTestId('dsr')).toContainText('Deletion request logged');
  await page.getByRole('button', { name: 'Simulate a breach alert' }).click(); await expect(page.getByTestId('breach')).toContainText('Nothing was sent');
});
test('freeze raises a ledger alert in the header, one-click note, recovery close and write-off, wrong code, PDF contents', async ({ page }) => {
  await signIn(page, 'sipho@sample-insurer-a.test');
  await page.goto('/checks', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('ledger-alert-badge')).toContainText('0');
  await page.getByRole('button', { name: /Savings approval/ }).click();
  await page.getByRole('button', { name: 'Add draft entry' }).click(); await page.getByRole('button', { name: 'Request approval' }).click(); await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('button', { name: 'Freeze October 2026' }).click();
  await expect(page.getByTestId('ledger-alert-badge')).toContainText('1');
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Add sample note C2' }).click(); await expect(page.getByTestId('cases')).toContainText('Sample note: asked claimant for bank letter');
  await page.getByRole('button', { name: 'Sample: pay the rest' }).click(); await page.getByRole('button', { name: 'Close recovery' }).click();
  await expect(page.getByTestId('rec-state')).toContainText('state closed');
  await page.getByRole('button', { name: 'Start a new sample recovery' }).click(); await page.getByRole('button', { name: 'Sample: write off with a reason' }).click();
  await expect(page.getByTestId('rec-state')).toContainText('state written_off'); await expect(page.getByTestId('rec-log')).toContainText('not recovered');
  await page.getByRole('button', { name: 'Download board PDF from the server' }).click();
  await expect(page.getByTestId('pdf-contents')).toContainText('Finance statement'); await expect(page.getByTestId('pdf-contents')).toContainText('Finance-approved value');
  await page.goto('/tenant', { waitUntil: 'domcontentloaded' }); await page.getByRole('button', { name: 'Switch sample account' }).click();
  await page.getByLabel('Email').fill('maria@sample-insurer-a.test'); await page.getByLabel('Password').fill('Sample#2026'); await page.getByTestId('tenant-lab').getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Try a wrong code (sample)' }).click();
  await expect(page.getByTestId('tenant-msg')).toContainText('Wrong or expired code');
});
test('staged-incident indicators on /rule-checks: leads, data gaps, named decider', async ({ page }) => {
  await page.goto('/rule-checks', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Staged incident' }).click();
  const t = page.getByTestId('staged-rules'); const row = (x: string) => t.locator('tr', { hasText: x });
  await expect(row('more than 6 hours')).toContainText('Lead for review'); await expect(row('more than 5 km')).toContainText('Lead for review'); await expect(row('vehicle damage')).toContainText('Lead for review');
  await expect(t).toContainText('Senior claims investigator'); await expect(t).toContainText('Innocent explanation'.replace('Innocent explanation', 'Innocent'));
  await page.getByLabel('Body to phone km').fill(''); await page.getByLabel('Injury fit').selectOption('unknown'); await page.getByLabel('Cover days').fill('');
  await expect(row('last phone or SIM')).toContainText('Data gap'); await expect(row('vehicle damage')).toContainText('Data gap'); await expect(row('Cover started')).toContainText('Data gap');
  await expect(row('last phone or SIM')).not.toContainText('Lead for review');
  await page.getByLabel('Accident time').fill('2026-10-03T08:00'); await expect(row('more than 6 hours')).toContainText('Not triggered');
});
test('recovery desk closing posts to the shared ledger, so the board PDF and value board agree', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Sample: pay the rest' }).click(); await page.getByRole('button', { name: 'Close recovery' }).click();
  await expect(page.getByTestId('ledger-post')).toContainText('Not posted to the shared ledger');
  await signIn(page, 'sipho@sample-insurer-a.test'); await resetLedger(page);
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Sample: pay the rest' }).click(); await page.getByRole('button', { name: 'Close recovery' }).click();
  await expect(page.getByTestId('ledger-post')).toContainText('Posted to the shared ledger');
  await page.getByRole('button', { name: 'Download board PDF from the server' }).click();
  await expect(page.getByTestId('pdf-contents')).toContainText(boardCashLine);
  await page.goto('/value-board', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('m-recovered')).toContainText(cashAfterSampleRecovery.toLocaleString('en-ZA'));
  const posted = page.getByTestId('ledger').locator('tbody tr').filter({ has: page.locator('td').filter({ hasText: /^R-CLM-2026-00412$/ }) });
  await expect(posted).toHaveCount(1);
  await expect(posted).toContainText('30 000');
  await expect(posted).toContainText('0 of 2 signatures');
  await expect(posted).toContainText('matched');
  await expect(page.getByTestId('ledger')).toContainText('CLM-2026-00412');
  await expect(page.getByTestId('ledger')).toContainText('R-CLM-2026-00412');
});
test('typed case note saves; tenant freeze raises a ledger alert', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Case note').pressSequentially('Called the family');
  await page.getByRole('button', { name: 'Add note C1' }).click();
  await expect(page.getByTestId('cases')).toContainText('Called the family');
  await signIn(page, 'sipho@sample-insurer-a.test');
  await expect(page.getByTestId('ledger-alert-badge')).toContainText('0');
  await page.getByRole('button', { name: 'Freeze month' }).click();
  await expect(page.getByTestId('ledger-alert-badge')).toContainText('1');
});
test('recovery desk state survives a reload and matches the board', async ({ page }) => {
  await signIn(page, 'sipho@sample-insurer-a.test'); await resetLedger(page);
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByTestId('rec-state')).toContainText('state part_paid');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('rec-state')).toContainText('recovered R 10', { timeout: 15000 }); await expect(page.getByTestId('rec-state')).toContainText('state part_paid');
  await page.getByRole('button', { name: 'Sample: pay the rest' }).click(); await page.getByRole('button', { name: 'Close recovery' }).click();
  await expect(page.getByTestId('ledger-post')).toContainText('Posted to the shared ledger');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('rec-state')).toContainText('state closed', { timeout: 15000 }); await expect(page.getByTestId('rec-state')).toContainText(/recovered R\s*30\D?000/);
  await expect(page.getByTestId('rec-log')).toContainText('Closed after full bank-matched recovery');
  await page.goto('/value-board', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('m-recovered')).toContainText(cashAfterSampleRecovery.toLocaleString('en-ZA'));
  const posted = page.getByTestId('ledger').locator('tbody tr').filter({ has: page.locator('td').filter({ hasText: /^R-CLM-2026-00412$/ }) });
  await expect(posted).toHaveCount(1);
  await expect(posted).toContainText('30 000');
  await expect(posted).toContainText('0 of 2 signatures');
  await expect(posted).toContainText('matched');
  await expect(page.getByTestId('ledger')).toContainText('R-CLM-2026-00412');
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Download board PDF from the server' }).click();
  await expect(page.getByTestId('pdf-contents')).toContainText(boardCashLine);
});
test('Alerts bell counts a ledger freeze and lists it; integration auditor shows keys and quotas on the connectors page', async ({ page }) => {
  await page.goto('/connected-agents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('integ')).toContainText('Sample only, not connected'); await expect(page.getByTestId('integ')).toContainText('None');
  await signIn(page, 'sipho@sample-insurer-a.test');
  const bell = page.getByTestId('header-anomaly-alert-badge'); const before = Number((await bell.innerText()).trim());
  await page.getByRole('button', { name: 'Freeze month' }).click();
  await expect(bell).toHaveText(String(before + 1));
  await page.getByTestId('header-anomaly-alert-button').click();
  await expect(page.getByTestId('bell-ledger-alerts')).toContainText('Freeze month');
  await page.getByRole('button', { name: 'Clear ledger alerts' }).click();
  await expect(bell).toHaveText(String(before));
});
test('voice: typed high-risk command explains itself, nothing runs, Open lands on Claims Intelligence', async ({ page }) => {
  await page.goto('/voice', { waitUntil: 'domcontentloaded' });
  await page.getByLabel(/Your command/i).fill('show high risk claims');
  await page.getByRole('button', { name: 'Check command' }).click();
  await expect(page.getByText(/Nothing runs until you press Open/)).toBeVisible();
  await page.getByRole('link', { name: /^Open /i }).first().click();
  await expect(page).toHaveURL(/\/manager/, { timeout: 20000 });
});
test('PPR boundary cases, rule-hit view and graph lead export', async ({ page }) => {
  await page.goto('/value-board', { waitUntil: 'domcontentloaded' });
  // The boundary table sits in the Deadline clock tab to keep the page short.
  await openValueTab(page, 'Deadline clock');
  const rows = page.getByTestId('ppr-cases');
  const due = async (d: string) => rows.locator('tr', { hasText: d }).first().locator('td').last().innerText();
  expect(await due('2026-12-15')).toBe('2026-12-18');
  expect(await due('2026-12-24')).toBe('2026-12-29');
  expect(await due('2026-12-31')).toBe('2027-01-05');
  expect(await due('2026-11-27')).toBe('2026-12-01');
  // Unified shell: open a claim from Claims & cases, the workspace shows the rule-hit summary.
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  await page.locator('a[href*="/case-workspace?claim="]').first().click();
  await expect(page).toHaveURL(/case-workspace\?claim=/, { timeout: 20000 });
  await expect(page.getByTestId('rule-hits')).toContainText('not a probability', { timeout: 20000 });
  await expect(page.getByTestId('rule-hits')).toContainText('of 5 sample rules');
});
test('graph leads export to CSV', async ({ page }) => {
  await page.goto('/network', { waitUntil: 'domcontentloaded' });
  const dl = page.waitForEvent('download');
  await page.getByTestId('graph-export').click();
  const f = await dl; expect(f.suggestedFilename()).toBe('graph-leads-sample.csv');
  await expect(page.getByTestId('graph-export-msg')).toContainText(/Downloaded graph-leads-sample.csv, \d+ rows/);
  await expect(page.getByRole('link', { name: /save the file here/ })).toBeVisible();
});
test('the voice page can open a microphone stream (fake audio device); speech recognition itself is not proven here', async ({ baseURL }) => {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    const ctx = await browser.newContext({ permissions: ['microphone'], baseURL });
    const page = await ctx.newPage(); await openSampleWorkspace(page);
    await page.goto('/voice', { waitUntil: 'domcontentloaded' });
    const n = await page.evaluate(async () => { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); const c = st.getAudioTracks().length; st.getTracks().forEach(t => t.stop()); return c; });
    expect(n).toBeGreaterThan(0);
    await expect(page.getByLabel(/Your command/i)).toBeVisible();
  } finally { await browser.close(); }
});
test('board PDF and Finance statement from the value board; duplicate-rule view; journey; worked example tie-out', async ({ page }) => {
  await signIn(page, 'maria@sample-insurer-a.test'); await page.goto('/value-board', { waitUntil: 'domcontentloaded' });
  await openValueTab(page, 'Board pack');
  const dl = page.waitForEvent('download');
  await page.getByTestId('board-pdf-btn').click(); await dl;
  await expect(page.getByTestId('board-pdf-msg')).toContainText('made by the server');
  await expect(page.getByTestId('finance-statement')).toContainText(/R/);
  await page.goto('/leakage', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('dup-rules')).toContainText('Cross-insurer matching');
  await expect(page.getByTestId('dup-rules')).toContainText('Locked');
  await page.goto('/tenant', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('journey')).toContainText('board PDF and Finance statement');
  await page.goto('/map-check', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('sample-address').click();
  await expect(page.getByPlaceholder('Street address to verify')).toHaveValue('1 Adderley Street, Cape Town');
  await page.goto('/see-worked-case-example', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('worked-tie')).toContainText('designed worked example');
});
test('audit actor is the signed-in user, journey is on the first screen, sidebar pages never show the previous body, real file chooser works', async ({ page }) => {
  await page.goto('/tenant', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('journey')).toBeVisible();
  await signIn(page, 'finance@sample-insurer-a.test');
  await expect(page.getByTestId('journey')).toBeVisible();
  await page.goto('/rand-found', { waitUntil: 'domcontentloaded' });
  const resp = page.waitForResponse(r => r.url().includes('/api/audit/export-pdf') && r.request().method() === 'POST');
  await page.getByRole('button', { name: /Export PDF statement/ }).click();
  const j = await (await resp).json();
  expect(j.actor_display_name).toContain('Fatima');
  expect(JSON.stringify(j)).not.toContain('usr_forensics_01');
  await page.goto('/manager', { waitUntil: 'domcontentloaded' });
  const present = { chat: () => page.getByRole('heading', { name: 'One question, several bots answer' }), voice: () => page.getByLabel(/Your command/i) };
  // Unified sidebar: AI workforce is a primary destination.
  await page.getByTestId('v2-nav-ai').click();
  await expect(page).toHaveURL(/\/ai-agents$/);
  // AI agents opens on its Step 10 landing inside Admin & Connections (one surface, no second page).
  await expect(page.getByTestId('v2-ai-workforce')).toBeVisible();
  await page.getByTestId('assistant-admin').click();
  await expect(page).toHaveURL(/\/ai-agents\/team$/);
  await page.getByRole('tab', { name: 'Run an agent', exact: true }).click();
  await page.getByRole('button', { name: 'Team chat', exact: true }).click();
  await expect(page).toHaveURL(/\/ai-agents\/chat$/); await expect(present.chat()).toBeVisible(); await expect(present.voice()).toHaveCount(0);
  await page.goto('/voice', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/voice/); await expect(present.voice()).toBeVisible(); await expect(present.chat()).toHaveCount(0);
  // SIM swap & RICA is a supporting check inside Case Workspace; it opens by its own URL.
  await page.goto('/sim-rica', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/sim-rica/); await expect(present.voice()).toHaveCount(0); await expect(present.chat()).toHaveCount(0);
  await page.goto('/intake', { waitUntil: 'domcontentloaded' });
  // Unified import screen: the drop area's Choose-a-file control opens the real chooser.
  const fc = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a file' }).click();
  await (await fc).setFiles({ name: 'chooser.csv', mimeType: 'text/csv', buffer: Buffer.from('claim_id,amount\nC1,100\n') });
  await expect(page.getByText(/chooser\.csv/).first()).toBeVisible({ timeout: 15000 });
});
test('found address shows a SHA-256 evidence record and a street-level photo link', async ({ page }) => {
  await page.goto('/map-check', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('sample-address').click();
  await page.getByRole('button', { name: 'Verify address' }).click();
  await expect(page.getByTestId('geocode-sha')).toContainText(/sha256: [0-9a-f]{64}/, { timeout: 40000 });
  await expect(page.getByRole('link', { name: /street-level photos on Mapillary/ })).toBeVisible();
});
test('worked example: net return is 534% and the net benefit build is shown', async ({ page }) => {
  await page.goto('/see-worked-case-example', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/534% net return/)).toBeVisible();
  await expect(page.getByText(/434%/)).toHaveCount(0);
  await expect(page.getByTestId('net-build')).toContainText('verified value');
});
test('spoken command: a recorded wav through the fake microphone is transcribed on-device, shown as text, and Open lands on the page', async ({ baseURL }) => {
  test.skip(!process.env.CT_SPOKEN, 'On-device speech proof is opt-in (CT_SPOKEN=1): the Vosk model load needs more memory than small CI runners have, and the recognised text from the synthetic wav is not yet stable.');
  test.setTimeout(150000);
  const { chromium } = await import('@playwright/test');
  const wav = new URL('../fixtures/say-open-documents.wav', import.meta.url).pathname;
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--disable-dev-shm-usage', `--use-file-for-fake-audio-capture=${wav}`] });
  try {
    const ctx = await browser.newContext({ permissions: ['microphone'], baseURL });
    const page = await ctx.newPage(); await openSampleWorkspace(page);
    await page.goto('/voice', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /listen|speak|microphone/i }).first().click();
    await expect(page.getByLabel(/Your command/i)).toHaveValue(/document/i, { timeout: 120000 });
    console.log('TRANSCRIBED:', await page.getByLabel(/Your command/i).inputValue());
    await page.getByRole('button', { name: 'Check command' }).click();
    await expect(page.getByRole('link', { name: /^Open /i }).first()).toBeVisible();
    await page.getByRole('link', { name: /^Open /i }).first().click();
    await expect(page).not.toHaveURL(/\/voice$/, { timeout: 20000 });
  } finally { await browser.close(); }
});
test('leakage page: a real chooser upload of the sample claims file renders results, even when File.text() never settles, and when only an input event fires', async ({ page }) => {
  await page.addInitScript(() => { File.prototype.text = () => new Promise(() => {}); });
  await page.goto('/leakage', { waitUntil: 'domcontentloaded' });
  const fc = page.waitForEvent('filechooser');
  await page.getByLabel('Upload claims file').click();
  await (await fc).setFiles({ name: 'my-38-claims.csv', mimeType: 'text/csv', buffer: Buffer.from(demoCsv(), 'utf8') });
  await expect(page.getByText(/38 claims/).first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByText('Analysing claims file...')).toHaveCount(0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByLabel('Upload claims file').evaluate((el: HTMLInputElement) => {
    const dt = new DataTransfer(); dt.items.add(new File(['claim_id,insured,amount\nA1,X,100\n'], 'tiny.csv', { type: 'text/csv' }));
    el.files = dt.files; el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.getByText('Analysing claims file...')).toHaveCount(0, { timeout: 30000 });
});
test('leakage page: a chooser file whose text() and FileReader fail with NotFoundError is still read (as Intake does) and analysed', async ({ page }) => {
  await page.addInitScript(() => {
    const nf = () => new DOMException('A requested file or directory could not be found at the time an operation was processed.', 'NotFoundError');
    File.prototype.text = () => Promise.reject(nf());
    FileReader.prototype.readAsText = function () { setTimeout(() => { Object.defineProperty(this, 'error', { value: nf() }); this.dispatchEvent(new ProgressEvent('error')); }, 0); };
  });
  await page.goto('/leakage', { waitUntil: 'domcontentloaded' });
  const fc = page.waitForEvent('filechooser');
  await page.getByLabel('Upload claims file').click();
  await (await fc).setFiles({ name: 'fresh-38-claims.csv', mimeType: 'text/csv', buffer: Buffer.from(demoCsv(), 'utf8') });
  await expect(page.getByText(/38 claims/).first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/Could not read this file/)).toHaveCount(0);
});
test('leakage page: a chooser file that can be read only once is read once (no parallel or repeated reads) and analysed', async ({ page }) => {
  await page.addInitScript(() => {
    const nf = () => new DOMException('A requested file or directory could not be found at the time an operation was processed.', 'NotFoundError');
    const used = new WeakSet<Blob>();
    const take = (b: Blob) => { if (used.has(b)) return false; used.add(b); return true; };
    const ab = Blob.prototype.arrayBuffer, tx = Blob.prototype.text, ra = FileReader.prototype.readAsText;
    Blob.prototype.arrayBuffer = function () { return take(this) ? ab.call(this) : Promise.reject(nf()); };
    Blob.prototype.text = function () { return take(this) ? tx.call(this) : Promise.reject(nf()); };
    FileReader.prototype.readAsText = function (b: Blob) { if (take(b)) return ra.call(this, b); setTimeout(() => { Object.defineProperty(this, 'error', { value: nf() }); this.dispatchEvent(new ProgressEvent('error')); }, 0); };
  });
  await page.goto('/leakage', { waitUntil: 'domcontentloaded' });
  const fc = page.waitForEvent('filechooser');
  await page.getByLabel('Upload claims file').click();
  await (await fc).setFiles({ name: 'once-38-claims.csv', mimeType: 'text/csv', buffer: Buffer.from(demoCsv(), 'utf8') });
  await expect(page.getByText(/38 claims/).first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/Could not read this file/)).toHaveCount(0);
});
test('leakage page: when every read of the chosen file fails, the banner names each step and error, and the console logs it', async ({ page }) => {
  const logged: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') logged.push(m.text()); });
  await page.addInitScript(() => {
    const nf = () => new DOMException('gone', 'NotFoundError');
    Blob.prototype.arrayBuffer = () => Promise.reject(nf());
    Blob.prototype.text = () => Promise.reject(nf());
    FileReader.prototype.readAsArrayBuffer = function () { setTimeout(() => { Object.defineProperty(this, 'error', { value: nf() }); this.dispatchEvent(new ProgressEvent('error')); }, 0); };
  });
  await page.goto('/leakage', { waitUntil: 'domcontentloaded' });
  const fc = page.waitForEvent('filechooser');
  await page.getByLabel('Upload claims file').click();
  await (await fc).setFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') });
  const alert = page.getByRole('alert').filter({ hasText: /Could not read this file/ });
  await expect(alert).toContainText('Blob.arrayBuffer: NotFoundError');
  await expect(alert).toContainText('FileReader.readAsArrayBuffer: NotFoundError');
  await expect(alert).toContainText('Blob.text: NotFoundError');
  await expect.poll(() => logged.some((l) => /file read failed/i.test(l))).toBe(true);
});
test('leakage page: a file set with CDP DOM.setFileInputFiles (path on disk), page opened first, is read and analysed', async ({ page }) => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const file = path.join(os.tmpdir(), `cdp-38-claims-${Date.now()}.csv`);
  fs.writeFileSync(file, demoCsv(), 'utf8');
  await page.goto('/leakage', { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Upload claims file')).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: 1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[aria-label="Upload claims file"]' });
  await cdp.send('DOM.setFileInputFiles', { files: [file], nodeId });
  await page.getByLabel('Upload claims file').dispatchEvent('change');
  await expect(page.getByText(/38 claims/).first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/Could not read/)).toHaveCount(0);
  fs.unlinkSync(file);
});
test('leakage page: a file that is unreadable at first (size 0, NotFoundError) but readable a moment later is read on retry', async ({ page }) => {
  const attempts: string[] = [];
  page.on('console', (m) => { if (/file read attempt/.test(m.text())) attempts.push(m.text()); });
  await page.addInitScript(() => {
    const nf = () => new DOMException('A requested file or directory could not be found at the time an operation was processed.', 'NotFoundError');
    const born = Date.now();
    const ab = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = function () { return Date.now() - born < 0 || (window as unknown as { __firstDone?: number }).__firstDone === undefined && ((window as unknown as { __firstDone?: number }).__firstDone = 1, true) ? Promise.reject(nf()) : ab.call(this); };
    Blob.prototype.text = () => Promise.reject(nf());
    FileReader.prototype.readAsArrayBuffer = function () { setTimeout(() => { Object.defineProperty(this, 'error', { value: nf() }); this.dispatchEvent(new ProgressEvent('error')); }, 0); };
  });
  await page.goto('/leakage', { waitUntil: 'domcontentloaded' });
  const fc = page.waitForEvent('filechooser');
  await page.getByLabel('Upload claims file').click();
  await (await fc).setFiles({ name: 'late-38-claims.csv', mimeType: 'text/csv', buffer: Buffer.from(demoCsv(), 'utf8') });
  await expect(page.getByText(/38 claims/).first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByText(/Could not read/)).toHaveCount(0);
  expect(attempts.length).toBeGreaterThanOrEqual(2);
});
test('leakage page: input and change events carrying different File objects start only one read', async ({ page }) => {
  const attempts: string[] = [];
  page.on('console', (m) => { if (/file read attempt/.test(m.text())) attempts.push(m.text()); });
  await page.goto('/leakage', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Upload claims file').evaluate((el: HTMLInputElement, csv: string) => {
    const mk = (t: number) => { const dt = new DataTransfer(); dt.items.add(new File([csv], 'two-events.csv', { type: 'text/csv', lastModified: t })); el.files = dt.files; };
    mk(1000); el.dispatchEvent(new Event('input', { bubbles: true }));
    mk(2000); el.dispatchEvent(new Event('change', { bubbles: true }));
  }, demoCsv());
  await expect(page.getByText(/38 claims/).first()).toBeVisible({ timeout: 30000 });
  expect(attempts.length).toBe(1);
});
