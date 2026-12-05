import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { worksheetFollowUps, FindingWorksheetFollowUps } from './FindingWorksheetFollowUps';
import { parseFindingWorksheet, type FindingWorksheet } from './FindingReviewWorksheet';

const finding = { finding_id: 'SYN-f1', kind: 'serial_mismatch' as const, severity: 'review' as const, evidence_class: 'inference' as const, summary: 'SYN lead', details: {}, innocent_explanations: ['Clerical error'], next_human_step: 'Check original.' };
const metadata = { evidence_id: 'SYN-e1', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' };
function draft(): FindingWorksheet {
  return { schema_version: 1, status: 'draft_only', claim_id: 'SYN-claim', prepared_by: 'SYN-preparer', generated_at: '2026-11-29T12:00:00Z', counts: { findings: 1, not_reviewed: 0, recorded: 1, source_changed: 0, unavailable_citations: 0 },
    items: [{ finding: structuredClone(finding), review_state: 'recorded', review: { review_id: 'SYN-r1', finding_id: finding.finding_id, outcome: 'explained', reason: 'SYN reason', reviewed_by: 'SYN-maker', reviewed_at: '2026-11-29T11:00:00Z', evidence_ids: [metadata.evidence_id], finding_sha256: 'b'.repeat(64), receipt_sha256: 'c'.repeat(64), finding_snapshot: structuredClone(finding), citation_snapshots: [structuredClone(metadata)], source_verified: false },
      second_review: { second_review_id: 'SYN-s1', review_id: 'SYN-r1', finding_id: finding.finding_id, review_receipt_sha256: 'c'.repeat(64), outcome: 'agree_with_review', reason: 'SYN independent reason', reviewed_by: 'SYN-checker', reviewed_at: '2026-11-29T12:00:00Z', source_verified: false },
      citations: [{ ...metadata, availability: 'available_metadata', comparison: 'unchanged_metadata', review_metadata: structuredClone(metadata) }] }],
    source_verified: false, final_report: false, automatic_adverse_action: false, limitations: ['DRAFT only', 'No source authentication', 'No original custody', 'Not a court submission'] };
}
const codes = (d: FindingWorksheet) => worksheetFollowUps(parseFindingWorksheet(d, d.claim_id)).items.flatMap(i => i.actions.map(a => a.code));

test('empty worksheet and matching reviewed metadata never produce report clearance', () => {
  const d = draft(); const r = worksheetFollowUps(d); assert.equal(r.action_count, 0); assert.equal(r.findings_with_actions, 0); assert.equal(r.items.length, 1);
  const matching = renderToStaticMarkup(React.createElement(FindingWorksheetFollowUps, { worksheet: parseFindingWorksheet(d, d.claim_id) }));
  assert(matching.includes('No snapshot-specific follow-ups identified')); assert(matching.includes('not report clearance')); assert(matching.includes('Original-source authentication'));
  d.items = []; d.counts.findings = 0; d.counts.recorded = 0;
  const html = renderToStaticMarkup(React.createElement(FindingWorksheetFollowUps, { worksheet: parseFindingWorksheet(d, d.claim_id) }));
  assert(html.includes('No findings in this snapshot')); assert(html.includes('not report clearance')); assert(!html.includes('Ready for release')); assert(!html.includes('<button')); assert(!html.includes('<input'));
});

test('unreviewed finding has one explicit primary-review task, no invented reviewer or citation tasks', () => {
  const d = draft(); Object.assign(d.items[0], { review: null, second_review: null, review_state: 'not_reviewed', citations: [] }); d.counts.recorded = 0; d.counts.not_reviewed = 1;
  assert.deepEqual(codes(d), ['PRIMARY_REVIEW_NOT_RECORDED']);
});

test('source changes and independent reconciliation remain visible despite explained/agreed reviews', () => {
  const d = draft(); d.items[0].review_state = 'source_changed'; d.counts.recorded = 0; d.counts.source_changed = 1;
  assert(codes(d).includes('FINDING_SOURCE_CHANGED'));
  d.items[0].second_review!.outcome = 'request_reconciliation';
  assert(codes(d).includes('RECONCILIATION_REQUESTED')); assert(codes(d).includes('FINDING_SOURCE_CHANGED'));
});

test('citation follow-ups preserve evidence references and distinguish changed, unavailable and unknown history', () => {
  const d = draft(); const item = d.items[0]; item.citations[0].hash = 'sha256:' + 'd'.repeat(64); item.citations[0].comparison = 'metadata_changed';
  let result = worksheetFollowUps(parseFindingWorksheet(d, d.claim_id)); assert.equal(result.items[0].actions[0].evidence_id, metadata.evidence_id); assert.deepEqual(codes(d), ['CITATION_METADATA_CHANGED']);
  item.citations = [{ evidence_id: metadata.evidence_id, availability: 'unavailable', comparison: 'unavailable', review_metadata: { ...metadata } }]; d.counts.unavailable_citations = 1;
  assert.deepEqual(codes(d), ['CITATION_UNAVAILABLE']);
  delete item.review!.citation_snapshots; delete item.citations[0].review_metadata; delete item.citations[0].comparison;
  assert.deepEqual(codes(d), ['CITATION_UNAVAILABLE', 'CITATION_HISTORY_UNKNOWN']);
  item.citations = [{ ...metadata, availability: 'available_metadata', comparison: 'not_captured' }]; d.counts.unavailable_citations = 0;
  assert.deepEqual(codes(d), ['CITATION_HISTORY_UNKNOWN']);
});

test('uncited reviews and absent second reviews are follow-ups, not invented policy requirements', () => {
  const d = draft(); d.items[0].review!.evidence_ids = []; d.items[0].review!.citation_snapshots = []; d.items[0].citations = []; d.items[0].second_review = null;
  assert.deepEqual(codes(d), ['CITATIONS_NOT_RECORDED', 'SECOND_REVIEW_NOT_RECORDED']);
  const html = renderToStaticMarkup(React.createElement(FindingWorksheetFollowUps, { worksheet: d })); assert(html.includes('Confirm whether independent second review is required')); assert(html.includes('not a workflow assignment'));
});

test('source-check and escalation outcomes create distinct human follow-ups without adverse decisions', () => {
  const d = draft(); d.items[0].review!.outcome = 'needs_source_check'; assert.deepEqual(codes(d), ['SOURCE_CHECK_REQUESTED']);
  d.items[0].review!.outcome = 'escalate_for_review'; assert.deepEqual(codes(d), ['HUMAN_ESCALATION_REQUESTED']);
});

test('follow-up ordering/counts are deterministic and reflect actions, not risk, money or unique claims', () => {
  const d = draft(); d.items[0].review!.outcome = 'needs_source_check'; const second = structuredClone(d.items[0]);
  second.finding.finding_id = 'SYN-f2'; second.review!.finding_id = 'SYN-f2'; second.review!.finding_snapshot.finding_id = 'SYN-f2'; second.second_review!.finding_id = 'SYN-f2'; d.items.push(second); d.counts.findings = 2; d.counts.recorded = 2;
  const before = JSON.stringify(d); const r = worksheetFollowUps(parseFindingWorksheet(d, d.claim_id));
  assert.deepEqual(r, worksheetFollowUps(d)); assert.equal(r.action_count, 2); assert.equal(r.findings_with_actions, 2); assert.deepEqual(r.items.map(i => i.finding_id), ['SYN-f1', 'SYN-f2']); assert.equal(JSON.stringify(d), before);
  assert.equal('risk_score' in r, false); assert.equal('recovered_minor' in r, false);
});

test('follow-up view escapes finding/evidence references and does not copy free-text allegations into task labels', () => {
  const d = draft(); d.items[0].finding.finding_id = 'SYN-<script>bad()</script>'; d.items[0].finding.summary = 'PRIVATE allegation'; d.items[0].citations[0].evidence_id = 'SYN-<img src=x>'; d.items[0].citations[0].comparison = undefined;
  const html = renderToStaticMarkup(React.createElement(FindingWorksheetFollowUps, { worksheet: d }));
  assert(html.includes('&lt;script&gt;')); assert(html.includes('&lt;img')); assert(!html.includes('<script>')); assert(!html.includes('<img')); assert(!html.includes('PRIVATE allegation'));
});
