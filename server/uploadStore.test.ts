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
  assert.equal(p.consent_via_independent_channel, null, 'channel stays unknown when the file has no channel column — contact never implies channel');
  assert.equal(p.beneficiary_relationship, null, 'relationship was not supplied: never invented');
  assert.equal(p.duress_alert, null);
  assert.equal(p.preferred_language, null);
  assert.equal(p.import_claim_amount, 100000, 'claim amount kept as provenance, not cover');
  assert.equal(p.cover_amount, 150000, 'cover is the sum assured when the file carries it');
  assert.equal(p.assured_alias, 'Fictional Assured');
});

test('blank consent facts stay unknown (null), never assumed yes or no', () => {
  const rows: Array<Record<string, string>> = [
    { claim_ref: 'SYN-UP-U1', policy_ref: 'POL-U1', amount_zar: '60000', proposer_ne_assured: 'true', payer_ne_assured: '', consent_record_exists: '', independent_contact_on_file: 'yes', consent_via_independent_channel: '' },
  ];
  const r = rowsToRecords(rows, new Set(), '2026-12-24T08:00:00Z');
  assert.equal(r.consentPolicies.length, 1);
  const p = r.consentPolicies[0];
  assert.equal(p.proposer_ne_assured, true);
  assert.equal(p.payer_ne_assured, null, 'blank payer fact stays unknown');
  assert.equal(p.consent_record_exists, null, 'blank record fact stays unknown, not missing consent');
  assert.equal(p.independent_contact_on_file, true);
  assert.equal(p.consent_via_independent_channel, null, 'independent contact never implies an independent channel');
  assert.equal(p.cover_amount, null, 'no sum assured in file: cover stays unknown, claim amount is provenance only');
  assert.equal(p.import_claim_amount, 60000);
  assert.equal(p.beneficiary_relationship, null);
  assert.equal(p.duress_alert, null);
  assert.equal(p.preferred_language, null);
  assert.equal(p.accidental_multiplier, null);
  assert.equal(p.cover_increase_12m, null);
  assert.equal(p.unrelated_lives_same_payer, null);
});

test('rows that disagree on a policy consent fact create the policy with the fact unknown, both rows attached for review', () => {
  const rows: Array<Record<string, string>> = [
    { claim_ref: 'SYN-UP-X1', policy_ref: 'POL-X', amount_zar: '70000', payer_ne_assured: 'true' },
    { claim_ref: 'SYN-UP-X2', policy_ref: 'POL-X', amount_zar: '70000', payer_ne_assured: 'false' },
    { claim_ref: 'SYN-UP-X3', policy_ref: 'POL-Y', amount_zar: '70000', payer_ne_assured: '' },
    { claim_ref: 'SYN-UP-X4', policy_ref: 'POL-Y', amount_zar: '70000', payer_ne_assured: 'true' },
  ];
  const r = rowsToRecords(rows, new Set(), '2026-12-24T08:00:00Z');
  assert.equal(r.consentPolicies.length, 2, 'the disagreeing policy is still created — it must have somewhere to be reviewed');
  const px = r.consentPolicies.find((p) => p.policy_id === 'POL-X');
  assert.ok(px, 'POL-X exists in Consent review');
  assert.equal(px.payer_ne_assured, null, 'the disputed fact reads unknown: neither row silently stands');
  assert.equal(px.conflict_review?.status, 'open');
  assert.deepEqual(px.conflict_review?.disputed_fields, ['payer_ne_assured']);
  assert.deepEqual(px.conflict_review?.observations.map((o) => o.claim_ref), ['SYN-UP-X1', 'SYN-UP-X2'], 'both rows kept side by side');
  assert.equal(px.conflict_review?.observations[0].facts.payer_ne_assured, true);
  assert.equal(px.conflict_review?.observations[1].facts.payer_ne_assured, false);
  const py = r.consentPolicies.find((p) => p.policy_id === 'POL-Y');
  assert.ok(py);
  assert.equal(py.payer_ne_assured, true, 'a later explicit fact fills an earlier unknown');
  assert.equal(py.conflict_review, undefined, 'agreeing rows carry no conflict');
  assert.equal(r.consentConflicts.length, 1);
  assert.equal(r.consentConflicts[0].policy_id, 'POL-X');
  assert.deepEqual(r.consentConflicts[0].fields, ['payer_ne_assured']);
  assert.deepEqual(r.consentConflicts[0].claim_refs, ['SYN-UP-X1', 'SYN-UP-X2']);
});

test('mapped consent columns with every cell blank still create a Grey policy; unmapped columns create none', () => {
  const rows: Array<Record<string, string>> = [
    { claim_ref: 'SYN-UP-B1', policy_ref: 'POL-BLANK', amount_zar: '50000', sum_assured_zar: '90000', proposer_ne_assured: '', payer_ne_assured: '', consent_record_exists: '', independent_contact_on_file: '', consent_via_independent_channel: '' },
  ];
  const mapped = rowsToRecords(rows, new Set(), '2026-12-24T08:00:00Z', 'UPLOADED_SAMPLE', true);
  assert.equal(mapped.consentPolicies.length, 1, 'columns supplied but blank: the policy must not disappear');
  const p = mapped.consentPolicies[0];
  assert.equal(p.policy_id, 'POL-BLANK');
  assert.equal(p.proposer_ne_assured, null);
  assert.equal(p.payer_ne_assured, null);
  assert.equal(p.consent_record_exists, null);
  assert.equal(p.independent_contact_on_file, null);
  assert.equal(p.consent_via_independent_channel, null);
  assert.equal(p.cover_amount, 90000, 'supplied sum assured is carried onto the consent record');
  assert.equal(p.duress_alert, null);

  const unmapped = rowsToRecords(rows, new Set(), '2026-12-24T08:00:00Z', 'UPLOADED_SAMPLE', false);
  assert.equal(unmapped.consentPolicies.length, 0, 'no consent columns supplied by the insurer: no consent policies');
});
