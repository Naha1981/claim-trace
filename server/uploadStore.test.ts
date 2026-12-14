import test from 'node:test';
import assert from 'node:assert/strict';
import { rowsToRecords } from './uploadStore';
import { summarizeLedger } from '../src/lib/engine/ledger';
import { SYNTHETIC_LEDGER_ENTRIES } from '../db/seeds/syntheticData';

test('uploaded rows become sample claims, write no ledger rows, and give a plain reason per skipped row', () => {
  const rows: Array<Record<string, string>> = [
    { claim_ref: 'SYN-UP-1', policy_ref: 'P1', amount_zar: 'R45,000', claim_date: '2026-09-10' },
    { claim_ref: 'SYN-UP-2', policy_ref: 'P2', amount_zar: '82000', claim_date: 'bad' },
    { claim_ref: '', amount_zar: '1' },
    { claim_ref: 'SYN-UP-1', amount_zar: '5' },
    { claim_ref: 'SYN-UP-3', amount_zar: 'abc' },
    { claim_ref: 'row-7', amount_zar: '9' },
  ];
  const r = rowsToRecords(rows, new Set(['EXISTING']), '2026-12-04T08:00:00Z');
  assert.equal(r.claims.length, 2);
  assert.equal(r.claims[0].claim_amount, 45000);
  assert.equal(r.claims[0].status, 'UPLOADED_SAMPLE');
  assert.equal(r.claims[0].submitted_at, '2026-12-04T08:00:00Z'); // clock starts when the claim enters the queue, not on the old claim date
  assert.deepEqual(r.skipped.map((s) => s.reason), ['No claim reference. Add a claim number in the claim reference column.', 'Already in your queue. Not added twice.', 'Amount "abc" is not a number.', 'No claim reference. Add a claim number in the claim reference column.']);
  assert.equal(r.ledger.length, 0, 'an uploaded claim is undecided: no ledger row');
  assert.deepEqual(r.results.map((x) => x.status), ['saved', 'saved', 'skipped', 'skipped', 'skipped', 'skipped']);
  const before = summarizeLedger(SYNTHETIC_LEDGER_ENTRIES, 0);
  const after = summarizeLedger([...r.ledger, ...SYNTHETIC_LEDGER_ENTRIES], 0);
  assert.deepEqual(after, before, 'uploaded claims must not add protected, saved or recovered rands');
});
