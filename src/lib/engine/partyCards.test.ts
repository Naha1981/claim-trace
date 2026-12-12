import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeAddressNormaliser, ADDRESS_NORMALISERS, libpostalAddress, normaliseEmail, normaliseIdNumber, normaliseName, normalisePhone,
  partiesFromLodge, partiesFromRow, ruleBasedAddress, sharedNote, validateCheck,
} from './partyCards';
import { saIdLuhnOk } from './claimDataChecks';
import { SAMPLE_BANK_TYPINGS, SAMPLE_IDS, SAMPLE_PHONE_TYPINGS } from './partyCardsSample';

test('sample IDs are not checksum-valid, so none can be a real ID number', () => {
  for (const id of Object.values(SAMPLE_IDS)) assert.equal(saIdLuhnOk(id), false, id);
});

test('one phone typed three ways reads as one number', () => {
  const values = SAMPLE_PHONE_TYPINGS.map((p) => normalisePhone(p));
  assert.deepEqual(values.map((v) => v?.value), ['+27825550101', '+27825550101', '+27825550101']);
  assert.ok(values.every((v) => v?.valid));
  assert.equal(normalisePhone(''), null);
  assert.equal(normalisePhone('12'), null);
});

test('e-mail, ID and name normalisers', () => {
  assert.equal(normaliseEmail(' Thandi.Sample@Example.TEST '), 'thandi.sample@example.test');
  assert.equal(normaliseEmail('not an email'), null);
  assert.deepEqual(normaliseIdNumber('500101 5800 081'), { value: '5001015800081', checksum_ok: false });
  assert.equal(normaliseIdNumber('12345'), null);
  assert.equal(normaliseName('Mrs. Zánele  KHUMALO-Dube'), 'zanele khumalo dube');
});

test('the rule-based address normaliser spells out street words and reads the postal code', () => {
  const a = ruleBasedAddress.normalise('9 Baobab Rd., Sampleville, 1804');
  const b = ruleBasedAddress.normalise('9 baobab road sampleville 1804 South Africa');
  assert.equal(a?.normalised, '9 baobab road sampleville 1804');
  assert.equal(a?.normalised, b?.normalised);
  assert.equal(a?.postal_code, '1804');
  assert.equal(ruleBasedAddress.normalise('1804 Main St Sampleville')?.postal_code, null, 'a leading street number is not a postal code');
});

test('libpostal is a disabled adapter slot; the rule-based normaliser is used', () => {
  assert.equal(libpostalAddress.enabled, false);
  assert.equal(libpostalAddress.normalise('anything'), null);
  assert.equal(activeAddressNormaliser().id, 'rule_based');
  assert.equal(activeAddressNormaliser([{ ...libpostalAddress, enabled: true, normalise: () => ({ normalised: 'x', postal_code: null, engine: 'libpostal' }) }, ...ADDRESS_NORMALISERS]).id, 'libpostal');
});

test('a bank account leaves the builder only as a mask and a matching key, never as a value', () => {
  const [one, two] = SAMPLE_BANK_TYPINGS.map((b) => partiesFromRow({ claim_ref: 'C1', bank_account: b }).find((p) => p.kind === 'bank_account')!);
  assert.equal(one.label, '•••• 1122');
  assert.equal(one.raw_value, null);
  assert.equal(one.normalised, null);
  assert.equal(one.match_key, two.match_key, 'typed with spaces or without, one account');
  assert.equal(partiesFromRow({ claim_ref: 'C1', bank_account: '1234' }).some((p) => p.kind === 'bank_account'), false, 'too short to be an account');
});

