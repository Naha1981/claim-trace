import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseRecoveryPosition, RecoveryFinancialPosition } from './RecoveryFinancialPosition';
const value = () => ({ schema_version: 1, mode: 'recorded_recovery_position', recovery_case_id: 'SYN-rcv', status: 'open', generated_at: '2026-11-29T12:00:00.000Z', currency: 'unspecified', amounts: { paid_principal_cents: 10000, pending_receipts_cents: 2000, recorded_cleared_receipts_cents: 3000, written_off_cents: 1000, unallocated_principal_cents: 4000 }, bank_cash_verified: false, production_ready: false, limitations: ['Process-local only', 'Not bank proof', 'Currency absent', 'Not release approval'] });
test('position parser preserves exact five-way allocation without mutation or claims of bank verification', () => {
  const v = value(); const before = JSON.stringify(v); assert.deepEqual(parseRecoveryPosition(v, 'SYN-rcv'), v); assert.equal(JSON.stringify(v), before);
});
test('position parser rejects wrong scopes, promoted flags, currencies, malformed envelopes and incomplete limits', () => {
  for (const patch of [null, [], {}, { ...value(), recovery_case_id: 'SYN-other' }, { ...value(), bank_cash_verified: true }, { ...value(), production_ready: true }, { ...value(), currency: 'ZAR' }, { ...value(), limitations: [] }, { ...value(), mode: 'verified_cash' }, { ...value(), status: 'nonsense' }, { ...value(), generated_at: 'bad' }]) assert.throws(() => parseRecoveryPosition(patch, 'SYN-rcv'));
});
test('position parser rejects unsafe/fractional/negative/unbalanced or missing amounts using exact arithmetic', () => {
  for (const n of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, '100', 9999]) { const v = value(); Object.assign(v.amounts, { paid_principal_cents: n }); assert.throws(() => parseRecoveryPosition(v, 'SYN-rcv')); }
  const v = value(); delete (v.amounts as Partial<typeof v.amounts>).pending_receipts_cents; assert.throws(() => parseRecoveryPosition(v, 'SYN-rcv'));
  const max = value(); Object.assign(max.amounts, { paid_principal_cents: Number.MAX_SAFE_INTEGER, pending_receipts_cents: 0, recorded_cleared_receipts_cents: 1, written_off_cents: 0, unallocated_principal_cents: Number.MAX_SAFE_INTEGER - 1 }); assert(parseRecoveryPosition(max, 'SYN-rcv'));
});
test('position parser refuses false recovered/write-off closures even when allocation totals match', () => {
  for (const status of ['closed_recovered', 'closed_written_off']) assert.throws(() => parseRecoveryPosition({ ...value(), status }, 'SYN-rcv'));
  const v = value(); Object.assign(v.amounts, { pending_receipts_cents: 0, recorded_cleared_receipts_cents: 10000, written_off_cents: 0, unallocated_principal_cents: 0 }); v.status = 'closed_recovered'; assert(parseRecoveryPosition(v, 'SYN-rcv'));
  v.status = 'closed_written_off'; assert.throws(() => parseRecoveryPosition(v, 'SYN-rcv'));
});
test('financial panel starts without output or simulated success and exposes only an explicit read', () => {
  const html = renderToStaticMarkup(React.createElement(RecoveryFinancialPosition, { role: 'finance_cfo' }));
  assert(html.includes('Read recorded recovery position')); assert(html.includes('not the core sample case')); assert(html.includes('signed-in session')); assert(!html.includes('Recorded recovery position result')); assert(!html.includes('type="file"')); assert(!html.includes('Download')); assert(!html.includes('10000'));
});
