import test from 'node:test';
import assert from 'node:assert/strict';
import { preflightSyntheticExtract, syntheticExtractFixture, PREFLIGHT_SCENARIOS } from './syntheticExtractPreflight';
const valid = () => syntheticExtractFixture('balanced');
const codes = (value: unknown) => preflightSyntheticExtract(value).issues.map(i => i.code);

test('balanced fixture reconciles installments and reversal without authorising production or deciding fraud', () => {
  const value = valid(); const before = JSON.stringify(value); const r = preflightSyntheticExtract(value);
  assert.equal(r.status, 'fixture_controls_match'); assert.equal(r.issue_count, 0);
  assert.deepEqual(r.computed_totals, { row_count: 4, unique_claims: 2, gross_paid_minor: 18000, reversed_minor: 2000, net_paid_minor: 16000 });
  assert.equal(r.production_import_authorised, false); assert.equal(r.source_verified, false); assert.equal(r.fraud_determined, false);
  assert.equal(JSON.stringify(value), before); assert.deepEqual(r, preflightSyntheticExtract(value));
});

test('bundled scenarios cover blocked input, duplicate transaction, controls, scope and reversal faults', () => {
  assert.equal(PREFLIGHT_SCENARIOS.length, 6);
  for (const s of PREFLIGHT_SCENARIOS) {
    const a = syntheticExtractFixture(s.id); const b = syntheticExtractFixture(s.id); assert.notEqual(a, b);
    assert.equal(preflightSyntheticExtract(a).status, s.id === 'balanced' ? 'fixture_controls_match' : 'fixture_issues_found');
  }
  assert.throws(() => syntheticExtractFixture('unknown' as never));
});

test('invalid or non-synthetic envelopes fail closed with no computed totals or echo', () => {
  const cases = [null, [], {}, { ...valid(), synthetic_only: false }, { ...valid(), fixture_contract_version: 2 }, { ...valid(), scope: 'real-scope' }, { ...valid(), rows: [] }, { ...valid(), rows: Array(4) }, { ...valid(), rows: Array(257).fill(valid().rows[0]) }, { ...valid(), claimant_name: 'PRIVATE <script>do not echo</script>' }];
  for (const value of cases) {
    const r = preflightSyntheticExtract(value); assert.equal(r.status, 'fixture_issues_found'); assert.equal(r.computed_totals, null); assert(r.issue_count > 0); assert(!JSON.stringify(r).includes('PRIVATE'));
  }
});

test('missing/unknown row fields and malformed synthetic references are held without echoing values', () => {
  for (const patch of [{ amount_minor: undefined }, { transaction_ref: 'PRIVATE-0821234567' }, { claim_ref: 'real-claim' }, { bank_account: 'PRIVATE-secret' }, { kind: 'approved' }]) {
    const v = valid(); Object.assign(v.rows[0], patch); const r = preflightSyntheticExtract(v);
    assert.equal(r.computed_totals, null); assert(r.issue_count > 0); assert(!JSON.stringify(r).includes('PRIVATE'));
  }
});

test('duplicate transaction references fail while repeated claim references for installments are valid', () => {
  const v = valid(); v.rows[1].transaction_ref = v.rows[0].transaction_ref;
  assert(codes(v).includes('DUPLICATE_TRANSACTION')); assert.equal(preflightSyntheticExtract(v).computed_totals, null);
  assert.equal(preflightSyntheticExtract(valid()).computed_totals?.unique_claims, 2);
});

test('minor-unit amounts reject decimals, strings, nonfinite, nonpositive, unsafe integers and sum overflow', () => {
  for (const amount of [0, -1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '100']) {
    const v = valid(); Object.assign(v.rows[0], { amount_minor: amount }); assert(codes(v).includes('INVALID_AMOUNT'));
  }
  const v = valid(); v.rows[0].amount_minor = Number.MAX_SAFE_INTEGER;
  assert(codes(v).includes('TOTAL_OVERFLOW')); assert.equal(preflightSyntheticExtract(v).computed_totals, null);
});

test('currencies, scope boundaries and strict half-open UTC windows are enforced for this demo contract', () => {
  for (const patch of [{ currency: 'USD' }, { scope: 'SYN-PLANE-B' }, { paid_at: '2026-04-30T23:59:59.000Z' }, { paid_at: '2026-11-01T00:00:00.000Z' }, { paid_at: '2026-06-31T00:00:00.000Z' }, { paid_at: '2026-07-01' }]) {
    const v = valid(); Object.assign(v.rows[0], patch); assert(preflightSyntheticExtract(v).issue_count > 0); assert.equal(preflightSyntheticExtract(v).computed_totals, null);
  }
  assert(codes({ ...valid(), window_end: valid().window_start }).includes('INVALID_WINDOW'));
  const v = valid(); v.rows[0].paid_at = v.window_start; assert.equal(preflightSyntheticExtract(v).status, 'fixture_controls_match');
});

test('reversals require an earlier same-claim payment, no self/reversal target and no excess cumulative reversal', () => {
  for (const patch of [{ reverses_ref: undefined }, { reverses_ref: 'SYN-TX-MISSING' }, { reverses_ref: 'SYN-TX-004' }, { claim_ref: 'SYN-CLM-002' }, { amount_minor: 10001 }, { paid_at: '2026-05-01T00:00:00.000Z' }]) {
    const v = valid(); Object.assign(v.rows[3], patch); assert(preflightSyntheticExtract(v).issue_count > 0); assert.equal(preflightSyntheticExtract(v).computed_totals, null);
  }
  const v = valid(); v.rows.push({ ...v.rows[3], transaction_ref: 'SYN-TX-005', amount_minor: 9000 }); assert(codes(v).includes('EXCESS_REVERSAL'));
  const p = valid(); p.rows[0].reverses_ref = 'SYN-TX-002'; assert(codes(p).includes('UNEXPECTED_REVERSAL_LINK'));
});

test('every declared control total is compared exactly, with no guessed missing totals', () => {
  for (const key of Object.keys(valid().control_totals)) {
    const v = valid(); v.control_totals[key]++; const r = preflightSyntheticExtract(v); assert.equal(r.status, 'fixture_issues_found'); assert(r.issues.some(i => i.code === 'CONTROL_TOTAL_MISMATCH' && i.field === `control_totals.${key}`)); assert(r.computed_totals);
  }
  const v = valid(); delete v.control_totals.net_paid_minor; assert.equal(preflightSyntheticExtract(v).computed_totals, null);
});

test('issue output is bounded, deterministic, value-minimal and never rewrites fixture errors', () => {
  const v = valid(); v.rows = Array.from({ length: 256 }, (_, i) => ({ ...v.rows[0], transaction_ref: `SYN-TX-${i}`, amount_minor: -1, currency: 'PRIVATE' }));
  const before = JSON.stringify(v); const r = preflightSyntheticExtract(v);
  assert(r.issue_count >= 256); assert.equal(r.issues.length, 64); assert.equal(r.issues_truncated, true); assert.equal(r.computed_totals, null);
  assert(!JSON.stringify(r).includes('PRIVATE')); assert.equal(JSON.stringify(v), before); assert.deepEqual(r, preflightSyntheticExtract(v));
});
