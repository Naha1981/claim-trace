// Cross-upload consent merge: a later file for a stored policy fills unknowns,
// never overwrites confirmed facts, and reports disagreements for human review.
// SYNTHETIC DATA only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NahaShieldStore, mergeConsentPolicy } from './store';
import type { ClaimPreviewRecord, ConsentPolicyInput } from '../src/lib/engine/types';

const cp = (o: Partial<ConsentPolicyInput> = {}): ConsentPolicyInput => ({
  policy_id: 'POL-X',
  product_type: 'Family Funeral',
  proposer_alias: 'Proposer not named in file',
  assured_alias: 'Fictional Assured X',
  payer_alias: 'Payer not named in file',
  proposer_ne_assured: false,
  payer_ne_assured: true,
  cover_amount: null,
  accidental_multiplier: null,
  cover_increase_12m: null,
  unrelated_lives_same_payer: null,
  beneficiary_relationship: null,
  independent_contact_on_file: true,
  contact_source: 'Claims file import',
  consent_record_exists: null,
  consent_via_independent_channel: null,
  preferred_language: null,
  duress_alert: null,
  import_claim_amount: 60000,
  cert_hash: null,
  ...o,
});

const claim = (claim_id: string, policy_ref: string): ClaimPreviewRecord =>
  ({ claim_id, policy_ref }) as unknown as ClaimPreviewRecord;

test('mergeConsentPolicy: unknowns fill, disagreements keep the stored fact and are reported', () => {
  const existing = cp();
  const incoming = cp({
    payer_ne_assured: false, // disagrees with stored true
    consent_record_exists: true, // fills unknown
    consent_via_independent_channel: true, // fills unknown
    cover_amount: 120000, // fills unknown
    import_claim_amount: 75000, // provenance differs legitimately (another claim)
    assured_alias: 'No name in the file', // placeholder must not overwrite a real name
    payer_alias: 'Real Payer Name', // fills a placeholder
  });
  const { merged, filled, conflicts } = mergeConsentPolicy(existing, incoming);
  assert.equal(merged.payer_ne_assured, null, 'a disputed fact reads unknown while the conflict is open — neither side silently stands');
  assert.equal(merged.conflict_review?.status, 'open');
  assert.deepEqual(merged.conflict_review?.disputed_fields, ['payer_ne_assured']);
  assert.equal(merged.conflict_review?.observations.length, 2, 'both records are kept for review');
  assert.equal(merged.conflict_review?.observations[0].source, 'On record');
  assert.equal(merged.conflict_review?.observations[0].facts.payer_ne_assured, true);
  assert.equal(merged.conflict_review?.observations[1].facts.payer_ne_assured, false);
  assert.equal(merged.consent_record_exists, true);
  assert.equal(merged.consent_via_independent_channel, true);
  assert.equal(merged.cover_amount, 120000);
  assert.equal(merged.import_claim_amount, 60000, 'earliest provenance kept; a different claim amount is not a conflict');
  assert.equal(merged.assured_alias, 'Fictional Assured X', 'a placeholder never replaces a real value');
  assert.equal(merged.payer_alias, 'Real Payer Name', 'a real value fills a stored placeholder');
  assert.deepEqual(conflicts, [{ field: 'payer_ne_assured', existing: true, incoming: false }]);
  assert.ok(filled.includes('consent_record_exists') && filled.includes('cover_amount') && filled.includes('payer_alias'));
  assert.ok(!filled.includes('payer_ne_assured'));
});

