import { test, expect, type Page } from '@playwright/test';

import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });
// At-a-glance colour on the daily screens. SYNTHETIC DATA, no real people.
// GREEN / AMBER / RED / NOT FULLY ASSESSED come from the server's routing engine
// (src/lib/engine/routing, /api/v1/claim-routing): deterministic, illustrative rules, not calibrated.
// ClaimTrace recommends a route; the insurer decides. Colour never decides a claim.

async function bg(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
}

test('Home: key figures and the colour × deadline matrix come first, then what needs you; rows carry their light', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const board = page.getByRole('region', { name: 'Executive intelligence board' });
  const matrix = page.getByTestId('home-matrix');
  await expect(matrix).toBeVisible({ timeout: 30_000 });
  // Key figures sit above "Needs you".
  const boardBox = await board.boundingBox();
  const needsBox = await page.locator('#home-needs').boundingBox();
  expect(boardBox!.y).toBeLessThan(needsBox!.y);
  for (const k of ['Net value to date', 'Protected', 'Saved', 'Recovered', 'At risk now']) await expect(board.getByLabel('Key figures').getByText(k, { exact: true })).toBeVisible();
  // Every waiting claim is in exactly one box of the matrix.
  let total = 0; let reds = 0;
  for (const l of ['red', 'amber', 'green', 'not_assessed']) for (const b of ['overdue', 'soon', 'later']) {
    const n = Number(await matrix.getByTestId(`matrix-${l}-${b}`).locator('b').innerText());
    total += n; if (l === 'red') reds += n;
  }
  const waiting = Number((await page.locator('#home-needs').locator('..').locator('.ct-muted').first().innerText()).match(/\d+/)![0]);
  expect(total).toBe(waiting);
  expect(reds).toBeGreaterThan(0);
  // "At risk now" is the open red + amber rands shown in the matrix totals, not savings.
  await expect(page.getByTestId('home-at-risk')).toContainText('R');
  const rowColours = new Set(await matrix.locator('tbody th').evaluateAll((els) => els.map((e) => getComputedStyle(e).borderLeftColor)));
  expect(rowColours.size).toBe(4);
  const rows = page.locator('.ct-rows [data-row-light]');
  expect(await rows.count()).toBeGreaterThan(0);
  for (const row of await rows.all()) {
    const light = await row.getAttribute('data-row-light');
    await expect(row.getByTestId('risk-light')).toHaveAttribute('data-light', light === 'grey' ? 'not_assessed' : light!);
  }
  // Tapping a matrix row opens the claims queue showing only that colour.
  await matrix.getByRole('button', { name: 'Open RED claims' }).click();
  await expect(page).toHaveURL(/\/claims$/);
  await expect(page.getByTestId('light-filter-note')).toContainText(`Showing ${reds} red claim`);
  for (const r of await page.locator('tbody tr[data-row-light]').all()) await expect(r).toHaveAttribute('data-row-light', 'red');
  await expect(page.getByText('SYNTHETIC DATA, no real people').first()).toBeVisible();
});

test('Claims queue: pressing a colour shows only those claims; the claim banner says why in plain words', async ({ page }) => {
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  const strip = page.getByTestId('light-strip');
  await expect(strip).toBeVisible({ timeout: 30_000 });
  const reds = Number(await strip.getByTestId('light-count-red').innerText());
  await strip.getByRole('button', { name: /^RED, Human review required:/ }).click();
  await expect(page.getByTestId('light-filter-note')).toContainText(`Showing ${reds} red claim`);
  const rows = page.locator('tbody tr[data-row-light]');
  await expect(rows.first()).toBeVisible();
  for (const r of await rows.all()) await expect(r).toHaveAttribute('data-row-light', 'red');
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(page.getByTestId('light-filter-note')).toHaveCount(0);
  const verdict = page.getByTestId('claim-verdict');
  await expect(verdict.getByTestId('risk-light')).toBeVisible();
  await expect(verdict).not.toContainText(/fraud|proof|\bsafe\b/i);
  // Bank check is a coloured pill, not plain text.
  await expect(page.locator('tbody .gl-pill').first()).toBeVisible();
});

