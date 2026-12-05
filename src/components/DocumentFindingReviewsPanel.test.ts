import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { findingReviewPayload, FindingReviewSummary, DocumentFindingReviewsPanel, type FindingReviewItem } from './DocumentFindingReviewsPanel';
const finding: FindingReviewItem['finding'] = { finding_id: 'SYN-finding', kind: 'serial_mismatch', severity: 'review', evidence_class: 'inference', summary: 'SYN <script>not executable</script>', details: {}, innocent_explanations: ['SYN capturing error'], next_human_step: 'A person checks the issuing record.' };

test('review payload requires an explicit reason/outcome/acknowledgement and retains ordered citations', () => {
  assert.deepEqual(findingReviewPayload('explained', ' SYN reviewed ', 'SYN-e1\nSYN-e2', true), { outcome: 'explained', reason: 'SYN reviewed', evidence_ids: ['SYN-e1', 'SYN-e2'], acknowledged_unverified: true });
  for (const outcome of ['approve', 'pay', 'verified']) assert.throws(() => findingReviewPayload(outcome, 'SYN reason', '', true));
  assert.throws(() => findingReviewPayload('explained', '', '', true)); assert.throws(() => findingReviewPayload('explained', 'x'.repeat(2001), '', true)); assert.throws(() => findingReviewPayload('explained', 'SYN reason', '', false));
});

test('review citation parser rejects duplicates, control characters and capacity overflow', () => {
  for (const ids of ['SYN-e1\nSYN-e1', 'x'.repeat(257), 'SYN\u0000id', Array.from({ length: 257 }, (_, i) => 'SYN-' + i).join('\n')]) assert.throws(() => findingReviewPayload('needs_source_check', 'SYN reason', ids, true));
});

test('finding display escapes untrusted content and never presents an unreviewed lead as verified', () => {
  const html = renderToStaticMarkup(React.createElement(FindingReviewSummary, { item: { finding, review: null, review_state: 'not_reviewed' } }));
  assert(!html.includes('<script>')); assert(html.includes('&lt;script&gt;')); assert(html.includes('Unverified lead')); assert(html.includes('innocent explanations')); assert(!html.includes('Recorded review:'));
});

test('changed-source display retains the original reviewer reason and snapshot with reconciliation warning', () => {
  const item: FindingReviewItem = { finding, review_state: 'source_changed', review: { review_id: 'SYN-review', finding_id: finding.finding_id, outcome: 'explained', reason: 'SYN reason retained', evidence_ids: [], reviewed_by: 'SYN-reviewer', reviewed_at: '2026-11-29T10:00:00Z', source_verified: false, finding_sha256: 'a'.repeat(64), finding_snapshot: { ...finding, summary: 'SYN original source summary' } } };
  const html = renderToStaticMarkup(React.createElement(FindingReviewSummary, { item })); assert(html.includes('SYN reason retained')); assert(html.includes('SYN original source summary')); assert(html.includes('reconciliation')); assert(html.includes('not source verification or a claim decision'));
});

test('panel initial render is a loading state, not a fabricated empty history or successful save', () => {
  const html = renderToStaticMarkup(React.createElement(DocumentFindingReviewsPanel, { claimId: 'SYN-claim', role: 'head_of_forensics', request: async () => { throw Error('SSR must not fetch'); } }));
  assert(html.includes('Loading finding review history')); assert(!html.includes('No document findings recorded')); assert(!html.includes('Review recorded — refresh history'));
});

test('retained review display distinguishes captured citation metadata from unknown legacy history', () => {
  const review = { review_id: 'SYN-review', finding_id: finding.finding_id, outcome: 'explained' as const, reason: 'SYN retained', evidence_ids: ['SYN-e1'], reviewed_by: 'SYN-reviewer', reviewed_at: '2026-11-29T12:00:00Z', source_verified: false as const, finding_sha256: 'a'.repeat(64), finding_snapshot: finding };
  const legacy = renderToStaticMarkup(React.createElement(FindingReviewSummary, { item: { finding, review, review_state: 'recorded' } })); assert(legacy.includes('Not captured at review time'));
  const captured = renderToStaticMarkup(React.createElement(FindingReviewSummary, { item: { finding, review: { ...review, citation_snapshots: [{ evidence_id: 'SYN-e1', hash: 'sha256:' + 'b'.repeat(64), evidence_class: 'inference', document_id: 'SYN-<script>doc</script>' }] }, review_state: 'recorded' } }));
  assert(captured.includes('b'.repeat(64))); assert(captured.includes('not authenticated original bytes')); assert(!captured.includes('<script>')); assert(captured.includes('&lt;script&gt;'));
});
