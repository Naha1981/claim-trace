// UI fixtures only; server auth/scope/history assertions live in workspaceFindingReview.test.ts.
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs/promises';
const draft = { schema_version: 1, status: 'draft_only', claim_id: 'SYN-worksheet-A', prepared_by: 'SYN-reviewer', generated_at: '2026-11-29T12:00:00Z', counts: { findings: 0, not_reviewed: 0, recorded: 0, source_changed: 0, unavailable_citations: 0 }, items: [], source_verified: false, final_report: false, automatic_adverse_action: false, limitations: ['DRAFT only', 'No source verification', 'No original custody', 'Not a final report or court submission'] };
async function openDesk(page: Page) {
  await page.route('**/api/v1/claims/*/document-finding-reviews', route => route.fulfill({ json: { items: [], can_record_review: false } }));
  await page.goto('/case-workspace', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Documents & evidence', exact: true }).click();
  const desk = page.getByRole('region', { name: 'Workspace finding review desk', exact: true });
  await expect(desk).toContainText('not an automatic link');
  await desk.getByLabel('Workspace claim ID', { exact: true }).fill('SYN-worksheet-A');
  await desk.getByRole('button', { name: 'Open workspace finding reviews', exact: true }).click();
  return desk;
}

test('worksheet prepares on demand and downloads the returned draft JSON without a claim mutation', async ({ page }) => {
  let gets = 0; const methods: string[] = [];
  await page.route('**/api/v1/claims/*/document-finding-worksheet', route => { gets++; methods.push(route.request().method()); return route.fulfill({ json: draft }); });
  const desk = await openDesk(page); expect(gets).toBe(0);
  await desk.getByRole('button', { name: 'Prepare draft worksheet', exact: true }).click();
  await expect(desk.getByRole('heading', { name: 'DRAFT — finding-review worksheet', exact: true })).toBeVisible();
  const pending = page.waitForEvent('download'); await desk.getByRole('button', { name: 'Download DRAFT JSON', exact: true }).click();
  const download = await pending; expect(download.suggestedFilename()).toBe('finding-review-worksheet-DRAFT.json');
  expect(JSON.parse(await fs.readFile((await download.path())!, 'utf8'))).toEqual(draft); expect(methods).toEqual(['GET']);
  await desk.getByLabel('Workspace claim ID', { exact: true }).fill('SYN-worksheet-B');
  await expect(desk.getByRole('button', { name: 'Download DRAFT JSON', exact: true })).toHaveCount(0);
});

test('permission errors and wrong-claim responses offer no stale download and can be retried', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/v1/claims/*/document-finding-worksheet', route => {
    calls++;
    return calls === 1 ? route.fulfill({ status: 403, json: { error: { message: 'SYN full evidence access required' } } })
      : route.fulfill({ json: calls === 2 ? { ...draft, claim_id: 'SYN-other' } : draft });
  });
  const desk = await openDesk(page); const prepare = desk.getByRole('button', { name: 'Prepare draft worksheet', exact: true });
  await prepare.click(); await expect(desk.getByRole('alert')).toContainText('SYN full evidence access required');
  await expect(desk.getByRole('button', { name: 'Download DRAFT JSON', exact: true })).toHaveCount(0);
  await prepare.click(); await expect(desk.getByRole('alert')).toContainText('for this claim was not returned');
  await prepare.click(); await expect(desk.getByRole('button', { name: 'Download DRAFT JSON', exact: true })).toBeVisible();
});

test('a late response from a closed workspace record cannot expose its worksheet under another ID', async ({ page }) => {
  let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let started = false;
  await page.route('**/api/v1/claims/*/document-finding-worksheet', async route => { started = true; await held; await route.fulfill({ json: draft }); });
  const desk = await openDesk(page);
  await desk.getByRole('button', { name: 'Prepare draft worksheet', exact: true }).click();
  await expect.poll(() => started).toBe(true);
  await desk.getByLabel('Workspace claim ID', { exact: true }).fill('SYN-worksheet-B');
  await desk.getByRole('button', { name: 'Open workspace finding reviews', exact: true }).click();
  const received = page.waitForResponse(r => r.url().endsWith('/SYN-worksheet-A/document-finding-worksheet'));
  release(); await received;
  await expect(desk).toContainText('Selected workspace record: SYN-worksheet-B');
  await expect(desk.getByRole('heading', { name: 'DRAFT — finding-review worksheet', exact: true })).toHaveCount(0);
  await expect(desk.getByRole('button', { name: 'Download DRAFT JSON', exact: true })).toHaveCount(0);
});
