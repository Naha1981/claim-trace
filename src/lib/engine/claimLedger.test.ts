import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyLedger, replayLedger, sampleLedgerEvents, type LedgerEvent } from './claimLedger';
import type { Decisions, SixMonthReview, SuspiciousClaim } from './sixMonthReview';

const claim = (ref: string, status: SuspiciousClaim['status'], amount: number) => ({ claim_ref: ref, status, amount_zar: amount, risk_tier: 'High' }) as unknown as SuspiciousClaim;
const review = { suspicious: [claim('P1', 'paid', 1000), claim('N1', 'pending', 500), claim('R1', 'rejected', 300)], financial: { payment_prevented_zar: null, recovery_initiated_zar: null, cash_received_zar: null, bank_reconciled_zar: null } } as unknown as SixMonthReview;
const dec = (o: 'duplicate_payment' | 'unsubstantiated' = 'duplicate_payment', a: 'reject' | 'accept' = 'reject') => ({ outcome: o, action: a, rationale: 'checked', decided_at: '2026-11-01T00:00:00Z' });
const decisions: Decisions = { P1: dec(), N1: dec(), R1: dec() };
let k = 0;
const ev = (claim_ref: string, type: LedgerEvent['type'], amount_zar: number, over: Partial<LedgerEvent> = {}): LedgerEvent => ({ id: `e${k++}`, claim_ref, type, amount_zar, evidence: 'receipt 123', recorded_by: 'Reviewer', at: `2026-11-02T10:${String(k).padStart(2, '0')}:00Z`, ...over });

describe('claim ledger', () => {
  it('counts a full chain once and creditable only counts proven money', () => {
    const r = replayLedger(review, decisions, [ev('P1', 'recovery_initiated', 1000), ev('P1', 'cash_received', 600), ev('P1', 'bank_reconciled', 400), ev('N1', 'prevented', 500)]);
    assert.equal(r.rejected.length, 0);
    assert.equal(r.totals.recovery_initiated_zar, 1000);
    assert.equal(r.totals.cash_received_zar, 600);
    assert.equal(r.totals.bank_reconciled_zar, 400);
    assert.equal(r.totals.prevented_zar, 500);
    assert.equal(r.totals.creditable_zar, 900);
    assert.equal(r.totals.gross_recorded_zar, 2500);
  });
  it('rejects cash above recovery, bank above cash, and amounts above the claim', () => {
    const r = replayLedger(review, decisions, [ev('P1', 'recovery_initiated', 1000), ev('P1', 'cash_received', 1200), ev('P1', 'cash_received', 200), ev('P1', 'bank_reconciled', 300), ev('P1', 'recovery_initiated', 1)]);
    assert.equal(r.rejected.length, 3);
    assert.equal(r.totals.cash_received_zar, 200);
    assert.equal(r.totals.bank_reconciled_zar, 0);
  });
  it('no double counting: the same event id is counted once', () => {
    const e = ev('P1', 'recovery_initiated', 400);
    const r = replayLedger(review, decisions, [e, { ...e }]);
    assert.equal(r.totals.recovery_initiated_zar, 400);
    assert.equal(r.rejected.length, 1);
  });
  it('replay is order independent', () => {
    const a = [ev('P1', 'recovery_initiated', 700), ev('P1', 'cash_received', 300), ev('P1', 'bank_reconciled', 300)];
    assert.deepEqual(replayLedger(review, decisions, a).totals, replayLedger(review, decisions, [...a].reverse()).totals);
  });
  it('needs a human decision, proof, a name and a positive amount', () => {
    const r = replayLedger(review, { N1: dec() }, [ev('P1', 'recovery_initiated', 10), ev('N1', 'prevented', 10, { evidence: ' ' }), ev('N1', 'prevented', 10, { recorded_by: '' }), ev('N1', 'prevented', 0), ev('N1', 'prevented', -5), ev('ZZ', 'prevented', 5)]);
    assert.equal(r.accepted.length, 0);
    assert.equal(r.rejected.length, 6);
  });
  it('an accepted or unsubstantiated decision cannot carry money', () => {
    const r = replayLedger(review, { P1: dec('unsubstantiated', 'accept') }, [ev('P1', 'recovery_initiated', 10)]);
    assert.equal(r.accepted.length, 0);
  });
  it('prevented only on unpaid claims, recovery only on paid ones', () => {
    const r = replayLedger(review, decisions, [ev('P1', 'prevented', 10), ev('N1', 'recovery_initiated', 10), ev('R1', 'prevented', 10)]);
    assert.equal(r.accepted.length, 0);
  });
  it('stages with no event stay null in the review', () => {
    const r = replayLedger(review, decisions, [ev('P1', 'recovery_initiated', 100)]);
    const out = applyLedger(review, r).financial;
    assert.equal(out.recovery_initiated_zar, 100);
    assert.equal(out.cash_received_zar, null);
    assert.equal(out.payment_prevented_zar, null);
  });
  it('sample events pass every rule', () => {
    const rv = { ...review, suspicious: [claim('A', 'paid', 100000), claim('B', 'paid', 50000), claim('C', 'paid', 20000)] } as unknown as SixMonthReview;
    const s = sampleLedgerEvents(rv);
    const r = replayLedger(rv, s.decisions, s.events);
    assert.equal(r.rejected.length, 0);
    assert.equal(r.totals.bank_reconciled_zar, 100000);
  });
});

describe('sample events and own decisions', () => {
  it('never replace a person\'s own decision', () => {
    const rv = { suspicious: [claim('A', 'paid', 100000), claim('B', 'paid', 50000), claim('C', 'paid', 20000), claim('D', 'paid', 10000)] } as unknown as SixMonthReview;
    const own: Decisions = { A: { outcome: 'administrative_error', action: 'accept', rationale: 'my own reason', decided_at: '2026-11-01T00:00:00Z' } };
    const s = sampleLedgerEvents(rv, own);
    assert.equal(s.decisions.A, undefined);
    assert.equal(s.skipped_own_decisions, 1);
    assert.ok(s.events.every((e) => e.claim_ref !== 'A'));
  });
});
