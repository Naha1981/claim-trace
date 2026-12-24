// The triage screen and the evidence report, tested against the server's own
// answer shape. These are the numbers Lawrence will click on Tuesday: if a tile
// and the overview ever disagree, or a report drops a rule or an explanation,
// this file fails first.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tilesFrom, rowsForRoute, routeFromSearch, claimsHref, exposureText, reportFrom, decisionFrom, TILE_ORDER, sortByRoutePriority, ownerShortLabel } from './triage';
import type { RoutingOverview, RoutingDetail } from './useClaimRouting';

const overview = (): RoutingOverview => ({
  synthetic: true,
  label: 'SYNTHETIC DATA, no real people',
  catalogue: { catalogue_id: 'ct-routing-synthetic', version: 1, effective_date: '2026-12-14' },
  metrics: {
    total: 6,
    counts: { red: 2, amber: 1, green: 2, not_assessed: 1 },
    value_cents: { red: 1_500_000, amber: 400_000, green: 900_000, not_assessed: 250_000 },
    percent: { red: 33.3, amber: 16.7, green: 33.3, not_assessed: 16.7 },
    red_awaiting_review: 2, red_median_review_minutes: null,
    amber_outstanding: 1, amber_completed: 0, reviewer_outcomes: {},
    red_cleared: 0, red_disposed: 0, red_cleared_rate: null, confirmed_irregularities: 0,
    paid_without_intervention: 1, suspected_exposure_cents: 1_500_000,
    confirmed_savings_cents: null, recovered_cents: null, money_note: '',
  },
  claims: [
    { claim_ref: 'CLM-1', light: 'red', amount_cents: 900_000 },
    { claim_ref: 'CLM-2', light: 'red', amount_cents: 600_000 },
    { claim_ref: 'CLM-3', light: 'amber', amount_cents: 400_000 },
    { claim_ref: 'CLM-4', light: 'green', amount_cents: 500_000 },
    { claim_ref: 'CLM-5', light: 'green', amount_cents: 400_000 },
    { claim_ref: 'CLM-6', light: 'not_assessed', amount_cents: 250_000 },
  ] as RoutingOverview['claims'],
  reviews: [], permissions: { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false },
  signed_in: true, note: '',
});

test('the four tiles carry the overview counts and rand exposure, and the counts sum to the book', () => {
  const o = overview();
  const tiles = tilesFrom(o)!;
  assert.equal(tiles.length, 4);
  assert.deepEqual(tiles.map((t) => t.light), [...TILE_ORDER]);
  for (const t of tiles) {
    assert.equal(t.count, o.metrics.counts[t.light], `${t.light} count`);
    assert.equal(t.valueCents, o.metrics.value_cents![t.light], `${t.light} value`);
  }
  assert.equal(tiles.reduce((n, t) => n + t.count, 0), o.metrics.total, 'four counts sum to the open book');
  // The rand text is the stored value, not a rate: R 15 000 for 1 500 000 cents.
  assert.equal(exposureText(tiles.find((t) => t.light === 'red')!.valueCents), 'R 15\u00a0000');
});

test('each tile is a real link that names its light in the URL', () => {
  const tiles = tilesFrom(overview())!;
  assert.deepEqual(tiles.map((t) => t.href), ['/claims?route=red', '/claims?route=amber', '/claims?route=green', '/claims?route=not_assessed']);
  assert.equal(claimsHref(null), '/claims');
});

test('the URL decides the light, and anything else is ignored', () => {
  assert.equal(routeFromSearch('?route=red'), 'red');
  assert.equal(routeFromSearch('?a=1&route=not_assessed'), 'not_assessed');
  assert.equal(routeFromSearch('?route=purple'), null);
  assert.equal(routeFromSearch(''), null);
  assert.equal(routeFromSearch('?route='), null);
});

test('opening red lists exactly the claims the server put on red', () => {
  const o = overview();
  // The server answers /overview?route=red with only the red rows.
  const fromServer: RoutingOverview = { ...o, claims: o.claims.filter((c) => c.light === 'red') };
  assert.deepEqual(rowsForRoute(fromServer, 'red').map((r) => r.claim_ref), ['CLM-1', 'CLM-2']);
  assert.deepEqual(rowsForRoute(fromServer, 'red').map((r) => r.claim_ref), o.claims.filter((c) => c.light === 'red').map((c) => c.claim_ref));
  assert.equal(rowsForRoute(o, null).length, 6);
});