test('a later upload fills and conflicts through the real store, audited, and survives reload', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'consent-merge-'));
  const file = path.join(root, 'state.json');
  const WS = 'ws_' + 'c1'.repeat(16);
  const fresh = async () => {
    const s = new NahaShieldStore(WS, { kind: 'tenant', empty: true, orgName: 'Merge Test Org' });
    (s as unknown as { stateFile: string }).stateFile = file;
    await s.init();
    return s;
  };
  try {
    const store = await fresh();
    const first = await store.addUploadedClaims({
      claims: [claim('CLM-X1', 'POL-X')], ledger: [], consent_policies: [cp()],
      actor_role: 'insurer_admin', actor_id: 'usr_test', file_name: 'first.csv',
    });
    assert.deepEqual(first.consent_conflicts, []);
    assert.deepEqual(first.consent_filled, []);

    const second = await store.addUploadedClaims({
      claims: [claim('CLM-X2', 'POL-X')], ledger: [],
      consent_policies: [cp({ payer_ne_assured: false, consent_record_exists: true, consent_via_independent_channel: true, cover_amount: 120000, import_claim_amount: 75000 })],
      actor_role: 'insurer_admin', actor_id: 'usr_test', file_name: 'second.csv',
    });
    assert.equal(second.consent_conflicts.length, 1);
    assert.equal(second.consent_conflicts[0].policy_id, 'POL-X');
    assert.deepEqual(second.consent_conflicts[0].fields, ['payer_ne_assured']);
    assert.deepEqual(second.consent_conflicts[0].existing, { payer_ne_assured: true });
    assert.deepEqual(second.consent_conflicts[0].incoming, { payer_ne_assured: false });
    assert.deepEqual(second.consent_conflicts[0].claim_refs, ['CLM-X2']);
    assert.equal(second.consent_filled.length, 1);
    assert.equal(second.consent_filled[0].policy_id, 'POL-X');
    assert.deepEqual([...second.consent_filled[0].fields].sort(), ['consent_record_exists', 'consent_via_independent_channel', 'cover_amount']);

    const snap = store.getSnapshot();
    const stored = snap.consent_policies.find((p) => p.policy_id === 'POL-X');
    assert.ok(stored);
    assert.equal(stored.payer_ne_assured, null, 'the disputed fact is unknown while the conflict is open, not silently settled');
    assert.equal(stored.conflict_review?.status, 'open');
    assert.deepEqual(stored.conflict_review?.disputed_fields, ['payer_ne_assured']);
    assert.equal(stored.consent_record_exists, true, 'new fact filled');
    assert.equal(stored.cover_amount, 120000);

    const audit = (snap.audit_log ?? []) as Array<{ action: string; details?: Record<string, unknown> }>;
    const entry = audit.find((a) => String(a.action).startsWith('UPLOAD_STORED'));
    assert.ok(entry, 'upload audit entry present');
    const details = (entry.details ?? {}) as { consent_conflict_details?: Array<{ policy_id: string; fields: string[] }>; consent_fields_filled?: unknown };
    assert.equal(details.consent_conflict_details?.[0]?.policy_id, 'POL-X', 'audit preserves the conflict for investigation');
    assert.deepEqual(details.consent_conflict_details?.[0]?.fields, ['payer_ne_assured']);
    assert.ok(details.consent_fields_filled, 'audit records which fields the later upload filled');

    // Idempotent re-import of the same facts: no fills, no conflicts, no duplicates.
    const third = await store.addUploadedClaims({
      claims: [claim('CLM-X3', 'POL-X')], ledger: [],
      consent_policies: [cp({ consent_record_exists: true, consent_via_independent_channel: true, cover_amount: 120000 })],
      actor_role: 'insurer_admin', actor_id: 'usr_test', file_name: 'third.csv',
    });
    assert.deepEqual(third.consent_conflicts, []);
    assert.deepEqual(third.consent_filled, []);
    assert.equal(store.getSnapshot().consent_policies.filter((p) => p.policy_id === 'POL-X').length, 1);

    // Reload from the persisted file: merged facts survive.
    const reloaded = await fresh();
    // fresh() re-seeds empty only when the file is absent; init loads the persisted state.
    const persisted = reloaded.getSnapshot().consent_policies.find((p) => p.policy_id === 'POL-X');
    assert.ok(persisted, 'policy persists after reload');
    assert.equal(persisted.consent_record_exists, true);
    assert.equal(persisted.payer_ne_assured, null, 'disputed fact stays unknown after reload');
    assert.equal(persisted.conflict_review?.status, 'open', 'the open conflict itself survives reload');
    assert.equal(persisted.cover_amount, 120000);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});


