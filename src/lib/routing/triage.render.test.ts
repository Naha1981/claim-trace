// What a stranger actually sees: the Home tiles and the evidence report,
// rendered from the server's own answer. This is the check that no tile and no
// report is a blank page, and that every number on a tile is the number the
// server sent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TriageTileGrid } from '../../components/triage/TriageTiles';
import { ClaimReportBody } from '../../components/claim-report/ClaimReportView';
import { tilesFrom, reportFrom } from './triage';
import type { RoutingOverview, RoutingDetail } from './useClaimRouting';

const overview: RoutingOverview = {
  synthetic: true, label: 'SYNTHETIC DATA, no real people',
  catalogue: { catalogue_id: 'ct-routing-synthetic', version: 1, effective_date: '2026-12-14' },
  metrics: {
    total: 4,
    counts: { red: 1, amber: 1, green: 1, not_assessed: 1 },
    value_cents: { red: 900_000, amber: 400_000, green: 500_000, not_assessed: 250_000 },
    percent: { red: 25, amber: 25, green: 25, not_assessed: 25 },
    red_awaiting_review: 1, red_median_review_minutes: null, amber_outstanding: 1, amber_completed: 0,
    reviewer_outcomes: {}, red_cleared: 0, red_disposed: 0, red_cleared_rate: null, confirmed_irregularities: 0,
    paid_without_intervention: 0, suspected_exposure_cents: 900_000, confirmed_savings_cents: null, recovered_cents: null, money_note: '',
  },
  claims: [
    { claim_ref: 'CLM-1', light: 'red', amount_cents: 900_000 },
    { claim_ref: 'CLM-3', light: 'amber', amount_cents: 400_000 },
    { claim_ref: 'CLM-4', light: 'green', amount_cents: 500_000 },
    { claim_ref: 'CLM-6', light: 'not_assessed', amount_cents: 250_000 },
  ] as RoutingOverview['claims'],
  reviews: [], permissions: { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false },
  signed_in: true, note: '',
};

const detail: RoutingDetail = {
  claim: { claim_ref: 'CLM-1', policy_ref: 'POL-9', amount_cents: 900_000, source: 'claim_book', light: 'red', display: {} as never, line: '', completeness: 'complete', recommended_route: 'pre_payout_review', also_check_data: false, counted_hard: ['H-01'], counted_soft: [], catalogue_version: 1, assessed_at: '2026-12-19T14:00:00Z', human_review_status: 'none', review_id: null, review_kind: null, payment_status: 'not_recorded', paid_at: null },
  assessment: {
    claim_ref: 'CLM-1', policy_ref: 'POL-9', amount_cents: 900_000, light: 'red', completeness: 'complete', recommended_route: 'pre_payout_review', also_check_data: false,
    checks: [
      { rule_id: 'H-01', rule_name: 'Shared bank account, phone or beneficiary across policies', kind: 'hard', family: 'shared_details', status: 'done_flag', counted: true, detail: 'The bank account is also on policy POL-BOOK-201.', evidence: [{ ref: 'claim:CLM-1/bank-details', label: 'Bank details on the claim' }], related_policies: ['POL-BOOK-201'], missing: [], simulated: false, exemption_applied: null, not_counted_reason: null, required_verification: 'Ask for the relationship.' },
      { rule_id: 'S-01', rule_name: 'Document inconsistency', kind: 'soft', family: 'documents', status: 'done_no_flag', counted: false, detail: 'No two documents disagree.', evidence: [], related_policies: [], missing: [], simulated: false, exemption_applied: null, not_counted_reason: null, required_verification: null },
    ],
    counted_hard: ['H-01'], counted_soft: [], catalogue_id: 'ct-routing-synthetic', catalogue_version: 1,
    inputs_sha256: 'f'.repeat(64), engine: 'deterministic_rules', synthetic: true, assessment_id: 'asmt-1', assessed_at: '2026-12-19T14:00:00Z',
  },
  evidence_index: [{ ref: 'claim:CLM-1/bank-details', label: 'Bank details on the claim', rule_ids: ['H-01'], sha256: 'a'.repeat(64) }],
  history: [], reviews: [], payment: null, audit: [],
};

