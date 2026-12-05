import test from 'node:test';
import assert from 'node:assert/strict';
import { replayLedger, sampleLedgerEvents, type LedgerEvent } from './claimLedger';
import { partitionLedgerSnapshots, summarizeLedger } from './ledger';
import { lifecycleStages, randFoundParts } from './ledgerStages';
import { ledgerIdentity, stableLedgerValue } from './ledgerIntegrity';
import type { Decisions, SixMonthReview } from './sixMonthReview';
import type { LedgerEntryInput } from './types';
const review = { suspicious: [
  { claim_ref: 'SYN-A', status: 'paid', amount_zar: 1000, risk_tier: 'High' },
  { claim_ref: 'SYN-B', status: 'paid', amount_zar: 1000, risk_tier: 'High' },
], financial: {} } as unknown as SixMonthReview;
const decisions: Decisions = Object.fromEntries(['SYN-A', 'SYN-B'].map(id => [id, { outcome: 'duplicate_payment', action: 'reject', rationale: 'SYNTHETIC test only', decided_at: '2026-11-01T00:00:00Z' }]));
const event = (id: string, type: LedgerEvent['type'], amount_zar: number, patch: Partial<LedgerEvent> = {}): LedgerEvent => ({ id, type, amount_zar, claim_ref: 'SYN-A', transaction_ref: 'SYN-BANK:' + id, evidence: 'SYNTHETIC shared proof prose', recorded_by: 'Synthetic reviewer', at: '2026-11-02T00:00:00Z', ...patch });
const init = () => event('init', 'recovery_initiated', 1000);
const entry = (patch: Partial<LedgerEntryInput> = {}): LedgerEntryInput => ({ entry_id: 'SYN-ENTRY', case_ref: 'SYN-A', basis: 'Live', event_type: 'Cash recovered', description: 'SYNTHETIC', amount_at_stake: 100, legal_costs: 10, flagged_before_payout: true, existing_controls_flagged: false, human_confirmed: true, bank_reconciled: true, forensics_signoff: true, finance_signoff: true, cleared_fp: false, review_hours: 0, event_date: '2026-11-01', ...patch });

test('supplied receipt identity cannot be replayed with new ID, time, recorder or proof text', () => {
  const a = event('cash-a', 'cash_received', 200, { transaction_ref: 'SYN-BANK:receipt-001' });
  const b = { ...a, id: 'cash-b', recorded_by: 'Another reviewer', evidence: 'Another source annotation', at: '2026-11-03T00:00:00Z' };
  const result = replayLedger(review, decisions, [init(), a, b]);
  assert.equal(result.totals.cash_received_zar, 200); assert.equal(result.rejected.length, 1);
  assert.match(result.rejected[0].reason, /transaction reference.*already/);
  assert.deepEqual(result.totals, replayLedger(review, decisions, [b, a, init()]).totals);
});

test('bank-stage identity is counted once independently of cash-stage identity', () => {
  const cash = event('cash', 'cash_received', 200, { transaction_ref: 'SYN-BANK:tx-1' });
  const bank = event('bank', 'bank_reconciled', 150, { transaction_ref: 'SYN-BANK:tx-1' });
  const result = replayLedger(review, decisions, [init(), cash, bank, { ...bank, id: 'bank-retry' }]);
  assert.equal(result.totals.cash_received_zar, 200); assert.equal(result.totals.bank_reconciled_zar, 150);
  assert.equal(result.totals.creditable_zar, 150); assert.equal(result.rejected.length, 1);
});

test('equal amounts and identical proof text with different source identities remain separate receipts', () => {
  const result = replayLedger(review, decisions, [init(), event('cash-1', 'cash_received', 200), event('cash-2', 'cash_received', 200)]);
  assert.equal(result.totals.cash_received_zar, 400); assert.equal(result.rejected.length, 0);
});

test('legacy missing, empty or invalid cash/bank source references are held, never guessed or deleted', () => {
  for (const ref of [undefined, '', ' ', 'SYN\nreceipt', 'not-namespaced', ':missing-source', 'source:', 'x'.repeat(257)]) {
    const old = [init(), event('cash', 'cash_received', 200, { transaction_ref: ref }), event('bank', 'bank_reconciled', 200, { transaction_ref: ref })];
    const copy = structuredClone(old); const result = replayLedger(review, decisions, old);
    assert.equal(result.totals.cash_received_zar, 0); assert.equal(result.totals.bank_reconciled_zar, 0);
    assert.equal(result.rejected.length, 2); assert.deepEqual(old, copy);
  }
});

test('conflicting amount for one receipt holds all versions regardless of input ordering', () => {
  const a = event('cash-a', 'cash_received', 100, { transaction_ref: 'SYN:one' });
  const b = { ...a, id: 'cash-b', amount_zar: 900 };
  for (const inputs of [[init(), a, b], [b, a, init()]]) {
    const result = replayLedger(review, decisions, inputs);
    assert.equal(result.totals.cash_received_zar, 0); assert.equal(result.rejected.length, 2);
    assert(result.rejected.every(r => /Conflicting claim or amount/.test(r.reason)));
  }
});

