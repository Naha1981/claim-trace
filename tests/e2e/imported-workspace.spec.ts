import { test, expect, type APIRequestContext } from '@playwright/test';

// Pilot scope (Dec 2026): one flow proving imported claims are first-class —
// fresh organisation, upload a synthetic CSV covering the five pilot cases
// (clean claim, Section C/D parlour-beneficiary control, invalid SA ID, a
// missing document, and three incomplete packs approved by one login), every
// imported claim opens in the full Claim Workspace and printable dossier with
// zero hardcoded sample numbers, and another organisation can never read them.
// Runs against the sign-in-on, UX-v2 server (port 3102, see playwright.config).
// Fictional organisations and data only; no real people.

const BASE = process.env.CT_V2_URL || 'http://127.0.0.1:3102';
test.use({ baseURL: BASE });

const EMAIL = `pilot-ws-${Date.now()}-${Math.floor(Math.random() * 1e6)}@qa.claimtrace.test`;
const PASSWORD = 'PilotWs#2026x';

// Valid SA IDs (13 digits, correct Luhn): 9001150001815 (F), 9001155000812 (M), 8501015009086 (M).
// 9001150001814 fails its check digit on purpose.
const CSV = [
  'Claim No,Policy #,Product,Amount Paid (R),Date of Loss,Policy Start,Deceased Name,Insured ID,Insured Gender,Insured Birth Date,Acc No,Cell,Beneficiary,Beneficiary Section,Document Hash,Approved By,Cause of Death',
  'CR-IMP-001,POL-IMP-1,SYN-FUN-STD,45000,2026-06-10,2024-01-01,Fictional Clean One,9001150001815,female,1990-01-15,1001001001,0820000001,Fictional Beneficiary One,,DOC-1,,Natural causes',
  'CR-IMP-002,POL-IMP-2,SYN-FUN-STD,50000,2026-06-11,2024-02-01,Fictional Parlour Life Two,8501015009086,male,1985-01-01,2002002002,0820000002,Ubuntu Funeral Parlour,C,DOC-2,,Natural causes',
  'CR-IMP-003,POL-IMP-3,SYN-FUN-STD,51000,2026-06-12,2024-03-01,Fictional Parlour Life Three,9001155000812,male,1990-01-15,2002002002,0820000003,Ubuntu Funeral Parlour,C,DOC-3,,Natural causes',
  'CR-IMP-004,POL-IMP-4,SYN-FUN-STD,46000,2026-06-13,2024-04-01,Fictional Bad Id Four,9001150001814,female,1990-01-15,4004004004,0820000004,Fictional Beneficiary Four,,DOC-4,,Natural causes',
  'CR-IMP-005,POL-IMP-5,SYN-FUN-STD,47000,2026-06-14,2024-05-01,Fictional No Doc Five,8501015009086,male,1985-01-01,5005005005,0820000005,Fictional Beneficiary Five,,,,Natural causes',
  'CR-IMP-006,POL-IMP-6,SYN-FUN-STD,48000,2026-06-15,2024-06-01,Fictional Incomplete Six,9001150001815,female,1990-01-15,,0820000006,Fictional Beneficiary Six,,,assessor_jsoap,Natural causes',
  'CR-IMP-007,POL-IMP-7,SYN-FUN-STD,49000,2026-06-16,2024-07-01,Fictional Incomplete Seven,9001150001815,female,1990-01-15,,0820000007,Fictional Beneficiary Seven,,,assessor_jsoap,Natural causes',
  'CR-IMP-008,POL-IMP-8,SYN-FUN-STD,52000,2026-06-17,2024-08-01,Fictional Incomplete Eight,9001150001815,female,1990-01-15,,0820000008,Fictional Beneficiary Eight,,,assessor_jsoap,Natural causes',
].join('\n');

const FAKE_FIGURES = ['689 000', '100 750', '185 000', '118 463'];

async function signUpOrg(request: APIRequestContext, email: string, tenant: string): Promise<string> {
  const res = await request.post(`${BASE}/api/v1/auth/signup`, { headers: { origin: BASE }, data: { email, password: PASSWORD, tenant_name: tenant } });
  expect(res.ok(), `${tenant} signup: ${res.status()} ${await res.text()}`).toBeTruthy();
  const body = await res.json() as { access_token: string };
  return body.access_token;
}