test('a claim the server did not send amounts for shows words, never a made-up zero', () => {
  const o = overview();
  const noValues: RoutingOverview = { ...o, metrics: { ...o.metrics, value_cents: undefined }, claims: [] as RoutingOverview['claims'] };
  const tiles = tilesFrom(noValues)!;
  // No per-light totals and no rows to add up: say so rather than print R 0.
  assert.equal(tiles[0].valueCents, null);
  assert.equal(exposureText(null), 'Amount not shown for your role');
});

const detail = (): RoutingDetail => ({
  claim: { claim_ref: 'CLM-1', policy_ref: 'POL-9', amount_cents: 900_000, source: 'claim_book', light: 'red', display: {} as never, line: '', completeness: 'not_fully_assessed', recommended_route: 'pre_payout_review', also_check_data: true, counted_hard: ['H-01'], counted_soft: [], catalogue_version: 1, assessed_at: '2026-12-19T14:00:00Z', human_review_status: 'none', review_id: null, review_kind: null, payment_status: 'not_recorded', paid_at: null },
  assessment: {
    claim_ref: 'CLM-1', policy_ref: 'POL-9', amount_cents: 900_000, light: 'red', completeness: 'not_fully_assessed',
    recommended_route: 'pre_payout_review', also_check_data: true,
    checks: [
      { rule_id: 'H-01', rule_name: 'Shared bank account, phone or beneficiary across policies', kind: 'hard', family: 'shared_details', status: 'done_flag', counted: true, detail: 'Bank account SYN-ACC-9201 is on policy POL-BOOK-201 with no verified relationship.', evidence: [{ ref: 'claim:CLM-1/bank-details', label: 'Bank details on the claim' }, { ref: 'policy-book:POL-BOOK-201', label: 'Policy book entry' }], related_policies: ['POL-BOOK-201'], missing: [], simulated: false, exemption_applied: null, not_counted_reason: null, required_verification: 'Ask the claimant for the relationship.' },
      { rule_id: 'S-09', rule_name: 'Bank account holder check (AVS-R)', kind: 'soft', family: 'bank_verification', status: 'source_unavailable', counted: false, detail: 'The bank check is simulated on this server, so its result is not counted.', evidence: [], related_policies: [], missing: [], simulated: true, exemption_applied: null, not_counted_reason: 'Simulated result never counts.', required_verification: null },
      { rule_id: 'S-01', rule_name: 'Document inconsistency', kind: 'soft', family: 'documents', status: 'done_no_flag', counted: false, detail: 'No two documents disagree.', evidence: [], related_policies: [], missing: [], simulated: false, exemption_applied: null, not_counted_reason: null, required_verification: null },
    ],
    counted_hard: ['H-01'], counted_soft: [], catalogue_id: 'ct-routing-synthetic', catalogue_version: 1,
    inputs_sha256: 'f'.repeat(64), engine: 'deterministic_rules', synthetic: true, assessment_id: 'asmt-1', assessed_at: '2026-12-19T14:00:00Z',
  },
  evidence_index: [
    { ref: 'claim:CLM-1/bank-details', label: 'Bank details on the claim', rule_ids: ['H-01'], sha256: 'a'.repeat(64) },
    { ref: 'policy-book:POL-BOOK-201', label: 'Policy book entry', rule_ids: ['H-01'], sha256: 'b'.repeat(64) },
  ],
  history: [], reviews: [], payment: null, audit: [],
});

