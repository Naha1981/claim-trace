import test from 'node:test';
import assert from 'node:assert/strict';
import { bankAccountProblem, normaliseContact, normaliseGender, normaliseProviderName, parseSaId, saIdConsistencyLeads, saIdLuhnOk } from './claimDataChecks';
import { syntheticValidSaId } from './syntheticSaId';
import { analyseRows, continuityWaiverApplies, type ClaimRow } from './leakageEngine';
import { buildSixMonthReview } from './sixMonthReview';

// Fictional IDs only: check digits are computed at run time (syntheticSaId.ts).
const FEMALE = syntheticValidSaId('750312012308'); // 0123 -> female
const MALE = syntheticValidSaId('750312612308'); // 6123 -> male

test('SA ID: birth date, gender digit, citizenship and check digit', () => {
  const f = parseSaId(FEMALE, '2026-10-01')!;
  assert.equal(f.checksum_ok, true);
  assert.equal(f.birth_date, '1975-03-12');
  assert.equal(f.gender, 'F');
  assert.equal(f.citizenship, 'citizen');
  assert.equal(parseSaId(MALE)!.gender, 'M');
  const broken = FEMALE.slice(0, 12) + String((Number(FEMALE[12]) + 1) % 10);
  assert.equal(saIdLuhnOk(broken), false);
  assert.equal(parseSaId('SYN-INS-00001'), null, 'internal references are never judged as ID numbers');
  // Century: a child born in 2019 is not read as 1919.
  assert.equal(parseSaId(syntheticValidSaId('190604012308'), '2026-01-01')!.birth_date, '2019-06-04');
});

test('gender words, contact keys and provider names', () => {
  assert.equal(normaliseGender('Female'), 'F');
  assert.equal(normaliseGender(' m '), 'M');
  assert.equal(normaliseGender('unknown'), '');
  assert.equal(normaliseContact('phone', '+27 82 555 0101'), '0825550101');
  assert.equal(normaliseContact('phone', '082-555-0101'), '0825550101');
  assert.equal(normaliseContact('email', 'Joe.Soap@Example.com '), 'joe.soap@example.com');
  assert.equal(normaliseContact('address', '12 Main Street, Soweto'), normaliseContact('address', '12 main st soweto'));
  assert.equal(normaliseProviderName('UBUNTU FUNERAL SERVICES (PTY) LTD'), 'ubuntu');
  assert.equal(normaliseProviderName('Ubuntu Funerals'), 'ubuntu');
  assert.notEqual(normaliseProviderName('Ubuntu Funerals'), normaliseProviderName('Sizwe Funerals'));
});

test('bank account numbers that cannot exist; tokens and real-looking numbers pass', () => {
  assert.match(bankAccountProblem('12345')!, /only 5 digits/);
  assert.match(bankAccountProblem('0000000000')!, /placeholder/);
  assert.match(bankAccountProblem('1234567890')!, /consecutive/);
  assert.equal(bankAccountProblem('SYN-ACC-0001'), null);
  assert.equal(bankAccountProblem('6201 4471 93'), null);
});

const base = (i: number, extra: ClaimRow = {}): ClaimRow => ({
  claim_ref: `SYN-${i}`, policy_ref: `SYN-POL-${i}`, insured_id: `SYN-INS-${i}`, insured_name: `Fictional insured ${i}`,
  claimant_name: `Fictional claimant ${i}`, beneficiary_name: `Fictional beneficiary ${i}`, bank_account: `SYN-ACC-${i}`, phone: `SYN-PH-${i}`,
  funeral_parlour: `Fictional Parlour ${i}`, amount_zar: '15000', claim_date: '2026-09-10', policy_inception_date: '2022-01-01', status: 'Paid', household: `HH-${i}`,
  ...extra,
});
const rulesOf = (rows: ClaimRow[], ref: string) => analyseRows(rows).findings.filter((f) => f.claim_refs.includes(ref)).map((f) => f.rule);

