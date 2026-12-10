import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProof, computeVariance, deriveClaims, formatConfidence, intakeExtrasReader, intakeFromRow, maskBank, maskPersonal, normaliseValue,
  personalChecks, personalRef, protectPayload, sealEvent, validateLodge, validateOutcome, validateReview, verifyReconChain, claimProofs,
  type EventDraft, type OutcomePayload, type PersonalResolver, type PersonalValue, type ReconEvent,
} from './intakeReconciliation';
import { GENESIS_CHAIN_HASH, verifyMerkleProof } from './vault';

const T = 'ten_test';
let clock = Date.parse('2026-10-01T08:00:00Z');

// Personal values live outside the chain, as on the server: a side table here.
const vault = new Map<string, PersonalValue>();
let saltN = 0;
const newSalt = () => `salt-${++saltN}`;
/** Real values, checked against their sealed refs (a claim handler's view). */
const reveal: PersonalResolver = (ref, field, part) => {
  const v = vault.get(ref);
  return v && personalRef(v.salt, field, part, v.value) === ref ? { value: v.value, state: 'shown' } : { value: '', state: 'erased' };
};
/** The same claim after the retention period: every personal value erased. */
const erased: PersonalResolver = () => ({ value: '', state: 'erased' });

/** Seals drafts the way the server does: personal values out, outcome checks on real values. */
function chain(drafts: EventDraft[], start: ReconEvent[] = []): ReconEvent[] {
  const out = [...start];
  for (const d of drafts) {
    const prev = out.length ? out[out.length - 1].chain_hash : GENESIS_CHAIN_HASH;
    clock += 60_000;
    let draft = d;
    if (d.kind === 'outcome_recorded') {
      const claim = deriveClaims(out.filter((e) => e.case_ref === d.claim_ref), reveal)[0];
      const { checks } = personalChecks(claim, (d.payload as OutcomePayload).proven);
      draft = { ...d, payload: { ...(d.payload as OutcomePayload), personal_checks: checks } };
    }
    const { payload, personal } = protectPayload(draft.kind, draft.payload, newSalt);
    personal.forEach((v) => vault.set(v.ref, v));
    out.push(sealEvent({ tenant_id: T, seq: out.length + 1, prev_chain_hash: prev, event_id: `rec_${out.length + 1}`, created_at: new Date(clock).toISOString(), label: 'uploaded', draft: { ...draft, payload } }));
  }
  return out;
}

/** A 13-digit number with a valid check digit. Built at run time from an impossible birth date (month 13), so it can never be a real person's ID. */
function impossibleIdWithCheckDigit(first12: string): string {
  for (let d = 0; d <= 9; d++) {
    const id = first12 + d;
    let sum = 0;
    for (let i = 0; i < 13; i++) { let x = Number(id[12 - i]); if (i % 2 === 1) { x *= 2; if (x > 9) x -= 9; } sum += x; }
    if (sum % 10 === 0) return id;
  }
  throw Error('unreachable');
}
// Fixture ID numbers deliberately fail the check digit: none can belong to a real person.
const CLAIMANT_ID = '6001015009088';

const row = {
  claim_ref: 'CLM-1', policy_ref: 'POL-778', claim_date: '2026-09-02', report_date: '2026-09-10', amount_zar: '20000',
  claimant_name: 'Thandi Mokoena', beneficiary_name: 'Thandi Mokoena', bank_account: '62012345678', cause_of_death: 'Natural causes', product: 'Funeral',
};
const extras = intakeExtrasReader(['Claim No', 'Claimant ID', 'Place of death', 'Documents received', 'Channel', 'Bank confidence'])({
  'Claimant ID': CLAIMANT_ID, 'Place of death': 'Soweto, Johannesburg', 'Documents received': 'Death certificate; ID copy', Channel: 'WhatsApp', 'Bank confidence': '55',
});
const intake = intakeFromRow(row, { source_file: 'claims.csv', fallback_source: 'portal', extras });
const field = (name: string) => intake.fields.find((f) => f.field === name)!;
const actor = { actor_id: 'amy@insurer.co.za', actor_role: 'claims_manager' };

