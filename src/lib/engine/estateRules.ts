// Deceased-estate, executor-letter and withdrawal/disinvestment checks.
// ASISA groups deceased-estate fraud under dishonest claims and under
// fraudulent withdrawals/disinvestments (impersonated executors, fabricated
// letters of executorship, accounts opened in beneficiaries' names).
//
// Fictional inputs in this build. Every result is a lead for a named person;
// unknown inputs are data gaps. Nothing here can hold, decline or pay.
// Legal thresholds are review aids, not legal advice: counsel confirms them.

import { type CheckResult, check, clear, daysBetween, gap, hoursBetween, lead, notApplicable } from './checkResult';

/**
 * Administration of Estates Act 66 of 1965, s18(3): for estates up to this
 * value the Master may dispense with letters of executorship and issue a
 * Letter of Authority instead. Review aid only; counsel confirms the current figure.
 */
export const LETTER_OF_AUTHORITY_LIMIT_CENTS = 250_000_00;

/**
 * Sample list of Master of the High Court office names used to spot an
 * unfamiliar issuing office. Confirm against the Department of Justice list
 * before relying on it; an unlisted name is only a reason to verify.
 */
export const MASTERS_OFFICES_SAMPLE = [
  'Bhisho', 'Bloemfontein', 'Cape Town', 'Durban', 'Gqeberha', 'Johannesburg', 'Kimberley', 'Mahikeng',
  'Makhanda', 'Mbombela', 'Mthatha', 'Pietermaritzburg', 'Polokwane', 'Pretoria', 'Thohoyandou',
] as const;

export type LetterType = 'letter_of_executorship' | 'letter_of_authority' | 'none';
export type PayeeHolder = 'estate_late_account' | 'executor' | 'nominated_beneficiary' | 'third_party' | 'unknown';

export interface EstateFacts {
  date_of_death: string | null;
  letter_type: LetterType | null;
  letter_issued_at: string | null;
  masters_office: string | null;
  estate_number: string | null; // usually number/year, e.g. 1234/2026
  declared_estate_value_cents: number | null;
  letter_verified_with_master: boolean | null;
  claimant_role: 'executor' | 'nominated_beneficiary' | 'other' | null;
  policy_has_nominated_beneficiary: boolean | null;
  payee_holder: PayeeHolder | null;
  payee_account_opened_at: string | null;
  same_letter_on_other_claims: number | null; // same letter hash on unrelated claims
  executor_contact_on_other_claims: number | null; // executor phone/email on unrelated claims
  bank_change_hours_after_death_notice: number | null; // null = no change or unknown
}

const VERIFY = 'Verify the letter directly with the issuing Master\u2019s office before any decision.';