test('the checks the insurer named: ID gender, shared phone, impossible bank account', () => {
  const rows = [
    base(1, { insured_id: MALE, insured_gender: 'Female' }),
    base(2, { insured_id: FEMALE, insured_gender: 'F', insured_birth_date: '1975-03-12' }),
    base(3, { insured_id: FEMALE.slice(0, 12) + String((Number(FEMALE[12]) + 3) % 10) }),
    base(4, { bank_account: '1111111111' }),
    ...[5, 6, 7, 8].map((i) => base(i, { phone: '082 555 0199' })),
    base(9, { insured_id: FEMALE, insured_name: 'Fictional other name', insured_gender: 'F' }),
  ];
  assert.ok(rulesOf(rows, 'SYN-1').includes('ID gender digit differs from the recorded gender'));
  assert.ok(!rulesOf(rows, 'SYN-2').some((r) => /gender|Birth date|check digit/.test(r)), 'a consistent ID raises nothing');
  assert.ok(rulesOf(rows, 'SYN-3').includes('ID number fails its check digit'));
  assert.ok(rulesOf(rows, 'SYN-4').includes('Bank account number cannot be valid'));
  assert.ok(rulesOf(rows, 'SYN-5').includes('Shared phone number across unrelated claims'));
  assert.ok(rulesOf(rows, 'SYN-9').includes('One ID number under different names'));
  const review = buildSixMonthReview(rows);
  const light = (ref: string) => review.suspicious.find((s) => s.claim_ref === ref)?.light;
  assert.equal(light('SYN-1'), 'red');
  assert.equal(light('SYN-4'), 'red');
  assert.equal(light('SYN-5'), 'red', 'one phone across four unrelated claimants is a ring');
  assert.equal(review.traffic_light.red.claims + review.traffic_light.amber.claims + review.traffic_light.green.claims, 9);
});

test('prior-insurer continuity waiver: verified move within 31 days clears the waiting-period natural-death flag; late, unverified or missing continuity stays flagged', () => {
  const RULE = 'Natural death inside the waiting period';
  const waiting = (extra: ClaimRow) => base(30, { policy_inception_date: '2026-07-01', cause_of_death: 'Natural causes', product: 'Funeral', ...extra });
  const flagged = (extra: ClaimRow) => rulesOf([waiting(extra)], 'SYN-30').includes(RULE);

  // Valid waiver: prior policy ended 20 days before inception, continuity verified.
  const valid = waiting({ prior_policy_end_date: '2026-06-11', continuity_verified: 'true' });
  assert.equal(continuityWaiverApplies(valid), true);
  assert.equal(flagged({ prior_policy_end_date: '2026-06-11', continuity_verified: 'true' }), false, 'a valid waiver keeps the claim out of the red finding');

  // Gap beyond 31 days: no waiver.
  assert.equal(continuityWaiverApplies(waiting({ prior_policy_end_date: '2026-05-17', continuity_verified: 'true' })), false, 'gap of 45 days');
  assert.equal(flagged({ prior_policy_end_date: '2026-05-17', continuity_verified: 'true' }), true);

  // Continuity present but not verified: no waiver.
  assert.equal(continuityWaiverApplies(waiting({ prior_policy_end_date: '2026-06-11', continuity_verified: 'false' })), false);
  assert.equal(flagged({ prior_policy_end_date: '2026-06-11', continuity_verified: 'false' }), true);

  // Fields missing entirely: no waiver, exactly today's behaviour.
  assert.equal(continuityWaiverApplies(waiting({})), false);
  assert.equal(flagged({}), true, 'a file without continuity columns behaves exactly as before');

  // Prior end date after this policy's inception: impossible, never a waiver.
  assert.equal(continuityWaiverApplies(waiting({ prior_policy_end_date: '2026-07-15', continuity_verified: 'yes' })), false);
});

test('a family sharing one phone, or a parlour lodging for families, is not flagged', () => {
  const family = [1, 2, 3].map((i) => base(i, { phone: '0825550101', household: 'HH-FAMILY' }));
  assert.equal(analyseRows(family).findings.filter((f) => f.rule.startsWith('Shared phone')).length, 0);
  const parlour = [1, 2, 3].map((i) => base(i, { phone: '0115550101', funeral_parlour: 'Sizwe Funeral Services (Pty) Ltd' }));
  assert.equal(analyseRows(parlour).findings.filter((f) => f.rule.startsWith('Shared phone')).length, 0);
});