test('intake snapshot has all eight fields with value, source and confidence', () => {
  assert.equal(intake.fields.length, 8);
  assert.equal(field('claimant_identity').value, CLAIMANT_ID);
  assert.equal(field('claimant_identity').confidence, 40, 'the fixture ID fails the check digit on purpose');
  assert.equal(field('location').value, 'Soweto, Johannesburg');
  assert.equal(field('documents_received').value, 'Death certificate; ID copy');
  assert.equal(field('bank_details').confidence, 55, 'a confidence column in the file wins');
  assert.equal(field('bank_details').confidence_basis, 'file');
  assert.equal(field('policy_number').confidence_basis, 'format_check');
  assert.ok(intake.fields.every((f) => f.source === 'chat' && f.source_basis === 'file'), 'channel column applies to every field');
  assert.equal(intake.lodged_on, '2026-09-10');
  assert.equal(intake.amount_claimed_zar, 20000);
});

test('no channel column: source is the import default and says so; empty stays empty with 0 confidence', () => {
  const p = intakeFromRow({ claim_ref: 'X', amount_zar: '100' }, { source_file: 'f.csv', fallback_source: 'portal' });
  assert.ok(p.fields.every((f) => f.source === 'portal' && f.source_basis === 'import_default'));
  assert.ok(p.fields.every((f) => f.value === '' && f.confidence === 0));
});

test('format confidence is a plain rule, not a guess', () => {
  assert.equal(formatConfidence('claimant_identity', CLAIMANT_ID, null), 40, 'bad ID check digit');
  const checkDigitOk = impossibleIdWithCheckDigit('991340500008');
  assert.equal(formatConfidence('claimant_identity', checkDigitOk, null), 95, 'a valid check digit scores 95');
  assert.equal(formatConfidence('event_date', '2026-09-20', '2026-09-10'), 30, 'event after lodging');
  assert.equal(formatConfidence('event_date', 'soon', null), 20);
  assert.equal(formatConfidence('bank_details', 'abc', null), 40);
  assert.equal(normaliseValue('event_date', '02/09/2026'), '2026-09-02');
  assert.equal(normaliseValue('bank_details', '6201 2345 678'), '62012345678');
  assert.equal(normaliseValue('documents_received', 'ID copy, Death certificate'), normaliseValue('documents_received', 'death certificate; id copy'));
});

function outcome(p: Partial<OutcomePayload> = {}): OutcomePayload {
  return { outcome: 'paid', amount_paid_zar: 20000, amount_due_zar: 20000, settlement_ref: 'SET-1', decided_on: '2026-10-05', proven: {
    claimant_identity: CLAIMANT_ID, policy_number: 'POL-778', event_date: '2026-09-02', cause: 'natural', location: 'Soweto, Johannesburg',
    beneficiary: 'Thandi Mokoena', bank_details: '62012345678', documents_received: 'ID copy, death certificate',
  }, ...p };
}

test('all fields match: every field clean, no rand effect', () => {
  const events = chain([{ claim_ref: 'CLM-1', kind: 'intake_captured', payload: intake, ...actor }, { claim_ref: 'CLM-1', kind: 'outcome_recorded', payload: outcome(), ...actor }]);
  const [c] = deriveClaims(events, reveal);
  assert.equal(c.status, 'paid');
  assert.equal(c.variance!.clean, 8);
  assert.equal(c.variance!.any_variance, false);
  assert.equal(c.variance!.rand_found_zar, 0);
});

