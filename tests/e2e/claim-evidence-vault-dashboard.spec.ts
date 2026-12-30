import { test, expect } from '@playwright/test';
import { openSampleWorkspace } from './helpers';

test.beforeEach(async ({ page, request, baseURL }) => {
  await openSampleWorkspace(page);
  const origin = baseURL || 'http://127.0.0.1:3100';
  const r = await request.post(`${origin}/api/auth/login`, {
    headers: { origin },
    data: { email: 'claims.manager@sample.claimtrace.test', password: 'Sample#2026' },
  });
  if (r.ok()) {
    const b = await r.json();
    const session = {
      token: b.access_token,
      userId: b.user_id ?? b.user?.user_id,
      email: b.user?.email ?? 'claims.manager@sample.claimtrace.test',
      name: b.user?.name || 'Claims Manager',
      role: b.user?.role || 'claims_manager',
      expiresAt: Date.now() + 3600_000,
    };
    await page.addInitScript((s) => {
      localStorage.setItem('nahashield-auth-session', JSON.stringify(s));
    }, session);
  }
});

test('Per-claim Evidence Vault forensic dashboard works for RED, AMBER, GREEN, and NOT ASSESSED claims', async ({
  page,
}) => {
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('light-strip')).toBeVisible({ timeout: 30_000 });

  const lights = [
    { light: 'red', badgeWord: 'RED' },
    { light: 'amber', badgeWord: 'AMBER' },
    { light: 'green', badgeWord: 'GREEN' },
    { light: 'not_assessed', badgeWord: 'NOT ASSESSED' },
  ] as const;

  const pickedRefs: Record<string, string> = {};
  for (const item of lights) {
    await page.goto(`/claims?route=${item.light}`, { waitUntil: 'domcontentloaded' });
    const row = page.locator(`tbody tr[data-route-row="${item.light}"]`).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    const ref = (await row.locator('td').nth(1).innerText()).trim();
    pickedRefs[item.light] = ref;
  }

  for (const item of lights) {
    const ref = pickedRefs[item.light];
    await page.goto(`/case-workspace?claim=${encodeURIComponent(ref)}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByTestId('v2-claim-banner')).toHaveAttribute('data-light', item.light, {
      timeout: 20_000,
    });

    // 8-pillar forensic summary strip is immediately visible on Case overview for all 4 lights
    await expect(page.getByTestId('v2-forensic-pillar-strip')).toBeVisible();
    await expect(page.getByTestId('v2-pillar-shortcut-1')).toBeVisible();
    await expect(page.getByTestId('v2-pillar-shortcut-8')).toBeVisible();

    // Open full Per-Claim Evidence Vault Analysis
    await page.getByTestId('v2-open-evidence-vault').click();
    const dash = page.getByTestId('claim-evidence-vault-dashboard');
    await expect(dash).toBeVisible();
    await expect(dash).toHaveAttribute('data-light', item.light);
    await expect(page.getByTestId('cev-light-badge')).toContainText(item.badgeWord);

    // Before-and-after 4-column comparison + 16-item qualification checklist + 8 cards + processing journey
    await expect(page.getByTestId('cev-before-after')).toBeVisible();
    await expect(page.getByTestId('cev-ba-original')).toBeVisible();
    await expect(page.getByTestId('cev-ba-findings')).toBeVisible();
    await expect(page.getByTestId('cev-doc-proof-delta')).toBeVisible();
    await expect(page.getByTestId('cev-highlight-overlay')).toBeVisible();
    await expect(page.getByTestId('cev-panel-investigator')).toBeVisible();
    await expect(page.getByTestId('cev-panel-reconcile')).toBeVisible();
    await expect(page.getByTestId('cev-field-comparison')).toBeVisible();
    await expect(page.getByTestId('cev-qualification-checklist')).toBeVisible();
    await expect(page.getByTestId('cev-checklist-item-1')).toBeVisible();
    await expect(page.getByTestId('cev-checklist-item-16')).toBeVisible();
    await expect(page.getByTestId('cev-check-breakdown')).toBeVisible();
    for (let i = 1; i <= 8; i++) {
      await expect(page.getByTestId(`cev-card-${i}`)).toBeVisible();
    }
    await expect(page.getByTestId('cev-bottom-row')).toBeVisible();
  }

  // Deep link on /vault?claim=SYN-TL-02 renders the Evidence Vault with original-document inconsistency proof & 16 checks
  await page.goto('/vault?claim=SYN-TL-02', { waitUntil: 'domcontentloaded' });
  const vaultDash = page.getByTestId('claim-evidence-vault-dashboard');
  await expect(vaultDash).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('cev-before-after')).toBeVisible();
  await expect(page.getByTestId('cev-ba-findings')).toContainText(
    'Date of death on the claim form differs by one day',
  );
  await expect(page.getByTestId('cev-checklist-after-2')).toContainText(
    'Date of death on the claim form differs by one day',
  );

  // Honesty gate (Dec 2026 vault crash + proof review): SYN-TL-02 is a fictional sample
  // claim with no sealed original in the vault, so the dashboard must not claim SHA-256
  // file custody or a byte inspection that never happened.
  await expect(page.getByTestId('claim-evidence-vault-dashboard')).toContainText('No sealed original is on file for this claim');
  await expect(page.getByTestId('cev-ba-original')).toContainText('FICTIONAL SAMPLE PACK');
  await expect(page.getByTestId('cev-ba-original')).toContainText('Reference fingerprint:');
  await expect(page.getByTestId('cev-ba-original')).not.toContainText('Sealed SHA-256:');
  await expect(page.getByTestId('cev-pillar-3')).toContainText('1 Flag');
});
