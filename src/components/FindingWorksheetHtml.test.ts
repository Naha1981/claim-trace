import test from 'node:test';
import assert from 'node:assert/strict';
import { findingWorksheetHtml } from './FindingWorksheetHtml';
import type { FindingWorksheet } from './FindingReviewWorksheet';
const finding = { finding_id: 'SYN-f1', kind: 'serial_mismatch' as const, severity: 'review' as const, evidence_class: 'inference' as const, summary: 'SYN <script>alert(1)</script>', details: {}, innocent_explanations: ['SYN clerical error'], next_human_step: 'Inspect authorised original.' };
const draft: FindingWorksheet = { schema_version: 1, status: 'draft_only', claim_id: 'SYN-claim', prepared_by: 'SYN <img src=https://invalid.example/x>', generated_at: '2026-11-29T12:00:00Z', counts: { findings: 1, not_reviewed: 0, recorded: 0, source_changed: 1, unavailable_citations: 1 }, items: [{ finding, review_state: 'source_changed', review: { review_id: 'SYN-r1', finding_id: finding.finding_id, outcome: 'needs_source_check', reason: 'SYN </style><iframe src=https://invalid.example>', evidence_ids: ['SYN-e1'], reviewed_by: 'SYN-maker', reviewed_at: '2026-11-28T12:00:00Z', finding_sha256: 'a'.repeat(64), finding_snapshot: { ...finding, summary: 'SYN retained original' }, source_verified: false }, citations: [{ evidence_id: 'SYN-e1', availability: 'unavailable' }] }], source_verified: false, final_report: false, automatic_adverse_action: false, limitations: ['DRAFT only', 'No source authentication', 'No independent custody', 'Not a court submission'] };

test('HTML export is a standalone offline draft with all retained history and warnings expanded', () => {
  const before = JSON.stringify(draft); const html = findingWorksheetHtml(draft, 'SYN-claim');
  for (const text of ['<!doctype html>', 'charset="utf-8"', 'Content-Security-Policy', "default-src 'none'", "base-uri 'none'", "form-action 'none'", '@media print', 'DRAFT', 'SYN-claim', draft.generated_at, 'SYN retained original', 'Human follow-up index — draft snapshot', 'FINDING_SOURCE_CHANGED', 'CITATION_UNAVAILABLE', 'SOURCE_CHECK_REQUESTED', 'not report clearance', 'Reconciliation required', 'Unavailable — retained reference only', 'SYN clerical error', 'Inspect authorised original.', 'Not a court submission', 'authorised disclosure and retention', '<details open']) assert(html.includes(text), text);
  assert.equal(JSON.stringify(draft), before); assert(!html.includes('<button')); assert(!html.includes('<script')); assert(!html.includes('<link')); assert(!html.includes('<form'));
});

test('HTML export escapes hostile claim/source/reason/limitation text rather than embedding executable markup', () => {
  const data = structuredClone(draft); data.claim_id = 'SYN-</title><script>evil()</script>'; data.limitations[0] = 'SYN <img src=x onerror=evil()>';
  const html = findingWorksheetHtml(data, data.claim_id);
  assert(html.includes('&lt;script&gt;')); assert(html.includes('&lt;img')); assert(html.includes('&lt;iframe')); assert(!html.includes('<script')); assert(!html.includes('<iframe')); assert(!html.includes('<img'));
});

test('HTML export fails closed on wrong claim, final/verified output and inconsistent counts', () => {
  for (const value of [null, { ...draft, claim_id: 'SYN-other' }, { ...draft, final_report: true }, { ...draft, source_verified: true }, { ...draft, counts: { ...draft.counts, findings: 0 } }]) assert.throws(() => findingWorksheetHtml(value, 'SYN-claim'));
});

test('HTML export preserves historical and current citation metadata and independent reconciliation', () => {
  const data = structuredClone(draft); const item = data.items[0]; const review = item.review!;
  data.counts.unavailable_citations = 0;
  const old = { evidence_id: 'SYN-e1', hash: 'sha256:' + 'b'.repeat(64), evidence_class: 'documented_allegation' };
  review.receipt_sha256 = 'c'.repeat(64); review.citation_snapshots = [old];
  item.citations = [{ evidence_id: 'SYN-e1', availability: 'available_metadata', hash: 'sha256:' + 'd'.repeat(64), evidence_class: 'inference', comparison: 'metadata_changed', review_metadata: old }];
  item.second_review = { second_review_id: 'SYN-second', review_id: review.review_id, review_receipt_sha256: review.receipt_sha256, finding_id: finding.finding_id, outcome: 'request_reconciliation', reason: 'SYN independent reason', reviewed_by: 'SYN-checker', reviewed_at: draft.generated_at, source_verified: false };
  const html = findingWorksheetHtml(data, data.claim_id);
  for (const text of [old.hash, 'd'.repeat(64), 'At review time', 'Current metadata only', 'Citation metadata changed after review', 'SYN independent reason', 'Independent reviewer requested reconciliation']) assert(html.includes(text), text);
});
