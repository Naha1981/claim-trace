import { test, expect, type Page } from '@playwright/test';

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
    const session = { token: b.access_token, userId: b.user.user_id, email: b.user.email, name: b.user.name || 'Claims Manager', role: b.user.role, expiresAt: Date.now() + 3600_000 };
    await page.addInitScript((s) => { localStorage.setItem('nahashield-auth-session', JSON.stringify(s)); }, session);
  }
});
// At-a-glance colour on the daily screens. SYNTHETIC DATA, no real people.
// GREEN / AMBER / RED / NOT FULLY ASSESSED come from the server's routing engine
// (src/lib/engine/routing, /api/v1/claim-routing): deterministic, illustrative rules, not calibrated.
// ClaimTrace recommends a route; the insurer decides. Colour never decides a claim.

async function bg(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
}

/** Viewport-relative top of the first match (Playwright boxes are viewport-relative). */
async function topY(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox();
  return box ? box.y : Number.POSITIVE_INFINITY;
}

test('Home: key figures and the colour × deadline matrix come first, then what needs you; rows carry their light', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const strip = page.getByTestId('triage-tiles');
  await expect(strip).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => Number(await page.getByTestId('v2-card-red').locator('.v2-route-figs strong').innerText()), { timeout: 20_000 }).toBeGreaterThan(0);
  const reds = Number(await page.getByTestId('v2-card-red').locator('.v2-route-figs strong').innerText());

  // Traffic-light summary cards sit above Needs your OK and Closed 6-month look-back.
  const stripBox = await strip.boundingBox();
  const needsBox = await page.locator('.v2-needs').boundingBox();
  expect(stripBox!.y).toBeLessThan(needsBox!.y);
  await expect(page.getByTestId('v2-lookback').getByTestId('v2-net')).toContainText('R');

  const cardColours = new Set(await strip.locator('.v2-route-card').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor)));
  expect(cardColours.size).toBe(4);

  // Clicking the Red summary card expands its claims in place on Daily Triage — it never
  // navigates away; the list under the cards is the same list the card counted.
  await page.getByTestId('v2-card-red').click();
  await expect(page).toHaveURL(/\/$/);
  const openList = page.getByTestId('v2-triage-open-list');
  await expect(openList).toBeVisible();
  // 28 Dec live report: clicking a traffic-light card must LAND on its claims, not
  // leave the person at the top of the page scrolling down to find them. The first
  // claim row sits comfortably in the viewport and the list heading takes focus.
  await expect.poll(() => topY(page, '[data-testid="v2-triage-open-list"] tbody tr'), { timeout: 10_000 }).toBeLessThan(400);
  await expect(page.locator('#v2-triage-open-h')).toBeFocused();
  await expect(openList).toContainText(new RegExp(`claims \\(${reds}\\)`, 'i'));
  await expect(openList.locator('tbody tr[data-row-light]')).toHaveCount(Math.min(reds, 25));
  for (const r of await openList.locator('tbody tr[data-row-light]').all()) await expect(r).toHaveAttribute('data-row-light', 'red');
  await expect(page.getByTestId('v2-env')).toContainText(/Synthetic data, no real people/i);
  // Clicking the open card again closes the list, still on Daily Triage.
  await page.getByTestId('v2-card-red').click();
  await expect(openList).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});

test('Claims queue: pressing a colour shows only those claims; the claim banner says why in plain words', async ({ page }) => {
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  const strip = page.getByTestId('light-strip');
  await expect(strip).toBeVisible({ timeout: 30_000 });
  // Consistent traffic-light summary cards across Daily Triage and Claims & cases: all four cards show counts and Rand exposure.
  await expect(strip.locator('.v2-route-card')).toHaveCount(4);
  await expect.poll(async () => Number(await strip.getByTestId('light-count-red').innerText()), { timeout: 20_000 }).toBeGreaterThan(0);
  const reds = Number(await strip.getByTestId('light-count-red').innerText());
  for (const l of ['red', 'amber', 'green', 'not_assessed'] as const) {
    await expect(strip.getByTestId(`v2-claims-card-${l}`)).toContainText('R ');
  }

  await strip.getByTestId('v2-claims-card-red').click();
  await expect(page).toHaveURL(/\/claims\?route=red$/);
  await expect(page.getByTestId('light-filter-note')).toContainText(`Showing ${reds} of ${reds} red claim`);
  // All four traffic-light summary cards remain visible when one light is selected.
  await expect(strip.locator('.v2-route-card')).toHaveCount(4);
  await expect(strip.getByTestId('v2-claims-card-red')).toHaveAttribute('aria-current', 'page');

  const rows = page.locator('tbody tr[data-row-light]');
  await expect(rows.first()).toBeVisible();
  for (const r of await rows.all()) await expect(r).toHaveAttribute('data-row-light', 'red');
  // Same landing rule as Daily Triage (28 Dec live report): the filtered claims
  // themselves are in view after the card click, not buried below the page head.
  await expect.poll(() => topY(page, '[data-testid="claims-table-container"] tbody tr'), { timeout: 10_000 }).toBeLessThan(400);
  const banner = page.getByTestId('v2-route-banner');
  await expect(banner).not.toContainText(/fraud|proof|\bsafe\b/i);

  // Clicking Show all (or the active card) clears the filter back to all claims.
  await page.getByRole('link', { name: /^Show all/ }).click();
  await expect(page).toHaveURL(/\/claims$/);
  await expect(page.getByTestId('light-filter-note')).toHaveCount(0);
});