test('fresh org: imported claims open in the workspace and printable dossier, honestly badged, never leaking across organisations', async ({ page, request }) => {
  test.setTimeout(240_000);

  // 1. Sign up a brand-new organisation through the real UX-v2 form.
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Create organisation' }).click();
  await page.getByLabel('Organisation name').fill('Pilot WS Mutual (fictional)');
  await page.getByLabel('Work email').fill(EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.locator('.v2-check input[type="checkbox"]').check();
  await page.getByRole('button', { name: 'Create isolated workspace' }).click();
  await expect.poll(async () => page.evaluate(() => localStorage.getItem('nahashield-auth-session')), { timeout: 20_000 }).toContain(EMAIL);

  // 2. Upload the synthetic pilot CSV and confirm the column mapping.
  await page.goto('/intake', { waitUntil: 'domcontentloaded' });
  await page.locator('input[type="file"]').setInputFiles({ name: 'pilot-imports.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await page.getByRole('button', { name: 'Confirm and run checks' }).click();

  // 3. The triage summary: 8 claims stored, the SA-ID capture lead and the
  //    maker-checker lead over the three incomplete packs both visible.
  await expect(page.getByTestId('v2-import-summary')).toContainText('8 claims added to your queue', { timeout: 60_000 });
  const dataLeads = page.getByTestId('import-data-leads');
  await expect(dataLeads).toBeVisible();
  await expect(dataLeads).toContainText('CR-IMP-004: the 13-digit ID number fails its check digit');
  const assessorLeads = page.getByTestId('import-assessor-leads');
  await expect(assessorLeads).toBeVisible();
  await expect(assessorLeads).toContainText('assessor_jsoap approved or paid 3 pack(s) missing mandatory documents');
  await expect(assessorLeads).toContainText('Segregated for Internal Audit review');

  // 4. The queue holds exactly this organisation's eight claims, with the
  //    honest routes: clean and parlour-control claims green, the missing-doc
  //    and incomplete claims never green.
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  const rowFor = (ref: string) => page.locator('tr.v2-row', { hasText: ref });
  await expect(page.locator('tr.v2-row')).toHaveCount(8, { timeout: 30_000 });
  await expect(rowFor('CR-IMP-001')).toHaveAttribute('data-light', 'green');
  await expect(rowFor('CR-IMP-002')).toHaveAttribute('data-light', 'green');
  await expect(rowFor('CR-IMP-003')).toHaveAttribute('data-light', 'green');
  await expect(rowFor('CR-IMP-004')).toHaveAttribute('data-light', 'green');
  await expect(rowFor('CR-IMP-005')).toHaveAttribute('data-light', 'not_assessed');
  await expect(rowFor('CR-IMP-006')).toHaveAttribute('data-light', 'not_assessed');
  await expect(rowFor('CR-IMP-007')).toHaveAttribute('data-light', 'not_assessed');
  await expect(rowFor('CR-IMP-008')).toHaveAttribute('data-light', 'not_assessed');

  // 5. Every imported claim opens cleanly in the full Claim Workspace.
  const openWorkspace = async (ref: string) => {
    await page.goto(`/case-workspace?claim=${ref}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('v2-claim-banner')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('v2-claim-banner')).toContainText(ref);
  };

  await openWorkspace('CR-IMP-001');
  await expect(page.getByTestId('v2-claim-banner')).toHaveAttribute('data-light', 'green');
  await expect(page.getByTestId('v2-internal-checks-only')).toBeVisible();
  await expect(page.getByTestId('v2-internal-checks-only')).toHaveText('Internal checks only — external bureaus not connected');

  // Parlour control: the shared bank account is explained, with the innocent safeguard on screen.
  await openWorkspace('CR-IMP-002');
  await expect(page.getByTestId('v2-claim-banner')).toHaveAttribute('data-light', 'green');
  await expect(page.getByTestId('v2-parlour-safeguard')).toBeVisible();
  await expect(page.getByTestId('v2-parlour-safeguard')).toContainText('Section C/D funeral-parlour beneficiary on file');

  // Missing document: NOT FULLY ASSESSED, never green, with the honesty badge.
  await openWorkspace('CR-IMP-005');
  await expect(page.getByTestId('v2-claim-banner')).toHaveAttribute('data-light', 'not_assessed');
  await expect(page.getByText(/item(s)? still needed/)).toBeVisible();
  await expect(page.getByTestId('v2-internal-checks-only')).toBeVisible();

  // Incomplete pack approved by assessor_jsoap: still NOT FULLY ASSESSED.
  await openWorkspace('CR-IMP-006');
  await expect(page.getByTestId('v2-claim-banner')).toHaveAttribute('data-light', 'not_assessed');

  // 6. Printable dossier from the same dossier object: own figures only,
  //    the honesty badge printed on it, and the print action recorded.
  await openWorkspace('CR-IMP-001');
  await page.getByRole('button', { name: 'Download PDF dossier' }).click();
  const dossier = page.getByTestId('v2-dossier');
  await expect(dossier).toBeVisible({ timeout: 30_000 });
  await expect(dossier).toContainText('CR-IMP-001');
  await expect(dossier).toContainText('R 45 000');
  await expect(page.getByTestId('v2-internal-checks-only')).toBeVisible();
  const dossierText = await dossier.innerText();
  for (const figure of FAKE_FIGURES) expect(dossierText, `hardcoded demo figure ${figure} on an imported dossier`).not.toContain(figure);
  await page.getByTestId('v2-dossier-print').click();

  // The parlour-control dossier shows its own amount too, never a demo figure.
  await openWorkspace('CR-IMP-002');
  await page.getByRole('button', { name: 'Download PDF dossier' }).click();
  await expect(page.getByTestId('v2-dossier')).toContainText('R 50 000');
  const parlourText = await page.getByTestId('v2-dossier').innerText();
  for (const figure of FAKE_FIGURES) expect(parlourText).not.toContain(figure);

  // 7. Cross-org leakage: a second organisation can never read these claims.
  const otherToken = await signUpOrg(request, `pilot-other-${Date.now()}@qa.claimtrace.test`, 'Pilot Other Mutual');
  for (const ref of ['CR-IMP-001', 'CR-IMP-002']) {
    const foreign = await request.get(`${BASE}/api/v1/claim-routing/claims/${ref}`, { headers: { authorization: `Bearer ${otherToken}`, origin: BASE } });
    const body = await foreign.text();
    expect(foreign.status() === 200 && body.includes(ref), `${ref} readable by another organisation (${foreign.status()})`).toBe(false);
  }
});
