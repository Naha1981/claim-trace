

test('funeral and microinsurance suicide exclusions use a maximum of 12 calendar months from original inception', () => {
  const beforeExpiry = unnaturalDeathChecks(ud({
    manner_on_certificate: 'suicide', policy_product_category: 'funeral',
    policy_inception_date: '2024-02-29', date_of_death: '2025-02-27',
    suicide_exclusion_months: 24, suicide_exclusion_days: null, policy_age_days: null,
  }));
  assert.equal(byId(beforeExpiry, 'U6').status, 'lead');
  assert.equal(byId(beforeExpiry, 'U8').status, 'lead');

  const onTwelveMonthExpiry = unnaturalDeathChecks(ud({
    manner_on_certificate: 'suicide', policy_product_category: 'funeral',
    policy_inception_date: '2024-02-29', date_of_death: '2025-02-28',
    suicide_exclusion_months: 24, suicide_exclusion_days: null, policy_age_days: null,
  }));
  assert.equal(byId(onTwelveMonthExpiry, 'U6').status, 'clear', '29 Feb + 12 months clamps to 28 Feb');
  assert.equal(byId(onTwelveMonthExpiry, 'U8').status, 'lead', 'overlong wording remains a compliance lead');

  const exactMicroExpiry = unnaturalDeathChecks(ud({
    manner_on_certificate: 'suicide', policy_product_category: 'microinsurance',
    policy_inception_date: '2025-11-01', date_of_death: '2026-11-01',
    suicide_exclusion_months: 12, suicide_exclusion_days: null, policy_age_days: null,
  }));
  assert.equal(byId(exactMicroExpiry, 'U6').status, 'clear');
  assert.equal(byId(exactMicroExpiry, 'U8').status, 'clear');

  const afterCap = unnaturalDeathChecks(ud({
    manner_on_certificate: 'suicide', policy_product_category: 'funeral',
    policy_inception_date: '2024-01-15', date_of_death: '2025-02-15',
    suicide_exclusion_months: 24, suicide_exclusion_days: null, policy_age_days: null,
  }));
  assert.equal(byId(afterCap, 'U6').status, 'clear', 'configured wording cannot extend the effective cap beyond 12 months');
  assert.equal(byId(afterCap, 'U8').status, 'lead');

  const missingDates = unnaturalDeathChecks(ud({
    manner_on_certificate: 'suicide', policy_product_category: 'funeral',
    policy_inception_date: null, date_of_death: '2026-02-01',
    suicide_exclusion_months: 12, suicide_exclusion_days: null, policy_age_days: null,
  }));
  assert.equal(byId(missingDates, 'U6').status, 'gap', 'missing dates never become a pass');
});
import test from 'node:test';
import assert from 'node:assert/strict';
import { type CheckResult, daysBetween, summarise } from './checkResult';
import { estateChecks, withdrawalChecks, LETTER_OF_AUTHORITY_LIMIT_CENTS, type EstateFacts, type WithdrawalFacts } from './estateRules';
import { applicationChecks, premiumDiversionChecks, saIdDateOfBirth, type ApplicationFacts } from './applicationRules';
import { deceasedIdentityChecks, unnaturalDeathChecks, effectiveSuicideExclusionDays, STATUTORY_SUICIDE_CAP_DAYS, type DeceasedIdentityFacts, type UnnaturalDeathFacts } from './deceasedIdentityRules';
import { callbackIsIndependent, paymentSafetyChecks, type PaymentSafetyFacts } from './paymentSafetyRules';
import { CATALOGUE_SCENARIOS } from './catalogueSamples';

const T = new Date('2026-12-01T00:00:00Z');
const byId = (rows: CheckResult[], id: string) => { const r = rows.find((x) => x.id === id); assert.ok(r, `missing ${id}`); return r; };
const clean = CATALOGUE_SCENARIOS.find((s) => s.id === 'clean')!;

