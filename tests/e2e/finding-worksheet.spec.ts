// UI fixtures only; server auth/scope/history assertions live in workspaceFindingReview.test.ts.
import { test, expect, type Page } from '@playwright/test';
import { openSampleWorkspace } from './helpers';
test.beforeEach(async ({ page }) => { await openSampleWorkspace(page); });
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

const citationFinding = { finding_id: 'SYN-citable-finding', kind: 'serial_mismatch', severity: 'review', evidence_class: 'inference', summary: 'SYN citation discovery lead', details: {}, innocent_explanations: ['SYN clerical error'], next_human_step: 'Check the original issuing record.' };
async function openCitationDesk(page: Page) {
  const desk = await openDesk(page);
  await page.route('**/api/v1/claims/*/document-finding-reviews', route => route.fulfill({ json: { items: [{ finding: citationFinding, review: null, review_state: 'not_reviewed' }], can_record_review: true } }));
  await desk.getByRole('button', { name: 'Refresh review history', exact: true }).click();
  const picker = desk.getByRole('region', { name: 'Find citation record IDs', exact: true }); await expect(picker).toBeVisible(); return { desk, picker };
}

test('citation discovery retries access errors, paginates and adds IDs without saving or replacing manual citations', async ({ page }) => {
  let gets = 0; const posts: unknown[] = [];
  await page.route('**/api/v1/claims/*/finding-review-evidence?*', route => {
    gets++; if (gets === 1) return route.fulfill({ status: 403, json: { error: { message: 'SYN citation access required' } } });
    const q = new URL(route.request().url()).searchParams; const p = Number(q.get('page')); const ids = q.get('q') ? [] : Array.from({ length: 11 }, (_, i) => ({ evidence_id: `SYN-cite-${String(i).padStart(2, '0')}` }));
    return route.fulfill({ json: { claim_id: 'SYN-worksheet-A', source_verified: false, items: ids.slice((p - 1) * 10, p * 10), page: p, page_size: 10, total_count: ids.length, has_more: p * 10 < ids.length } });
  });
  await page.route('**/api/v1/claims/*/document-findings/*/review', async route => { posts.push(route.request().postDataJSON()); await route.fulfill({ status: 422, json: { error: { message: 'SYN source changed after discovery; recheck citations' } } }); });
  const { desk, picker } = await openCitationDesk(page); const find = picker.getByRole('button', { name: 'Find same-claim citation IDs', exact: true }); const citations = desk.getByRole('textbox', { name: 'Evidence record IDs (one per line, optional)', exact: true });
  expect(gets).toBe(0); await citations.fill('SYN-manual'); await find.click(); await expect(picker.getByRole('alert')).toContainText('SYN citation access required');
  await find.click(); await expect(picker).toContainText('11 matching citation IDs · Page 1'); await picker.getByRole('button', { name: 'Next citation IDs', exact: true }).click();
  const add = picker.getByRole('button', { name: 'Add citation SYN-cite-10', exact: true }); await add.click(); await add.click(); await expect(citations).toHaveValue('SYN-manual\nSYN-cite-10'); expect(posts).toEqual([]);
  await picker.getByLabel('Search citation IDs', { exact: true }).fill('SYN-no-match'); await find.click(); await expect(picker).toContainText('No matching citation IDs on this claim. No sample or other-claim evidence was substituted.'); await expect(citations).toHaveValue('SYN-manual\nSYN-cite-10');
  await desk.getByLabel('Reason and source checks', { exact: true }).fill('SYN human source check still required'); await desk.getByRole('checkbox', { name: 'I understand this review does not authenticate a source or decide the claim.', exact: true }).check();
  await desk.getByRole('button', { name: 'Record lead review', exact: true }).click(); await expect(desk.getByRole('alert')).toContainText('SYN source changed after discovery');
  expect(posts).toEqual([{ outcome: 'needs_source_check', reason: 'SYN human source check still required', evidence_ids: ['SYN-manual', 'SYN-cite-10'], acknowledged_unverified: true }]); await expect(citations).toHaveValue('SYN-manual\nSYN-cite-10'); await expect(desk).not.toContainText('Review recorded. Retained history reload requested.');
});

