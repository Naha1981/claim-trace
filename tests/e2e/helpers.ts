import { expect, type Page } from '@playwright/test';

/**
 * Open the sample workspace the way a real visitor does: click "LOOK AROUND THE
 * SAMPLE" on the sign-in screen. That link sets the ct_sample cookie the server
 * checks and the ct-look-around session flag the client checks, so a spec that
 * starts here sees the same sample screens it saw before sign-in came first.
 * Specs that assert the sign-in screen itself must not use this.
 */
export async function openSampleWorkspace(page: Page) {
  const base = new URL(process.env.CT_URL || 'http://127.0.0.1:3100');
  await page.context().addCookies([{ name: 'ct_sample', value: '1', domain: base.hostname, path: '/' }]);
  await page.addInitScript(() => {
    try { window.sessionStorage.setItem('ct-look-around', '1'); } catch { /* storage unavailable */ }
  });
}
export async function signIn(page: Page, email: string) {
  await page.goto('/tenant',{waitUntil:'domcontentloaded'});
  const sw = page.getByRole('button', { name: 'Switch sample account' });
  await page.getByLabel('Email').or(sw).first().waitFor();
  if (await sw.count()) await sw.click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('Sample#2026'); await page.getByTestId('tenant-lab').getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Authenticator code').fill(await page.getByTestId('sample-code').innerText()); await page.getByRole('button', { name: 'Verify code' }).click();
  await expect(page.getByTestId('signed-in')).toBeVisible();
}

/** Finance sign-off keeps each part in its own tab: Summary, Ledger, Board pack, Deadline clock. */
export async function openValueTab(page: Page, name: 'Summary' | 'Ledger' | 'Board pack' | 'Deadline clock') {
  await page.getByRole('tab', { name, exact: true }).click();
}

export async function resetLedger(page: Page) {
  await page.goto('/value-board',{waitUntil:'domcontentloaded'});
  await openValueTab(page, 'Ledger');
  await page.getByRole('button', { name: 'Reset sample ledger' }).click();
  await expect(page.getByTestId('ledger')).toContainText('0 of 2 signatures');
}