test('bank details corrected by a person before payment: corrected, payment protected', () => {
  const events = chain([
    { claim_ref: 'CLM-1', kind: 'intake_captured', payload: intake, ...actor },
    { claim_ref: 'CLM-1', kind: 'field_reviewed', payload: { field: 'bank_details', action: 'corrected', value: '62099999999', reason: 'Bank letter on file shows a different account' }, ...actor },
    { claim_ref: 'CLM-1', kind: 'outcome_recorded', payload: outcome({ proven: { ...outcome().proven, bank_details: '62099999999' } }), ...actor },
  ]);
  const [c] = deriveClaims(events, reveal);
  const bank = c.variance!.fields.find((f) => f.field === 'bank_details')!;
  assert.equal(bank.class, 'corrected');
  assert.equal(bank.rand_protected_zar, 20000);
  assert.equal(bank.review?.action, 'corrected');
  assert.equal(c.variance!.rand_protected_zar, 20000);
  assert.equal(c.variance!.rand_found_zar, 0);
});

test('paid on wrong bank details: leakage, whole payment found; one claim never counted twice', () => {
  const events = chain([
    { claim_ref: 'CLM-1', kind: 'intake_captured', payload: intake, ...actor },
    { claim_ref: 'CLM-1', kind: 'outcome_recorded', payload: outcome({ proven: { ...outcome().proven, bank_details: '62099999999', beneficiary: 'Sipho Mokoena' } }), ...actor },
  ]);
  const [c] = deriveClaims(events, reveal);
  assert.equal(c.variance!.leakage, 2);
  assert.equal(c.variance!.rand_found_zar, 20000, 'capped at the amount paid, not 40 000');
});

test('eligibility leakage uses the proven entitlement; without one the rand effect is not counted', () => {
  const wrongDate = { ...outcome().proven, event_date: '2026-08-01' };
  const withDue = computeVariance(deriveClaims(chain([{ claim_ref: 'A', kind: 'intake_captured', payload: intake, ...actor }]))[0], { ...outcome({ amount_due_zar: 5000, proven: wrongDate }), recorded_at: '2026-12-01T00:00:00Z' });
  const ev = withDue.fields.find((f) => f.field === 'event_date')!;
  assert.equal(ev.class, 'leakage');
  assert.equal(ev.rand_found_zar, 15000);
  assert.match(ev.difference, /32 days/);
  const noDue = computeVariance(deriveClaims(chain([{ claim_ref: 'B', kind: 'intake_captured', payload: intake, ...actor }]))[0], { ...outcome({ amount_due_zar: null, proven: wrongDate }), recorded_at: '2026-12-01T00:00:00Z' });
  assert.equal(noDue.fields.find((f) => f.field === 'event_date')!.rand_found_zar, 0);
});

test('declined claim with a wrong field: corrected (nothing paid), claimed amount protected for eligibility fields', () => {
  const v = computeVariance(deriveClaims(chain([{ claim_ref: 'D', kind: 'intake_captured', payload: intake, ...actor }]))[0], {
    ...outcome({ outcome: 'declined', amount_paid_zar: 0, amount_due_zar: 0, proven: { cause: 'Unnatural: motor vehicle accident' } }), recorded_at: '2026-12-01T00:00:00Z',
  });
  const cause = v.fields.find((f) => f.field === 'cause')!;
  assert.equal(cause.class, 'corrected');
  assert.equal(cause.rand_protected_zar, 20000);
  assert.equal(v.not_proven, 7, 'fields the settlement record does not state are not compared');
});

test('chain verifies with the vault verifier; any edit breaks it', () => {
  const events = chain([{ claim_ref: 'CLM-1', kind: 'intake_captured', payload: intake, ...actor }, { claim_ref: 'CLM-2', kind: 'intake_captured', payload: intake, ...actor }]);
  assert.equal(verifyReconChain(events).valid, true);
  const tampered = events.map((e, i) => (i === 0 ? { ...e, content_summary: e.content_summary.replace('POL-778', 'POL-779') } : e));
  const check = verifyReconChain(tampered);
  assert.equal(check.valid, false);
  assert.match(check.reason!, /Content hash mismatch/);
  const proof = claimProofs(events, 'CLM-2');
  assert.equal(proof.records.length, 1);
  assert.ok(verifyMerkleProof(proof.merkle_root!, proof.records[0].chain_hash, proof.records[0].merkle_proof));
});