// ---------- shared ----------
test('daysBetween handles missing and invalid dates as null', () => {
  assert.equal(daysBetween(null, '2026-01-01'), null);
  assert.equal(daysBetween('nope', '2026-01-01'), null);
  assert.equal(daysBetween('2026-01-01', '2026-01-03'), 2);
});

test('every result in every family carries an innocent explanation and a next step, and fired matches status', () => {
  for (const s of CATALOGUE_SCENARIOS) {
    const all = [
      ...estateChecks(s.estate, T), ...withdrawalChecks(s.withdrawal), ...applicationChecks(s.application, T),
      ...premiumDiversionChecks(s.premium), ...deceasedIdentityChecks(s.identity), ...unnaturalDeathChecks(s.unnatural), ...paymentSafetyChecks(s.payment),
    ];
    for (const r of all) {
      assert.ok(r.innocent.length > 10, `${s.id}/${r.id} innocent`);
      assert.ok(r.next_step.length > 10, `${s.id}/${r.id} next step`);
      assert.equal(r.fired, r.status === 'lead', `${s.id}/${r.id} fired`);
      assert.equal(r.gap, r.status === 'gap', `${s.id}/${r.id} gap`);
      assert.doesNotMatch(`${r.rule} ${r.detail} ${r.innocent} ${r.next_step}`, /\b(fraudster|scammer|criminal|guilty|fake|forged|forgery|liar)\b/i, `${s.id}/${r.id} wording`);
    }
    assert.equal(summarise(all).automatic_action, false);
  }
});

test('the clean scenario produces no leads in any family', () => {
  const all = [
    ...estateChecks(clean.estate, T), ...withdrawalChecks(clean.withdrawal), ...applicationChecks(clean.application, T),
    ...premiumDiversionChecks(clean.premium), ...deceasedIdentityChecks(clean.identity), ...unnaturalDeathChecks(clean.unnatural), ...paymentSafetyChecks(clean.payment),
  ];
  assert.deepEqual(all.filter((r) => r.status === 'lead').map((r) => r.id), []);
});

// ---------- estate ----------
const estate = (o: Partial<EstateFacts>): EstateFacts => ({ ...clean.estate, letter_type: 'letter_of_executorship', letter_issued_at: '2026-09-20', masters_office: 'Johannesburg', estate_number: '1234/2026', letter_verified_with_master: true, ...o });

test('E1 executor letter dated before death is a priority lead; missing date is a gap; no letter is not applicable', () => {
  assert.equal(byId(estateChecks(estate({ letter_issued_at: '2026-08-30' }), T), 'E1').status, 'lead');
  assert.equal(byId(estateChecks(estate({ letter_issued_at: '2026-08-30' }), T), 'E1').severity, 'priority_review');
  assert.equal(byId(estateChecks(estate({}), T), 'E1').status, 'clear');
  assert.equal(byId(estateChecks(estate({ letter_issued_at: null }), T), 'E1').status, 'gap');
  assert.equal(byId(estateChecks({ ...clean.estate }, T), 'E1').status, 'not_applicable');
});

test('E2 office list is case-insensitive and an unknown office is only a lead', () => {
  assert.equal(byId(estateChecks(estate({ masters_office: 'cape town' }), T), 'E2').status, 'clear');
  assert.equal(byId(estateChecks(estate({ masters_office: 'Atlantis' }), T), 'E2').status, 'lead');
  assert.equal(byId(estateChecks(estate({ masters_office: null }), T), 'E2').status, 'gap');
});

test('E3 estate number: year before death, future year and bad shape are leads', () => {
  assert.equal(byId(estateChecks(estate({ estate_number: '991/2025' }), T), 'E3').status, 'lead');
  assert.equal(byId(estateChecks(estate({ estate_number: '991/2031' }), T), 'E3').status, 'lead');
  assert.equal(byId(estateChecks(estate({ estate_number: 'ABC' }), T), 'E3').status, 'lead');
  assert.equal(byId(estateChecks(estate({ estate_number: '991 / 2026' }), T), 'E3').status, 'clear');
});

