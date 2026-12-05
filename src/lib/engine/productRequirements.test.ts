// Prompt 5: deterministic existing behaviour only; no new financial implementation.
// TODO assertions deliberately expose required transaction-level controls not implemented here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateLedgerEntry, summarizeLedger } from './ledger';
import { applyLedger, insurerKpis, replayLedger, type LedgerEvent } from './claimLedger';
import type { LedgerEntryInput } from './types';
import type { Decisions, SixMonthReview } from './sixMonthReview';
import { feeFromVerified } from '../document-intelligence/ledgerBridge';

const entry = (patch: Partial<LedgerEntryInput> = {}): LedgerEntryInput => ({
  entry_id: 'SYN-P5-ENTRY', case_ref: 'SYN-P5-PAID', basis: 'Live', event_type: 'Cash recovered', description: 'Synthetic requirement test',
  amount_at_stake: 100, legal_costs: 10, flagged_before_payout: true, existing_controls_flagged: false, human_confirmed: true,
  bank_reconciled: true, forensics_signoff: true, finance_signoff: true, cleared_fp: false, review_hours: 0, event_date: '2026-11-01', ...patch,
});
const review = {
  suspicious: [
    { claim_ref: 'SYN-P5-PAID', status: 'paid', amount_zar: 1000 },
    { claim_ref: 'SYN-P5-UNPAID', status: 'pending', amount_zar: 500 },
  ], financial: {},
} as unknown as SixMonthReview;
const decisions: Decisions = Object.fromEntries(review.suspicious.map(c => [c.claim_ref, {
  outcome: 'duplicate_payment' as const, action: 'reject' as const, rationale: 'SYNTHETIC reviewed source records', decided_at: '2026-11-01T08:00:00Z',
}]));
const ev = (id: string, type: LedgerEvent['type'], amount_zar: number, claim_ref = 'SYN-P5-PAID'): LedgerEvent => ({
  id, type, amount_zar, claim_ref, evidence: 'SYNTHETIC receipt ' + id, recorded_by: 'SYNTHETIC reviewer', at: '2026-11-02T08:00:00Z',
});

for (const event_type of ['Judgment / order obtained', 'Criminal arrest / conviction', 'Repayment promise'] as const) {
  test(`P5 financial classification: ${event_type} never becomes cash or prevented payment`, () => {
    const r = evaluateLedgerEntry(entry({ event_type }));
    assert.equal(r.is_counted_rand_value, false);
    assert.equal(r.live_protected + r.net_cash_recovered + r.futile_spend_avoided, 0);
  });
}

test('P5 pre-payment credit requires live basis, prior flag, human confirmation and both signoffs', () => {
  const base = entry({ event_type: 'Claim withdrawn', legal_costs: 0 });
  assert.equal(evaluateLedgerEntry(base).live_protected, 100);
  for (const patch of [
    { flagged_before_payout: false }, { human_confirmed: false }, { forensics_signoff: false }, { finance_signoff: false },
    { existing_controls_flagged: true }, { basis: 'Backtest' as const },
  ]) assert.equal(evaluateLedgerEntry({ ...base, ...patch }).live_protected, 0, JSON.stringify(patch));
  assert.equal(evaluateLedgerEntry({ ...base, basis: 'Backtest' }).would_have_protected, 100);
});

test('P5 cash receipt is distinct from bank-reconciled net cash and illustrative fee arithmetic', () => {
  assert.equal(evaluateLedgerEntry(entry()).net_cash_recovered, 90);
  for (const patch of [{ bank_reconciled: false }, { finance_signoff: false }, { forensics_signoff: false }, { basis: 'Backtest' as const }]) {
    assert.equal(evaluateLedgerEntry(entry(patch)).net_cash_recovered, 0);
  }
  assert.equal(feeFromVerified(entry(), '').verified_cents, 0);
  assert.deepEqual(feeFromVerified(entry(), 'SYNTHETIC-BANK-REF').verified_cents, 9000);
  assert.equal(feeFromVerified(entry(), 'SYNTHETIC-BANK-REF').fee_cents, 1350);
  // Existing 15% sandbox arithmetic is not an agreed UMA/Liberty fee.
});

test('P5 financial stages must not be summed as independent realised benefit', () => {
  const r = replayLedger(review, decisions, [
    ev('1', 'recovery_initiated', 1000), ev('2', 'cash_received', 600), ev('3', 'bank_reconciled', 400), ev('4', 'prevented', 500, 'SYN-P5-UNPAID'),
  ]);
  assert.equal(r.rejected.length, 0);
  assert.equal(r.totals.creditable_zar, 900);
  assert.equal(r.totals.gross_recorded_zar, 2500); // staged throughput, NOT savings
});

test('P5 event replay enforces partial receipt and reconciliation bounds', () => {
  const r = replayLedger(review, decisions, [
    ev('1', 'recovery_initiated', 700), ev('2', 'cash_received', 200), ev('3', 'bank_reconciled', 150),
    ev('4', 'bank_reconciled', 60), ev('5', 'cash_received', 600),
  ]);
  assert.equal(r.rejected.length, 2);
  assert.equal(r.totals.cash_received_zar, 200);
  assert.equal(r.totals.bank_reconciled_zar, 150);
  assert.equal(r.totals.creditable_zar, 150);
});

test('P5 unpaid prevention and paid recovery are disjoint existing replay paths', () => {
  const r = replayLedger(review, decisions, [ev('1', 'prevented', 10), ev('2', 'recovery_initiated', 10, 'SYN-P5-UNPAID')]);
  assert.equal(r.accepted.length, 0);
  assert.equal(r.rejected.length, 2);
});

test('P5 retry with the same event ID cannot add the same amount twice', () => {
  const e = ev('same-event', 'recovery_initiated', 200);
  const r = replayLedger(review, decisions, [e, { ...e }]);
  assert.equal(r.totals.recovery_initiated_zar, 200);
  assert.equal(r.rejected.length, 1);
});

test('P5 missing money events remain unknown and actual review cost can make net value negative', () => {
  const empty = replayLedger(review, {}, []);
  assert.equal(applyLedger(review, empty).financial.bank_reconciled_zar, null);
  assert.equal(insurerKpis(review, empty, 100).net_value_zar, null);
  const r = replayLedger(review, decisions, [ev('1', 'recovery_initiated', 100), ev('2', 'cash_received', 100), ev('3', 'bank_reconciled', 100)]);
  assert.equal(insurerKpis(review, r, 150).net_value_zar, -50);
});

test('P5-G01 required transaction-level dedup: new event IDs must not rebook the same receipt', {
  todo: 'OPEN P5-G01: replay currently deduplicates event IDs, not canonical payment/receipt identity. No runtime change in this requirements outcome.',
}, () => {
  const a = { ...ev('receipt-a', 'cash_received', 200), evidence: 'SYNTHETIC same bank receipt' };
  const b = { ...a, id: 'receipt-b' };
  const r = replayLedger(review, decisions, [ev('init', 'recovery_initiated', 1000), a, b]);
  assert.equal(r.totals.cash_received_zar, 200, 'Expected once per receipt; existing implementation currently reports 400');
});

test('P5-G01 required canonical ledger dedup: repeated snapshots must not double recognised cash', {
  todo: 'OPEN P5-G01: core summary aggregates entries without transaction-level deduplication. No runtime change in this requirements outcome.',
}, () => {
  const e = entry();
  const r = summarizeLedger([e, { ...e }], 0);
  assert.equal(r.bank_reconciled_cash_received, 90, 'Expected one net receipt; existing implementation currently reports 180');
});