test('only the first intake snapshot counts', () => {
  const later = { ...intake, amount_claimed_zar: 99 };
  const [c] = deriveClaims(chain([{ claim_ref: 'CLM-1', kind: 'intake_captured', payload: intake, ...actor }, { claim_ref: 'CLM-1', kind: 'intake_captured', payload: later, ...actor }]));
  assert.equal(c.amount_claimed_zar, 20000);
});

test('proof: override rate on low-confidence fields, check share before assessment, monthly trend', () => {
  const lowIntake = { ...intake, fields: intake.fields.map((f) => (f.field === 'cause' ? { ...f, confidence: 40 } : f)) };
  const checkAll = (ref: string): EventDraft[] => (['claimant_identity', 'beneficiary'] as const).map((f) => ({ claim_ref: ref, kind: 'field_reviewed', payload: { field: f, action: 'confirmed', value: '', reason: '' }, ...actor }));
  const events = chain([
    { claim_ref: 'A', kind: 'intake_captured', payload: lowIntake, ...actor },
    ...checkAll('A'),
    { claim_ref: 'A', kind: 'field_reviewed', payload: { field: 'bank_details', action: 'confirmed', value: '', reason: '' }, ...actor },
    { claim_ref: 'A', kind: 'field_reviewed', payload: { field: 'cause', action: 'overridden', value: 'Unnatural', reason: 'Post-mortem report says road accident' }, ...actor },
    { claim_ref: 'A', kind: 'assessment_opened', payload: { note: '' }, ...actor },
    { claim_ref: 'A', kind: 'outcome_recorded', payload: outcome({ decided_on: '2026-10-05' }), ...actor },
    { claim_ref: 'B', kind: 'intake_captured', payload: lowIntake, ...actor },
    { claim_ref: 'B', kind: 'assessment_opened', payload: { note: '' }, ...actor },
    { claim_ref: 'B', kind: 'field_reviewed', payload: { field: 'cause', action: 'confirmed', value: '', reason: '' }, ...actor },
    { claim_ref: 'B', kind: 'outcome_recorded', payload: outcome({ decided_on: '2026-11-03', proven: { ...outcome().proven, cause: 'Unnatural: assault' } }), ...actor },
    { claim_ref: 'C', kind: 'intake_captured', payload: lowIntake, ...actor },
  ]);
  const claims = deriveClaims(events, reveal);
  assert.equal(claims.find((c) => c.claim_ref === 'A')!.checked_before_assessment, true);
  assert.equal(claims.find((c) => c.claim_ref === 'B')!.checked_before_assessment, false, 'checked after assessment opened');
  assert.equal(claims.find((c) => c.claim_ref === 'C')!.checked_before_assessment, null, 'not yet assessed');
  const p = buildProof(claims);
  assert.equal(p.low_confidence_fields, 9, 'identity (40), cause (40) and bank (55 from the file) on three claims');
  assert.equal(p.low_confidence_reviewed, 4);
  assert.equal(p.low_confidence_overridden, 1);
  assert.equal(p.override_rate, 25);
  assert.equal(p.confirmed_then_proved_wrong, 1);
  assert.equal(p.checked_share, 50);
  assert.deepEqual(p.trend.map((m) => m.month), ['2026-10', '2026-11']);
  assert.equal(p.portfolio.files_closed, 2);
  assert.equal(p.portfolio.files_with_variance, 2);
  assert.equal(p.portfolio.share_with_variance, 100);
  // Both cause mismatches were paid within the proven entitlement: no rand effect, so unexplained, not leakage.
  assert.equal(p.portfolio.leakage, 0);
  assert.equal(p.portfolio.unexplained, 2);
  assert.ok(p.trend.every((m) => m.leakage === 0 && m.files_with_rand_effect === 0 && m.rand_found_zar === 0), 'non-money mismatches stay out of the trend');
});

test('empty portfolio gives no rates, never a made-up zero', () => {
  const p = buildProof([]);
  assert.equal(p.override_rate, null);
  assert.equal(p.checked_share, null);
  assert.equal(p.portfolio.share_with_variance, null);
});