test('Needs your OK and the case workspace show the same light for the same claim; checks are coloured Yes / No chips', async ({ page }) => {
  await page.goto('/needs-ok', { waitUntil: 'domcontentloaded' });
  const verdict = page.getByTestId('needs-ok-verdict');
  await expect(verdict).toBeVisible({ timeout: 30_000 });
  const light = await verdict.getByTestId('risk-light').getAttribute('data-light');
  const claimId = (await page.locator('[aria-label="Review queue"] button[aria-pressed="true"] .font-semibold').first().innerText()).trim();
  const chips = page.getByRole('list', { name: 'Checks on this claim' }).locator('.gl-check');
  await expect(chips).toHaveCount(6);
  expect(await page.locator('.gl-check.is-hit').count() + await page.locator('.gl-check.is-clear').count()).toBe(6);
  await page.goto(`/case-workspace?claim=${claimId}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('case-verdict').getByTestId('risk-light')).toHaveAttribute('data-light', light!, { timeout: 30_000 });
  await expect(page.getByTestId('rule-hits').locator('.gl-pill').first()).toBeVisible();
});

test('Recovery desk: every case has a colour word from the triage figures; the separate API record sits below the cases', async ({ page }) => {
  await page.goto('/recovery', { waitUntil: 'domcontentloaded' });
  const words = page.getByTestId('recovery-verdict');
  await expect(words.first()).toBeVisible({ timeout: 30_000 });
  for (const w of await words.allInnerTexts()) expect(['Worth recovering', 'Stop spending', 'Check route']).toContain(w.trim());
  const desk = await page.getByRole('heading', { name: 'Recovery & Asset-Tenure Triage Desk' }).boundingBox();
  const api = await page.getByRole('region', { name: 'Independent recovery financial position', exact: true }).boundingBox();
  expect(api!.y).toBeGreaterThan(desk!.y);
});

test('Executive board: the Today panel is styled (coloured money tiles), not a wall of plain text', async ({ page }) => {
  await page.goto('/executive', { waitUntil: 'domcontentloaded' });
  const hero = page.locator('.today-hero');
  await expect(hero).toBeVisible({ timeout: 30_000 });
  expect(await hero.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('solid');
  const tiles = hero.locator('.today-kpi');
  await expect(tiles).toHaveCount(3);
  const colours = new Set(await tiles.evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor)));
  expect(colours.size).toBe(3);
  await expect(hero.locator('[data-row-light]').first().getByTestId('risk-light')).toBeVisible();
});

test('Claim routing: each light shows its message, the detail discloses reasons then evidence, and green never says safe', async ({ page }) => {
  await page.goto('/claims', { waitUntil: 'domcontentloaded' });
  const panel = page.getByTestId('claim-routing');
  await expect(panel).toBeVisible({ timeout: 30_000 });
  for (const [l, msg] of [['green', 'No flags detected'], ['amber', 'Review after payment'], ['red', 'Human review required'], ['not_assessed', 'Information incomplete']] as const) {
    await expect(panel.getByTestId('route-strip').getByText(msg).first()).toBeVisible();
    expect(Number(await panel.getByTestId(`route-count-${l}`).innerText())).toBeGreaterThan(0);
  }
  // The reference opens the claim's case workspace; clicking elsewhere on the row shows the route inline.
  await expect(panel.getByRole('link', { name: 'SYN-TL-04', exact: true })).toHaveAttribute('href', '/case-workspace?claim=SYN-TL-04');
  await panel.locator('tr[data-route-row]', { hasText: 'SYN-TL-04' }).locator('td').nth(1).click();
  const detail = panel.getByTestId('route-detail');
  await expect(detail.getByTestId('route-verdict')).toContainText('not a decline');
  await expect(detail.getByTestId('route-why')).not.toHaveAttribute('open', '');
  await detail.getByText('Why: reasons and evidence').click();
  await expect(detail.getByTestId('route-why')).toContainText('H-01');
  await expect(detail.getByTestId('red-review')).toContainText('Required verification');
  await expect(detail).not.toContainText(/fraud-free|\bsafe\b|declined/i);
  await panel.locator('tr[data-route-row]', { hasText: 'SYN-TL-01' }).locator('td').nth(1).click();
  await expect(panel.getByTestId('route-detail').getByTestId('route-verdict')).toContainText('No flags detected. Normal claims process continues.');
  await expect(panel.getByTestId('route-detail').getByTestId('red-review')).toHaveCount(0);
});