test('leakage: overpaid, arrears, stopped premiums, parlour over invoice, recoveries; exposure is the overpaid part', () => {
  const rows = [
    base(1, { amount_zar: '20000', sum_assured_zar: '15000' }),
    base(2, { amount_zar: '15000', sum_assured_zar: '15000', premium_arrears_zar: '600' }),
    base(3, { last_premium_date: '2026-05-01' }),
    base(4, { parlour_invoice_zar: '9000', parlour_paid_zar: '12500' }),
    base(5, { excess_zar: '2500', excess_recovered_zar: '0', salvage_value_zar: '8000', salvage_recovered_zar: '8000' }),
    base(6, { third_party_liable: 'Yes' }),
    base(7, { amount_zar: '10000', benefit_due_zar: '15000' }),
    base(8, { reinstatement_date: '2026-08-01' }),
    base(9, { amount_zar: '15000', sum_assured_zar: '15000', premium_arrears_zar: '0', last_premium_date: '2026-09-01' }),
  ];
  const out = analyseRows(rows);
  const f = (rule: string) => out.findings.find((x) => x.rule === rule);
  assert.equal(f('Paid above the cover amount')?.exposure_zar, 5000);
  assert.equal(f('Premium arrears not deducted from the payout')?.exposure_zar, 600);
  assert.equal(f('Paid while premiums had stopped')?.claim_refs[0], 'SYN-3');
  assert.equal(f('Parlour paid more than its invoice')?.exposure_zar, 3500);
  assert.equal(f('Excess not recovered')?.exposure_zar, 2500);
  assert.equal(f('Salvage not recovered'), undefined, 'salvage fully recovered');
  assert.equal(f('Third-party recovery not claimed')?.claim_refs[0], 'SYN-6');
  assert.equal(f('Paid less than the benefit due')?.category, 'customer');
  assert.equal(f('Policy reinstated shortly before death')?.claim_refs[0], 'SYN-8');
  assert.deepEqual(rulesOf(rows, 'SYN-9'), [], 'a clean, fully paid-up claim raises nothing');
  assert.equal(out.summary.by_category.leakage.exposure_zar, 5000 + 600 + 15000 + 3500 + 2500 + 15000);
  assert.equal(out.summary.by_category.customer.claims, 1);
});

test('one Home Affairs office registering many deaths late is a lead', () => {
  const rows = [
    ...Array.from({ length: 6 }, (_, i) => base(i + 1, { dha_office: 'Office A', death_registered_date: '2026-11-20' })),
    ...Array.from({ length: 20 }, (_, i) => base(i + 10, { dha_office: `Office ${i % 4}`, death_registered_date: '2026-09-14' })),
  ];
  const f = analyseRows(rows).findings.find((x) => x.rule === 'Many late death registrations at one Home Affairs office');
  assert.equal(f?.claim_refs.length, 6);
});

test('provider names are grouped however the file spells them', () => {
  const names = ['Ubuntu Funerals', 'UBUNTU FUNERAL SERVICES (PTY) LTD', 'Ubuntu Funeral Services'];
  const rows = names.map((n, i) => base(i + 1, { funeral_parlour: n }));
  const f = analyseRows(rows).findings.find((x) => x.rule === 'Funeral parlour across many claims');
  assert.equal(f?.claim_refs.length, 3);
});

test('funeral sample: every planted pattern flagged, honest look-alikes green, nothing else flagged', async () => {
  const { funeralLeakageSample } = await import('./funeralLeakageSample');
  const { ingestCsvText } = await import('./claimsFileIngest');
  const { parseCsv } = await import('./leakageEngine');
  const sample = funeralLeakageSample();
  const { rows, report } = ingestCsvText(sample.csv, 'sample.csv', parseCsv);
  assert.deepEqual(report.columns_ignored, []);
  const review = buildSixMonthReview(rows);
  const light = new Map(review.suspicious.map((s) => [s.claim_ref, s.light]));
  const planted = new Set(Object.values(sample.planted).flat());
  for (const ref of planted) assert.ok(light.has(ref), `${ref} should be flagged`);
  const mustBeRed = ['id_gender', 'id_check_digit', 'id_birth_date', 'shared_cellphone', 'shared_contact_pair', 'impossible_account', 'paid_twice', 'paid_above_cover', 'parlour_over_invoice', 'waiting_period_natural'] as const;
  for (const p of mustBeRed) for (const ref of sample.planted[p]) assert.equal(light.get(ref), 'red', `${p} ${ref}`);
  for (const ref of sample.controls) assert.equal(light.get(ref), undefined, `honest look-alike ${ref} stays green`);
  assert.equal(review.suspicious.filter((s) => !planted.has(s.claim_ref)).length, 0);
});