test('validation: a change needs a value and a reason; outcomes need real dates and amounts', () => {
  assert.equal(validateReview({ field: 'cause', action: 'corrected', value: 'x', reason: '' }).ok, false);
  assert.equal(validateReview({ field: 'cause', action: 'confirmed' }).ok, true);
  assert.equal(validateReview({ field: 'nope', action: 'confirmed' }).ok, false);
  assert.equal(validateOutcome({ outcome: 'paid', amount_paid_zar: 0, decided_on: '2026-10-01' }, '2026-11-29').ok, false);
  assert.equal(validateOutcome({ outcome: 'declined', amount_paid_zar: 100, decided_on: '2026-10-01' }, '2026-11-29').ok, false);
  assert.equal(validateOutcome({ outcome: 'paid', amount_paid_zar: 100, decided_on: '2027-01-01' }, '2026-11-29').ok, false);
  const ok = validateOutcome({ outcome: 'paid', amount_paid_zar: 'R 12 500', amount_due_zar: '', decided_on: '05/10/2026', proven: { cause: 'natural', junk: 'x' } }, '2026-11-29');
  assert.ok(ok.ok);
  if (ok.ok) { assert.equal(ok.value.amount_paid_zar, 12500); assert.equal(ok.value.amount_due_zar, null); assert.equal(ok.value.decided_on, '2026-10-05'); assert.deepEqual(Object.keys(ok.value.proven), ['cause']); }
  assert.equal(validateLodge({ claim_ref: 'C-9', amount_claimed_zar: '5000', fields: {} }, '2026-11-29', 'a@b.c').ok, false);
  assert.equal(validateLodge({ claim_ref: 'C-9', amount_claimed_zar: '5000', source: 'voice', fields: { policy_number: 'P-1' } }, '2026-11-29', 'a@b.c').ok, true);
  assert.equal(maskBank('62012345678'), '•••• 5678');
});

test('sealed records never hold a personal value; only salted hash refs', () => {
  const events = chain([
    { claim_ref: 'P-1', kind: 'intake_captured', payload: intake, ...actor },
    { claim_ref: 'P-1', kind: 'field_reviewed', payload: { field: 'bank_details', action: 'corrected', value: '62099999999', reason: 'Bank letter shows 62099999999' }, ...actor },
    { claim_ref: 'P-1', kind: 'field_reviewed', payload: { field: 'beneficiary', action: 'overridden', value: 'Sipho Mokoena', reason: 'Nominated in the policy schedule' }, ...actor },
    { claim_ref: 'P-1', kind: 'outcome_recorded', payload: outcome({ proven: { ...outcome().proven, bank_details: '62099999999', beneficiary: 'Sipho Mokoena' } }), ...actor },
  ]);
  const sealed = JSON.stringify(events);
  for (const raw of [CLAIMANT_ID, '62012345678', '62099999999', 'Thandi Mokoena', 'Sipho Mokoena', 'Bank letter shows', 'policy schedule']) {
    assert.equal(sealed.includes(raw), false, `${raw} must not be in a sealed record`);
  }
  assert.match(sealed, /pv_[0-9a-f]{64}/);
  assert.equal(verifyReconChain(events).valid, true);
  // Non-personal fields stay readable in the chain.
  assert.ok(sealed.includes('POL-778') && sealed.includes('Soweto, Johannesburg'));
  // Sealing an unprotected payload is refused outright.
  assert.throws(() => sealEvent({ tenant_id: T, seq: 99, prev_chain_hash: GENESIS_CHAIN_HASH, event_id: 'rec_x', created_at: '2026-10-01T00:00:00Z', label: 'uploaded', draft: { claim_ref: 'P-2', kind: 'intake_captured', payload: intake, ...actor } }), /PERSONAL_VALUE_IN_SEALED_RECORD/);
  // A claim handler sees the real values, checked against their refs.
  const [c] = deriveClaims(events, reveal);
  assert.equal(c.fields.find((f) => f.field === 'claimant_identity')!.intake.value, CLAIMANT_ID);
  assert.equal(c.fields.find((f) => f.field === 'beneficiary')!.current_value, 'Sipho Mokoena');
  assert.equal(c.variance!.fields.find((f) => f.field === 'bank_details')!.class, 'corrected');
  assert.equal(c.variance!.rand_protected_zar, 20000);
});