test('a recorded decision settles the disputed facts; a later disagreeing file reopens with history', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'consent-resolve-'));
  const file = path.join(root, 'state.json');
  const WS = 'ws_' + 'c2'.repeat(16);
  const fresh = async () => {
    const s = new NahaShieldStore(WS, { kind: 'tenant', empty: true, orgName: 'Resolve Test Org' });
    (s as unknown as { stateFile: string }).stateFile = file;
    await s.init();
    return s;
  };
  try {
    const store = await fresh();
    await store.addUploadedClaims({
      claims: [claim('CLM-X1', 'POL-X')], ledger: [], consent_policies: [cp()],
      actor_role: 'insurer_admin', actor_id: 'usr_test', file_name: 'first.csv',
    });
    await store.addUploadedClaims({
      claims: [claim('CLM-X2', 'POL-X')], ledger: [], consent_policies: [cp({ payer_ne_assured: false })],
      actor_role: 'insurer_admin', actor_id: 'usr_test', file_name: 'second.csv',
    });
    let stored = store.getSnapshot().consent_policies.find((p) => p.policy_id === 'POL-X');
    assert.equal(stored?.conflict_review?.status, 'open');

    // Incomplete decisions are refused: every disputed field needs a choice,
    // the choice must be a value a record actually asserted, and a reason is required.
    await assert.rejects(
      store.resolveConsentConflict({ policy_id: 'POL-X', values: {}, reason: 'a proper reason', actor_role: 'head_of_forensics', actor_id: 'usr_decider' }),
      /no decision yet/,
    );
    await assert.rejects(
      store.resolveConsentConflict({ policy_id: 'POL-X', values: { payer_ne_assured: 'yes' } as never, reason: 'a proper reason', actor_role: 'head_of_forensics', actor_id: 'usr_decider' }),
      /was not asserted/,
    );
    await assert.rejects(
      store.resolveConsentConflict({ policy_id: 'POL-X', values: { payer_ne_assured: false }, reason: 'no', actor_role: 'head_of_forensics', actor_id: 'usr_decider' }),
      /reason for the decision is required/,
    );
    await assert.rejects(
      store.resolveConsentConflict({ policy_id: 'POL-MISSING', values: { payer_ne_assured: false }, reason: 'a proper reason', actor_role: 'head_of_forensics', actor_id: 'usr_decider' }),
      /not found/,
    );

    const done = await store.resolveConsentConflict({
      policy_id: 'POL-X', values: { payer_ne_assured: false }, reason: 'original payer form checked against the file',
      actor_role: 'head_of_forensics', actor_id: 'usr_decider',
    });
    assert.equal(done.status, 'resolved');
    assert.deepEqual(done.fields, ['payer_ne_assured']);
    stored = store.getSnapshot().consent_policies.find((p) => p.policy_id === 'POL-X');
    assert.equal(stored?.payer_ne_assured, false, 'the decided fact now stands');
    assert.equal(stored?.conflict_review?.status, 'resolved');
    assert.equal(stored?.conflict_review?.resolution?.decided_by, 'usr_decider');
    assert.equal(stored?.conflict_review?.resolution?.decided_by_role, 'head_of_forensics');
    assert.ok(stored?.conflict_review?.resolution?.decided_at, 'decision time recorded');
    assert.equal(stored?.conflict_review?.resolution?.reason, 'original payer form checked against the file');

    const audit = (store.getSnapshot().audit_log ?? []) as Array<{ action: string; details?: Record<string, unknown> }>;
    const entry = audit.find((a) => a.action === 'CONSENT_CONFLICT_RESOLVED');
    assert.ok(entry, 'the decision is in the audit trail');
    assert.deepEqual(entry.details?.values, { payer_ne_assured: false });

    await assert.rejects(
      store.resolveConsentConflict({ policy_id: 'POL-X', values: { payer_ne_assured: true }, reason: 'second thoughts', actor_role: 'head_of_forensics', actor_id: 'usr_decider' }),
      /no open consent-facts conflict/,
      'a decided conflict cannot be decided twice',
    );

    // A later file that disagrees with the DECIDED fact reopens the conflict;
    // the earlier decision is kept as history, never silently overwritten.
    const reopened = await store.addUploadedClaims({
      claims: [claim('CLM-X4', 'POL-X')], ledger: [], consent_policies: [cp({ payer_ne_assured: true })],
      actor_role: 'insurer_admin', actor_id: 'usr_test', file_name: 'fourth.csv',
    });
    assert.equal(reopened.consent_conflicts.length, 1, 'disagreement with the decided fact is reported again');
    stored = store.getSnapshot().consent_policies.find((p) => p.policy_id === 'POL-X');
    assert.equal(stored?.payer_ne_assured, null, 'disputed again: unknown until decided');
    assert.equal(stored?.conflict_review?.status, 'open');
    assert.equal(stored?.conflict_review?.history?.length, 1, 'the earlier decision is preserved, not erased');
    assert.equal(stored?.conflict_review?.history?.[0].values.payer_ne_assured, false);
    assert.equal(stored?.conflict_review?.history?.[0].decided_by, 'usr_decider');

    const reloaded = await fresh();
    const persisted = reloaded.getSnapshot().consent_policies.find((p) => p.policy_id === 'POL-X');
    assert.equal(persisted?.conflict_review?.status, 'open', 'reopened conflict survives reload');
    assert.equal(persisted?.conflict_review?.history?.length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
