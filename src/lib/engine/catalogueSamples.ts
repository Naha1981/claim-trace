// Fictional scenarios for the catalogue checks screen. No real people,
// policies, accounts, mortuaries or estates. Each scenario fills every check
// family so the screen shows leads, clear results, data gaps and
// not-applicable rows side by side.

import type { EstateFacts, WithdrawalFacts } from './estateRules';
import type { ApplicationFacts, PremiumFacts } from './applicationRules';
import type { DeceasedIdentityFacts, UnnaturalDeathFacts } from './deceasedIdentityRules';
import type { PaymentSafetyFacts } from './paymentSafetyRules';
import type { TimelineEvent } from './timelineEngine';
import type { AgentQualityFacts } from './integrityScores';
import { syntheticValidSaId } from './syntheticSaId';

export interface CatalogueScenario {
  id: string;
  title: string;
  summary: string;
  estate: EstateFacts;
  withdrawal: WithdrawalFacts;
  application: ApplicationFacts;
  premium: PremiumFacts;
  identity: DeceasedIdentityFacts;
  unnatural: UnnaturalDeathFacts;
  payment: PaymentSafetyFacts;
  timeline: TimelineEvent[];
  agent: AgentQualityFacts;
}

// A fictional SA ID number (1 Jan 1960). The clean sample must pass the check-digit rule (A1), so the
// check digit is computed at run time; no checksum-valid number is stored in the repository.
const SAMPLE_ID = syntheticValidSaId('600101500908');

const CLEAN_ESTATE: EstateFacts = {
  date_of_death: '2026-09-02', letter_type: 'none', letter_issued_at: null, masters_office: null, estate_number: null,
  declared_estate_value_cents: null, letter_verified_with_master: null, claimant_role: 'nominated_beneficiary',
  policy_has_nominated_beneficiary: true, payee_holder: 'nominated_beneficiary', payee_account_opened_at: '2019-04-11',
  same_letter_on_other_claims: 0, executor_contact_on_other_claims: 0, bank_change_hours_after_death_notice: null,
};
const CLEAN_WITHDRAWAL: WithdrawalFacts = {
  requested_at: null, policy_owner_date_of_death: null, owner_reported_deceased: false, contact_details_changed_at: null,
  sim_swap_at: null, payee_account_opened_at: '2019-04-11', payee_is_policy_owner: true, amount_cents: 0, fund_value_cents: 1,
  first_withdrawal: false, new_channel_or_device: false, identity_verified_by_callback: true,
};
const CLEAN_APPLICATION: ApplicationFacts = {
  application_date: '2021-03-01', product_asks_health_questions: false, id_number: SAMPLE_ID, declared_date_of_birth: '1960-01-01',
  declared_conditions: [], evidence_conditions: [], declared_smoker: null, evidence_smoker_before_application: null,
  declared_monthly_income_cents: 1_200_000, evidence_monthly_income_cents: 1_150_000, sum_assured_cents: 3_000_000,
  declared_occupation_class: 'class_2_light_manual', evidence_occupation_class_at_application: 'class_2_light_manual',
  id_linked_to_other_names: 0, application_signature_matches_on_agent_book: 0,
};
const CLEAN_PREMIUM: PremiumFacts = {
  agent_id: 'AGT-0141', receipted_premiums_cents: 4_200_000, insurer_received_premiums_cents: 4_200_000,
  policyholder_paid_but_arrears_count: 0, collections_to_unapproved_account: 0, debit_orders_from_agent_linked_account: 0,
  lapses_after_non_allocation_complaint: 0,
};
const CLEAN_IDENTITY: DeceasedIdentityFacts = {
  date_of_death: '2026-09-02T04:30:00Z', death_registered_at: '2026-09-03T10:00:00Z', burial_order_issued_at: '2026-09-03T10:05:00Z',
  body_released_at: '2026-09-05T08:00:00Z', mortuary_intake_at: '2026-09-02T07:00:00Z', mortuary_intake_name_matches_policy: true,
  mortuary_intake_recorded_as_unidentified: false, identification_method: 'fingerprint_dha', identified_by_claimant_only: false,
  dha_fingerprint_result: 'match', deceased_id_photo_inconsistency_noted: false, policy_life_activity_after_death: 0, place_of_death: 'hospital',
};
const CLEAN_UNNATURAL: UnnaturalDeathFacts = {
  manner_on_certificate: 'natural', policy_has_accidental_benefit: false, accidental_benefit_claimed: false, police_case_number: null,
  forensic_post_mortem_report: null, certifier_type: 'medical_practitioner', police_report_says_accident_or_violence: false,
  policy_age_days: 2010, suicide_exclusion_days: 730, policy_product_category: 'underwritten_life', policy_inception_date: '2021-03-01', date_of_death: '2026-09-02', cover_increased_days_before_death: null,
};
const CLEAN_PAYMENT: PaymentSafetyFacts = {
  claim_lodged_at: '2026-09-06T09:00:00Z',
  callbacks: [{ purpose: 'Confirm bank details with the beneficiary', number_source: 'policy_record_before_claim', number_changed_at: '2021-03-01' }],
  otp_sent_to_number_changed_at: null, otp_number_sim_swap_at: null, otp_sent_at: null, otp_used_as_sole_confirmation: null,
  bank_changed_at: null, bank_change_confirmed_by_independent_callback: null, beneficiary_changed_at: null, beneficiary_change_channel: null,
  new_beneficiary_linked_to_agent_or_parlour: null, new_beneficiary_shares_bank_with_other_claims: null,
};
const CLEAN_AGENT: AgentQualityFacts = {
  agent_id: 'AGT-0141', tenant_id: 'ten_demo',
  early_lapse_rate: 0.08, peer_early_lapse_rate: 0.09, cooling_off_cancel_rate: 0.02, peer_cooling_off_cancel_rate: 0.03,
  replacement_policy_count: 0, unaffordable_premium_count: 0, complaint_rate: 0.01, peer_complaint_rate: 0.012, ombud_complaint_count: 0,
  unreachable_policyholder_rate: 0.04, peer_unreachable_policyholder_rate: 0.05, claim_decline_rate: 0.03, peer_claim_decline_rate: 0.04,
  incomplete_application_rate: 0.05, peer_incomplete_application_rate: 0.06, median_days_sale_to_submission: 2, peer_median_days_sale_to_submission: 2,
  late_banked_premium_count: 0, missing_kyc_count: 0,
};

