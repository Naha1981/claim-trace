// UI response fixtures only; signed tenant/role/realm/financial guards are HTTP tests.
import { test, expect, type Page } from '@playwright/test';
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

const position = (id = 'SYN-recovery-A') => ({ schema_version: 1, mode: 'recorded_recovery_position', recovery_case_id: id, status: 'open', generated_at: '2026-11-29T12:00:00.000Z', currency: 'unspecified', amounts: { paid_principal_cents: 10000, pending_receipts_cents: 2000, recorded_cleared_receipts_cents: 3000, written_off_cents: 1000, unallocated_principal_cents: 4000 }, bank_cash_verified: false, production_ready: false, limitations: ['Process-local only; restart loses state.', 'No original bank authentication.', 'Currency is not recorded.', 'No processing or release approval.'] });
async function open(page: Page) {
  await page.goto('/recovery', { waitUntil: 'domcontentloaded' });
  return page.getByRole('region', { name: 'Independent recovery financial position', exact: true });
}

test('independent recovery position loads explicitly, separates figures and makes no writes', async ({ page }) => {
  const calls: string[] = []; const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/v1/recovery-cases/*/financial-position', route => { calls.push(route.request().method()); return route.fulfill({ json: position() }); });
  const panel = await open(page); expect(calls).toEqual([]); await expect(panel.getByLabel('Recorded recovery position result', { exact: true })).toHaveCount(0);
  await panel.getByLabel('Independent recovery API case ID', { exact: true }).fill('SYN-recovery-A'); await panel.getByRole('button', { name: 'Read recorded recovery position', exact: true }).click();
  const result = panel.getByLabel('Recorded recovery position result', { exact: true }); await expect(result).toBeVisible();
  for (const text of ['10000', '2000', '3000', '1000', '4000', 'bank cash not independently verified', 'Currency is not recorded', 'not recovered cash', 'not a verified debt']) await expect(result).toContainText(text);
  await expect(result.locator('button,input,textarea,a')).toHaveCount(0); expect(calls).toEqual(['GET']); expect(errors).toEqual([]);
});

test('denied, wrong-record and unbalanced responses remove old results and offer retry without sample success', async ({ page }) => {
  let count = 0;
  await page.route('**/api/v1/recovery-cases/*/financial-position', route => {
    count++; if (count === 2) return route.fulfill({ status: 403, json: { error: { message: 'SYN financial permission denied' } } });
    const value = position(count === 3 ? 'SYN-foreign' : 'SYN-recovery-A'); if (count === 4) value.amounts.recorded_cleared_receipts_cents++;
    return route.fulfill({ json: value });
  });
  const panel = await open(page); await panel.getByLabel('Independent recovery API case ID', { exact: true }).fill('SYN-recovery-A');
  const load = panel.getByRole('button', { name: 'Read recorded recovery position', exact: true }); const result = panel.getByLabel('Recorded recovery position result', { exact: true });
  await load.click(); await expect(result).toBeVisible(); await load.click(); await expect(result).toHaveCount(0); await expect(panel.getByRole('alert')).toContainText('SYN financial permission denied');
  for (let i = 0; i < 2; i++) { await load.click(); await expect(panel.getByRole('alert')).toContainText('complete, balanced'); await expect(result).toHaveCount(0); }
  await load.click(); await expect(result).toBeVisible(); await panel.getByLabel('Independent recovery API case ID', { exact: true }).fill('SYN-recovery-B'); await expect(result).toHaveCount(0);
});

test('late prior-record response cannot appear after an ID edit and scope round trip', async ({ page }) => {
  let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let started = false;
  await page.route('**/api/v1/recovery-cases/*/financial-position', async route => { started = true; await held; await route.fulfill({ json: position() }); });
  const panel = await open(page); const input = panel.getByLabel('Independent recovery API case ID', { exact: true });
  await input.fill('SYN-recovery-A'); await panel.getByRole('button', { name: 'Read recorded recovery position', exact: true }).click(); await expect.poll(() => started).toBe(true);
  await input.fill('SYN-recovery-B'); await input.fill('SYN-recovery-A'); const response = page.waitForResponse(r => r.url().endsWith('/SYN-recovery-A/financial-position')); release(); await response;
  await expect(panel.getByLabel('Recorded recovery position result', { exact: true })).toHaveCount(0);
});

test('financial figures and warnings fit mobile and desktop in both themes', async ({ page }) => {
  await page.route('**/api/v1/recovery-cases/*/financial-position', route => route.fulfill({ json: position() }));
  const panel = await open(page); await panel.getByLabel('Independent recovery API case ID', { exact: true }).fill('SYN-recovery-A'); await panel.getByRole('button', { name: 'Read recorded recovery position', exact: true }).click();
  await expect(panel.getByLabel('Recorded recovery position result', { exact: true })).toBeVisible();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
      const bounds = await panel.boundingBox(); expect(bounds).not.toBeNull(); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1); expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const colors = await panel.getByRole('heading').evaluate(el => ({ fg: getComputedStyle(el).color, bg: getComputedStyle(el.closest('section')!).backgroundColor }));
      const lum = (s: string) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number).map(v => { const x = v / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
      const a = lum(colors.fg); const b = lum(colors.bg); expect((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('cached and pending financial results do not survive a view-role round trip', async ({ page }) => {
  // Isolated prop lifecycle probe only; signed HTTP tests prove actual authority.
  let calls = 0; let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/recovery-cases/*/financial-position', async route => { calls++; if (calls === 2) await held; await route.fulfill({ json: position() }); });
  await page.goto('/recovery', { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    const reactPath = '/node_modules/.vite/deps/react.js'; const domPath = '/node_modules/.vite/deps/react-dom_client.js'; const componentPath = '/src/components/RecoveryFinancialPosition.tsx';
    const React = (await import(/* @vite-ignore */ reactPath)).default; const { createRoot } = (await import(/* @vite-ignore */ domPath)).default; const { RecoveryFinancialPosition } = await import(/* @vite-ignore */ componentPath);
    const host = document.createElement('div'); host.id = 'recovery-role-probe'; document.body.append(host);
    function Probe() { const [role, setRole] = React.useState('head_of_forensics'); return React.createElement('div', null,
      React.createElement('button', { onClick: () => setRole('legal_recoveries') }, 'Probe financial role B'), React.createElement('button', { onClick: () => setRole('head_of_forensics') }, 'Probe financial role A'), React.createElement(RecoveryFinancialPosition, { role })); }
    createRoot(host).render(React.createElement(Probe));
  });
  const probe = page.locator('#recovery-role-probe'); const panel = probe.getByRole('region', { name: 'Independent recovery financial position', exact: true });
  const load = panel.getByRole('button', { name: 'Read recorded recovery position', exact: true }); const result = panel.getByLabel('Recorded recovery position result', { exact: true });
  const roundTrip = async () => { await probe.getByRole('button', { name: 'Probe financial role B', exact: true }).click(); await probe.getByRole('button', { name: 'Probe financial role A', exact: true }).click(); };
  await panel.getByLabel('Independent recovery API case ID', { exact: true }).fill('SYN-recovery-A'); await load.click(); await expect(result).toBeVisible();
  await roundTrip(); await expect(result).toHaveCount(0);
  await load.click(); await expect.poll(() => calls).toBe(2); await roundTrip();
  const response = page.waitForResponse(r => r.url().endsWith('/SYN-recovery-A/financial-position')); release(); await response; await expect(result).toHaveCount(0);
  await load.click(); await expect(result).toBeVisible(); expect(calls).toBe(3);
});