test('citation discovery refuses a foreign-claim response and an edited query invalidates a pending list', async ({ page }) => {
  let calls = 0; let release!: () => void; let started = false; const held = new Promise<void>(r => { release = r; });
  await page.route('**/api/v1/claims/*/finding-review-evidence?*', async route => {
    calls++; if (calls > 1) { started = true; await held; }
    await route.fulfill({ json: { claim_id: calls === 1 ? 'SYN-other' : 'SYN-worksheet-A', source_verified: false, items: [{ evidence_id: 'SYN-old' }], page: 1, page_size: 10, total_count: 1, has_more: false } });
  });
  const { picker } = await openCitationDesk(page); const find = picker.getByRole('button', { name: 'Find same-claim citation IDs', exact: true });
  await find.click(); await expect(picker.getByRole('alert')).toContainText('A complete citation ID list for this claim was not returned.'); await expect(picker.getByRole('button', { name: 'Add citation SYN-old', exact: true })).toHaveCount(0);
  await find.click(); await expect.poll(() => started).toBe(true); await picker.getByLabel('Search citation IDs', { exact: true }).fill('SYN-new'); const response = page.waitForResponse(r => r.url().includes('/finding-review-evidence?')); release(); await response;
  await expect(picker.getByRole('button', { name: 'Add citation SYN-old', exact: true })).toHaveCount(0); await expect(picker).not.toContainText('matching citation IDs · Page');
});

test('citation IDs from a closed claim do not appear under the next workspace record', async ({ page }) => {
  let release!: () => void; let started = false; const held = new Promise<void>(r => { release = r; });
  await page.route('**/api/v1/claims/*/finding-review-evidence?*', async route => { started = true; await held; await route.fulfill({ json: { claim_id: 'SYN-worksheet-A', source_verified: false, items: [{ evidence_id: 'SYN-closed-claim' }], page: 1, page_size: 10, total_count: 1, has_more: false } }); });
  const { desk, picker } = await openCitationDesk(page); await picker.getByRole('button', { name: 'Find same-claim citation IDs', exact: true }).click(); await expect.poll(() => started).toBe(true);
  await desk.getByLabel('Workspace claim ID', { exact: true }).fill('SYN-worksheet-B'); await desk.getByRole('button', { name: 'Open workspace finding reviews', exact: true }).click();
  const response = page.waitForResponse(r => r.url().includes('/finding-review-evidence?')); release(); await response;
  await expect(desk).toContainText('Selected workspace record: SYN-worksheet-B'); await expect(desk.getByRole('button', { name: 'Add citation SYN-closed-claim', exact: true })).toHaveCount(0); await expect(desk.getByRole('textbox', { name: 'Evidence record IDs (one per line, optional)', exact: true })).toHaveValue('');
});

test('citation picker discards cached role pages and pending claim pages across scope round trips', async ({ page }) => {
  // Isolated prop-transition probe; not signed-account authorization evidence.
  await page.goto('/case-workspace', { waitUntil: 'domcontentloaded' });
  await page.evaluate(async () => {
    const reactPath = '/node_modules/.vite/deps/react.js'; const domPath = '/node_modules/.vite/deps/react-dom_client.js'; const pickerPath = '/src/components/FindingCitationPicker.tsx';
    const React = (await import(/* @vite-ignore */ reactPath)).default; const { createRoot } = (await import(/* @vite-ignore */ domPath)).default; const { FindingCitationPicker } = await import(/* @vite-ignore */ pickerPath);
    const host = document.createElement('div'); host.id = 'citation-scope-probe'; document.body.append(host); let calls = 0;
    const request = async (_role: string, _method: string, url: string) => { calls++; if (calls === 2) await new Promise<void>(resolve => { host.addEventListener('release-citation', () => resolve(), { once: true }); }); return { claim_id: decodeURIComponent(url.split('/')[4]), items: [{ evidence_id: 'SYN-scope-evidence' }], page: 1, page_size: 10, total_count: 1, has_more: false, source_verified: false }; };
    function Probe() { const [role, setRole] = React.useState('head_of_forensics'); const [claimId, setClaimId] = React.useState('SYN-A'); return React.createElement('div', null,
      React.createElement('button', { onClick: () => setRole('legal') }, 'Citation role B'), React.createElement('button', { onClick: () => setRole('head_of_forensics') }, 'Citation role A'),
      React.createElement('button', { onClick: () => setClaimId('SYN-B') }, 'Citation claim B'), React.createElement('button', { onClick: () => setClaimId('SYN-A') }, 'Citation claim A'),
      React.createElement('button', { onClick: () => host.dispatchEvent(new Event('release-citation')) }, 'Release citation response'), React.createElement(FindingCitationPicker, { claimId, role, request, disabled: false, onSelect: () => {} })); }
    createRoot(host).render(React.createElement(Probe));
  });
  const probe = page.locator('#citation-scope-probe'); const find = probe.getByRole('button', { name: 'Find same-claim citation IDs', exact: true }); const add = probe.getByRole('button', { name: 'Add citation SYN-scope-evidence', exact: true });
  await find.click(); await expect(add).toBeVisible(); await probe.getByRole('button', { name: 'Citation role B', exact: true }).click(); await expect(add).toHaveCount(0); await probe.getByRole('button', { name: 'Citation role A', exact: true }).click(); await expect(add).toHaveCount(0);
  await find.click(); await expect(probe).toContainText('Loading citation IDs'); await probe.getByRole('button', { name: 'Citation claim B', exact: true }).click(); await probe.getByRole('button', { name: 'Citation claim A', exact: true }).click();
  await probe.getByRole('button', { name: 'Release citation response', exact: true }).click(); await expect(find).toBeEnabled(); await expect(add).toHaveCount(0); await expect(probe).not.toContainText('matching citation IDs · Page');
});