export const CATALOGUE_SCENARIOS: CatalogueScenario[] = [
  {
    id: 'clean',
    title: 'CLM-2026-01104: straightforward natural death',
    summary: 'Hospital death, fingerprint-confirmed, nominated beneficiary paid to a long-standing account. Expect clear results and a few not-applicable rows.',
    estate: CLEAN_ESTATE, withdrawal: CLEAN_WITHDRAWAL, application: CLEAN_APPLICATION, premium: CLEAN_PREMIUM,
    identity: CLEAN_IDENTITY, unnatural: CLEAN_UNNATURAL, payment: CLEAN_PAYMENT, agent: CLEAN_AGENT,
    timeline: [
      { type: 'policy_issued', at: '2021-03-01', source: 'Policy admin' },
      { type: 'date_of_death', at: '2026-09-02T04:30:00Z', source: 'Death certificate' },
      { type: 'mortuary_intake', at: '2026-09-02T07:00:00Z', source: 'Mortuary register (sample)' },
      { type: 'death_registered', at: '2026-09-03T10:00:00Z', source: 'Home Affairs notice (sample)' },
      { type: 'body_released', at: '2026-09-05T08:00:00Z', source: 'Mortuary register (sample)' },
      { type: 'claim_lodged', at: '2026-09-06T09:00:00Z', source: 'Claims system' },
    ],
  },
  {
    id: 'estate',
    title: 'CLM-2026-01217: executor letter and a new account',
    summary: 'An "executor" claims a benefit that names a beneficiary. The letter predates the death and the payee account is a third party\u2019s.',
    estate: {
      date_of_death: '2026-08-14', letter_type: 'letter_of_authority', letter_issued_at: '2026-08-09', masters_office: 'Bramley',
      estate_number: '4471/2025', declared_estate_value_cents: 410_000_00, letter_verified_with_master: false, claimant_role: 'executor',
      policy_has_nominated_beneficiary: true, payee_holder: 'third_party', payee_account_opened_at: '2026-08-20',
      same_letter_on_other_claims: 2, executor_contact_on_other_claims: 3, bank_change_hours_after_death_notice: 30,
    },
    withdrawal: {
      requested_at: '2026-08-25', policy_owner_date_of_death: '2026-08-14', owner_reported_deceased: true, contact_details_changed_at: '2026-08-18',
      sim_swap_at: null, payee_account_opened_at: '2026-08-20', payee_is_policy_owner: false, amount_cents: 18_500_000, fund_value_cents: 19_000_000,
      first_withdrawal: true, new_channel_or_device: true, identity_verified_by_callback: false,
    },
    application: CLEAN_APPLICATION, premium: CLEAN_PREMIUM, identity: CLEAN_IDENTITY, unnatural: CLEAN_UNNATURAL,
    payment: {
      ...CLEAN_PAYMENT, claim_lodged_at: '2026-08-21T09:00:00Z',
      callbacks: [{ purpose: 'Confirm the executor', number_source: 'claim_pack', number_changed_at: null }],
      bank_changed_at: '2026-08-22T15:00:00Z', bank_change_confirmed_by_independent_callback: false,
    },
    agent: CLEAN_AGENT,
    timeline: [
      { type: 'policy_issued', at: '2019-06-01', source: 'Policy admin' },
      { type: 'executor_letter_issued', at: '2026-08-09', source: 'Letter of Authority (sample)' },
      { type: 'date_of_death', at: '2026-08-14', source: 'Death certificate' },
      { type: 'contact_changed', at: '2026-08-18', source: 'Policy admin' },
      { type: 'claim_lodged', at: '2026-08-21T09:00:00Z', source: 'Claims system' },
      { type: 'bank_changed', at: '2026-08-22T15:00:00Z', source: 'Policy admin' },
      { type: 'payment_released', at: '2026-08-23T08:00:00Z', source: 'Payments (sample, not released)' },
    ],
  },
  {
    id: 'identity',
    title: 'CLM-2026-01309: body released before registration',
    summary: 'Body received unidentified, released before registration, identified only by the claimant. Fingerprint check not done, so that row is a data gap.',
    estate: CLEAN_ESTATE, withdrawal: CLEAN_WITHDRAWAL, application: CLEAN_APPLICATION, premium: CLEAN_PREMIUM,
    identity: {
      date_of_death: '2026-10-11T22:00:00Z', death_registered_at: '2026-10-16T09:00:00Z', burial_order_issued_at: null,
      body_released_at: '2026-10-14T07:30:00Z', mortuary_intake_at: '2026-10-11T19:00:00Z', mortuary_intake_name_matches_policy: false,
      mortuary_intake_recorded_as_unidentified: true, identification_method: 'family_visual', identified_by_claimant_only: true,
      dha_fingerprint_result: 'not_done', deceased_id_photo_inconsistency_noted: null, policy_life_activity_after_death: 2, place_of_death: 'mortuary_direct',
    },
    unnatural: {
      manner_on_certificate: 'natural', policy_has_accidental_benefit: true, accidental_benefit_claimed: true, police_case_number: null,
      forensic_post_mortem_report: null, certifier_type: 'medical_practitioner', police_report_says_accident_or_violence: true,
      policy_age_days: 70, suicide_exclusion_days: 730, policy_product_category: 'underwritten_life', policy_inception_date: '2026-08-02', date_of_death: '2026-10-11', cover_increased_days_before_death: 21,
    },
    payment: CLEAN_PAYMENT, agent: CLEAN_AGENT,
    timeline: [
      { type: 'policy_issued', at: '2026-08-02', source: 'Policy admin' },
      { type: 'cover_increased', at: '2026-09-20', source: 'Policy admin' },
      { type: 'mortuary_intake', at: '2026-10-11T19:00:00Z', source: 'Mortuary register (sample)' },
      { type: 'date_of_death', at: '2026-10-11T22:00:00Z', source: 'Death certificate' },
      { type: 'body_released', at: '2026-10-14T07:30:00Z', source: 'Mortuary register (sample)' },
      { type: 'death_registered', at: '2026-10-16T09:00:00Z', source: 'Home Affairs notice (sample)' },
      { type: 'premium_paid', at: '2026-10-25', source: 'Cash receipt (sample)' },
      { type: 'claim_lodged', at: '2026-10-27T09:00:00Z', source: 'Claims system' },
    ],
  },
  {
    id: 'payment',
    title: 'CLM-2026-01422: PIN after a SIM swap, beneficiary changed',
    summary: 'The beneficiary was changed by phone after the claim, a PIN went to a freshly swapped SIM, and the callback number came from the claim pack.',
    estate: CLEAN_ESTATE, withdrawal: CLEAN_WITHDRAWAL, premium: CLEAN_PREMIUM, identity: CLEAN_IDENTITY, unnatural: CLEAN_UNNATURAL,
    application: {
      ...CLEAN_APPLICATION, product_asks_health_questions: true, application_date: '2025-11-03', declared_date_of_birth: '1960-10-01',
      declared_conditions: [], evidence_conditions: [{ condition: 'Hypertension', diagnosed_at: '2023-05-12' }],
      declared_smoker: false, evidence_smoker_before_application: true, declared_monthly_income_cents: 2_500_000,
      evidence_monthly_income_cents: 900_000, sum_assured_cents: 80_000_000, id_linked_to_other_names: null,
    },
    payment: {
      claim_lodged_at: '2026-11-02T09:00:00Z',
      callbacks: [
        { purpose: 'Confirm bank details with the beneficiary', number_source: 'claimant_supplied', number_changed_at: null },
        { purpose: 'Confirm the death with the hospital', number_source: 'published_directory', number_changed_at: null },
      ],
      otp_sent_to_number_changed_at: '2026-10-29T10:00:00Z', otp_number_sim_swap_at: '2026-11-03T08:00:00Z', otp_sent_at: '2026-11-04T09:00:00Z',
      otp_used_as_sole_confirmation: true, bank_changed_at: '2026-11-04T09:20:00Z', bank_change_confirmed_by_independent_callback: false,
      beneficiary_changed_at: '2026-11-03T12:00:00Z', beneficiary_change_channel: 'call_centre',
      new_beneficiary_linked_to_agent_or_parlour: true, new_beneficiary_shares_bank_with_other_claims: 1,
    },
    agent: {
      ...CLEAN_AGENT, agent_id: 'AGT-0388', early_lapse_rate: 0.31, replacement_policy_count: 4, complaint_rate: 0.05, ombud_complaint_count: 1,
      incomplete_application_rate: undefined, peer_incomplete_application_rate: undefined, median_days_sale_to_submission: undefined,
      late_banked_premium_count: undefined, missing_kyc_count: undefined,
    },
    timeline: [
      { type: 'policy_issued', at: '2025-11-03', source: 'Policy admin' },
      { type: 'contact_changed', at: '2026-10-29T10:00:00Z', source: 'Policy admin' },
      { type: 'date_of_death', at: '2026-10-30', source: 'Death certificate' },
      { type: 'claim_lodged', at: '2026-11-02T09:00:00Z', source: 'Claims system' },
      { type: 'sim_swap', at: '2026-11-03T08:00:00Z', source: 'Telco signal (sample)' },
      { type: 'beneficiary_changed', at: '2026-11-03T12:00:00Z', source: 'Call centre log' },
      { type: 'otp_sent', at: '2026-11-04T09:00:00Z', source: 'OTP gateway (sample)' },
      { type: 'bank_changed', at: '2026-11-04T09:20:00Z', source: 'Policy admin' },
    ],
  },
  {
    id: 'premium',
    title: 'AGT-0517: receipts that never reached the insurer',
    summary: 'Cash receipts exceed premiums received; customers say they paid; one collection account is not on the approved list.',
    estate: CLEAN_ESTATE, withdrawal: CLEAN_WITHDRAWAL, application: CLEAN_APPLICATION, identity: CLEAN_IDENTITY, unnatural: CLEAN_UNNATURAL, payment: CLEAN_PAYMENT,
    premium: {
      agent_id: 'AGT-0517', receipted_premiums_cents: 6_840_000, insurer_received_premiums_cents: 5_910_000,
      policyholder_paid_but_arrears_count: 5, collections_to_unapproved_account: 3, debit_orders_from_agent_linked_account: null,
      lapses_after_non_allocation_complaint: 2,
    },
    agent: {
      ...CLEAN_AGENT, agent_id: 'AGT-0517', complaint_rate: 0.06, ombud_complaint_count: 2, unreachable_policyholder_rate: 0.22,
      late_banked_premium_count: 9, median_days_sale_to_submission: 9,
    },
    timeline: [],
  },
];