test('Home renders four tiles, each a link, with the server figures on them', () => {
  const tiles = tilesFrom(overview)!;
  const html = renderToStaticMarkup(React.createElement(TriageTileGrid, { tiles, total: overview.metrics.total, onNavigate: () => {} }));
  assert.match(html, /triage-tile-red/, 'the red tile is there');
  assert.match(html, /href="\/claims\?route=red"/, 'the red tile is a link to its own list');
  assert.match(html, /href="\/claims\?route=amber"/);
  assert.match(html, /href="\/claims\?route=green"/);
  assert.match(html, /href="\/claims\?route=not_assessed"/, 'not fully assessed is its own link, not folded into green');
  assert.match(html, /R 9\u00a0000/, 'the red rand exposure is on the tile');
  assert.match(html, /A required check did not complete/, 'the fourth state explains itself in words');
  assert.match(html, /NOT FULLY ASSESSED/, 'the fourth state is named in words, not only in colour');
  // Each tile says what it is in words as well as colour, for greyscale and colour-blind readers.
  for (const word of ['RED', 'AMBER', 'GREEN']) assert.ok(html.includes(word), `${word} is written on its tile`);
});

test('the triage header leads with the one waiting count, and the cards stay RED → AMBER → GREEN → NOT ASSESSED', () => {
  const html = renderToStaticMarkup(React.createElement(TriageTileGrid, { tiles: tilesFrom(overview)!, total: overview.metrics.total, waiting: 3, onNavigate: () => {} }));
  assert.match(html, /3 waiting for a person · 4 routed claims/, 'the headline is the waiting count first, then the routed total');
  const order = ['tri-red', 'tri-amber', 'tri-green', 'tri-not_assessed'].map((c) => html.indexOf(c));
  assert.ok(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])), 'card order RED, AMBER, GREEN, NOT ASSESSED');
});

test('the evidence report renders every part a person needs to act on', () => {
  const html = renderToStaticMarkup(React.createElement(ClaimReportBody, { report: reportFrom(detail), onBack: () => {} }));
  assert.match(html, /CLM-1/, 'the claim reference');
  assert.match(html, /H-01/, 'the rule that fired');
  assert.match(html, /aaaaaaa/, 'the evidence reference fingerprint');
  assert.match(html, /share one bank account or one phone number/i, 'the innocent explanation in plain words');
  assert.match(html, /What would clear it/i);
  assert.match(html, /Every check that ran/i);
  assert.match(html, /No decision yet/, 'no decision is said, not left blank');
  assert.match(html, /never declines, pays, holds or releases a claim/, 'the standing statement');
  assert.match(html, new RegExp('f'.repeat(32)), 'the inputs fingerprint');
});

test('the report for a claim with a gap says it is not fully assessed and never green', () => {
  const withGap: RoutingDetail = {
    ...detail,
    assessment: { ...detail.assessment, light: 'not_assessed', completeness: 'not_fully_assessed',
      checks: [...detail.assessment.checks, { rule_id: 'S-09', rule_name: 'Bank account holder check (AVS-R)', kind: 'soft', family: 'bank_verification', status: 'source_unavailable', counted: false, detail: 'The bank check is simulated on this server.', evidence: [], related_policies: [], missing: [], simulated: true, exemption_applied: null, not_counted_reason: 'Simulated result never counts.', required_verification: null }] },
  };
  const html = renderToStaticMarkup(React.createElement(ClaimReportBody, { report: reportFrom(withGap), onBack: () => {} }));
  assert.match(html, /NOT FULLY ASSESSED/);
  assert.match(html, /never shown as green and never made red automatically/);
  assert.match(html, /S-09/, 'the check that could not run is named');
  assert.doesNotMatch(html, /data-testid="report-light"><svg[^>]*><\/svg>GREEN/);
});

// Regression (P1a, 20 Dec 2026): RED 7 on the tile opened a list of 1, because the list kept only the
// claims in the screen's claim book and dropped the server's scenario-book claims (the shared-account ones).
test('a tapped light lists every claim the server put on it, in the server order, even ones outside the claim book', async () => {
  const { rowsOnLight } = await import('../../components/triage/ClaimsByLight');
  const book = [{ claim_id: 'SYN-CLM-002', policy_ref: 'POL-SYN-5102', claim_amount: 95_000, deceased_alias: 'x' }] as unknown as Parameters<typeof rowsOnLight>[0];
  const server = [
    { claim_ref: 'SYN-CLM-002', policy_ref: 'POL-SYN-5102', amount_cents: 9_500_000 },
    { claim_ref: 'SYN-TL-04', policy_ref: 'POL-TL-04', amount_cents: 2_900_000 },
    { claim_ref: 'SYN-TL-05', policy_ref: 'POL-TL-05', amount_cents: 3_000_000 },
  ];
  const rows = rowsOnLight(book, server);
  assert.deepEqual(rows.map((r) => r.claim_id), ['SYN-CLM-002', 'SYN-TL-04', 'SYN-TL-05']);
  assert.equal(rows[0], book[0], 'a claim-book row is used as it is');
  assert.deepEqual(rows[1], { claim_id: 'SYN-TL-04', policy_ref: 'POL-TL-04', claim_amount: 29_000 });
});
