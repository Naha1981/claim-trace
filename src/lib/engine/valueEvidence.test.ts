import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { SYNTHETIC_LEDGER_ENTRIES } from '../../../db/seeds/syntheticData';
import { buildValueEvidenceReview as build, fingerprintValueReview, valuePath, VALUE_REQUIREMENTS } from './valueEvidence';
import type { EvidenceItemRecord, LedgerEntryInput } from './types';
const entry = (): LedgerEntryInput => structuredClone(SYNTHETIC_LEDGER_ENTRIES.find(e => e.event_type === 'Cash recovered')!);
const evidence = (extra: Partial<EvidenceItemRecord> = {}): EvidenceItemRecord => ({ evidence_id: 'SYN-evidence', org_id: 'SYN-org', case_ref: entry().case_ref, title: 'SYN-related original', content_summary: 'Not exported private prose', evidence_tag: 'Verified Fact', source_adapter: 'SYN-provider', sha256_content: 'a'.repeat(64), prev_chain_hash: '', chain_hash: 'b'.repeat(64), uploader_id: 'SYN-private-uploader', access_authority: 'SYN-authority', custody_log: [], created_at: '2026-11-29T00:00:00.000Z', original_stored: true, ...extra });
const input = () => ({ orgId: 'SYN-org', entryId: entry().entry_id, entries: [entry()], evidenceItems: [evidence()] });
test('recorded recovery, bank flag and named signers cannot promote sample metadata to outcome proof', () => {
  const i = input(), before = JSON.stringify(i), r = build(i);
  assert.equal(r.path, 'recovery'); assert.equal(r.recorded_indicators.bank_reconciled, true); assert.equal(r.recorded_indicators.distinct_named_reviewers_recorded, true);
  assert.equal(r.real_outcome_proven, false); assert.equal(r.release_authorised, false); assert.equal(r.classification, 'SYNTHETIC_DRAFT_NOT_RELEASED');
  assert(r.required_outcome_evidence.every(e => e.verification === 'NOT_ESTABLISHED')); assert.equal(JSON.stringify(i), before);
});
test('all existing sample entries remain reviewable without changing their calculations or proof status', () => {
  for (const e of SYNTHETIC_LEDGER_ENTRIES) { const r = build({ ...input(), entryId: e.entry_id, entries: [e] }); assert.equal(r.real_outcome_proven, false); assert.equal(r.release_authorised, false); }
});
test('backtest, judgment, promise, arrest and review friction are never live outcomes', () => {
  for (const event_type of ['Judgment / order obtained', 'Repayment promise', 'Criminal arrest / conviction', 'False positive review'] as const) assert.equal(valuePath({ ...entry(), event_type }), 'not_an_outcome');
  for (const e of SYNTHETIC_LEDGER_ENTRIES) assert.equal(valuePath({ ...e, basis: 'Backtest' }), 'not_an_outcome');
});
test('prevention requires final nonpayment and incremental counterfactual, not a hold or an alert', () => {
  const e = { ...entry(), event_type: 'Claim repudiated' as const, flagged_before_payout: true };
  const r = build({ ...input(), entries: [e] }); assert.equal(r.path, 'prevention'); assert.match(JSON.stringify(r.required_outcome_evidence), /temporary hold|counterfactual|existing-control|later payments/);
});
test('avoided cost is its own proof path and cannot silently become recovered principal', () => {
  const r = build({ ...input(), entries: [{ ...entry(), event_type: 'Futile spend avoided' }] }); assert.equal(r.path, 'avoided_cost'); assert.match(JSON.stringify(r.required_outcome_evidence), /actually avoided|not merely deferred|no overlap/);
});
test('same-case sources remain metadata only even when tagged Verified Fact and original-stored', () => {
  const r = build(input()); assert.equal(r.related_case_evidence.length, 1); assert.equal(r.related_case_evidence[0].original_stored_recorded, true);
  assert.equal(r.related_case_evidence[0].relation, 'same_case_metadata_only_not_outcome_binding'); assert.equal(r.real_outcome_proven, false);
});
test('source matching requires exact insurer and case, never fuzzy reference, foreign tenant or independent API guesswork', () => {
  const i = input(); i.evidenceItems.push(evidence({ evidence_id: 'foreign', org_id: 'SYN-other' }), evidence({ evidence_id: 'other', case_ref: 'SYN-other-case' }), evidence({ evidence_id: 'near', case_ref: entry().case_ref + ' ' }));
  assert.deepEqual(build(i).related_case_evidence.map(e => e.evidence_id), ['SYN-evidence']);
});
test('no matching evidence is not auto-filled with sample success or unrelated originals', () => {
  const r = build({ ...input(), evidenceItems: [] }); assert.deepEqual(r.related_case_evidence, []); assert.equal(r.real_outcome_proven, false);
});
test('identical snapshot copies count once; conflicting versions cannot be selected', () => {
  const i = input(); i.entries.push(entry()); assert.equal(build(i).source.entry.entry_id, entry().entry_id);
  i.entries.push({ ...entry(), amount_at_stake: 1 }); assert.throws(() => build(i), /missing, conflicted or incomplete/);
});
test('conflicting evidence identities are all held; identical metadata duplicates collapse once', () => {
  const i = input(); i.evidenceItems.push(evidence()); const r = build(i); assert.equal(r.related_case_evidence.length, 1); assert.equal(r.evidence_diagnostics.duplicate_metadata_rows, 1);
  i.evidenceItems.push(evidence({ title: 'Conflicting source' })); const held = build(i); assert.deepEqual(held.related_case_evidence, []); assert.equal(held.evidence_diagnostics.held_metadata_rows, 3);
});
test('download allowlists selected ledger and evidence metadata; unrelated fields and private source prose are not copied', () => {
  const i = input(); Object.assign(i.entries[0], { private_bank_account: 'SYN-private-account' }); const r = JSON.stringify(build(i)); assert.doesNotMatch(r, /private_bank_account|SYN-private-account|private prose|SYN-private-uploader|custody_log/);
});
test('selected snapshot, rule config and source metadata are detached from mutable projections', () => {
  const i = input(), r = build(i), old = JSON.stringify(r); i.entries[0].amount_at_stake = 1; i.evidenceItems[0].title = 'changed'; assert.equal(JSON.stringify(r), old);
});
for (const signer of [null, '', entry().forensics_signoff_by, '  ']) test(`named-reviewer indicator is not satisfied by same or missing finance name ${JSON.stringify(signer)}`, () => {
  const i = input(); i.entries[0].finance_signoff_by = signer; assert.equal(build(i).recorded_indicators.distinct_named_reviewers_recorded, false);
});
test('recorded names without both signoff flags are not recorded dual review', () => { const i = input(); i.entries[0].finance_signoff = false; assert.equal(build(i).recorded_indicators.distinct_named_reviewers_recorded, false); });
for (const amount of [-1, NaN, Infinity, 0.001, Number.MAX_SAFE_INTEGER]) test(`unsafe monetary snapshot ${String(amount)} cannot generate a dossier`, () => {
  const i = input(); i.entries[0].amount_at_stake = amount; assert.throws(() => build(i), /incomplete/);
});
test('unsupported event, malformed date, missing case or non-boolean flag is held rather than guessed', () => {
  for (const patch of [{ event_type: 'Approve fraud' }, { event_date: 'bad' }, { case_ref: '' }, { bank_reconciled: 'true' }]) { const i = input(); Object.assign(i.entries[0], patch); assert.throws(() => build(i), /incomplete/); }
});
test('missing insurer or selected record prevents export', () => {
  assert.throws(() => build({ ...input(), orgId: '' }), /scoped/); assert.throws(() => build({ ...input(), entryId: 'foreign-record' }), /missing/);
});
test('fingerprint verifies exact payload UTF-8 bytes, not bank truth or a release signature', async () => {
  const r = build(input()), envelope = await fingerprintValueReview(r, async bytes => webcrypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  assert.equal(createHash('sha256').update(envelope.payload_json, 'utf8').digest('hex'), envelope.payload_sha256);
  assert.deepEqual(JSON.parse(envelope.payload_json), r); assert.match(envelope.hash_scope, /not a signature/);
  assert.notEqual(createHash('sha256').update(envelope.payload_json + ' ').digest('hex'), envelope.payload_sha256);
});
test('hash failure or malformed digest cannot yield an apparently fingerprinted dossier', async () => {
  await assert.rejects(fingerprintValueReview(build(input()), async () => { throw Error('SYN-hash-denied'); }));
  await assert.rejects(fingerprintValueReview(build(input()), async () => new ArrayBuffer(1)), /fingerprint/);
});
test('all proof paths include human-verifiable requirements without automatic acceptance', () => {
  for (const list of Object.values(VALUE_REQUIREMENTS)) assert(list.length >= 2);
});
