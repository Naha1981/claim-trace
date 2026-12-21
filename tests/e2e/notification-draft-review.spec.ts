// UI response fixtures only; actual signed guards and persistence are HTTP tests.
import { test, expect, type Page } from '@playwright/test';
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });

const draft = (id = 'SYN-ntf') => ({ notification_id: id, claim_id: 'SYN-claim', recipient_id: 'SYN-recipient', channel: 'sms', language: 'en', template_id: 'claim_documents_required_v1', rendered_body: 'SYN insurer: please provide the document listed in our letter.', wording_warnings: [] as string[], status: 'draft_requires_human_approval', draft_sha256: 'a'.repeat(64), send_disabled: true, approval_integrity: 'not_recorded' });
async function open(page: Page, signed = true) {
  if (signed) await page.addInitScript(() => localStorage.setItem('nahashield-auth-session', JSON.stringify({ token: 'SYN-ui-response-fixture-not-a-server-token', userId: 'SYN-reviewer', email: 'synthetic@example.invalid', name: 'SYN reviewer', role: 'claims_manager', expiresAt: Date.now() + 3600000 })));
  await page.goto('/finding-reviews', { waitUntil: 'domcontentloaded' });
  return page.getByRole('region', { name: 'Independent notification wording review', exact: true });
}
test('signed UI records only explicitly acknowledged exact wording and never delivery', async ({ page }) => {
  const calls: { method: string; body: unknown }[] = []; const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/v1/notifications/**', route => {
    const method = route.request().method(); calls.push({ method, body: route.request().postDataJSON() });
    return route.fulfill({ json: method === 'GET' ? draft() : { ...draft(), status: 'draft_approved_not_sent', approval_integrity: 'recorded_metadata_matches', approved_by: 'SYN-reviewer', approved_at: '2026-11-29T12:00:00.000Z', approved_draft_sha256: 'a'.repeat(64), approval_receipt_sha256: 'b'.repeat(64) } });
  });
  const panel = await open(page); expect(calls).toEqual([]); await panel.getByLabel('Independent notification API ID', { exact: true }).fill('SYN-ntf'); await panel.getByRole('button', { name: 'Read notification draft', exact: true }).click();
  await expect(panel.getByLabel('Notification draft snapshot', { exact: true })).toContainText('SYN-recipient'); const approve = panel.getByRole('button', { name: 'Record wording approval — do not send', exact: true }); await expect(approve).toBeDisabled();
  await panel.getByRole('checkbox').check(); await approve.click(); await expect(panel.getByRole('status')).toContainText('Wording approval recorded — not sent'); await expect(approve).toHaveCount(0);
  expect(calls).toEqual([{ method: 'GET', body: null }, { method: 'POST', body: { expected_draft_sha256: 'a'.repeat(64), acknowledged_not_sent: true } }]); expect(errors).toEqual([]);
});
test('unsigned read never calls notification API or substitutes sample success', async ({ page }) => {
  let calls = 0; await page.route('**/api/v1/notifications/**', route => { calls++; return route.fulfill({ json: draft() }); });
  const panel = await open(page, false); await panel.getByLabel('Independent notification API ID', { exact: true }).fill('SYN-ntf'); await panel.getByRole('button', { name: 'Read notification draft', exact: true }).click(); await expect(panel.getByRole('alert')).toContainText('Sign in'); expect(calls).toBe(0); await expect(panel.getByRole('checkbox')).toHaveCount(0);
});
test('warnings, inconsistent metadata and malformed delivery claims cannot expose approval', async ({ page }) => {
  let count = 0;
  await page.route('**/api/v1/notifications/**', route => { count++; return route.fulfill({ json: count === 1 ? { ...draft(), status: 'draft_needs_rewording', wording_warnings: ['fraud'] } : count === 2 ? { ...draft(), status: 'draft_approved_not_sent', approval_integrity: 'review_required' } : { ...draft(), send_disabled: false } }); });
  const panel = await open(page); await panel.getByLabel('Independent notification API ID', { exact: true }).fill('SYN-ntf'); const load = panel.getByRole('button', { name: 'Read notification draft', exact: true });
  await load.click(); await expect(panel.getByRole('alert')).toContainText('Wording checks flagged'); await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await load.click(); await expect(panel.getByRole('alert')).toContainText('metadata needs review'); await expect(panel.getByRole('status')).toHaveCount(0);
  await load.click(); await expect(panel.getByRole('alert')).toContainText('disabled-delivery'); await expect(panel.getByLabel('Notification draft snapshot', { exact: true })).toHaveCount(0);
});
test('stale or denied approval clears old draft and acknowledgement before retry', async ({ page }) => {
  let writes = 0;
  await page.route('**/api/v1/notifications/**', route => route.request().method() === 'GET' ? route.fulfill({ json: draft() }) : route.fulfill({ status: ++writes === 1 ? 409 : 403, json: { error: { message: writes === 1 ? 'SYN draft changed; read again' : 'SYN permission denied' } } }));
  const panel = await open(page); await panel.getByLabel('Independent notification API ID', { exact: true }).fill('SYN-ntf');
  for (const message of ['SYN draft changed', 'SYN permission denied']) {
    await panel.getByRole('button', { name: 'Read notification draft', exact: true }).click(); await expect(panel.getByRole('checkbox')).not.toBeChecked(); await panel.getByRole('checkbox').check(); await panel.getByRole('button', { name: 'Record wording approval — do not send', exact: true }).click();
    await expect(panel.getByRole('alert')).toContainText(message); await expect(panel.getByLabel('Notification draft snapshot', { exact: true })).toHaveCount(0); await expect(panel.getByRole('status')).toHaveCount(0);
  }
});
test('late result cannot repopulate an edited notification ID', async ({ page }) => {
  let release!: () => void; let calls = 0; const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/notifications/**', async route => { calls++; if (calls === 1) await held; return route.fulfill({ json: draft() }); });
  const panel = await open(page); const input = panel.getByLabel('Independent notification API ID', { exact: true }); await input.fill('SYN-ntf'); await panel.getByRole('button', { name: 'Read notification draft', exact: true }).click(); await expect.poll(() => calls).toBe(1); await input.fill('SYN-other'); const response = page.waitForResponse(r => r.url().endsWith('/SYN-ntf')); release(); await response;
  await expect(panel.getByLabel('Notification draft snapshot', { exact: true })).toHaveCount(0); await input.fill('SYN-ntf'); await panel.getByRole('button', { name: 'Read notification draft', exact: true }).click(); await expect(panel.getByRole('checkbox')).toBeVisible();
});
test('draft guidance and controls remain readable without overflow in both themes', async ({ page }) => {
  await page.route('**/api/v1/notifications/**', route => route.fulfill({ json: draft() }));
  const panel = await open(page); await panel.getByLabel('Independent notification API ID', { exact: true }).fill('SYN-ntf'); await panel.getByRole('button', { name: 'Read notification draft', exact: true }).click();
  await expect(panel.getByRole('checkbox')).toBeVisible();
  for (const width of [1440, 390]) { await page.setViewportSize({ width, height: 1000 }); for (const theme of ['light', 'dark']) {
    if (await page.locator('html').getAttribute('data-theme') !== theme) { const toggle = page.getByRole('button', { name: /Switch to .* mode/ }); if (!(await toggle.isVisible())) await page.getByRole('button', { name: 'More options', exact: true }).click(); await toggle.click(); }
    for (const el of [panel.locator('p').first(), panel.locator('p.text-amber-900').first(), panel.getByRole('button', { name: 'Read notification draft', exact: true }), panel.getByRole('checkbox').locator('..')]) {
      const ratio = await el.evaluate(el => { const rgb = (v: string) => (v.match(/[\d.]+/g) || []).map(Number); const lum = (v: number[]) => v.slice(0, 3).map(c => { const n = c / 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0); let bg = [255, 255, 255]; let node: Element | null = el; while (node) { const v = rgb(getComputedStyle(node).backgroundColor); if (v.length === 3 || v[3] === 1) { bg = v; break; } node = node.parentElement; } const a = lum(rgb(getComputedStyle(el).color)); const b = lum(bg); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); }); expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
    const box = await panel.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(width); expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  } }
});

test('cached and pending wording snapshots are discarded on role A-B-A changes', async ({ page }) => {
  // Isolated component prop lifecycle probe, not a permission simulation.
  let calls = 0; let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/notifications/**', async route => { calls++; if (calls === 2) await held; return route.fulfill({ json: draft() }); });
  await open(page);
  await page.evaluate(async () => {
    const rp = '/node_modules/.vite/deps/react.js'; const dp = '/node_modules/.vite/deps/react-dom_client.js'; const cp = '/src/components/NotificationDraftReview.tsx';
    const React = (await import(/* @vite-ignore */ rp)).default; const { createRoot } = (await import(/* @vite-ignore */ dp)).default; const { NotificationDraftReview } = await import(/* @vite-ignore */ cp);
    const host = document.createElement('div'); host.id = 'notification-role-probe'; document.body.append(host);
    function Probe() { const [role, setRole] = React.useState('head_of_forensics'); return React.createElement('div', null, React.createElement('button', { onClick: () => setRole('legal_recoveries') }, 'Probe wording role B'), React.createElement('button', { onClick: () => setRole('head_of_forensics') }, 'Probe wording role A'), React.createElement(NotificationDraftReview, { role })); }
    createRoot(host).render(React.createElement(Probe));
  });
  const probe = page.locator('#notification-role-probe'); const panel = probe.getByRole('region', { name: 'Independent notification wording review', exact: true });
  await panel.getByLabel('Independent notification API ID', { exact: true }).fill('SYN-ntf'); const load = panel.getByRole('button', { name: 'Read notification draft', exact: true }); const snapshot = panel.getByLabel('Notification draft snapshot', { exact: true });
  const roundTrip = async () => { await probe.getByRole('button', { name: 'Probe wording role B', exact: true }).click(); await probe.getByRole('button', { name: 'Probe wording role A', exact: true }).click(); };
  await load.click(); await expect(snapshot).toBeVisible(); await roundTrip(); await expect(snapshot).toHaveCount(0);
  await load.click(); await expect.poll(() => calls).toBe(2); await roundTrip(); const response = page.waitForResponse(r => r.url().endsWith('/SYN-ntf')); release(); await response; await expect(snapshot).toHaveCount(0);
  await load.click(); await expect(snapshot).toBeVisible(); await expect(panel.getByRole('checkbox')).not.toBeChecked();
});
test('signed-session change during a pending read cannot expose the former session draft', async ({ page }) => {
  let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let calls = 0;
  await page.route('**/api/v1/notifications/**', async route => { calls++; await held; return route.fulfill({ json: draft() }); });
  const panel = await open(page); await panel.getByLabel('Independent notification API ID', { exact: true }).fill('SYN-ntf'); await panel.getByRole('button', { name: 'Read notification draft', exact: true }).click(); await expect.poll(() => calls).toBe(1);
  await page.evaluate(() => localStorage.removeItem('nahashield-auth-session')); const response = page.waitForResponse(r => r.url().endsWith('/SYN-ntf')); release(); await response; await expect(panel.getByLabel('Notification draft snapshot', { exact: true })).toHaveCount(0); await expect(panel.getByRole('checkbox')).toHaveCount(0);
});
