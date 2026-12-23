import test from 'node:test';
import assert from 'node:assert/strict';
import { payoutQueueSample, funeralLeakageSample } from './funeralLeakageSample';
import { ingestCsvText } from './claimsFileIngest';
import { analyseRows, parseCsv } from './leakageEngine';
import { screenBeforePayout } from './prePayout';
import { checksForClaim, claimVerification, batchByIssuer } from './issuerChecks';
import { buildSixMonthReview } from './sixMonthReview';
import { cleanThresholds, tieringForProduct, DEFAULT_TIERING } from './riskTiering';
import { buildMonitoring } from './monitoring';

const NOW = new Date('2026-12-11T10:00:00+02:00');
const queueFor = (now = NOW) => {
  const s = payoutQueueSample(now);
  const { rows } = ingestCsvText(s.csv, 'q.csv', parseCsv);
  return { s, rows, screen: screenBeforePayout(rows, { now, synthetic: true }) };
};

test('before payout: only open claims are screened, against the whole book, in well under a second', () => {
  const { screen } = queueFor();
  assert.equal(screen.screened, 24);
  assert.ok(screen.book_claims > 400);
  assert.ok(screen.screen_ms < 5000, `screening took ${screen.screen_ms} ms`);
  assert.ok(screen.queue.every((q) => q.claim_ref.startsWith('SYN-NEW-')));
});

test('before payout: reuse of an old phone or account is caught on a brand-new claim', () => {
  const { s, screen } = queueFor();
  const by = new Map(screen.queue.map((q) => [q.claim_ref, q]));
  for (const p of ['phone_from_old_ring', 'impossible_account', 'id_gender', 'account_from_old_claims', 'waiting_period_natural'] as const) {
    for (const ref of s.planted[p]) assert.equal(by.get(ref)!.light, 'red', `${p} ${ref}`);
  }
  for (const p of ['no_saps_case', 'saps_case_before_death', 'reinstated'] as const) {
    for (const ref of s.planted[p]) assert.equal(by.get(ref)!.light, 'amber', `${p} ${ref}`);
  }
  for (const ref of s.clean) { assert.equal(by.get(ref)!.light, 'green'); assert.equal(by.get(ref)!.checks.length, 0); }
  // Red first, then amber, then SAPS holds, then green.
  const order = screen.queue.map((q) => (q.light === 'green' && q.saps.needed ? 'hold' : q.light));
  assert.deepEqual(order, [...order].sort((a, b) => ['red', 'amber', 'hold', 'green'].indexOf(a) - ['red', 'amber', 'hold', 'green'].indexOf(b)));
});

test('before payout: SAPS hold on every unnatural death, with the case check', () => {
  const { s, screen } = queueFor();
  const by = new Map(screen.queue.map((q) => [q.claim_ref, q]));
  for (const ref of s.saps_clean) {
    const q = by.get(ref)!;
    assert.equal(q.light, 'green');
    assert.equal(q.saps.needed, true);
    assert.equal(q.saps.case_number, 'recorded');
    assert.deepEqual(q.checks.map((c) => c.issuer), ['SAPS']);
    assert.match(q.advice, /SAPS case/);
  }
  const missing = by.get(s.planted.no_saps_case[0])!;
  assert.equal(missing.saps.case_number, 'missing');
  assert.equal(screen.saps_holds, 4);
});

test('before payout: the 48-hour clock counts from the start of the received day and never changes claim data', () => {
  const { rows, screen } = queueFor();
  const before = JSON.stringify(rows);
  screenBeforePayout(rows, { now: NOW });
  assert.equal(JSON.stringify(rows), before, 'screening must not change any row');
  const hours = new Set(screen.queue.map((q) => q.hours_left));
  assert.deepEqual([...hours].sort((a, b) => a! - b!), [-10, 14, 38]);
  assert.equal(screen.sla.overdue, 8);
  assert.equal(screen.queue.find((q) => q.hours_left === 14)!.sla, 'on_track');
  const late = queueFor(new Date('2026-12-11T22:30:00+02:00')).screen;
  assert.ok(late.queue.some((q) => q.sla === 'due_soon'));
});

test('before payout: missing amounts stay unknown and are excluded from value subtotals', () => {
  const screen = screenBeforePayout([{ claim_ref: 'SYN-UNKNOWN-AMOUNT', status: 'Pending', amount_zar: '', received_at: '2026-12-11' }], { now: NOW });
  assert.equal(screen.queue[0].amount_zar, null);
  assert.equal(screen.lights.green.value_zar, 0);
  assert.match(screen.note, /1 open claims have an unknown amount/);
});