export function estateChecks(f: EstateFacts, now = new Date()): CheckResult[] {
  const out: CheckResult[] = [];

  // E1: impossible order.
  const e1 = { id: 'E1', rule: 'Executor letter dated before the date of death', severity: 'priority_review' as const, innocent: 'A typing error in either date is the most common cause.', next_step: 'Ask for a certified copy and check both dates with the Master\u2019s office.' };
  if (!f.letter_type || f.letter_type === 'none') out.push(notApplicable(e1, 'No executor letter on this claim.'));
  else {
    const d = daysBetween(f.date_of_death, f.letter_issued_at);
    out.push(check(e1, d !== null, d !== null && d < 0, d === null ? '' : d < 0 ? `Letter is dated ${Math.abs(Math.round(d))} day(s) before the death` : `Letter dated ${Math.round(d)} day(s) after the death`, 'letter date or date of death missing'));
  }

  // E2: unfamiliar issuing office.
  const e2 = { id: 'E2', rule: 'Issuing Master\u2019s office not on the sample office list', innocent: 'Offices are renamed (for example Port Elizabeth is now Gqeberha) and the list may be out of date.', next_step: VERIFY };
  if (!f.letter_type || f.letter_type === 'none') out.push(notApplicable(e2, 'No executor letter on this claim.'));
  else if (!f.masters_office) out.push(gap(e2, 'issuing office not captured'));
  else {
    const known = MASTERS_OFFICES_SAMPLE.some((o) => o.toLowerCase() === f.masters_office!.trim().toLowerCase());
    out.push(known ? clear(e2, `${f.masters_office} is on the sample list`) : lead(e2, `"${f.masters_office}" is not on the sample list`));
  }

  // E3: estate number shape and year.
  const e3 = { id: 'E3', rule: 'Estate number year earlier than the year of death, or unusual format', innocent: 'Offices format estate numbers differently and capture errors are common.', next_step: VERIFY };
  if (!f.letter_type || f.letter_type === 'none') out.push(notApplicable(e3, 'No executor letter on this claim.'));
  else if (!f.estate_number) out.push(gap(e3, 'estate number not captured'));
  else {
    const m = /^\s*[A-Za-z]{0,4}\s*\d{1,6}\s*\/\s*(\d{4})\s*$/.exec(f.estate_number);
    const deathYear = f.date_of_death ? new Date(f.date_of_death).getUTCFullYear() : null;
    if (!m) out.push(lead(e3, `"${f.estate_number}" does not look like number/year`));
    else {
      const year = Number(m[1]);
      if (deathYear === null) out.push(gap(e3, 'date of death missing'));
      else if (year < deathYear) out.push(lead(e3, `Estate year ${year} is before the year of death ${deathYear}`));
      else if (year > now.getUTCFullYear()) out.push(lead(e3, `Estate year ${year} is in the future`));
      else out.push(clear(e3, `Estate year ${year} fits the date of death`));
    }
  }

  // E4: Letter of Authority for an estate declared above the s18(3) limit.
  const e4 = { id: 'E4', rule: 'Letter of Authority for an estate declared above R250,000', innocent: 'A declared value may wrongly include a policy paid straight to a nominated beneficiary, which is not estate property.', next_step: 'Ask the executor for the inventory lodged with the Master; let counsel confirm the threshold.' };
  if (f.letter_type !== 'letter_of_authority') out.push(notApplicable(e4, 'No Letter of Authority on this claim.'));
  else out.push(check(e4, f.declared_estate_value_cents !== null, (f.declared_estate_value_cents ?? 0) > LETTER_OF_AUTHORITY_LIMIT_CENTS, `Declared estate R${((f.declared_estate_value_cents ?? 0) / 100).toLocaleString('en-ZA')}`, 'declared estate value missing'));

  // E5: executor claims a benefit that is payable to a nominated beneficiary.
  const e5 = { id: 'E5', rule: 'Executor claims a benefit payable to a nominated beneficiary', innocent: 'The nominated beneficiary may have died first, so the benefit falls into the estate.', next_step: 'Confirm whether the nominated beneficiary is alive and contactable on the number on file.' };
  if (f.claimant_role === null || f.policy_has_nominated_beneficiary === null) out.push(gap(e5, 'claimant role or nomination not captured'));
  else out.push(f.claimant_role === 'executor' && f.policy_has_nominated_beneficiary ? lead(e5, 'Claim lodged by an executor although the policy names a beneficiary') : clear(e5, 'Claimant role fits the nomination'));

  // E6: payout to a third party.
  const e6 = { id: 'E6', rule: 'Payee account belongs to a third party', severity: 'priority_review' as const, innocent: 'A funeral parlour may be paid directly with the family\u2019s written consent.', next_step: 'Get written payment instructions from the nominated beneficiary or the executor, confirmed on the number on file.' };
  out.push(check(e6, f.payee_holder !== null && f.payee_holder !== 'unknown', f.payee_holder === 'third_party', `Payee: ${(f.payee_holder ?? 'unknown').replace(/_/g, ' ')}`, 'account holder not confirmed'));

  // E7: personal account opened after the death. An estate late account is
  // ALWAYS opened after death, so it never triggers this rule.
  const e7 = { id: 'E7', rule: 'Personal payee account opened after the death', innocent: 'A beneficiary may open a new account to receive the payout, especially if they had none.', next_step: 'Confirm the account holder with an account verification service and a callback on the number on file.' };
  if (f.payee_holder === 'estate_late_account') out.push(clear(e7, 'Estate late account: opening after the death is expected'));
  else {
    const d = daysBetween(f.date_of_death, f.payee_account_opened_at);
    out.push(check(e7, d !== null, d !== null && d > 0, d === null ? '' : d > 0 ? `Opened ${Math.round(d)} day(s) after the death` : 'Opened before the death', 'account opening date or date of death missing'));
  }

  // E8: same letter on other claims.
  const e8 = { id: 'E8', rule: 'Same executor letter (file fingerprint) on unrelated claims', severity: 'priority_review' as const, innocent: 'One executor may legitimately claim several policies for the same estate.', next_step: 'Check whether the other claims are for the same deceased before treating this as a lead.' };
  out.push(check(e8, f.same_letter_on_other_claims !== null, (f.same_letter_on_other_claims ?? 0) > 0, `${f.same_letter_on_other_claims ?? 0} other claim(s)`, 'letter fingerprint not compared'));

  // E9: executor contact details reused.
  const e9 = { id: 'E9', rule: 'Executor phone or email on unrelated claims', innocent: 'Attorneys and trust companies act as executor for many estates.', next_step: 'Check whether the executor is a registered attorney or trust company.' };
  out.push(check(e9, f.executor_contact_on_other_claims !== null, (f.executor_contact_on_other_claims ?? 0) > 0, `${f.executor_contact_on_other_claims ?? 0} other claim(s)`, 'executor contact not compared'));

  // E10: bank details changed soon after the death notice.
  const e10 = { id: 'E10', rule: 'Bank details changed within 7 days after the death was reported', innocent: 'Families update details once they know which account the estate will use.', next_step: 'Call back on the number on file before releasing any payment.' };
  out.push(f.bank_change_hours_after_death_notice === null ? clear(e10, 'No bank-detail change recorded after the death notice') : f.bank_change_hours_after_death_notice <= 168 ? lead(e10, `Changed ${Math.round(f.bank_change_hours_after_death_notice)} hours after the death notice`) : clear(e10, `Changed ${Math.round(f.bank_change_hours_after_death_notice / 24)} days after the death notice`));

  // E11: letter not verified with the Master.
  const e11 = { id: 'E11', rule: 'Executor letter not yet verified with the Master\u2019s office', innocent: 'Verification takes time; an unverified letter is not a bad letter.', next_step: VERIFY };
  if (!f.letter_type || f.letter_type === 'none') out.push(notApplicable(e11, 'No executor letter on this claim.'));
  else if (f.letter_verified_with_master === null) out.push(gap(e11, 'verification status not recorded'));
  else out.push(f.letter_verified_with_master ? clear(e11, 'Verified with the issuing office') : lead(e11, 'Not verified yet'));

  // E12: Letters of Executorship are demanded only where the estate is the
  // claimant or the payee. A valid direct payout to a nominated beneficiary is
  // not estate property and is never asked for a grant.
  const e12 = { id: 'E12', rule: 'Estate claimant or estate payee without a grant letter', innocent: 'A direct payout to a nominated beneficiary needs no grant, and the Master may dispense with a grant for a small estate.', next_step: 'Ask the Master\u2019s office whether a grant or Letter of Authority applies; for a beneficiary payout, confirm the nomination on the policy instead.' };
  const estateClaimant = f.claimant_role === 'executor';
  const estatePayee = f.payee_holder === 'estate_late_account' || f.payee_holder === 'executor';
  const beneficiaryPayout = f.claimant_role === 'nominated_beneficiary' || f.payee_holder === 'nominated_beneficiary';
  if (f.claimant_role === null && f.payee_holder === null) out.push(gap(e12, 'claimant role or payee not captured'));
  else if (beneficiaryPayout && !estateClaimant && !estatePayee) out.push(notApplicable(e12, 'Direct nominated-beneficiary payout: Letters of Executorship are not required.'));
  else if (!estateClaimant && !estatePayee) out.push(notApplicable(e12, 'Neither the claimant nor the payee is the estate.'));
  else if (!f.letter_type || f.letter_type === 'none') out.push(lead(e12, 'Estate claimant or payee but no grant letter on this claim'));
  else out.push(clear(e12, 'Grant letter on file for the estate payee'));

  return out;
}