test('the report names every rule that fired, with its evidence fingerprint and its innocent explanation', () => {
  const r = reportFrom(detail());
  assert.equal(r.light, 'red');
  assert.deepEqual(r.flags.map((f) => f.ruleId), ['H-01'], 'only the counted flag is listed as a trigger');
  const f = r.flags[0];
  assert.deepEqual(f.evidence.map((e) => e.ref), ['claim:CLM-1/bank-details', 'policy-book:POL-BOOK-201']);
  assert.deepEqual(f.evidence.map((e) => e.sha256), ['a'.repeat(64), 'b'.repeat(64)]);
  assert.match(f.innocent, /share/i);
  assert.ok(f.clears.length > 10, 'what would clear it is a sentence, not a blank');
  assert.equal(r.fingerprint, 'f'.repeat(64));
  // Every check that ran is on the report, including the ones that found nothing.
  assert.deepEqual(r.checks.map((c) => c.ruleId), ['H-01', 'S-09', 'S-01']);
  // What was not checked is listed with its reason.
  assert.deepEqual(r.notChecked.map((g) => g.ruleId), ['S-09']);
});

test('a claim with a required check that could not run is not fully assessed, and its report says so', () => {
  const r = reportFrom(detail());
  assert.equal(r.completeness, 'not_fully_assessed');
  assert.notEqual(r.light, 'green', 'a gap is never shown as green');
});

test('no decision yet is said in words, not left as an empty box', () => {
  const r = reportFrom(detail());
  assert.equal(r.decision.decided, false);
  assert.equal(r.decision.statusWord, 'No decision yet');
  assert.equal(r.decision.who, null);
});

test('a recorded decision carries who, role, reason and time', () => {
  const d = detail();
  d.reviews = [{
    review_id: 'rev-1', claim_ref: 'CLM-1', policy_ref: 'POL-9', kind: 'red_pre_payout', status: 'disposed',
    owner: 'claims', created_at: '2026-12-19T14:00:00Z', deadline_at: '2026-12-19T22:00:00Z', amount_cents: 900_000,
    reasons: [], rules: ['H-01'], evidence: [], related_policies: [], required_verification: [], payment: null,
    actions: [{ action: 'clear_for_normal_processing', by: 'Thabiso Naha', by_role: 'claims_manager', reason: 'Family relationship confirmed by the parlour.', evidence_refs: ['claim:CLM-1/bank-details'], confirmed_irregularity: null, at: '2026-12-19T15:00:00Z' }],
    outcome: 'clear_for_normal_processing', disposed_at: '2026-12-19T15:00:00Z', elapsed_minutes: 60, assessment_changed: null, catalogue_version: 1,
  }];
  const r = reportFrom(d);
  assert.equal(r.decision.decided, true);
  assert.equal(r.decision.who, 'Thabiso Naha');
  assert.equal(r.decision.role, 'claims_manager');
  assert.match(r.decision.reason!, /Family relationship/);
  assert.equal(r.decision.at, '2026-12-19T15:00:00Z');
  assert.deepEqual(r.decision.evidenceRefs, ['claim:CLM-1/bank-details']);
});

test('decisionFrom keeps the latest action when a review was acted on twice', () => {
  const two = decisionFrom([
    { review_id: 'r', claim_ref: 'C', policy_ref: 'P', kind: 'amber_post_payment', status: 'closed', owner: 'o', created_at: '2026-12-01T00:00:00Z', deadline_at: '2026-12-10T00:00:00Z', amount_cents: 1, reasons: [], rules: [], evidence: [], related_policies: [], required_verification: [], payment: null, actions: [
      { action: 'mark_reviewed', by: 'A', by_role: 'claims_manager', reason: 'First look at the file.', evidence_refs: [], confirmed_irregularity: null, at: '2026-12-02T00:00:00Z' },
      { action: 'close_with_reason', by: 'B', by_role: 'claims_manager', reason: 'Explained by the family.', evidence_refs: [], confirmed_irregularity: false, at: '2026-12-03T00:00:00Z' },
    ], outcome: 'close_with_reason', disposed_at: '2026-12-03T00:00:00Z', elapsed_minutes: 1, assessment_changed: null, catalogue_version: 1 },
  ]);
  assert.equal(two.who, 'B');
  assert.equal(two.action, 'close_with_reason');
});

test('every rule in the catalogue has a plain innocent explanation for the report', async () => {
  const { DEFAULT_RULES } = await import('../engine/routing/catalogue');
  const { RULE_EXPLANATIONS } = await import('../engine/routing/explanations');
  const missing = DEFAULT_RULES.filter((r) => !RULE_EXPLANATIONS[r.rule_id]);
  assert.deepEqual(missing.map((r) => r.rule_id), [], 'a rule without an explanation leaves the report silent about the innocent case');
  for (const [id, e] of Object.entries(RULE_EXPLANATIONS)) {
    assert.ok(e.innocent.length > 30, `${id} innocent explanation is a sentence`);
    assert.ok(e.clears.length > 15, `${id} says what would clear it`);
  }
});