test('people join only by ID number; a name alone stays on its own claim', () => {
  const a = partiesFromRow({ claim_ref: 'C1', beneficiary_name: 'Sample Lerato Nkosi' }).find((p) => p.role === 'beneficiary')!;
  const b = partiesFromRow({ claim_ref: 'C2', beneficiary_name: 'Sample Lerato Nkosi' }).find((p) => p.role === 'beneficiary')!;
  assert.equal(a.claim_local, true);
  assert.notEqual(a.match_key, b.match_key, 'same name on two claims is two people');
  assert.equal(a.label, 'S. L. N.');
  const c1 = partiesFromRow({ claim_ref: 'C1', claimant_id: SAMPLE_IDS.claimantA, claimant_name: 'Sample Thandi Zulu' }).find((p) => p.role === 'claimant')!;
  const c2 = partiesFromRow({ claim_ref: 'C2', claimant_id: SAMPLE_IDS.claimantA, claimant_name: 'T Zulu' }).find((p) => p.role === 'claimant')!;
  assert.equal(c1.match_key, c2.match_key, 'same ID number, one person');
  assert.equal(c1.label, 'ID •••• 0086');
  assert.match(c1.notes.join(' '), /check digit/);
});

test('providers spelled two ways read as one; each party records where it came from', () => {
  const p1 = partiesFromRow({ claim_ref: 'C1', funeral_parlour: 'Siyakhula Funerals (Pty) Ltd', doctor: 'Dr. N. Pillay' });
  const p2 = partiesFromRow({ claim_ref: 'C2', funeral_parlour: 'SIYAKHULA FUNERAL PARLOUR', doctor: 'N Pillay' });
  for (const kind of ['funeral_parlour', 'doctor']) {
    assert.equal(p1.find((p) => p.kind === kind)!.match_key, p2.find((p) => p.kind === kind)!.match_key, kind);
  }
  assert.equal(p1.find((p) => p.kind === 'doctor')!.source_field, 'column doctor');
});

test('a lodged claim: ID and name are read from the identity field, bank kept as a mask', () => {
  const ps = partiesFromLodge('L-1', { claimant_identity: `Sample Musa Dube ${SAMPLE_IDS.claimantC}`, beneficiary: 'Sample Zanele', bank_details: '6200 0111 1122' });
  const c = ps.find((p) => p.role === 'claimant')!;
  assert.equal(c.normalised, SAMPLE_IDS.claimantC);
  assert.equal(c.name_raw, 'Sample Musa Dube');
  assert.equal(ps.find((p) => p.kind === 'bank_account')!.raw_value, null);
});

test('a party shared only within one household is described as a family, not flagged', () => {
  const fam = sharedNote('phone', 2, 2);
  assert.equal(fam.same_household, true);
  assert.match(fam.text!, /same household/);
  const other = sharedNote('bank_account', 1, 0);
  assert.equal(other.same_household, false);
  assert.equal(other.text, 'Also on 1 other claim.');
  assert.equal(sharedNote('phone', 0, 0).text, null);
  assert.equal(sharedNote('doctor', 40, 0).text, 'Used on 40 other claims.', 'a provider on many claims is normal and worded plainly');
  assert.match(sharedNote('person', 1, 1).text!, /claims for several family members/);
  assert.match(sharedNote('bank_account', 1, 1).text!, /share a bank account/);
  assert.doesNotMatch(JSON.stringify([fam, other]), /fraud|suspicious|collusion/i);
});

test('recording a check: needs what, where and the answer; refuses future dates and long numbers', () => {
  const now = new Date('2026-11-29T10:00:00Z');
  const ok = validateCheck({ check_name: 'Phone answers as claimant', status: 'verified', source: 'Called the number', answer_received: 'Claimant confirmed', cost_zar: '8.97' }, now);
  assert.ok(ok.ok);
  if (ok.ok) { assert.equal(ok.value.cost_cents, 897); assert.equal(ok.value.checked_at, now.toISOString()); }
  assert.equal(validateCheck({ check_name: 'x', status: 'verified', source: 'a', answer_received: 'b' }, now).ok, false);
  assert.equal(validateCheck({ check_name: 'HA check', status: 'maybe', source: 'VerifyNow', answer_received: 'Alive' }, now).ok, false);
  assert.equal(validateCheck({ check_name: 'HA check', status: 'verified', source: 'VerifyNow', answer_received: 'Alive', checked_at: '2027-01-01' }, now).ok, false);
  const leak = validateCheck({ check_name: 'Bank check', status: 'verified', source: 'Bank', answer_received: 'Account 6200 0111 1122 matches' }, now);
  assert.equal(leak.ok, false, 'a full account number may not be typed into the answer');
});
