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

function citedDraft(): FindingWorksheet {
  const snapshot = { evidence_id: 'SYN-e1', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' };
  return { ...draft, counts: { ...draft.counts, findings: 1, recorded: 1 }, items: [{ finding, review_state: 'recorded',
    review: { review_id: 'SYN-r1', finding_id: finding.finding_id, outcome: 'explained', reason: 'SYN reason', evidence_ids: ['SYN-e1'], reviewed_by: 'SYN-reviewer', reviewed_at: draft.generated_at, finding_sha256: 'c'.repeat(64), finding_snapshot: finding, source_verified: false, citation_snapshots: [snapshot] },
    citations: [{ evidence_id: 'SYN-e1', availability: 'available_metadata', hash: 'sha256:' + 'b'.repeat(64), evidence_class: 'inference', comparison: 'metadata_changed', review_metadata: snapshot }] }] };
}

test('worksheet shows both old and new citation metadata and a reconciliation warning', () => {
  const parsed = parseFindingWorksheet(citedDraft(), 'SYN-claim');
  const html = renderToStaticMarkup(React.createElement(FindingWorksheetContents, { worksheet: parsed }));
  assert(html.includes('a'.repeat(64))); assert(html.includes('b'.repeat(64))); assert(html.includes('At review time')); assert(html.includes('Citation metadata changed after review')); assert(html.includes('Reconciliation required'));
});

test('worksheet parser refuses contradictory comparison labels, substituted snapshots and malformed historical hashes', () => {
  for (const mode of ['false_unchanged', 'substitution', 'bad_hash', 'missing_snapshot', 'wrong_id', 'unavailable_with_current']) {
    const data = citedDraft(); const citation = data.items[0].citations[0];
    if (mode === 'unavailable_with_current') { citation.availability = 'unavailable'; citation.comparison = 'unavailable'; }
    if (mode === 'false_unchanged') citation.comparison = 'unchanged_metadata';
    if (mode === 'substitution') citation.review_metadata = { ...citation.review_metadata!, evidence_class: 'inference' };
    if (mode === 'bad_hash') data.items[0].review!.citation_snapshots![0].hash = 'bad';
    if (mode === 'missing_snapshot') delete data.items[0].review!.citation_snapshots;
    if (mode === 'wrong_id') data.items[0].review!.citation_snapshots![0].evidence_id = 'SYN-other';
    assert.throws(() => parseFindingWorksheet(data, 'SYN-claim'), mode);
  }
});

test('legacy citation response remains readable with explicit unknown history, never an inferred snapshot', () => {
  const data = citedDraft(); delete data.items[0].review!.citation_snapshots; delete data.items[0].citations[0].review_metadata; delete data.items[0].citations[0].comparison;
  const html = renderToStaticMarkup(React.createElement(FindingWorksheetContents, { worksheet: parseFindingWorksheet(data, 'SYN-claim') }));
  assert(html.includes('Not captured at review time')); assert(!html.includes('At review time ·')); assert(!html.includes('Recorded metadata matches'));
});

test('matching recorded metadata is never labelled authenticated original evidence', () => {
  const data = citedDraft(); data.items[0].citations[0] = { ...data.items[0].citations[0], ...data.items[0].citations[0].review_metadata!, comparison: 'unchanged_metadata' };
  const html = renderToStaticMarkup(React.createElement(FindingWorksheetContents, { worksheet: parseFindingWorksheet(data, 'SYN-claim') }));
  assert(html.includes('Recorded metadata matches; original bytes and custody are not authenticated.')); assert(!html.includes('Citation metadata changed after review'));
});


test('worksheet requires second-review identity, independence and original receipt binding', () => {
  const data = citedDraft(); data.items[0].review!.receipt_sha256 = 'd'.repeat(64);
  const second = { second_review_id: 'SYN-s1', review_id: data.items[0].review!.review_id, review_receipt_sha256: 'd'.repeat(64), finding_id: finding.finding_id, outcome: 'request_reconciliation' as const, reason: 'SYN independently disagrees', reviewed_by: 'SYN-checker', reviewed_at: draft.generated_at, source_verified: false as const };
  data.items[0].second_review = second;
  const html = renderToStaticMarkup(React.createElement(FindingWorksheetContents, { worksheet: parseFindingWorksheet(data, 'SYN-claim') })); assert(html.includes('SYN independently disagrees')); assert(html.includes('Independent reviewer requested reconciliation'));
  for (const patch of [{ review_id: 'SYN-other' }, { review_receipt_sha256: 'f'.repeat(64) }, { reviewed_by: 'SYN-reviewer' }, { source_verified: true }]) { const invalid = structuredClone(data); Object.assign(invalid.items[0].second_review!, patch); assert.throws(() => parseFindingWorksheet(invalid, 'SYN-claim')); }
});
