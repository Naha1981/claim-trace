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

test('changed citation metadata is visible beside retained review-time values and both survive draft download', async ({ page }) => {
  const old = { evidence_id: 'SYN-citation', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' };
  const finding = { finding_id: 'SYN-finding', kind: 'serial_mismatch', severity: 'review', evidence_class: 'inference', summary: 'SYN changed-citation example', details: {}, innocent_explanations: ['SYN clerical error'], next_human_step: 'Check original issuing record.' };
  const data = { ...draft, counts: { ...draft.counts, findings: 1, recorded: 1 }, items: [{ finding, review_state: 'recorded', review: { review_id: 'SYN-review', finding_id: finding.finding_id, outcome: 'explained', reason: 'SYN original review reason', evidence_ids: [old.evidence_id], reviewed_by: 'SYN-reviewer', reviewed_at: draft.generated_at, finding_snapshot: finding, finding_sha256: 'c'.repeat(64), source_verified: false, citation_snapshots: [old] }, citations: [{ evidence_id: old.evidence_id, availability: 'available_metadata', hash: 'sha256:' + 'b'.repeat(64), evidence_class: 'inference', comparison: 'metadata_changed', review_metadata: old }] }] };
  await page.route('**/api/v1/claims/*/document-finding-worksheet', route => route.fulfill({ json: data }));
  const desk = await openDesk(page); await desk.getByRole('button', { name: 'Prepare draft worksheet', exact: true }).click();
  await expect(desk.getByText('Citation metadata changed after review. Reconciliation required.', { exact: true })).toBeVisible();
  await expect(desk.getByText(`At review time · documented_allegation · ${old.hash}`, { exact: true })).toBeVisible();
  await expect(desk.getByText(`Current metadata only · inference · sha256:${'b'.repeat(64)}`, { exact: false })).toBeVisible();
  const pending = page.waitForEvent('download'); await desk.getByRole('button', { name: 'Download DRAFT JSON', exact: true }).click();
  const download = await pending; expect(JSON.parse(await fs.readFile((await download.path())!, 'utf8'))).toEqual(data);
});

test('eligible independent reviewer records a reconciliation request and sees retained second-review history', async ({ page }) => {
  const finding = { finding_id: 'SYN-finding', kind: 'serial_mismatch', severity: 'review', evidence_class: 'inference', summary: 'SYN independent review example', details: {}, innocent_explanations: ['SYN clerical error'], next_human_step: 'Check issuing record.' };
  const review = { review_id: 'SYN-first', receipt_sha256: 'a'.repeat(64), finding_id: finding.finding_id, outcome: 'explained', reason: 'SYN first reason retained', evidence_ids: [], reviewed_by: 'SYN-maker', reviewed_at: draft.generated_at, finding_sha256: 'b'.repeat(64), finding_snapshot: finding, citation_snapshots: [], source_verified: false };
  let saved: Record<string, unknown> | null = null; let body: Record<string, unknown> | null = null;
  await page.route('**/api/v1/claims/*/document-findings/*/second-review', async route => { body = route.request().postDataJSON(); saved = { second_review_id: 'SYN-second', review_id: review.review_id, review_receipt_sha256: review.receipt_sha256, finding_id: finding.finding_id, ...body, reviewed_by: 'SYN-checker', reviewed_at: draft.generated_at, source_verified: false }; await route.fulfill({ status: 201, json: { second_review: saved } }); });
  const desk = await openDesk(page);
  // Register after openDesk's general history fixture, then request a fresh signed-history UI fixture.
  await page.route('**/api/v1/claims/*/document-finding-reviews', route => route.fulfill({ json: { items: [{ finding, review, review_state: 'recorded', second_review: saved, can_record_second_review: !saved }], can_record_review: true } }));
  await desk.getByRole('button', { name: 'Refresh review history', exact: true }).click();
  const form = desk.getByRole('form', { name: 'Independent finding second review', exact: true });
  await form.getByRole('combobox', { name: 'Second-review outcome', exact: true }).selectOption('request_reconciliation');
  await form.getByLabel('Independent review reason', { exact: true }).fill('SYN independent reconciliation reason');
  await form.getByRole('checkbox').check(); await form.getByRole('button', { name: 'Record independent second review', exact: true }).click();
  await expect(desk.getByText('Independent reviewer requested reconciliation. Do not treat the first review as cleared.', { exact: true })).toBeVisible();
  await expect(desk).toContainText('SYN first reason retained'); await expect(desk).toContainText('SYN independent reconciliation reason');
  expect(body).toEqual({ outcome: 'request_reconciliation', reason: 'SYN independent reconciliation reason', acknowledged_unverified: true });
  await expect(form).toHaveCount(0);
});

test('signed workspace picker handles access errors, paginates IDs and explicitly selects a separate record', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/v1/finding-review-claims?*', route => {
    calls++; if (calls === 1) return route.fulfill({ status: 403, json: { error: { message: 'SYN full evidence access required' } } });
    const q = new URL(route.request().url()).searchParams; const current = Number(q.get('page')); const ids = q.get('q') ? [] : Array.from({ length: 11 }, (_, i) => ({ claim_id: `SYN-list-${String(i).padStart(2, '0')}` }));
    return route.fulfill({ json: { items: ids.slice((current - 1) * 10, current * 10), page: current, page_size: 10, total_count: ids.length, has_more: current * 10 < ids.length } });
  });
  const desk = await openDesk(page); const picker = desk.getByRole('region', { name: 'Find workspace review records', exact: true }); const find = picker.getByRole('button', { name: 'Find permitted workspace records', exact: true });
  expect(calls).toBe(0); await find.click(); await expect(picker.getByRole('alert')).toContainText('SYN full evidence access required');
  await find.click(); await expect(picker).toContainText('11 matching workspace records · Page 1');
  await picker.getByRole('button', { name: 'Next workspace records', exact: true }).click(); await expect(picker).toContainText('Page 2');
  await picker.getByRole('button', { name: 'Select workspace record SYN-list-10', exact: true }).click(); await expect(desk).toContainText('Selected workspace record: SYN-list-10'); await expect(desk.getByLabel('Workspace claim ID', { exact: true })).toHaveValue('SYN-list-10');
  await picker.getByLabel('Search workspace claim IDs', { exact: true }).fill('SYN-no-match'); await find.click(); await expect(picker).toContainText('No permitted matching records on this page. No sample record was substituted.');
});