test('E4 Letter of Authority boundary at R250,000', () => {
  const at = estateChecks(estate({ letter_type: 'letter_of_authority', declared_estate_value_cents: LETTER_OF_AUTHORITY_LIMIT_CENTS }), T);
  const over = estateChecks(estate({ letter_type: 'letter_of_authority', declared_estate_value_cents: LETTER_OF_AUTHORITY_LIMIT_CENTS + 1 }), T);
  assert.equal(byId(at, 'E4').status, 'clear');
  assert.equal(byId(over, 'E4').status, 'lead');
  assert.equal(byId(estateChecks(estate({}), T), 'E4').status, 'not_applicable');
});

test('E7 an estate late account opened after death is expected, a personal one is a lead', () => {
  assert.equal(byId(estateChecks(estate({ payee_holder: 'estate_late_account', payee_account_opened_at: '2026-09-25' }), T), 'E7').status, 'clear');
  assert.equal(byId(estateChecks(estate({ payee_holder: 'executor', payee_account_opened_at: '2026-09-25' }), T), 'E7').status, 'lead');
});

test('E6 unknown account holder is a data gap, not a clear result', () => {
  assert.equal(byId(estateChecks(estate({ payee_holder: 'unknown' }), T), 'E6').status, 'gap');
});

test('E10 bank change at exactly 168 hours after death notice is a lead; 169 is not', () => {
  assert.equal(byId(estateChecks(estate({ bank_change_hours_after_death_notice: 168 }), T), 'E10').status, 'lead');
  assert.equal(byId(estateChecks(estate({ bank_change_hours_after_death_notice: 169 }), T), 'E10').status, 'clear');
});

// ---------- withdrawals ----------
const wd = (o: Partial<WithdrawalFacts>): WithdrawalFacts => ({ ...clean.withdrawal, requested_at: '2026-10-10T10:00:00Z', payee_account_opened_at: '2018-01-01', ...o });

test('no withdrawal requested: every withdrawal rule is not applicable', () => {
  assert.ok(withdrawalChecks(clean.withdrawal).every((r) => r.status === 'not_applicable'));
  assert.equal(withdrawalChecks(clean.withdrawal).length, 7);
});

test('W1 withdrawal after the owner died is a priority lead', () => {
  const r = byId(withdrawalChecks(wd({ owner_reported_deceased: true, policy_owner_date_of_death: '2026-10-01' })), 'W1');
  assert.equal(r.status, 'lead');
  assert.equal(r.severity, 'priority_review');
  assert.equal(byId(withdrawalChecks(wd({ owner_reported_deceased: null })), 'W1').status, 'gap');
});

test('W3 SIM swap boundary at 72 hours', () => {
  assert.equal(byId(withdrawalChecks(wd({ sim_swap_at: '2026-10-07T10:00:00Z' })), 'W3').status, 'lead');
  assert.equal(byId(withdrawalChecks(wd({ sim_swap_at: '2026-10-07T09:00:00Z' })), 'W3').status, 'clear');
});

test('W5 80% of fund on first withdrawal', () => {
  assert.equal(byId(withdrawalChecks(wd({ amount_cents: 80, fund_value_cents: 100, first_withdrawal: true })), 'W5').status, 'lead');
  assert.equal(byId(withdrawalChecks(wd({ amount_cents: 79, fund_value_cents: 100, first_withdrawal: true })), 'W5').status, 'clear');
  assert.equal(byId(withdrawalChecks(wd({ amount_cents: 90, fund_value_cents: 100, first_withdrawal: false })), 'W5').status, 'clear');
});

// ---------- applications ----------
const app = (o: Partial<ApplicationFacts>): ApplicationFacts => ({ ...clean.application, ...o });

test('saIdDateOfBirth reads YYMMDD with the right century and rejects impossible dates', () => {
  assert.equal(saIdDateOfBirth('6001015009088', T), '1960-01-01');
  assert.equal(saIdDateOfBirth('0502295009089', T), null); // 29 Feb 2005 does not exist
  assert.equal(saIdDateOfBirth('0101015009089', T), '2001-01-01');
  assert.equal(saIdDateOfBirth('123', T), null);
});

