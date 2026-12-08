import { expect, type Page } from '@playwright/test';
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
