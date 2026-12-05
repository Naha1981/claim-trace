import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseFindingWorksheet, FindingWorksheetContents, FindingReviewWorksheet, type FindingWorksheet } from './FindingReviewWorksheet';
const draft: FindingWorksheet = { schema_version: 1, status: 'draft_only', claim_id: 'SYN-claim', prepared_by: 'SYN-reviewer', generated_at: '2026-11-29T12:00:00Z',
  counts: { findings: 0, not_reviewed: 0, recorded: 0, source_changed: 0, unavailable_citations: 0 }, items: [],
  source_verified: false, final_report: false, automatic_adverse_action: false, limitations: ['DRAFT only', 'No source authentication', 'No independent custody', 'Not a court submission'] };
const finding = { finding_id: 'SYN-f1', kind: 'serial_mismatch' as const, severity: 'review' as const, evidence_class: 'inference' as const, summary: 'SYN <script>not executable</script>', details: {}, innocent_explanations: ['SYN capturing error'], next_human_step: 'Check original source.' };

test('worksheet response must be a same-claim complete draft with consistent counts', () => {
  assert.deepEqual(parseFindingWorksheet(draft, 'SYN-claim'), draft);
  for (const changed of [null, { ...draft, claim_id: 'SYN-other' }, { ...draft, final_report: true }, { ...draft, source_verified: true }, { ...draft, counts: { ...draft.counts, findings: 1 } }, { ...draft, status: 'final' }, { ...draft, generated_at: 'bad' }, { ...draft, limitations: [] }]) assert.throws(() => parseFindingWorksheet(changed, 'SYN-claim'));
});

test('worksheet parser rejects malformed nested findings, reviews and citation accounting', () => {
  const base = { ...draft, counts: { ...draft.counts, findings: 1, not_reviewed: 1 }, items: [{ finding, review: null, review_state: 'not_reviewed', citations: [] }] };
  assert.equal(parseFindingWorksheet(base, 'SYN-claim').items.length, 1);
  for (const item of [{ finding: {}, review: null, review_state: 'not_reviewed', citations: [] }, { ...base.items[0], review: {} }, { ...base.items[0], citations: [{ evidence_id: 'SYN-e1', availability: 'available_metadata' }] }]) assert.throws(() => parseFindingWorksheet({ ...base, items: [item] }, 'SYN-claim'));
});

test('worksheet display explicitly labels empty output as draft, not authenticated documents', () => {
  const html = renderToStaticMarkup(React.createElement(FindingWorksheetContents, { worksheet: draft }));
  assert(html.includes('DRAFT')); assert(html.includes('No findings recorded')); assert(html.includes('does not verify any document')); assert(html.includes('Not a court submission'));
});

test('worksheet display escapes leads and retains original review snapshot and reconciliation warnings', () => {
  const data: FindingWorksheet = { ...draft, counts: { findings: 1, not_reviewed: 0, recorded: 0, source_changed: 1, unavailable_citations: 1 }, items: [{ finding, review_state: 'source_changed', review: { review_id: 'SYN-r1', finding_id: finding.finding_id, outcome: 'explained', reason: 'SYN <img src=x onerror=evil()> reason', evidence_ids: ['SYN-e1'], reviewed_by: 'SYN-reviewer', reviewed_at: draft.generated_at, finding_sha256: 'a'.repeat(64), finding_snapshot: { ...finding, summary: 'SYN retained original' }, source_verified: false }, citations: [{ evidence_id: 'SYN-e1', availability: 'unavailable' }] }] };
  const parsed = parseFindingWorksheet(data, 'SYN-claim'); const html = renderToStaticMarkup(React.createElement(FindingWorksheetContents, { worksheet: parsed }));
  assert(!html.includes('<script>')); assert(!html.includes('<img')); assert(html.includes('&lt;script&gt;')); assert(html.includes('SYN retained original')); assert(html.includes('Reconciliation required')); assert(html.includes('Unavailable — retained reference only')); assert(html.includes('not source verification or a claim decision'));
});

test('worksheet initial render does not fetch, fabricate output or expose a download', () => {
  const html = renderToStaticMarkup(React.createElement(FindingReviewWorksheet, { claimId: 'SYN-claim', role: 'head_of_forensics', request: async () => { throw Error('No SSR fetch'); } }));
  assert(html.includes('Prepare draft worksheet')); assert(!html.includes('Download DRAFT JSON')); assert(!html.includes('No findings recorded')); assert(html.includes('Not a final insurer report'));
});