// Step 5: Claims & cases default order — RED → AMBER → NOT ASSESSED → GREEN, highest amount
// first inside a light; a claim with no server route yet sorts last.
test('the claims table sorts by route priority, then highest amount', () => {
  type Row = { ref: string; claim_amount: number; light: 'red' | 'amber' | 'green' | 'not_assessed' | null };
  const rows: Row[] = [
    { ref: 'g1', claim_amount: 900_000, light: 'green' },
    { ref: 'r2', claim_amount: 100_000, light: 'red' },
    { ref: 'n1', claim_amount: 950_000, light: 'not_assessed' },
    { ref: 'a1', claim_amount: 500_000, light: 'amber' },
    { ref: 'r1', claim_amount: 300_000, light: 'red' },
    { ref: 'u1', claim_amount: 999_000, light: null },
  ];
  const sorted = sortByRoutePriority(rows, (r) => r.light);
  assert.deepEqual(sorted.map((r) => r.ref), ['r1', 'r2', 'a1', 'n1', 'g1', 'u1']);
  // Pure: the input order is untouched.
  assert.deepEqual(rows.map((r) => r.ref), ['g1', 'r2', 'n1', 'a1', 'r1', 'u1']);
});

// Step 5: tables show the short operational owner label, never the server's long team string.
test('ownerShortLabel gives the short label per review kind', () => {
  assert.equal(ownerShortLabel('red_pre_payout'), 'Pre-payout review');
  assert.equal(ownerShortLabel('amber_post_payment'), 'Post-payment review');
  assert.equal(ownerShortLabel(null), 'Unassigned');
  assert.equal(ownerShortLabel(undefined), 'Unassigned');
});

// Step 5 wiring pins (source-level, like the long-standing score-why pin): the Home due chip
// uses the Step 4 remaining-time helper with a short owner label and a SAST deadline, and
// Claims & cases reads its strip and waiting KPI from the server overview with a 10-row pager.
test('Step 5: Home due chip and Claims & cases strip/pager are wired to the server figures', async () => {
  const fs = await import('node:fs');
  const home = fs.readFileSync('src/components/HomeView.tsx', 'utf8');
  assert.match(home, /timeRemainingLabel\(e\.deadline, nowIso\)/, 'Home chip shows the actual remaining time');
  assert.match(home, /ownerShortLabel\(e\.review\.kind\)/, 'Home chip shows the short owner label');
  assert.match(home, /formatEventWhen\(new Date\(e\.deadline\)\)/, 'Home deadline is the SAST-labelled formatter');
  assert.doesNotMatch(home, /Math\.ceil\(\(e\.deadline/, 'no day-ceiling due label remains');

  const claims = fs.readFileSync('src/components/ClaimsPreviewView.tsx', 'utf8');
  assert.match(claims, /openReviewCount\(routing\.data\)/, 'waiting KPI is the open-review count');
  assert.match(claims, /routing\.data\?\.metrics\.counts/, 'LightStrip counts come from the server overview');
  assert.doesNotMatch(claims, /countLights\(claims/, 'the browser no longer recounts the book for the strip');
  assert.match(claims, /pageSize: lightFilter \? 50 : 10/, 'unfiltered pager shows 10 rows so the reds fit on page one');
  assert.doesNotMatch(claims, /pageSize: lightFilter \? 50 : 5\}/, 'the old 5-row default is gone');

  const triageCss = fs.readFileSync('src/components/triage/triage.css', 'utf8');
  assert.match(triageCss, /\.tri-drill-main strong \{[^}]*white-space: nowrap/, 'drill-down claim refs never wrap mid-reference');
  const shellCss = fs.readFileSync('src/shell.css', 'utf8');
  assert.match(shellCss, /\.ct-row-main strong \{[^}]*white-space: nowrap/, 'Home row claim refs never wrap mid-reference');
});