test('same source identity across two claims is held, not multiplied by claim key', () => {
  const a = event('cash-a', 'cash_received', 100);
  const b = { ...a, id: 'cash-b', claim_ref: 'SYN-B' };
  const result = replayLedger(review, decisions, [init(), event('init-b', 'recovery_initiated', 1000, { claim_ref: 'SYN-B' }), a, b]);
  assert.equal(result.totals.cash_received_zar, 0); assert.equal(result.rejected.length, 2);
});

test('conflicting event-ID snapshots cannot pick inflated or approved-looking first writer', () => {
  const a = event('one-id', 'recovery_initiated', 100);
  for (const events of [[a, { ...a, amount_zar: 999 }], [{ ...a, amount_zar: 999 }, a]]) {
    const result = replayLedger(review, decisions, events);
    assert.equal(result.totals.recovery_initiated_zar, 0); assert.equal(result.rejected.length, 2);
  }
  const unknown = replayLedger(review, decisions, [event('unknown', 'unknown' as LedgerEvent['type'], 100)]);
  assert.equal(unknown.accepted.length, 0); assert.match(unknown.rejected[0].reason, /Unknown/);
});

test('snapshot repeat is removed from cash, legal costs, lifecycle and rand-found without mutating source rows', () => {
  const a = entry(); const inputs = [a, { ...a }]; const saved = structuredClone(inputs);
  const summary = summarizeLedger(inputs, 1000);
  assert.equal(summary.bank_reconciled_cash_received, 90); assert.equal(summary.legal_costs_spent, 10);
  assert.equal(summary.confirmed_fraudulent_loss, 1000, 'External portfolio total not recomputed from ledger');
  assert.deepEqual(summary.integrity, { duplicate_snapshot_count: 1, held_entry_ids: [] });
  assert.equal(lifecycleStages(inputs, summary)[3].amount, 100);
  assert.equal(randFoundParts(inputs).bank_reconciled_cash, 90); assert.deepEqual(inputs, saved);
});

test('conflicting summary snapshots hold whole entry including costs and signoffs, independent of order', () => {
  const a = entry(); const b = { ...a, finance_signoff: false };
  for (const rows of [[a, b], [b, a]]) {
    const summary = summarizeLedger(rows, 0);
    assert.equal(summary.bank_reconciled_cash_received, 0); assert.equal(summary.legal_costs_spent, 0);
    assert.deepEqual(summary.integrity?.held_entry_ids, [a.entry_id]);
    assert.equal(partitionLedgerSnapshots(rows).rejected.length, 2);
    assert.equal(randFoundParts(rows).total, 0);
    assert(lifecycleStages(rows, summary).every(s => s.amount === 0));
  }
});

test('different summary entry IDs are NOT automatically merged by equal money/proof', () => {
  const a = entry(); const result = summarizeLedger([a, { ...a, entry_id: 'SYN-OTHER' }], 0);
  assert.equal(result.bank_reconciled_cash_received, 180, 'Full economic alias resolution remains a separate open requirement');
});

test('stable snapshot signatures ignore object property order; identities retain source case and punctuation', () => {
  assert.equal(stableLedgerValue({ b: 1, a: 2 }), stableLedgerValue({ a: 2, b: 1 }));
  assert.equal(ledgerIdentity(' SYN:A-1 '), 'SYN:A-1'); assert.notEqual(ledgerIdentity('SYN:A-1'), ledgerIdentity('syn:A-1'));
  const a = entry(); const reversed = Object.fromEntries(Object.entries(a).reverse()) as unknown as LedgerEntryInput;
  assert.equal(summarizeLedger([a, reversed], 0).bank_reconciled_cash_received, 90);
});

test('sample receipts carry explicit fictional transaction identities and still replay correctly', () => {
  const sample = sampleLedgerEvents(review); const result = replayLedger(review, sample.decisions, sample.events);
  assert.equal(result.rejected.length, 0);
  assert(sample.events.filter(e => ['cash_received', 'bank_reconciled'].includes(e.type)).every(e => e.transaction_ref?.startsWith('SAMPLE-')));
});


test('new event ID cannot launder receipt reference after conflicting original-ID snapshots were excluded', () => {
  const a = event('original-id', 'cash_received', 100, { transaction_ref: 'SYN:receipt-1' });
  const b = { ...a, amount_zar: 500 };
  const retry = { ...a, id: 'new-id' };
  const result = replayLedger(review, decisions, [init(), a, b, retry]);
  assert.equal(result.totals.cash_received_zar, 0); assert.equal(result.rejected.length, 3);
});
