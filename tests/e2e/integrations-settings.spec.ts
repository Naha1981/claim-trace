import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.CT_V2_URL || 'http://127.0.0.1:3102';
test.use({ baseURL: BASE });

async function inventory(page: Page) {
  await expect(page.getByRole('heading', { name: 'Integrations', exact: true })).toBeVisible();
  await expect(page.locator('main h1, main h2')).toHaveCount(1);
  await expect(page.locator('.v2-menu li')).toHaveCount(10);
  await expect(page.getByTestId('v2-nav-integrations')).toHaveCount(0);
  await expect(page.locator('table')).toHaveCount(1);
  await expect(page.locator('tbody th[scope="row"]')).toHaveCount(13);
  expect(await page.locator('tbody th[scope="row"]').allTextContents()).toEqual([
    'DHA NPR', 'BankservAfrica AVS-R', 'Telco SIM/RICA', 'HPCSA/SANC', 'CIPC',
    'Court Registrar', 'AML/Sanctions', 'Cross-Insurer Pool', 'AI Model Host',
    'Public-record person search', 'Photo and video check', 'Address to map', 'Send a message',
  ]);
  await expect(page.getByRole('rowgroup').last()).toContainText('Additional adapters');
  await expect(page.getByRole('button', { name: 'Run check' })).toHaveCount(0);
  await expect(page.locator('main [role="alert"]')).toHaveCount(0);
  expect(await page.locator('main').evaluate((root) => [...root.querySelectorAll('*')].filter((el) => {
    const s = getComputedStyle(el);
    return ['auto', 'scroll'].includes(s.overflowY) && el.scrollHeight > el.clientHeight + 2;
  }).length)).toBe(0);
}

test('Demo Preview: Settings home, both legacy URLs, full inventory, no check form or sign-out error', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Explore worked example (no sign-in)' }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Integrations', exact: true }).click();
  await inventory(page);
  await expect(page.locator('table')).toContainText('Synthetic sample (not live)');
  for (const url of ['/data-sources', '/integrations']) {
    await page.goto(url + '?ui=v2#adapter');
    await expect(page).toHaveURL(/\/settings\/integrations\?ui=v2#adapter$/);
    await inventory(page);
  }
});

test('real organisation: strict D5 in both data-mode views; no simulated answers from the API', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('tab', { name: 'Create organisation' }).click();
  await page.getByLabel('Organisation name').fill('Integrations QA (fictional)');
  await page.getByLabel('Work email').fill(`integrations-${Date.now()}@qa.claimtrace.test`);
  await page.getByLabel('Password', { exact: true }).fill('SampleSettings#2026');
  await page.getByLabel('Confirm password').fill('SampleSettings#2026');
  await page.locator('.v2-check input').check();
  await page.getByRole('button', { name: 'Create isolated workspace' }).click();
  await page.waitForFunction(() => Boolean(localStorage.getItem('nahashield-auth-session')));
  for (const insurer of [false, true]) {
    if (insurer) await page.route('**/api/ui-settings', (route) => route.fulfill({ json: { data_mode: 'insurer', ai_agents_menu: 'on' } }));
    await page.goto('/settings/integrations');
    await inventory(page);
    await expect(page.locator('table td').filter({ hasText: /^Not connected — manual verification required$/ })).toHaveCount(12);
    await expect(page.locator('table')).toContainText('Disabled — requires POPIA s57');
    expect(await page.locator('main').innerText()).not.toMatch(/Synthetic|Made-up answers|Sample answers/);
    const result = await page.evaluate(async () => {
      const session = JSON.parse(localStorage.getItem('nahashield-auth-session') || '{}');
      const headers = { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' };
      const list = await (await fetch('/api/providers', { headers })).json();
      const response = await fetch('/api/providers/telecom/check', { method: 'POST', headers, body: JSON.stringify({ approve: true, purpose: 'QA manual check only', reference: 'SAMPLE-1', demo: true, request: {} }) });
      return { sources: list.sources.map((s: { effective: string }) => s.effective), status: response.status, answer: 'answer' in await response.json() };
    });
    expect(result.sources).not.toContain('synthetic');
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.answer).toBe(false);
  }
});
