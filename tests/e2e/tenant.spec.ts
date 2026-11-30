import { test, expect } from '@playwright/test';
import { signIn, resetLedger } from './helpers';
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
  await page.getByRole('button', { name: 'Run this step' }).click();
  await page.getByRole('button', { name: 'Run this step' }).click();
  await page.getByRole('button', { name: 'Approve this step' }).click();
  await page.getByRole('button', { name: 'Approve this step' }).click();
  await expect(page.getByTestId('shots').locator('img')).toHaveCount(4);
  await expect(page.getByTestId('shots').locator('code').first()).toHaveText(/^[0-9a-f]{64}$/);
  await page.getByRole('button', { name: 'Try the submit step' }).click();
  await expect(page.getByTestId('ba-msg')).toContainText('never submits');
  await page.getByLabel('Site').fill('evil.example');
  await page.getByRole('button', { name: 'Run this step' }).click();
  await expect(page.getByTestId('ba-msg')).toContainText('allow list');
});
test('value board: separate metrics, visitor blocked, dual finance sign-off, PPR clock with holidays', async ({ page }) => {
  await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await expect(page.getByTestId('m-flagged')).toContainText('80');
  await expect(page.getByTestId('verdict')).toContainText('would not pay for this yet');
  await expect(page.getByRole('button', { name: 'Finance sign-off V4' })).toBeDisabled();
  await expect(page.getByTestId('signin-needed')).toBeVisible();
  await signIn(page, 'maria@sample-insurer-a.test'); await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button', { name: 'Finance sign-off V4' })).toBeDisabled();
  await signIn(page, 'sipho@sample-insurer-a.test'); await resetLedger(page);
  await page.getByRole('button', { name: 'Finance sign-off V4' }).click();
  await expect(page.getByTestId('verdict')).toContainText('V4');
  await expect(page.getByTestId('ledger')).toContainText('1 of 2 signatures');
  await expect(page.getByRole('button', { name: 'Finance sign-off V4' })).toBeVisible();
  await page.getByRole('button', { name: 'Finance sign-off V4' }).click();
  await expect(page.getByTestId('ledger')).toContainText('1 of 2 signatures');
  await signIn(page, 'finance@sample-insurer-a.test'); await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await page.getByRole('button', { name: 'Finance sign-off V4' }).click();
  await expect(page.getByTestId('verdict')).not.toContainText('V4');
  await expect(page.getByTestId('ledger')).toContainText('signed by 2');
  await expect(page.getByTestId('m-flagged')).toContainText('80');
  await page.getByLabel('Last document received').fill('2026-12-15'); await page.getByLabel('Today').fill('2026-12-15');
  await expect(page.getByTestId('ppr-out')).toContainText('2026-12-18');
  await page.getByLabel('Last document received').fill('2026-12-24'); await page.getByLabel('Today').fill('2026-12-24');
  await expect(page.getByTestId('ppr-out')).toContainText('2026-12-29');
});
test('dark is the default, sign-in reaches the nav and gates approvals, lockout stops audit', async ({ page }) => {
  await signIn(page, 'finance@sample-insurer-a.test'); await resetLedger(page);
  await page.goto('/tenant',{waitUntil:'domcontentloaded'}); await page.getByRole('button', { name: 'Switch sample account' }).click();
  await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await expect(page.locator('html')).toHaveClass(/dark/);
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
  await expect(page.getByText('Sample tenant A · handler').first()).toBeVisible();
  await page.goto('/value-board',{waitUntil:'domcontentloaded'});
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
  const a = await (await browser.newContext()).newPage(); const b = await (await browser.newContext()).newPage();
  await signIn(a, 'sipho@sample-insurer-a.test'); await resetLedger(a);
  const id = 'V4';
  await a.getByRole('button', { name: `Finance sign-off ${id}` }).click();
  await expect(a.getByTestId('ledger')).toContainText('1 of 2 signatures');
  await signIn(b, 'finance@sample-insurer-a.test'); await b.goto('/value-board',{waitUntil:'domcontentloaded'});
  await expect(b.getByTestId('ledger')).toContainText('1 of 2 signatures');
  await b.getByRole('button', { name: `Finance sign-off ${id}` }).click();
  await expect(b.getByTestId('ledger')).toContainText('signed by 2');
  await expect(a.getByTestId('ledger')).toContainText('signed by 2', { timeout: 15000 });
  const c = await (await browser.newContext()).newPage(); await signIn(c, 'lerato@sample-insurer-b.test'); await c.goto('/value-board',{waitUntil:'domcontentloaded'});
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
  await page.getByLabel('RICA address').fill('9 Hill St, Soweto');
  await expect(page.getByTestId('rica-out')).toContainText('Address: match');
  await expect(page.getByTestId('mule-rules')).toContainText('Lead for review');
  await page.getByLabel('Account age').fill('90'); await page.getByLabel('Credits').fill('4'); await page.getByLabel('Payers').fill('2');
  await page.getByRole('checkbox', { name: 'Paid out within 48 hours' }).uncheck();
  await expect(page.getByTestId('mule-rules')).not.toContainText('Lead for review');
  await expect(page.getByTestId('split')).toContainText('Paid above approved');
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
  await page.getByRole('button', { name: 'Write off' }).click();
  await expect(page.getByTestId('rec-msg')).toContainText('already closed');
});
test('death, murder-for-hire and consent rules; server board PDF', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('death-rules')).toContainText('Lead for review');
  await page.getByLabel('Registry confirmed').check(); await page.getByLabel('Police report on file').check(); await page.getByLabel('Phone active after death').uncheck();
  await expect(page.getByTestId('death-rules')).not.toContainText('Lead for review');
  await expect(page.getByTestId('risk-rules')).toContainText('Death within 48 hours of policy issue');
  await page.getByLabel('Date and time of death').fill('2026-10-03T10:01');
  await expect(page.getByTestId('risk-rules').locator('tr', { hasText: 'within 48 hours' })).toContainText('Not triggered');
  await page.getByLabel('Consent on file').check(); await expect(page.getByTestId('risk-rules').locator('tr', { hasText: 'consent missing' })).toContainText('Not triggered');
  await expect(page.getByTestId('integ')).toContainText('Sample only, not connected');
  await page.getByRole('button', { name: 'Download board PDF from the server' }).click();
  await expect(page.getByTestId('pdf-msg')).toContainText('Sign in at /tenant');
  await signIn(page, 'finance@sample-insurer-a.test'); await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download board PDF from the server' }).click()]);
  expect(dl.suggestedFilename()).toBe('claimtrace-board-report.pdf');
  const fs = await import('node:fs'); const buf = fs.readFileSync(await dl.path()!); expect(buf.subarray(0, 5).toString()).toBe('%PDF-'); expect(buf.length).toBeGreaterThan(1500);
});
test('property existence rules: radius, imagery, vacant land, rural safeguard', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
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
  await page.getByRole('button', { name: 'Check my session' }).click();
  await expect(page.getByTestId('tenant-msg')).toContainText('Session expired');
  await expect(page.getByLabel('Email')).toBeVisible();
});
test('POPIA sample controls: masking, consent, requests, breach alert', async ({ page }) => {
  await page.goto('/case-desk', { waitUntil: 'domcontentloaded' });
  const out = page.getByTestId('pii-out'); await expect(out).toContainText('Masked: Call Thandi'); await expect(out).not.toContainText('8001015009087'); await expect(out).not.toContainText('0821234567'); await expect(out).not.toContainText('thandi@example.com');
  await expect(page.getByTestId('consent-out')).toContainText('No consent recorded'); await page.getByLabel('Claimant consent').check(); await expect(page.getByTestId('consent-out')).toContainText('Consent captured');
  await page.getByRole('button', { name: 'Log deletion request' }).click(); await expect(page.getByTestId('dsr')).toContainText('Deletion request logged');
  await page.getByRole('button', { name: 'Simulate a breach alert' }).click(); await expect(page.getByTestId('breach')).toContainText('Nothing was sent');
});
