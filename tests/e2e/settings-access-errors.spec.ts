import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';

const BASE = process.env.CT_V2_URL || 'http://127.0.0.1:3102';
test.use({ baseURL: BASE });
const PASSWORD = 'SettingsChecks#2026';
const unique = (name: string) => `${name}-${Date.now()}-${Math.floor(Math.random() * 100000)}@qa.claimtrace.test`;
async function signup(page: Page) {
  await page.goto('/login');
  await page.getByRole('tab', { name: 'Create organisation' }).click();
  await page.getByLabel('Organisation name').fill('Settings checks (fictional)');
  await page.getByLabel('Work email').fill(unique('settings-admin'));
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.locator('.v2-check input').check();
  await page.getByRole('button', { name: 'Create isolated workspace' }).click();
  await page.waitForFunction(() => Boolean(localStorage.getItem('nahashield-auth-session')));
  await page.goto('/settings');
  await page.getByTestId('seg-duties-helper').waitFor();
}
async function api(page: Page, path: string, method = 'GET', body?: unknown, token?: string) {
  return page.evaluate(async ({ path, method, body, token }) => {
    const session = JSON.parse(localStorage.getItem('nahashield-auth-session') || '{}');
    const response = await fetch(path, { method, headers: { authorization: `Bearer ${token || session.token}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  }, { path, method, body, token });
}
async function capture(page: Page, name: string) {
  const out = process.env.CT_SHOT_DIR;
  if (!out) return;
  fs.mkdirSync(out, { recursive: true });
  for (const [width, height] of [[1440, 900], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `${out}/${name}-${width}x${height}.png`, fullPage: true });
  }
}

test('Settings: readable maker-checker helper, neutral unconnected AI, MFA validation and honest expiry', async ({ page }) => {
  await signup(page);
  await expect(page.getByLabel('Role for new user').getByRole('option', { name: 'Head of Forensics', exact: true })).toHaveCount(1);
  const helper = page.getByTestId('seg-duties-helper');
  await expect(helper).toContainText('Add another administrator → they sign in → they approve the pending role');
  await expect(helper).toContainText('Claims Manager');
  await expect(helper).not.toContainText('claims_manager');
  const contrast = await helper.evaluate((el) => {
    const s = getComputedStyle(el);
    const luminance = (colour: string) => (colour.match(/\d+/g) || []).slice(0, 3).map(Number).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const a = luminance(s.color), b = luminance(s.backgroundColor);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
  if (process.env.CT_SHOT_DIR) { fs.mkdirSync(process.env.CT_SHOT_DIR, { recursive: true }); fs.writeFileSync(`${process.env.CT_SHOT_DIR}/helper-contrast.json`, JSON.stringify({ lightContrast: contrast, minimum: 4.5 }, null, 2)); }
  await capture(page, 'one-admin-settings');
  await page.getByTestId('ai-test-btn').click();
  const result = page.getByTestId('ai-test-result');
  await expect(result).toContainText('Not connected yet');
  await expect(result).not.toHaveClass(/is-bad/);
  await capture(page, 'unconfigured-ai-test');
  await page.getByRole('button', { name: 'Generate MFA secret' }).click();
  await page.getByPlaceholder('6-digit code').fill('123');
  await page.getByRole('button', { name: 'Enable MFA', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText("That verification code didn't match — please try again");
  expect((await api(page, '/api/v1/auth/me')).status).toBe(200);
  await capture(page, 'invalid-mfa-message');
  await page.route('**/api/v1/auth/me', route => route.fulfill({ status: 401, json: { error: { code: 'AUTH_REQUIRED', message: 'Sign in first.' } } }));
  await page.reload();
  await expect(page.getByTestId('settings-expired-session')).toContainText('Your sign-in has expired');
  expect(await page.locator('main').innerText()).not.toContain('sample role login');
  await capture(page, 'expired-real-session');
});

test('Forensics: read-only Integrations in both shells, no administrative or connector-test endpoint', async ({ page, context }) => {
  await signup(page);
  const email = unique('forensics');
  await page.getByPlaceholder('email', { exact: true }).fill(email);
  await page.getByPlaceholder('temporary password (10+ chars)').fill(PASSWORD);
  await page.getByLabel('Role for new user').selectOption('head_of_forensics');
  await page.getByRole('button', { name: 'Add user', exact: true }).click();
  await expect(page.getByTestId(`org-user-${email}`)).toBeVisible();
  const login = await api(page, '/api/v1/auth/login', 'POST', { email, password: PASSWORD });
  expect(login.status).toBe(200);
  await page.evaluate(bundle => {
    localStorage.setItem('nahashield-auth-session', JSON.stringify({ token: bundle.access_token, userId: bundle.user.user_id, email: bundle.user.email, role: bundle.user.role, expiresAt: Date.now() + bundle.expires_in * 1000 }));
    localStorage.setItem('nahashield-refresh-token', bundle.refresh_token);
  }, login.body);
  await page.goto('/settings');
  await expect(page.getByTestId('admin-restricted')).toContainText('Only an organisation administrator can');
  await capture(page, 'forensic-settings');
  await page.getByRole('link', { name: 'View read-only Integrations status' }).click();
  await expect(page.getByRole('table', { name: 'Integration adapters' })).toBeVisible();
  await expect(page.locator('tbody th[scope="row"]')).toHaveCount(13);
  await expect(page.locator('main input, main select, main button, main details')).toHaveCount(0);
  await expect(page.getByTestId('ai-test-btn')).toHaveCount(0);
  await capture(page, 'forensic-integrations');
  const status = await api(page, '/api/providers/status'); expect(status.status).toBe(200);
  for (const source of status.body.sources) expect(Object.keys(source).sort()).toEqual(['effective', 'kind', 'provider_name']);
  const me = await api(page, '/api/v1/auth/me');
  for (const [path, method, body] of [
    ['/api/v1/auth/users', 'GET', undefined],
    ['/api/v1/auth/users', 'POST', { email: unique('never-created'), password: PASSWORD, role: 'insurer_admin' }],
    [`/api/v1/auth/users/${me.body.user.user_id}/role`, 'POST', { role: 'insurer_admin' }],
    ['/api/ai/test', 'POST', {}], ['/api/providers/telecom/mode', 'POST', { mode: 'synthetic', note: 'must be denied' }],
    ['/api/providers/telecom/check', 'POST', {}], ['/api/providers/contract', 'GET', undefined],
  ] as const) expect((await api(page, path, method, body)).status).toBe(403);
  expect((await api(page, '/api/v1/auth/mfa/setup', 'POST', {})).status).toBe(200); // own account only
  await page.goto('/settings/integrations?ui=v1');
  await expect(page.getByRole('table', { name: 'Integration adapters' })).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(1);
  await context.clearCookies();
});

test('maker-checker: creator cannot approve; a different administrator activates the pending money role', async ({ page }) => {
  await signup(page);
  const email = unique('pending-finance');
  const finance = await api(page, '/api/v1/auth/users', 'POST', { email, password: PASSWORD, role: 'finance' });
  expect(finance.body.user.status).toBe('disabled');
  expect(finance.body.awaiting_second_admin).toBe(true);
  await page.reload();
  const row = page.getByTestId(`org-user-${email}`);
  await expect(row.getByRole('button', { name: 'Approve', exact: true })).toBeDisabled();
  await expect(row).toContainText('a different administrator must approve');
  await capture(page, 'pending-finance');
  const path = `/api/v1/auth/users/${finance.body.user.user_id}/role/approve`;
  const request = { request_id: finance.body.user.pending_role.request_id };
  expect((await api(page, path, 'POST', request)).status).toBe(409);
  expect((await api(page, '/api/v1/auth/login', 'POST', { email, password: PASSWORD })).status).toBe(403);
  const coemail = unique('coadmin');
  const co = await api(page, '/api/v1/auth/users', 'POST', { email: coemail, password: PASSWORD, role: 'insurer_admin' });
  expect(co.body.user.status).toBe('active');
  const login = await api(page, '/api/v1/auth/login', 'POST', { email: coemail, password: PASSWORD });
  expect((await api(page, path, 'POST', request, login.body.access_token)).body.user.status).toBe('active');
});

test('connector errors: plain words, code-only permission failures, collapsed whitelisted IT diagnostics', async ({ page }) => {
  await signup(page);
  await page.route('**/api/ai/status', route => route.fulfill({ json: { mode: 'cloud_api', configured: true, provider_host: 'example.invalid', model: 'fictional-model', last_call: { ok: false, at: '2026-11-29T08:00:00Z', code: 'CLOUD_MODEL_TIMEOUT', uses_current_setting: true } } }));
  await page.route('**/api/v1/agents/backend/status', route => route.fulfill({ json: { configured: true, bridge_host: 'example.invalid', bridge_check: 'failed (BRIDGE_TIMEOUT)', last_call: { outcome: 'failed', code: 'BRIDGE_HTTP_ERROR', http_status: 502, at: '2026-11-29T08:00:00Z' }, unexpected_secret: 'must-never-render' } }));
  await page.reload();
  await expect(page.getByTestId('ai-model-answered')).toContainText('took too long');
  expect(await page.locator('main').innerText()).not.toMatch(/CLOUD_MODEL_TIMEOUT|BRIDGE_HTTP_ERROR|BRIDGE_TIMEOUT|must-never-render/);
  await expect(page.locator('pre')).toHaveCount(0);
  await expect(page.locator('details[open]')).toHaveCount(0);
  await capture(page, 'connector-errors-collapsed');
  const diagnostics = page.getByTestId('ai-connection').getByTestId('connection-technical-details');
  await diagnostics.getByText('Technical details for IT', { exact: true }).click();
  await expect(diagnostics).toContainText('CLOUD_MODEL_TIMEOUT');
  await diagnostics.getByText('Technical details for IT', { exact: true }).click();
  await page.route('**/api/ai/test', route => route.fulfill({ status: 403, json: { error: 'ROLE_NOT_ALLOWED' } }));
  await page.getByTestId('ai-test-btn').click();
  await expect(page.getByTestId('ai-connection')).toContainText('Only an organisation administrator can');
  expect(await page.locator('main').innerText()).not.toContain('ROLE_NOT_ALLOWED');
  await capture(page, 'connector-role-denied');
  await page.unroute('**/api/ai/status'); await page.unroute('**/api/v1/agents/backend/status');
  await page.route('**/api/ai/status', route => route.abort('failed'));
  await page.route('**/api/v1/agents/backend/status', route => route.abort('failed'));
  await page.reload();
  await expect(page.getByTestId('ai-connection')).toContainText('Check your connection and try again');
  await expect(page.getByTestId('claims-agents-bridge')).toContainText('Check your connection and try again');
  expect(await page.locator('main').innerText()).not.toContain('Failed to fetch');
  await capture(page, 'connector-network-errors');
});


test('all fifteen sample roles retain their Settings boundary; only Forensics gains read-only inventory', async ({ page }) => {
  test.setTimeout(120_000);
  const blocked = new Set(['policyholder', 'beneficiary', 'agent', 'nahalabs_support']);
  for (const role of ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_forensics', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support']) {
    await page.goto('/login');
    const login = await api(page, '/api/auth/login', 'POST', { email: role.replace(/_/g, '.') + '@sample.claimtrace.test', password: 'Sample#2026' });
    expect(login.status).toBe(200);
    await page.evaluate(bundle => {
      localStorage.setItem('nahashield-auth-session', JSON.stringify({ token: bundle.access_token, userId: bundle.user.user_id, email: bundle.user.email, role: bundle.user.role, expiresAt: Date.now() + bundle.expires_in * 1000 }));
      localStorage.removeItem('nahashield-refresh-token');
    }, login.body);
    await page.goto('/settings/integrations');
    if (blocked.has(role)) await expect(page.getByTestId('admin-restricted')).toBeVisible();
    else await expect(page.getByRole('table', { name: 'Integration adapters' })).toBeVisible();
    await page.goto('/settings');
    if (blocked.has(role) || role === 'head_of_forensics') await expect(page.getByTestId('admin-restricted')).toBeVisible();
    else await expect(page.getByTestId('settings-role-account')).toBeVisible();
  }
});