test('editing a picker query invalidates an earlier in-flight ID list', async ({ page }) => {
  let release!: () => void; let started = false; const held = new Promise<void>(r => { release = r; });
  await page.route('**/api/v1/finding-review-claims?*', async route => { started = true; await held; await route.fulfill({ json: { items: [{ claim_id: 'SYN-old' }], page: 1, page_size: 10, total_count: 1, has_more: false } }); });
  const desk = await openDesk(page); const picker = desk.getByRole('region', { name: 'Find workspace review records', exact: true });
  await picker.getByRole('button', { name: 'Find permitted workspace records', exact: true }).click(); await expect.poll(() => started).toBe(true);
  await picker.getByLabel('Search workspace claim IDs', { exact: true }).fill('SYN-new'); const response = page.waitForResponse(r => r.url().includes('/api/v1/finding-review-claims?')); release(); await response;
  await expect(picker.getByRole('button', { name: 'Select workspace record SYN-old', exact: true })).toHaveCount(0); await expect(picker).not.toContainText('matching workspace records · Page');
});

test('picker discards cached and pending pages across a role round trip', async ({ page }) => {
  // Isolated prop-transition probe: the app has no view-role switch control.
  // This is a UI lifecycle check, not signed account authorization evidence.
  await page.goto('/case-workspace', { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    const reactPath = '/node_modules/.vite/deps/react.js'; const domPath = '/node_modules/.vite/deps/react-dom_client.js'; const pickerPath = '/src/components/WorkspaceFindingClaimPicker.tsx';
    const React = (await import(/* @vite-ignore */ reactPath)).default; const { createRoot } = (await import(/* @vite-ignore */ domPath)).default; const { WorkspaceFindingClaimPicker } = await import(/* @vite-ignore */ pickerPath);
    const host = document.createElement('div'); host.id = 'picker-scope-probe'; document.body.append(host); let calls = 0;
    const request = async () => { calls++; if (calls > 1) await new Promise<void>(resolve => { host.addEventListener('release-picker', () => resolve(), { once: true }); }); return { items: [{ claim_id: 'SYN-role-A' }], page: 1, page_size: 10, total_count: 1, has_more: false }; };
    function Probe() { const [role, setRole] = React.useState('head_of_forensics'); return React.createElement('div', null,
      React.createElement('button', { onClick: () => setRole('legal') }, 'Probe role B'), React.createElement('button', { onClick: () => setRole('head_of_forensics') }, 'Probe role A'),
      React.createElement('button', { onClick: () => host.dispatchEvent(new Event('release-picker')) }, 'Release probe response'), React.createElement(WorkspaceFindingClaimPicker, { role, request, onSelect: () => {} })); }
    createRoot(host).render(React.createElement(Probe));
  });
  const probe = page.locator('#picker-scope-probe'); const find = probe.getByRole('button', { name: 'Find permitted workspace records', exact: true }); const select = probe.getByRole('button', { name: 'Select workspace record SYN-role-A', exact: true });
  await find.click(); await expect(select).toBeVisible();
  await probe.getByRole('button', { name: 'Probe role B', exact: true }).click(); await expect(select).toHaveCount(0);
  await probe.getByRole('button', { name: 'Probe role A', exact: true }).click(); await expect(select).toHaveCount(0);
  await find.click(); await expect(probe).toContainText('Loading permitted records');
  await probe.getByRole('button', { name: 'Probe role B', exact: true }).click(); await probe.getByRole('button', { name: 'Probe role A', exact: true }).click();
  await probe.getByRole('button', { name: 'Release probe response', exact: true }).click(); await expect(find).toBeEnabled(); await expect(select).toHaveCount(0);
});