test('A1 and A2: check digit and date of birth consistency', () => {
  assert.equal(byId(applicationChecks(app({}), T), 'A1').status, 'clear');
  assert.equal(byId(applicationChecks(app({ id_number: '6001015009087' }), T), 'A1').status, 'lead');
  assert.equal(byId(applicationChecks(app({ declared_date_of_birth: '1960-10-01' }), T), 'A2').status, 'lead');
  assert.equal(byId(applicationChecks(app({ id_number: null }), T), 'A2').status, 'gap');
});

test('A3 undeclared earlier diagnosis is a lead only when the product asks health questions', () => {
  const ev = { evidence_conditions: [{ condition: 'Diabetes', diagnosed_at: '2020-01-01' }] };
  assert.equal(byId(applicationChecks(app({ ...ev, product_asks_health_questions: false }), T), 'A3').status, 'not_applicable');
  assert.equal(byId(applicationChecks(app({ ...ev, product_asks_health_questions: true }), T), 'A3').status, 'lead');
  assert.equal(byId(applicationChecks(app({ ...ev, product_asks_health_questions: true, declared_conditions: ['diabetes'] }), T), 'A3').status, 'clear');
  // Diagnosed after the application: not a non-disclosure.
  assert.equal(byId(applicationChecks(app({ evidence_conditions: [{ condition: 'Diabetes', diagnosed_at: '2024-01-01' }], product_asks_health_questions: true }), T), 'A3').status, 'clear');
});

test('A5 income: evidence under half of declared, or cover above 20x annual income', () => {
  assert.equal(byId(applicationChecks(app({ declared_monthly_income_cents: 100, evidence_monthly_income_cents: 49, sum_assured_cents: 1000 }), T), 'A5').status, 'lead');
  assert.equal(byId(applicationChecks(app({ declared_monthly_income_cents: 100, evidence_monthly_income_cents: 50, sum_assured_cents: 24_000 }), T), 'A5').status, 'clear');
  assert.equal(byId(applicationChecks(app({ declared_monthly_income_cents: 100, evidence_monthly_income_cents: 100, sum_assured_cents: 24_001 }), T), 'A5').status, 'lead');
});

test('premium diversion: shortfall and complaints, with a data gap when the ledger is missing', () => {
  const s = CATALOGUE_SCENARIOS.find((x) => x.id === 'premium')!;
  const r = premiumDiversionChecks(s.premium);
  assert.equal(byId(r, 'PD1').status, 'lead');
  assert.match(byId(r, 'PD1').detail, /R9.?300/);
  assert.equal(byId(r, 'PD4').status, 'gap');
  assert.equal(byId(premiumDiversionChecks({ ...s.premium, insurer_received_premiums_cents: null }), 'PD1').status, 'gap');
  assert.equal(byId(premiumDiversionChecks({ ...s.premium, policyholder_paid_but_arrears_count: 1 }), 'PD2').status, 'clear');
});

// ---------- deceased identity and unnatural death ----------
const idf = (o: Partial<DeceasedIdentityFacts>): DeceasedIdentityFacts => ({ ...clean.identity, ...o });

test('B1 and B3: release before registration, intake before death (1 hour tolerance)', () => {
  assert.equal(byId(deceasedIdentityChecks(idf({ body_released_at: '2026-09-03T09:00:00Z' })), 'B1').status, 'lead');
  assert.equal(byId(deceasedIdentityChecks(idf({ mortuary_intake_at: '2026-09-02T03:45:00Z' })), 'B3').status, 'clear');
  assert.equal(byId(deceasedIdentityChecks(idf({ mortuary_intake_at: '2026-09-02T03:00:00Z' })), 'B3').status, 'lead');
});