test('test-run pseudonyms: same leads and colours, no original names, phones, e-mails or ID numbers', async () => {
  const { funeralLeakageSample } = await import('./funeralLeakageSample');
  const { ingestCsvText } = await import('./claimsFileIngest');
  const { parseCsv } = await import('./leakageEngine');
  const { pseudonymiseRows, rowsToCsv, newPseudonymKey } = await import('./pseudonymise');
  const { rows } = ingestCsvText(funeralLeakageSample().csv, 'sample.csv', parseCsv);
  const key = newPseudonymKey();
  const { rows: masked, report } = pseudonymiseRows(rows, key);
  const lights = (rs: typeof rows) => Object.fromEntries(buildSixMonthReview(rs).suspicious.map((s) => [s.claim_ref, `${s.light}:${s.rules.join('|')}`]));
  assert.deepEqual(lights(masked), lights(rows), 'every lead, rule and colour survives pseudonyms');
  // Round-trip through CSV, as the browser sends it.
  const again = ingestCsvText(rowsToCsv(masked), 'masked.csv', parseCsv).rows;
  assert.deepEqual(lights(again), lights(rows));
  const text = JSON.stringify(masked);
  for (const r of rows.slice(0, 60)) {
    for (const v of [r.insured_name, r.claimant_name, r.phone, r.email, r.address, r.insured_id]) if (v) assert.ok(!text.includes(v), `original value leaked: ${v}`);
  }
  assert.ok(report.replaced.insured_name > 400 && report.replaced.phone > 400);
  assert.ok(report.kept.includes('claim_ref') && report.kept.includes('funeral_parlour'));
  // Same key, same pseudonyms; another key, different pseudonyms.
  assert.deepEqual(pseudonymiseRows(rows.slice(0, 5), key).rows, masked.slice(0, 5));
  assert.notDeepEqual(pseudonymiseRows(rows.slice(0, 5), newPseudonymKey()).rows, masked.slice(0, 5));
  assert.throws(() => pseudonymiseRows(rows, 'short'));
});

// ---- Pilot scope: SA ID capture leads from the file's own columns ----------
test('SA ID consistency: a valid number with matching supplied fields clears and never claims a live DHA lookup', () => {
  const out = saIdConsistencyLeads('9001150001815', 'female', '1990-01-15', 'IMP-ID-OK');
  assert.equal(out.length, 1);
  assert.equal(out[0].status, 'clear');
  assert.match(out[0].detail, /no live Home Affairs confirmation was made/i);
  assert.ok(out[0].innocent.length > 10);
});

test('SA ID consistency: a wrong check digit is a capture lead, not a finding', () => {
  const out = saIdConsistencyLeads('9001150001814', 'female', '1990-01-15', 'IMP-ID-LUHN');
  const leadOnly = out.filter((r) => r.status === 'lead');
  assert.equal(leadOnly.length, 1);
  assert.match(leadOnly[0].detail, /check digit/);
  assert.match(leadOnly[0].innocent, /capture slip/i);
  assert.doesNotMatch(JSON.stringify(out), /DHA (confirmed|verified)|Home Affairs (confirmed|lookup made)/i);
});

test('SA ID consistency: embedded birth date and gender disagreeing with the supplied fields each lead', () => {
  const dob = saIdConsistencyLeads('9001150001815', 'female', '1990-01-16', 'IMP-DOB');
  assert.equal(dob.filter((r) => r.status === 'lead').length, 1);
  assert.match(dob[0].detail, /birth date of 1990-01-15/);
  const sex = saIdConsistencyLeads('9001150001815', 'male', '1990-01-15', 'IMP-SEX');
  assert.equal(sex.filter((r) => r.status === 'lead').length, 1);
  assert.match(sex[0].detail, /gender digit reads female/);
});

test('SA ID consistency: internal references are not ID numbers and are skipped', () => {
  assert.deepEqual(saIdConsistencyLeads('SYN-INS-0001', 'female', '1990-01-15', 'IMP-SKIP'), []);
  assert.deepEqual(saIdConsistencyLeads('', undefined, undefined, 'IMP-SKIP'), []);
});

test('SA ID consistency: an impossible embedded birth date (month 13) leads even when the check digit agrees', () => {
  // Fictional-pack pattern (Jan 2027): Luhn passes, first six digits are 63/13/22.
  const id = syntheticValidSaId('631322020208');
  assert.equal(saIdLuhnOk(id), true);
  assert.equal(parseSaId(id)!.birth_date, null);
  const out = saIdConsistencyLeads(id, undefined, undefined, 'IMP-DOB-13');
  assert.equal(out.filter((r) => r.status === 'lead').length, 1);
  assert.match(out[0].detail, /not a real date of birth/);
  assert.equal(out.some((r) => r.status === 'clear'), false, 'never clears an impossible date');
});