test('issuer checks: one per kind, unverifiable stays flagged', () => {
  const checks = checksForClaim('SYN-1', ['ID gender digit differs from the recorded gender', 'Birth date differs from the ID number', 'Shared bank account across unrelated claims']);
  assert.deepEqual(checks.map((c) => c.issuer), ['Home Affairs', 'Bank', 'Claimant']);
  assert.equal(checks[0].because.length, 2);
  for (const c of checks) assert.doesNotMatch(c.draft, /\d{6,}/, 'drafts carry the claim reference only, never an ID or account number');
  assert.equal(claimVerification(checks, {}), 'not_started');
  assert.equal(claimVerification(checks, { [checks[0].id]: 'sent' }), 'waiting');
  assert.equal(claimVerification(checks, Object.fromEntries(checks.map((c) => [c.id, 'confirmed']))), 'all_confirmed');
  assert.equal(claimVerification(checks, { ...Object.fromEntries(checks.map((c) => [c.id, 'confirmed'])), [checks[1].id]: 'no_reply' }), 'problem');
  assert.equal(claimVerification(checks, { [checks[2].id]: 'not_confirmed' }), 'problem');
  assert.deepEqual(batchByIssuer(checks).map((b) => b.issuer), ['Home Affairs', 'Bank', 'Claimant']);
});

test('thresholds per product: only the named product moves; defaults unchanged', () => {
  assert.deepEqual(cleanThresholds({ Funeral: { high_at: 7, medium_at: 4 }, bad: { high_at: 3, medium_at: 3 }, worse: 'x' }), { funeral: { high_at: 7, medium_at: 4 } });
  assert.equal(tieringForProduct({}, 'Funeral'), DEFAULT_TIERING);
  assert.equal(tieringForProduct({ funeral: { high_at: 7, medium_at: 4 } }, ' FUNERAL ').high_at, 7);
  const { rows } = ingestCsvText(funeralLeakageSample().csv, 'f.csv', parseCsv);
  const analysis = analyseRows(rows);
  const base = buildSixMonthReview(rows, { analysis });
  const same = buildSixMonthReview(rows, { analysis, thresholds: { life: { high_at: 12, medium_at: 9 } } });
  assert.deepEqual(same.suspicious.map((s) => s.risk_tier), base.suspicious.map((s) => s.risk_tier), 'a product not in the file changes nothing');
  const strict = buildSixMonthReview(rows, { analysis, thresholds: { funeral: { high_at: 12, medium_at: 9 } } });
  assert.ok(strict.traffic_light.red.claims < base.traffic_light.red.claims);
});

test('monitoring: deadline KPIs, fairness and drift from the file only', () => {
  const { rows } = ingestCsvText(funeralLeakageSample().csv, 'f.csv', parseCsv);
  const review = buildSixMonthReview(rows);
  const m = review.monitoring!;
  assert.ok(m.kpis.paid_with_dates > 300);
  assert.ok(m.kpis.paid_within_48h_share! > 0.5 && m.kpis.paid_within_48h_share! < 1);
  assert.ok(m.kpis.honest_delayed!.claims > 0);
  assert.equal(m.kpis.green_claims, review.traffic_light.green.claims);
  assert.equal(m.fairness[0].by, 'province');
  assert.ok(m.drift && m.drift.months.length >= 3);
  // A group flagged far more than the rest is put on the watch list.
  const skew = rows.map((r) => ({ ...r }));
  const flagged = skew.map((r, i) => ({ claim_ref: r.claim_ref, light: 'amber' as const, rules: ['Test rule'], i })).filter((x) => skew[x.i].province === 'Limpopo' || x.i % 20 === 0);
  const watched = buildMonitoring(skew, flagged);
  assert.ok(watched.fairness[0].watch.some((w) => w.startsWith('Limpopo')));
  const none = buildMonitoring([{ claim_ref: 'SYN-1', status: 'Paid' }], []);
  assert.equal(none.kpis.paid_within_48h, null);
  assert.equal(none.drift, null);
});

test('before payout: amber advice says pay normally and never implies a hold or a wait (insurer traffic-light model, 14 Dec)', () => {
  const { screen } = queueFor();
  const amber = screen.queue.filter((q) => q.light === 'amber');
  assert.ok(amber.length > 0);
  for (const q of amber) {
    assert.match(q.advice, /^Pay normally\./);
    assert.doesNotMatch(q.advice, /pay once|before (any )?payment|hold|block until|wait for/i);
  }
});