test('B6 to B8: identification never uses faces; a reviewer note is a data gap, not a lead', () => {
  assert.equal(byId(deceasedIdentityChecks(idf({ identification_method: 'family_visual', identified_by_claimant_only: true })), 'B6').status, 'lead');
  assert.equal(byId(deceasedIdentityChecks(idf({ identification_method: 'unknown' })), 'B6').status, 'gap');
  assert.equal(byId(deceasedIdentityChecks(idf({ dha_fingerprint_result: 'not_done' })), 'B7').status, 'gap');
  const b8 = byId(deceasedIdentityChecks(idf({ deceased_id_photo_inconsistency_noted: true })), 'B8');
  assert.equal(b8.status, 'gap');
  assert.match(b8.next_step, /never compares faces/);
});

const ud = (o: Partial<UnnaturalDeathFacts>): UnnaturalDeathFacts => ({ ...clean.unnatural, ...o });

test('unnatural death: case number, certificate vs police report, suicide exclusion', () => {
  assert.equal(byId(unnaturalDeathChecks(ud({ manner_on_certificate: 'accident' })), 'U1').status, 'lead');
  assert.equal(byId(unnaturalDeathChecks(ud({ manner_on_certificate: 'accident', police_case_number: 'CAS 12/10/2026' })), 'U1').status, 'clear');
  assert.equal(byId(unnaturalDeathChecks(ud({ police_report_says_accident_or_violence: true })), 'U3').status, 'lead');
  assert.equal(byId(unnaturalDeathChecks(ud({ manner_on_certificate: 'suicide', policy_age_days: 100, suicide_exclusion_days: 730 })), 'U6').status, 'lead');
  assert.equal(byId(unnaturalDeathChecks(ud({ manner_on_certificate: 'suicide', policy_age_days: 800, suicide_exclusion_days: 730 })), 'U6').status, 'clear');
  assert.equal(byId(unnaturalDeathChecks(ud({ manner_on_certificate: 'suicide', suicide_exclusion_days: null })), 'U6').status, 'gap');
});

test('PPR 2A.7.2/2A.7.3: funeral and microinsurance cap the suicide exclusion at 365 days; standard life keeps its wording', () => {
  assert.equal(STATUTORY_SUICIDE_CAP_DAYS, 365);
  assert.equal(effectiveSuicideExclusionDays(null, 'funeral').days, null);
  assert.equal(effectiveSuicideExclusionDays(730, 'funeral').days, 365);
  assert.equal(effectiveSuicideExclusionDays(730, 'microinsurance').days, 365);
  assert.equal(effectiveSuicideExclusionDays(730, 'life').days, 730);
  assert.equal(effectiveSuicideExclusionDays(300, 'funeral').days, 300);
  assert.equal(effectiveSuicideExclusionDays(730, 'funeral').overCap, true);
  assert.equal(effectiveSuicideExclusionDays(730, 'life').overCap, false);

  const run = (o: Partial<UnnaturalDeathFacts>) => unnaturalDeathChecks(ud(o));
  // Funeral, wording 730, policy 400 days old: without the cap U6 leads (400<730);
  // with the 365-day cap the exclusion has ended, and U8 flags the wording.
  const funeralOverCap = run({ manner_on_certificate: 'suicide', policy_age_days: 400, suicide_exclusion_days: 730, product_class: 'funeral' });
  assert.equal(byId(funeralOverCap, 'U6').status, 'clear');
  assert.equal(byId(funeralOverCap, 'U8').status, 'lead');
  assert.match(byId(funeralOverCap, 'U8').detail, /capped at 365/);
  // Wording within the cap: no compliance flag.
  const withinCap = run({ manner_on_certificate: 'suicide', policy_age_days: 400, suicide_exclusion_days: 365, product_class: 'funeral' });
  assert.equal(byId(withinCap, 'U6').status, 'clear');
  assert.equal(byId(withinCap, 'U8').status, 'clear');
  // Microinsurance: inside the capped window still leads; 500-day wording flagged.
  const micro = run({ manner_on_certificate: 'suicide', policy_age_days: 100, suicide_exclusion_days: 500, product_class: 'microinsurance' });
  assert.equal(byId(micro, 'U6').status, 'lead');
  assert.equal(byId(micro, 'U8').status, 'lead');
  // Standard underwritten life: configured 730-day wording applies unchanged, no flag.
  const life = run({ manner_on_certificate: 'suicide', policy_age_days: 400, suicide_exclusion_days: 730, product_class: 'life' });
  assert.equal(byId(life, 'U6').status, 'lead');
  assert.equal(byId(life, 'U8').status, 'not_applicable');
});

