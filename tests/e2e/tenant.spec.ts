import { test, expect } from '@playwright/test';
test('sample sign-in with MFA, RBAC and tenant isolation', async ({ page }) => {
  await page.goto('/tenant');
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
  await page.goto('/connected-agents');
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
  await page.goto('/browser-agent');
  await page.getByRole('button', { name: 'Run this step' }).click();
  await page.getByRole('button', { name: 'Run this step' }).click();
  await page.getByRole('button', { name: 'Approve this step' }).click();
  await page.getByRole('button', { name: 'Approve this step' }).click();
  await page.getByRole('button', { name: 'Try the submit step' }).click();
  await expect(page.getByTestId('ba-msg')).toContainText('never submits');
  await page.getByLabel('Site').fill('evil.example');
  await page.getByRole('button', { name: 'Run this step' }).click();
  await expect(page.getByTestId('ba-msg')).toContainText('allow list');
});
test('value board: separate metrics, finance sign-off, bank match, PPR clock', async ({ page }) => {
  await page.goto('/value-board');
  await expect(page.getByTestId('m-flagged')).toContainText('80');
  await expect(page.getByTestId('verdict')).toContainText('would not pay for this yet');
  await page.getByRole('button', { name: 'Finance sign-off V4' }).click();
  await expect(page.getByTestId('verdict')).not.toContainText('V4');
  await expect(page.getByTestId('m-flagged')).toContainText('80');
  await page.getByLabel('Last document received').fill('2026-11-27'); await page.getByLabel('Today').fill('2026-11-30');
  await expect(page.getByTestId('ppr-out')).toContainText('2026-12-01');
  await expect(page.getByTestId('ppr-out')).toContainText('on track');
});
test('dark is the default, sign-in reaches the nav and gates approvals, lockout stops audit', async ({ page }) => {
  await page.goto('/value-board');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.goto('/tenant');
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
  await page.goto('/value-board');
  await expect(page.getByRole('button', { name: 'Finance sign-off V4' })).toBeDisabled();
});
