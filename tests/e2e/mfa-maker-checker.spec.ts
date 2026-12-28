import { test, expect, type Page } from '@playwright/test';
import { createHmac } from 'node:crypto';

// P1-5: TOTP MFA enrolment round trip, and the maker-checker gate on an
// adverse decline (propose -> a DIFFERENT user approves -> the claim audit
// records both real identities). Synthetic sample data only. The decline
// propose/approve pair runs over the same HTTP API the server tests use,
// because the signed-in client records decisions only through the sample
// decision receipts — there is no decline button in the UI today (recorded
// in docs/delivery/ENTERPRISE_READINESS_REGISTER.md).

/** RFC 6238 TOTP with the parameters server/identity.ts uses: SHA-1, 30s step, 6 digits. */
function totp(secretBase32: string, atMs = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secretBase32.trim().toUpperCase()) {
    const v = alphabet.indexOf(ch);
    if (v >= 0) bits += v.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  const counter = Math.floor(atMs / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', Buffer.from(bytes)).update(msg).digest();
  const offset = h[19] & 0xf;
  const code = ((h[offset] & 0x7f) << 24) | (h[offset + 1] << 16) | (h[offset + 2] << 8) | h[offset + 3];
  return String(code % 10 ** 6).padStart(6, '0');
}

async function storedSession(page: Page): Promise<{ token: string; userId: string; email?: string }> {
  const raw = await page.evaluate(() => localStorage.getItem('nahashield-auth-session'));
  expect(raw, 'a signed-in session must be stored').toBeTruthy();
  return JSON.parse(raw!) as { token: string; userId: string; email?: string };
}

const apiHeaders = (token: string, role: string, origin: string, idem?: string): Record<string, string> => ({
  authorization: `Bearer ${token}`,
  'x-nahashield-role': role,
  'x-nahashield-demo-role': role,
  origin,
  ...(idem ? { 'idempotency-key': idem } : {}),
});

/** Sign in through the main sign-in card (named sample store first, then organisation accounts). */
async function signInWithEmail(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const form = page.locator('#v2-panel-signin');
  await form.getByLabel('Work email').fill(email);
  await form.getByLabel('Password').fill(password);
  await form.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('TOTP MFA enrolment', () => {
  // Runs against the sign-in-on server (fresh data folder per run), the same
  // way creator-route.spec signs a brand-new organisation up.
  const BASE = process.env.CT_SIGNIN_URL || process.env.CT_URL || 'http://127.0.0.1:3101';
  test.use({ baseURL: BASE });

  test('sign up, enable MFA with a real authenticator code, then sign in with the code only', async ({ page }) => {
    test.setTimeout(120_000);
    const email = `mfa-enrol-${Date.now()}-${Math.floor(Math.random() * 1e6)}@qa.claimtrace.test`;
    const password = 'EnrolMfa#2026x';

    // 1. Sign up a brand-new organisation; the creator lands signed in with MFA off.
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.getByRole('tab', { name: 'Create organisation' }).click();
    await page.getByLabel('Organisation name').fill('MFA Enrol QA (fictional)');
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password').fill(password);
    await page.locator('.v2-check input[type="checkbox"]').check();
    await page.getByRole('button', { name: 'Create isolated workspace' }).click();
    await expect.poll(async () => page.evaluate(() => localStorage.getItem('nahashield-auth-session')), { timeout: 20_000 }).toContain('"role":"insurer_admin"');

    // 2. Settings: generate the secret and confirm it with a code from a real
    //    RFC 6238 computation — the same HMAC the server verifies.
    await page.goto('/settings', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('MFA is off')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Generate MFA secret' }).click();
    const card = page.locator('div').filter({ has: page.locator('h3', { hasText: 'Two-factor authentication' }) }).last();
    const secret = (await card.locator('code').first().innerText()).trim();
    expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
    await card.getByPlaceholder('6-digit code').fill(totp(secret));
    await page.getByRole('button', { name: 'Enable MFA' }).click();
    await expect(page.getByRole('status')).toContainText('MFA is now on.', { timeout: 20_000 });
    await expect(card).toContainText('MFA is on for your account');

    // 3. Sign out of the browser session and sign in again: the password alone
    //    now stops at the challenge, a wrong code is refused, the right one lands.
    await page.evaluate(() => localStorage.removeItem('nahashield-auth-session'));
    await signInWithEmail(page, email, password);
    const form = page.locator('#v2-panel-signin');
    await expect(form.getByLabel('Authenticator code')).toBeVisible({ timeout: 20_000 });
    await form.getByLabel('Authenticator code').fill('000000');
    await form.getByRole('button', { name: 'Confirm code' }).click();
    // A wrong code is refused; the screen never says whether the code or the
    // account was wrong (401s share one plain message).
    await expect(page.getByRole('alert')).toContainText(/verification code didn't match|Sign in again/i, { timeout: 20_000 });
    await form.getByLabel('Authenticator code').fill(totp(secret));
    await form.getByRole('button', { name: 'Confirm code' }).click();
    await expect.poll(async () => page.evaluate(() => localStorage.getItem('nahashield-auth-session')), { timeout: 20_000 }).toContain(email);

    // 4. The account still shows MFA on after the fresh sign-in.
    await page.goto('/settings', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('MFA is on for your account')).toBeVisible({ timeout: 20_000 });
  });
});

test.describe('maker-checker decline SoD', () => {
  test('one user proposes a decline, self-approval is refused, a different user approves, and the audit records both identities', async ({ page, browser }) => {
    test.setTimeout(120_000);

    // Maker: a signed-in claims manager (named sample store, no MFA on this path).
    await signInWithEmail(page, 'claims.manager@sample.claimtrace.test', 'Sample#2026');
    await expect.poll(async () => page.evaluate(() => localStorage.getItem('nahashield-auth-session')), { timeout: 20_000 }).toContain('claims.manager@sample.claimtrace.test');
    const maker = await storedSession(page);
    expect(maker.userId).toBe('usr_sample_claims_manager');
    const origin = new URL(page.url()).origin;

    // The maker opens their own claim in their own tenant (fresh queue, unpaid).
    const created = await page.request.post('/api/v1/claims', {
      headers: apiHeaders(maker.token, 'claims_manager', origin, `e2e-sod-claim-${Date.now()}`),
      data: { policy_id: 'E2E-SOD-POLICY', claim_type: 'funeral', amount_claimed_cents: 50_000 },
    });
    expect(created.status(), await created.text()).toBe(201);
    const claimId = String((await created.json()).claim_id);

    // Maker records the decline: 202 proposal, the claim itself is unchanged.
    const propose = await page.request.post(`/api/v1/claims/${claimId}/decision`, {
      headers: apiHeaders(maker.token, 'claims_manager', origin, `e2e-sod-propose-${Date.now()}`),
      data: { decision: 'decline', reason_code: 'e2e_documentary_gap', reason_text: 'E2E maker-checker: required documents still outstanding.', evidence_ids: [] },
    });
    expect(propose.status(), await propose.text()).toBe(202);
    const proposal = await propose.json();
    expect(proposal.message).toContain('different user approves');
    expect(proposal.adverse_action.proposed_by).toBe('usr_sample_claims_manager');
    expect(proposal.claim.status).not.toBe('declined');

    const actionId = String(proposal.adverse_action.adverse_action_id);

    // The maker cannot approve their own decline: separation of duties holds.
    const selfApprove = await page.request.post(`/api/v1/adverse-actions/${actionId}/approval`, {
      headers: apiHeaders(maker.token, 'claims_manager', origin, `e2e-sod-self-${Date.now()}`),
      data: { decision: 'approve', reason: 'Maker tries to approve own decline' },
    });
    expect(selfApprove.status()).toBe(403);
    expect((await selfApprove.json()).error.code).toBe('PROPOSER_CANNOT_APPROVE');

    // Checker: a different signed-in user (legal) approves the decline.
    const checkerContext = await browser.newContext();
    const checkerPage = await checkerContext.newPage();
    await signInWithEmail(checkerPage, 'legal@sample.claimtrace.test', 'Sample#2026');
    await expect.poll(async () => checkerPage.evaluate(() => localStorage.getItem('nahashield-auth-session')), { timeout: 20_000 }).toContain('legal@sample.claimtrace.test');
    const checker = await storedSession(checkerPage);
    expect(checker.userId).toBe('usr_sample_legal');
    expect(checker.userId).not.toBe(maker.userId);
    const checkerOrigin = new URL(checkerPage.url()).origin;

    const approve = await checkerPage.request.post(`/api/v1/adverse-actions/${actionId}/approval`, {
      headers: apiHeaders(checker.token, 'legal', checkerOrigin, `e2e-sod-approve-${Date.now()}`),
      data: { decision: 'approve', reason: 'E2E independent checker review' },
    });
    expect(approve.status(), await approve.text()).toBe(200);
    const approved = await approve.json();
    expect(approved.status).toBe('active');
    expect(approved.approval.approver_id).toBe('usr_sample_legal');

    // The claim really moved to declined, only after the second person approved.
    const after = await checkerPage.request.get(`/api/v1/claims/${claimId}`, { headers: apiHeaders(checker.token, 'legal', checkerOrigin) });
    expect(after.status()).toBe(200);
    expect((await after.json()).status).toBe('declined');

    // The claim audit carries both real identities on their own events.
    const audit = await checkerPage.request.get(`/api/v1/claims/${claimId}/audit`, { headers: apiHeaders(checker.token, 'legal', checkerOrigin) });
    expect(audit.status(), await audit.text()).toBe(200);
    const items = (await audit.json()).items as Array<{ action: string; actor_id: string }>;
    const proposed = items.find((i) => i.action === 'claim.decision_proposed.decline');
    const applied = items.find((i) => i.action === 'claim.decision_applied.decline');
    const adverseApproved = items.find((i) => i.action === 'adverse_action.approved');
    expect(proposed, 'the proposal event must be on the claim audit').toBeTruthy();
    expect(applied, 'the applied-decline event must be on the claim audit').toBeTruthy();
    expect(adverseApproved, 'the approval event must be on the claim audit').toBeTruthy();
    expect(proposed!.actor_id).toBe('usr_sample_claims_manager');
    expect(applied!.actor_id).toBe('usr_sample_legal');
    expect(adverseApproved!.actor_id).toBe('usr_sample_legal');

    await checkerContext.close();
  });
});
