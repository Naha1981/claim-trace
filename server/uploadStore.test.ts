import test from 'node:test';
import assert from 'node:assert/strict';
import { rowsToRecords } from './uploadStore';
import { summarizeLedger } from '../src/lib/engine/ledger';
import { SYNTHETIC_LEDGER_ENTRIES } from '../db/seeds/syntheticData';

test('uploaded rows become claims in the queue, write no ledger rows, and give a plain reason per skipped row', () => {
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
  assert.doesNotMatch(r.claims[0].deceased_alias, /sample/i, 'no sample or placeholder name on an uploaded claim');
  assert.equal(r.claims[0].submitted_at, '2026-12-04T08:00:00Z'); // clock starts when the claim enters the queue, not on the old claim date
  assert.deepEqual(r.skipped.map((s) => s.reason), ['No claim reference. Add a claim number in the claim reference column.', 'Already in your queue. Not added twice.', 'Amount "abc" is not a number.', 'No claim reference. Add a claim number in the claim reference column.']);
  assert.equal(r.ledger.length, 0, 'an uploaded claim is undecided: no ledger row');
  assert.deepEqual(r.results.map((x) => x.status), ['saved', 'saved', 'skipped', 'skipped', 'skipped', 'skipped']);
  const before = summarizeLedger(SYNTHETIC_LEDGER_ENTRIES, 0);
  const after = summarizeLedger([...r.ledger, ...SYNTHETIC_LEDGER_ENTRIES], 0);
  assert.deepEqual(after, before, 'uploaded claims must not add protected, saved or recovered rands');
});

test('an uploaded claim keeps the name from the file, says when there is none, and its status reads in plain words', async () => {
  const { plainStatus } = await import('../src/lib/plainLabels');
  const r = rowsToRecords([{ claim_ref: 'SYN-UP-9', insured_name: 'Fictional Person A', amount_zar: '100' }, { claim_ref: 'SYN-UP-10', amount_zar: '100' }], new Set(), '2026-12-14T08:00:00Z');
  assert.equal(r.claims[0].deceased_alias, 'Fictional Person A');
  assert.equal(r.claims[1].deceased_alias, 'No name in the file');
  assert.equal(plainStatus(r.claims[0].status), 'Added from your file');
  assert.doesNotMatch(plainStatus(r.claims[0].status), /sample/i);
});

test('consent facts on an uploaded row become a consent policy beside the claim', () => {
  const rows: Array<Record<string, string>> = [
    { claim_ref: 'SYN-UP-C1', policy_ref: 'POL-C1', insured_name: 'Fictional Assured', amount_zar: '100000', sum_assured_zar: '150000', proposer_ne_assured: 'true', payer_ne_assured: 'no', consent_record_exists: 'false', independent_contact_on_file: '0', consent_via_independent_channel: '' },
    { claim_ref: 'SYN-UP-C2', policy_ref: 'POL-C1', amount_zar: '90000', proposer_ne_assured: 'yes' },
    { claim_ref: 'SYN-UP-C3', amount_zar: '5000' },
  ];
  const r = rowsToRecords(rows, new Set(), '2026-12-24T08:00:00Z');
  assert.equal(r.claims.length, 3);
  assert.equal(r.consentPolicies.length, 1, 'one policy per policy reference, and only for rows carrying consent facts');
  const p = r.consentPolicies[0];
  assert.equal(p.policy_id, 'POL-C1');
  assert.equal(p.proposer_ne_assured, true);
  assert.equal(p.payer_ne_assured, false);
  assert.equal(p.consent_record_exists, false);
  assert.equal(p.independent_contact_on_file, false);
  assert.equal(p.consent_via_independent_channel, false, 'channel follows the independent-contact fact when the file has no channel column');
  assert.equal(p.cover_amount, 150000, 'cover is the sum assured when the file carries it');
  assert.equal(p.assured_alias, 'Fictional Assured');
});