test('A9: employer Sections G and H are N/A on individual or retail policies and never counted missing', () => {
  const run = (o: Partial<ApplicationFacts>) => applicationChecks(app(o), T);
  // Retail: not applicable — never a lead, never a gap, even with a captured flag.
  assert.equal(byId(run({ policy_channel: 'individual_retail', employer_sections_g_h_present: null }), 'A9').status, 'not_applicable');
  assert.equal(byId(run({ policy_channel: 'individual_retail', employer_sections_g_h_present: false }), 'A9').status, 'not_applicable');
  // Group application with the sections on file: clear.
  assert.equal(byId(run({ policy_channel: 'group_employer', employer_sections_g_h_present: true }), 'A9').status, 'clear');
  // Group application without them: lead naming the sections.
  const groupMissing = byId(run({ policy_channel: 'group_employer', employer_sections_g_h_present: false }), 'A9');
  assert.equal(groupMissing.status, 'lead');
  assert.match(groupMissing.detail, /Sections G and H/);
  // Unknown channel: an honest gap, still never a lead.
  assert.equal(byId(run({ policy_channel: null }), 'A9').status, 'gap');
});

test('U9: a fatal accident with only a traffic AR reference leads; a CAS docket clears', () => {
  const run = (o: Partial<UnnaturalDeathFacts>) => unnaturalDeathChecks(ud(o));
  const ar = run({ manner_on_certificate: 'accident', police_case_number: 'AR 12/10/2026' });
  const u9 = byId(ar, 'U9');
  assert.equal(u9.status, 'lead');
  assert.match(u9.detail, /AR 12\/10\/2026/);
  assert.match(u9.next_step, /CAS docket/);
  assert.match(u9.next_step, /DHA-1663 Section C/);
  assert.equal(byId(run({ manner_on_certificate: 'accident', police_case_number: 'CAS 12/10/2026' }), 'U9').status, 'clear');
  assert.equal(byId(run({ manner_on_certificate: 'accident', police_case_number: null }), 'U9').status, 'not_applicable');
  assert.equal(byId(run({ manner_on_certificate: 'suicide', police_case_number: 'AR 1/1/2026' }), 'U9').status, 'not_applicable');
  assert.equal(byId(run({ manner_on_certificate: 'accident', police_case_number: 'INQ 4/2026' }), 'U9').status, 'not_applicable');
  // U1 only checks presence, so an AR reference still satisfies it; U9 judges the type.
  assert.equal(byId(ar, 'U1').status, 'clear');
});

test('E12: Letters of Executorship demanded only where the estate is claimant or payee; direct beneficiary payouts never', () => {
  const run = (o: Partial<EstateFacts>) => estateChecks({ ...clean.estate, ...o }, T);
  // Direct nominated-beneficiary payout: never demanded.
  const direct = byId(run({}), 'E12');
  assert.equal(direct.status, 'not_applicable');
  assert.match(direct.detail, /not required/);
  // Estate claimant or estate payee without a grant: lead.
  assert.equal(byId(run({ claimant_role: 'executor', payee_holder: 'estate_late_account', letter_type: 'none' }), 'E12').status, 'lead');
  // Same with a grant on file: clear.
  assert.equal(byId(run({ claimant_role: 'executor', payee_holder: 'estate_late_account', letter_type: 'letter_of_executorship' }), 'E12').status, 'clear');
  // Neither side is the estate: not applicable.
  assert.equal(byId(run({ claimant_role: 'nominated_beneficiary', payee_holder: 'third_party', letter_type: 'none' }), 'E12').status, 'not_applicable');
  // Unknown role and payee: honest gap.
  assert.equal(byId(run({ claimant_role: null, payee_holder: null }), 'E12').status, 'gap');
  // An executor claiming a beneficiary-nominated policy still needs the grant; E5 flags the conflict.
  const mixed = run({ claimant_role: 'executor', payee_holder: 'executor', letter_type: 'none', policy_has_nominated_beneficiary: true });
  assert.equal(byId(mixed, 'E12').status, 'lead');
  assert.equal(byId(mixed, 'E5').status, 'lead');
});

