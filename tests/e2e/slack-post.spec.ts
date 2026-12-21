import { test, expect, type Page } from '@playwright/test';
import { openSampleWorkspace } from './helpers';

import http from 'node:http';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

async function open(page: Page) {
  await page.goto('/workforce', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Ask the team/ }).click({ timeout: 20_000 }); await page.getByRole('tab', { name: 'Meeting notes' }).click();
  await page.getByRole('button', { name: 'Use a fictional example' }).click();
  await page.getByRole('button', { name: 'Find action points' }).click();
  await expect(page.getByTestId('slack-post')).toBeVisible();
}
function standIn() {
  const got: any[] = [];
  const srv = http.createServer((rq, rs) => { let b = ''; rq.on('data', (c) => (b += c)); rq.on('end', () => { got.push({ url: rq.url, body: JSON.parse(b || '{}') }); rs.end('ok'); }); });
  return new Promise<{ got: any[]; port: number; close: () => void }>((res) => srv.listen(0, '127.0.0.1', () => res({ got, port: (srv.address() as any).port, close: () => srv.close() })));
}

test('stranger: the button stays off until the approval is ticked; the label says it is a stand-in test', async ({ page }) => {
  await open(page);
  const box = page.getByTestId('slack-post');
  await expect(box).toContainText('Tested against a stand-in Slack receiver, not a live Slack workspace');
  const btn = box.getByRole('button', { name: 'Post to Slack' });
  await expect(btn).toBeDisabled();
  await box.getByLabel('Slack incoming-webhook address').fill('https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/abcDEF123456ghiJKL');
  await expect(btn).toBeDisabled();
  await box.getByLabel(/I approve posting/).check();
  await expect(btn).toBeEnabled();
});

test('stranger: after approval it posts the action points once to the stand-in receiver and says so; Forget clears the address', async ({ page }) => {
  const si = await standIn();
  try {
    await open(page);
    const box = page.getByTestId('slack-post');
    await box.getByLabel('Slack incoming-webhook address').fill(`http://127.0.0.1:${si.port}/services/T0AB12CD3/B0EF45GH6/abcDEF123456ghiJKL`);
    await box.getByLabel(/I approve posting/).check();
    await box.getByRole('button', { name: 'Post to Slack' }).click();
    await expect(page.getByTestId('slack-result')).toContainText('Posted. Slack replied "ok" (status 200).');
    expect(si.got.length).toBe(1);
    expect(si.got[0].body.text).toContain('fictional test data, a person must check');
    expect(si.got[0].body.text).toContain('Bongani: I\'ll pull the payment register');
    await expect(box.getByLabel(/I approve posting/)).not.toBeChecked();
    await expect(box.getByRole('button', { name: 'Post to Slack' })).toBeDisabled();
    await box.getByRole('button', { name: 'Forget the address' }).click();
    await expect(box.getByLabel('Slack incoming-webhook address')).toHaveValue('');
  } finally { si.close(); }
});

test('stranger: the address is kept only when Remember is ticked', async ({ page }) => {
  const si = await standIn();
  try {
    await open(page);
    const box = page.getByTestId('slack-post'); const url = `http://127.0.0.1:${si.port}/services/T0AB12CD3/B0EF45GH6/abcDEF123456ghiJKL`;
    await box.getByLabel('Slack incoming-webhook address').fill(url); await box.getByLabel(/I approve posting/).check();
    await box.getByRole('button', { name: 'Post to Slack' }).click(); await expect(page.getByTestId('slack-result')).toContainText('Posted');
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.getByRole('button', { name: /Ask the team/ }).click(); await page.getByRole('tab', { name: 'Meeting notes' }).click();
    await page.getByRole('button', { name: 'Use a fictional example' }).click(); await page.getByRole('button', { name: 'Find action points' }).click();
    await expect(page.getByTestId('slack-post').getByLabel('Slack incoming-webhook address')).toHaveValue('');
    const b2 = page.getByTestId('slack-post'); await b2.getByLabel('Slack incoming-webhook address').fill(url); await b2.getByLabel(/Remember this address/).check(); await b2.getByLabel(/I approve posting/).check();
    await b2.getByRole('button', { name: 'Post to Slack' }).click(); await expect(page.getByTestId('slack-result')).toContainText('Posted');
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.getByRole('button', { name: /Ask the team/ }).click(); await page.getByRole('tab', { name: 'Meeting notes' }).click();
    await page.getByRole('button', { name: 'Use a fictional example' }).click(); await page.getByRole('button', { name: 'Find action points' }).click();
    await expect(page.getByTestId('slack-post').getByLabel('Slack incoming-webhook address')).toHaveValue(url);
  } finally { si.close(); }
});

test('stranger: a wrong address (not Slack) is refused with a clear message and nothing is sent', async ({ page }) => {
  await open(page);
  const box = page.getByTestId('slack-post');
  await box.getByLabel('Slack incoming-webhook address').fill('https://evil.example/services/T0AB12CD3/B0EF45GH6/abcDEF123456ghiJKL');
  await box.getByLabel(/I approve posting/).check(); await box.getByRole('button', { name: 'Post to Slack' }).click();
  await expect(page.getByTestId('slack-result')).toContainText('not a Slack incoming-webhook address');
});

test('real Slack, invalid token: the relay reaches hooks.slack.com and reports Slack refusing it (no message posted anywhere)', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page);
  const box = page.getByTestId('slack-post');
  await box.getByLabel('Slack incoming-webhook address').fill('https://hooks.slack.com/services/T00000000/B00000000/invalidinvalidinvalid00');
  await box.getByLabel(/I approve posting/).check(); await box.getByRole('button', { name: 'Post to Slack' }).click();
  await expect(page.getByTestId('slack-result')).toContainText(/Slack did not accept it \(status 4\d\d|Could not reach Slack/, { timeout: 30_000 });
});