test('after erasure the chain still verifies and the reconciliation is unchanged', () => {
  const events = chain([
    { claim_ref: 'E-1', kind: 'intake_captured', payload: intake, ...actor },
    { claim_ref: 'E-1', kind: 'field_reviewed', payload: { field: 'bank_details', action: 'corrected', value: '62099999999', reason: 'Bank letter on file' }, ...actor },
    { claim_ref: 'E-1', kind: 'outcome_recorded', payload: outcome({ proven: { ...outcome().proven, bank_details: '62099999999', beneficiary: 'Sipho Mokoena' } }), ...actor },
  ]);
  const before = deriveClaims(events, reveal)[0].variance!;
  const after = deriveClaims(events, erased)[0];
  assert.equal(verifyReconChain(events).valid, true);
  assert.deepEqual(after.variance!.fields.map((f) => [f.field, f.class, f.rand_found_zar, f.rand_protected_zar]), before.fields.map((f) => [f.field, f.class, f.rand_found_zar, f.rand_protected_zar]));
  assert.equal(after.variance!.rand_found_zar, before.rand_found_zar);
  assert.equal(after.variance!.rand_protected_zar, before.rand_protected_zar);
  const id = after.fields.find((f) => f.field === 'claimant_identity')!;
  assert.equal(id.intake.value, '');
  assert.equal(id.intake.value_state, 'erased');
  assert.equal(id.present, true, 'erased is not the same as never captured');
  assert.equal(id.needs_check, true);
});

test('masked view: last four digits for ID numbers and accounts, initials for names', () => {
  assert.equal(maskPersonal('claimant_identity', CLAIMANT_ID), '•••• 9088');
  assert.equal(maskPersonal('bank_details', '62012345678'), '•••• 5678');
  assert.equal(maskPersonal('beneficiary', 'Thandi Mokoena'), 'T. M.');
  assert.equal(maskPersonal('claimant_identity', 'Thandi Mokoena'), 'T. M.');
  assert.equal(maskPersonal('claimant_identity', maskPersonal('claimant_identity', CLAIMANT_ID)), '•••• 9088', 'masking twice changes nothing');
});

test('leakage needs a rand effect; a mismatch without one is unexplained', () => {
  const base = deriveClaims(chain([{ claim_ref: 'U', kind: 'intake_captured', payload: intake, ...actor }]), reveal)[0];
  const at = { recorded_at: '2026-12-01T00:00:00Z' };
  const loc = computeVariance(base, { ...outcome({ proven: { location: 'Pinetown, Durban' } }), ...at });
  assert.equal(loc.fields.find((f) => f.field === 'location')!.class, 'unexplained');
  assert.equal(loc.leakage, 0);
  assert.equal(loc.unexplained, 1);
  assert.equal(loc.any_variance, true);
  const withinDue = computeVariance(base, { ...outcome({ amount_due_zar: 20000, proven: { event_date: '2026-08-01' } }), ...at });
  assert.equal(withinDue.fields.find((f) => f.field === 'event_date')!.class, 'unexplained', 'paid within the proven entitlement');
  const noDue = computeVariance(base, { ...outcome({ amount_due_zar: null, proven: { event_date: '2026-08-01' } }), ...at });
  assert.equal(noDue.fields.find((f) => f.field === 'event_date')!.class, 'unexplained', 'no proven entitlement, no rand effect');
  const over = computeVariance(base, { ...outcome({ amount_due_zar: 5000, proven: { event_date: '2026-08-01' } }), ...at });
  assert.equal(over.fields.find((f) => f.field === 'event_date')!.class, 'leakage');
  assert.equal(over.rand_found_zar, 15000);
});