// ---------- Withdrawals and disinvestments ----------

export interface WithdrawalFacts {
  requested_at: string | null;
  policy_owner_date_of_death: string | null; // null = owner alive or unknown
  owner_reported_deceased: boolean | null;
  contact_details_changed_at: string | null;
  sim_swap_at: string | null;
  payee_account_opened_at: string | null;
  payee_is_policy_owner: boolean | null;
  amount_cents: number | null;
  fund_value_cents: number | null;
  first_withdrawal: boolean | null;
  new_channel_or_device: boolean | null;
  identity_verified_by_callback: boolean | null;
}

const WITHDRAWAL_RULES = [
  { id: 'W1', rule: 'Withdrawal requested on the investment of a policy owner who has died', innocent: 'An executor may be entitled to the funds, with a valid executor letter.' },
  { id: 'W2', rule: 'Withdrawal within 30 days after contact details changed', innocent: 'People update details when they move, and then make plans with their money.' },
  { id: 'W3', rule: 'SIM swap within 72 hours before the withdrawal', innocent: 'A lost or stolen phone is often replaced just before an urgent transaction.' },
  { id: 'W4', rule: 'Paid to a new account or an account not in the owner\u2019s name', innocent: 'Owners do change banks; a third-party account may be a family member with written consent.' },
  { id: 'W5', rule: 'First-ever withdrawal of 80% or more of the fund', innocent: 'Retirement, emigration or a large family expense.' },
  { id: 'W6', rule: 'Request from a channel or device never used by this owner', innocent: 'New phones and first-time use of an app are normal.' },
  { id: 'W7', rule: 'Identity not yet confirmed by a callback on the number on file', innocent: 'The callback may simply not have been made yet.' },
];