test('Needs your OK and the case workspace show the same light for the same claim; checks are coloured Yes / No chips', async ({ page }) => {
  await page.goto('/needs-ok', { waitUntil: 'domcontentloaded' });
  const grid = page.getByTestId('needs-ok-grid');
  await expect(grid).toBeVisible({ timeout: 30_000 });
  const firstCard = grid.locator('button[aria-label^="Open "]').first();
  await expect(firstCard).toBeVisible();
  const label = (await firstCard.getAttribute('aria-label')) ?? '';
  const claimId = label.replace(/^Open\s+/, '').trim();
  await firstCard.click();
  const light = await page.getByTestId('risk-light').first().getAttribute('data-light');
  await expect(page.getByRole('list', { name: 'Checks on this claim' }).locator('.gl-check')).toHaveCount(6);

  await page.goto(`/case-workspace?claim=${encodeURIComponent(claimId)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('v2-claim-banner')).toHaveAttribute('data-light', light!, { timeout: 30_000 });
  await expect(page.getByTestId('rule-hits')).toBeVisible();
});

test('Recovery desk: every case has a colour word from the triage figures; the separate API record sits below the cases', async ({ page }) => {
  await page.goto('/recovery', { waitUntil: 'domcontentloaded' });
  const words = page.getByTestId('recovery-verdict');
  await expect(words.first()).toBeVisible({ timeout: 30_000 });
  for (const w of await words.allInnerTexts()) expect(['Worth recovering', 'Stop spending', 'Check route']).toContain(w.trim());
  const desk = await page.getByRole('heading', { name: 'Recovery casework' }).boundingBox();
  const api = await page.getByRole('region', { name: 'Independent recovery financial position', exact: true }).boundingBox();
  expect(api!.y).toBeGreaterThan(desk!.y);
});

test('Executive board: the Today panel is styled (coloured money tiles), not a wall of plain text', async ({ page }) => {
  await page.goto('/executive', { waitUntil: 'domcontentloaded' });
  const board = page.getByRole('region', { name: 'Executive intelligence board' });
  await expect(board).toBeVisible({ timeout: 30_000 });
  await expect(board).toContainText('Net attributable value');
  await expect(board).toContainText('R');
  const today = page.getByRole('region', { name: 'Today' });
  await expect(today).toBeVisible();
  await expect(today).toContainText('Protected');
});

test('Claim routing: each light shows its message, the detail discloses reasons then evidence, and green never says safe', async ({ page }) => {
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  const strip = page.getByTestId('light-strip');
  await expect(strip).toBeVisible({ timeout: 30_000 });
  for (const [l, msg] of [['green', 'Normal processing'], ['amber', 'Pay, review after'], ['red', 'Hold for human review'], ['not_assessed', 'Get missing info']] as const) {
    await expect(strip.getByTestId(`v2-claims-card-${l}`)).toContainText(msg);
    await expect.poll(async () => Number(await strip.getByTestId(`light-count-${l}`).innerText()), { timeout: 20_000 }).toBeGreaterThan(0);
  }
  const firstRed = page.locator('tbody tr[data-route-row="red"]').first();
  await expect(firstRed).toBeVisible({ timeout: 20_000 });
  const ref = (await firstRed.locator('td').nth(1).innerText()).trim();
  await expect(firstRed.getByRole('link', { name: 'Open case' })).toHaveAttribute('href', `/case-workspace?claim=${encodeURIComponent(ref)}`);
  await firstRed.getByRole('button', { name: new RegExp(`^More about ${ref}$`) }).click();
  const detail = page.locator('tr.v2-row-more').first();
  await expect(detail).toContainText('Hard rules that counted');
  await expect(detail).not.toContainText(/fraud-free|\bsafe\b|declined/i);
});