test('printable HTML downloads the prepared snapshot offline with escaped source text, open history and no extra API writes', async ({ page, context }) => {
  const finding = { finding_id: 'SYN-html-finding', kind: 'serial_mismatch', severity: 'review', evidence_class: 'inference', summary: 'SYN <img src=https://untrusted.invalid/probe onerror=alert(1)>', details: {}, innocent_explanations: ['SYN clerical explanation'], next_human_step: 'Inspect original through authorised process.' };
  const old = { evidence_id: 'SYN-html-evidence', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' };
  const data = { ...draft, counts: { findings: 1, not_reviewed: 0, recorded: 0, source_changed: 1, unavailable_citations: 0 }, items: [{ finding, review_state: 'source_changed', review: { review_id: 'SYN-html-review', finding_id: finding.finding_id, outcome: 'needs_source_check', reason: 'SYN retained reason', evidence_ids: [old.evidence_id], reviewed_by: 'SYN-maker', reviewed_at: draft.generated_at, finding_snapshot: { ...finding, summary: 'SYN original reviewed snapshot' }, finding_sha256: 'c'.repeat(64), source_verified: false, citation_snapshots: [old] }, citations: [{ evidence_id: old.evidence_id, availability: 'available_metadata', hash: 'sha256:' + 'b'.repeat(64), evidence_class: 'inference', comparison: 'metadata_changed', review_metadata: old }] }] };
  const methods: string[] = [];
  await page.route('**/api/v1/claims/*/document-finding-worksheet', route => { methods.push(route.request().method()); return route.fulfill({ json: data }); });
  const desk = await openDesk(page); const htmlButton = desk.getByRole('button', { name: 'Download printable DRAFT HTML', exact: true });
  await expect(htmlButton).toHaveCount(0);
  await desk.getByRole('button', { name: 'Prepare draft worksheet', exact: true }).click();
  const pending = page.waitForEvent('download'); await htmlButton.click(); const download = await pending;
  expect(download.suggestedFilename()).toBe('finding-review-worksheet-DRAFT.html');
  const html = await fs.readFile((await download.path())!, 'utf8');
  expect(methods).toEqual(['GET']); expect(html).toContain('&lt;img');
  const offline = await context.newPage(); const external: string[] = []; offline.on('request', request => external.push(request.url()));
  await offline.setContent(html); await offline.emulateMedia({ media: 'print' });
  await expect(offline.getByRole('heading', { name: 'DRAFT — human finding-review worksheet', exact: true })).toBeVisible();
  await expect(offline.getByText('SYN original reviewed snapshot', { exact: true })).toBeVisible();
  await expect(offline.getByText('SYN clerical explanation', { exact: true })).toBeVisible();
  await expect(offline.getByText('Citation metadata changed after review. Reconciliation required.', { exact: true })).toBeVisible();
  await expect(offline.locator('img,script,iframe,button,link,form')).toHaveCount(0);
  expect(await offline.locator('details:not([open])').count()).toBe(0); expect(external).toEqual([]);
  expect(await offline.locator('body').innerText()).toContain(old.hash); expect(await offline.locator('body').innerText()).toContain('b'.repeat(64));
  await offline.close();
  await desk.getByLabel('Workspace claim ID', { exact: true }).fill('SYN-other'); await expect(htmlButton).toHaveCount(0);
});

test('failed fresh preparation removes both old snapshot download actions', async ({ page }) => {
  let fail = false;
  await page.route('**/api/v1/claims/*/document-finding-worksheet', route => route.fulfill(fail ? { status: 403, json: { error: { message: 'SYN access denied' } } } : { json: draft }));
  const desk = await openDesk(page); const prepare = desk.getByRole('button', { name: 'Prepare draft worksheet', exact: true });
  await prepare.click(); await expect(desk.getByRole('button', { name: 'Download printable DRAFT HTML', exact: true })).toBeVisible();
  fail = true; await prepare.click(); await expect(desk.getByRole('alert')).toContainText('SYN access denied');
  await expect(desk.getByRole('button', { name: 'Download printable DRAFT HTML', exact: true })).toHaveCount(0);
  await expect(desk.getByRole('button', { name: 'Download DRAFT JSON', exact: true })).toHaveCount(0);
});

test('a pending HTML renderer load cannot download the prior claim after selection changes', async ({ page }) => {
  await page.route('**/api/v1/claims/*/document-finding-worksheet', route => route.fulfill({ json: draft }));
  let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let started = false;
  await page.route('**/src/components/FindingWorksheetHtml.tsx*', async route => {
    const response = await route.fetch(); started = true; await held;
    await route.fulfill({ response, body: (await response.text()) + '\n document.documentElement.dataset.htmlModuleLoaded = "yes";\n' });
  });
  const desk = await openDesk(page); await desk.getByRole('button', { name: 'Prepare draft worksheet', exact: true }).click();
  const downloads: string[] = []; page.on('download', download => downloads.push(download.suggestedFilename()));
  await desk.getByRole('button', { name: 'Download printable DRAFT HTML', exact: true }).click(); await expect.poll(() => started).toBe(true);
  await desk.getByLabel('Workspace claim ID', { exact: true }).fill('SYN-other');
  await desk.getByRole('button', { name: 'Open workspace finding reviews', exact: true }).click();
  release(); await expect(page.locator('html')).toHaveAttribute('data-html-module-loaded', 'yes');
  await expect(desk).toContainText('Selected workspace record: SYN-other');
  expect(downloads).toEqual([]); await expect(desk.getByRole('button', { name: 'Download printable DRAFT HTML', exact: true })).toHaveCount(0);
});

test('draft follow-up index consolidates retained gaps in UI and offline HTML without changing JSON or making writes', async ({ page }) => {
  const old = { evidence_id: 'SYN-followup-e1', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' };
  const unavailable = { ...old, evidence_id: 'SYN-followup-e2' };
  const finding = { finding_id: 'SYN-followup-f1', kind: 'serial_mismatch', severity: 'review', evidence_class: 'inference', summary: 'SYN lead, not a verdict', details: {}, innocent_explanations: ['SYN clerical error'], next_human_step: 'Check authorised original.' };
  const review = { review_id: 'SYN-followup-r1', receipt_sha256: 'c'.repeat(64), finding_id: finding.finding_id, outcome: 'needs_source_check', reason: 'SYN retained source-check request', evidence_ids: [old.evidence_id, unavailable.evidence_id], reviewed_by: 'SYN-maker', reviewed_at: draft.generated_at, finding_sha256: 'b'.repeat(64), finding_snapshot: finding, citation_snapshots: [old, unavailable], source_verified: false };
  const second = { second_review_id: 'SYN-followup-s1', review_id: review.review_id, review_receipt_sha256: review.receipt_sha256, finding_id: finding.finding_id, outcome: 'request_reconciliation', reason: 'SYN independent request', reviewed_by: 'SYN-checker', reviewed_at: draft.generated_at, source_verified: false };
  const data = { ...draft, counts: { findings: 2, not_reviewed: 1, recorded: 0, source_changed: 1, unavailable_citations: 1 }, items: [
    { finding: { ...finding, finding_id: 'SYN-followup-unreviewed' }, review: null, review_state: 'not_reviewed', citations: [] },
    { finding, review, review_state: 'source_changed', second_review: second, citations: [{ ...old, hash: 'sha256:' + 'd'.repeat(64), availability: 'available_metadata', comparison: 'metadata_changed', review_metadata: old }, { evidence_id: unavailable.evidence_id, availability: 'unavailable', comparison: 'unavailable', review_metadata: unavailable }] },
  ] };
  const calls: string[] = [];
  page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/api/v1/')) calls.push(r.method()); });
  await page.route('**/api/v1/claims/*/document-finding-worksheet', route => route.fulfill({ json: data }));
  const desk = await openDesk(page);
  await expect(desk.getByRole('region', { name: 'Draft worksheet follow-up index', exact: true })).toHaveCount(0);
  await desk.getByRole('button', { name: 'Prepare draft worksheet', exact: true }).click();
  const index = desk.getByRole('region', { name: 'Draft worksheet follow-up index', exact: true });
  await expect(index).toContainText('Follow-up entries: 6 · Findings with entries: 2 of 2');
  for (const code of ['PRIMARY_REVIEW_NOT_RECORDED', 'FINDING_SOURCE_CHANGED', 'CITATION_METADATA_CHANGED', 'CITATION_UNAVAILABLE', 'SOURCE_CHECK_REQUESTED', 'RECONCILIATION_REQUESTED']) await expect(index).toContainText(code);
  await expect(index).toContainText('Evidence SYN-followup-e1'); await expect(index).toContainText('Evidence SYN-followup-e2');
  await expect(index.locator('button, input, select, textarea, a')).toHaveCount(0);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
      const bounds = await index.boundingBox(); expect(bounds).not.toBeNull(); expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1);
      expect(await index.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
  }
  let pending = page.waitForEvent('download'); await desk.getByRole('button', { name: 'Download DRAFT JSON', exact: true }).click();
  let download = await pending; expect(JSON.parse(await fs.readFile((await download.path())!, 'utf8'))).toEqual(data);
  pending = page.waitForEvent('download'); await desk.getByRole('button', { name: 'Download printable DRAFT HTML', exact: true }).click();
  download = await pending; const html = await fs.readFile((await download.path())!, 'utf8');
  expect(html).toContain('Human follow-up index — draft snapshot'); expect(html).toContain('Follow-up entries: 6'); expect(html).toContain('RECONCILIATION_REQUESTED'); expect(html).toContain('not report clearance');
  expect(calls.every(method => method === 'GET')).toBe(true);
});

test('fresh preparation, failed responses and claim changes cannot retain a prior follow-up index or imply clearance', async ({ page }) => {
  let count = 0;
  const finding = { finding_id: 'SYN-followup-old', kind: 'serial_mismatch', severity: 'review', evidence_class: 'inference', summary: 'SYN old finding', details: {}, innocent_explanations: [], next_human_step: 'Check source.' };
  await page.route('**/api/v1/claims/*/document-finding-worksheet', route => {
    count++;
    if (count === 3) return route.fulfill({ status: 403, json: { error: { message: 'SYN access changed' } } });
    return route.fulfill({ json: count === 1 ? { ...draft, counts: { ...draft.counts, findings: 1, not_reviewed: 1 }, items: [{ finding, review: null, review_state: 'not_reviewed', citations: [] }] } : draft });
  });
  const desk = await openDesk(page); const prepare = desk.getByRole('button', { name: 'Prepare draft worksheet', exact: true });
  const index = desk.getByRole('region', { name: 'Draft worksheet follow-up index', exact: true });
  await prepare.click(); await expect(index).toContainText('SYN-followup-old'); await expect(index).toContainText('PRIMARY_REVIEW_NOT_RECORDED');
  await prepare.click(); await expect(index).not.toContainText('SYN-followup-old'); await expect(index).toContainText('Follow-up entries: 0'); await expect(index).toContainText('not report clearance');
  await prepare.click(); await expect(index).toHaveCount(0); await expect(desk.getByRole('alert')).toContainText('SYN access changed');
  await prepare.click(); await expect(index).toBeVisible();
  await desk.getByLabel('Workspace claim ID', { exact: true }).fill('SYN-worksheet-B'); await expect(index).toHaveCount(0);
});