export function withdrawalChecks(f: WithdrawalFacts): CheckResult[] {
  const out: CheckResult[] = [];
  const callback = 'Call the owner back on the number on file from before any recent change.';
  if (!f.requested_at) {
    return WITHDRAWAL_RULES.map((r) => notApplicable({ ...r, next_step: callback }, 'No withdrawal or disinvestment requested on this policy.'));
  }

  const w1 = { ...WITHDRAWAL_RULES[0], severity: 'priority_review' as const, next_step: 'Route to the deceased-estate process and check the executor letter.' };
  if (f.owner_reported_deceased === null) out.push(gap(w1, 'owner life status unknown'));
  else if (!f.owner_reported_deceased) out.push(clear(w1, 'Owner not reported deceased'));
  else {
    const d = daysBetween(f.policy_owner_date_of_death, f.requested_at);
    out.push(d === null ? gap(w1, 'date of death or request date missing') : d >= 0 ? lead(w1, `Requested ${Math.round(d)} day(s) after the owner\u2019s death, in the owner\u2019s name`) : clear(w1, 'Requested before the owner\u2019s death'));
  }

  const w2 = { ...WITHDRAWAL_RULES[1], next_step: callback };
  const dc = daysBetween(f.contact_details_changed_at, f.requested_at);
  out.push(f.contact_details_changed_at === null ? clear(w2, 'No recent contact-detail change') : check(w2, dc !== null, dc !== null && dc >= 0 && dc <= 30, dc === null ? '' : `${Math.round(dc)} day(s) after the change`, 'request date missing'));

  const w3 = { ...WITHDRAWAL_RULES[2], severity: 'priority_review' as const, next_step: callback };
  const hs = hoursBetween(f.sim_swap_at, f.requested_at);
  out.push(f.sim_swap_at === null ? clear(w3, 'No SIM swap reported') : check(w3, hs !== null, hs !== null && hs >= 0 && hs <= 72, hs === null ? '' : `${Math.round(hs)} hours after the swap`, 'request time missing'));

  const w4 = { ...WITHDRAWAL_RULES[3], next_step: 'Verify the account holder before release.' };
  if (f.payee_is_policy_owner === false) out.push(lead(w4, 'Payee is not the policy owner'));
  else {
    const age = daysBetween(f.payee_account_opened_at, f.requested_at);
    out.push(check(w4, f.payee_is_policy_owner !== null && age !== null, age !== null && age < 90, age === null ? '' : `Account is ${Math.round(age)} day(s) old`, 'payee or account age not confirmed'));
  }

  const w5 = { ...WITHDRAWAL_RULES[4], next_step: callback };
  const share = f.amount_cents !== null && f.fund_value_cents ? f.amount_cents / f.fund_value_cents : null;
  out.push(check(w5, share !== null && f.first_withdrawal !== null, share !== null && share >= 0.8 && f.first_withdrawal === true, share === null ? '' : `${Math.round(share * 100)}% of the fund${f.first_withdrawal ? ', first withdrawal' : ''}`, 'amount, fund value or history missing'));

  const w6 = { ...WITHDRAWAL_RULES[5], next_step: callback };
  out.push(check(w6, f.new_channel_or_device !== null, f.new_channel_or_device === true, f.new_channel_or_device ? 'New channel or device' : 'Known channel', 'channel history not available'));

  const w7 = { ...WITHDRAWAL_RULES[6], next_step: callback };
  out.push(check(w7, f.identity_verified_by_callback !== null, f.identity_verified_by_callback === false, f.identity_verified_by_callback ? 'Confirmed' : 'Not confirmed', 'callback status not recorded'));

  return out;
}