// ---------- payment safety ----------
const pay = (o: Partial<PaymentSafetyFacts>): PaymentSafetyFacts => ({ ...clean.payment, ...o });

test('callbackIsIndependent: claim-pack and claimant numbers are never independent; a recent change is not either', () => {
  assert.equal(callbackIsIndependent({ purpose: 'x', number_source: 'claim_pack', number_changed_at: null }, '2026-09-06').independent, false);
  assert.equal(callbackIsIndependent({ purpose: 'x', number_source: 'claimant_supplied', number_changed_at: null }, '2026-09-06').independent, false);
  assert.equal(callbackIsIndependent({ purpose: 'x', number_source: 'published_directory', number_changed_at: null }, '2026-09-06').independent, true);
  assert.equal(callbackIsIndependent({ purpose: 'x', number_source: 'policy_record_before_claim', number_changed_at: '2026-08-20' }, '2026-09-06').independent, false);
  assert.equal(callbackIsIndependent({ purpose: 'x', number_source: 'policy_record_before_claim', number_changed_at: '2026-07-01' }, '2026-09-06').independent, true);
});

test('C1 no callback planned is a data gap', () => {
  assert.equal(byId(paymentSafetyChecks(pay({ callbacks: [] })), 'C1').status, 'gap');
});

test('C2 OTP to a recently swapped SIM is a priority lead; no OTP is not applicable', () => {
  const r = byId(paymentSafetyChecks(pay({ otp_sent_at: '2026-09-10T10:00:00Z', otp_number_sim_swap_at: '2026-09-09T10:00:00Z' })), 'C2');
  assert.equal(r.status, 'lead');
  assert.equal(r.severity, 'priority_review');
  assert.equal(byId(paymentSafetyChecks(pay({})), 'C2').status, 'not_applicable');
});

test('P5 bank change after lodgement is a lead; before lodgement is left to the SIM and timeline rules', () => {
  assert.equal(byId(paymentSafetyChecks(pay({ bank_changed_at: '2026-09-06T12:00:00Z' })), 'P5').status, 'lead');
  assert.equal(byId(paymentSafetyChecks(pay({ bank_changed_at: '2026-09-01T12:00:00Z' })), 'P5').status, 'clear');
});

test('BD1 beneficiary change after the claim is priority; within 90 days before is review; older is clear', () => {
  const after = byId(paymentSafetyChecks(pay({ beneficiary_changed_at: '2026-09-07' })), 'BD1');
  assert.equal(after.status, 'lead'); assert.equal(after.severity, 'priority_review');
  const before = byId(paymentSafetyChecks(pay({ beneficiary_changed_at: '2026-07-01' })), 'BD1');
  assert.equal(before.status, 'lead'); assert.equal(before.severity, 'review');
  assert.equal(byId(paymentSafetyChecks(pay({ beneficiary_changed_at: '2026-01-01' })), 'BD1').status, 'clear');
});

test('each non-clean scenario has leads in its headline family', () => {
  const s = (id: string) => CATALOGUE_SCENARIOS.find((x) => x.id === id)!;
  assert.ok(summarise(estateChecks(s('estate').estate, T)).leads >= 8);
  assert.ok(summarise(deceasedIdentityChecks(s('identity').identity)).leads >= 5);
  assert.ok(summarise(paymentSafetyChecks(s('payment').payment)).leads >= 8);
  assert.ok(summarise(premiumDiversionChecks(s('premium').premium)).leads >= 4);
});
