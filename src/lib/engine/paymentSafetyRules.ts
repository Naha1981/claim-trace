// Payment-safety checks for the moment before a payout:
// - callback safety: the number used to confirm a claim must come from an
//   independent source (the policy record before the claim, or a published
//   number), never from the claim pack itself;
// - OTP hijack: a one-time PIN sent to a number that recently changed or was
//   recently swapped cannot confirm the owner's identity;
// - bank-detail change after the claim was lodged;
// - beneficiary change shortly before or after the claim (beneficiary diversion).
//
// Each result is a lead for a named person. Nothing here holds or releases
// a payment; the payment approver decides.

import { type CheckResult, check, clear, daysBetween, gap, hoursBetween, lead, notApplicable } from './checkResult';

export type NumberSource =
  | 'policy_record_before_claim' // on file before the claim was lodged
  | 'published_directory' // e.g. a mortuary's or hospital's published switchboard
  | 'claim_pack' // printed on a document submitted with the claim
  | 'claimant_supplied' // given by the caller or claimant during the claim
  | 'unknown';

export const INDEPENDENT_SOURCES: readonly NumberSource[] = ['policy_record_before_claim', 'published_directory'];

export interface CallbackPlan {
  purpose: string; // e.g. 'confirm bank details with the policy owner'
  number_source: NumberSource;
  number_changed_at: string | null; // when this number was last changed on the policy
}

export interface PaymentSafetyFacts {
  claim_lodged_at: string | null;
  callbacks: CallbackPlan[];
  otp_sent_to_number_changed_at: string | null; // the OTP number's last change on the policy
  otp_number_sim_swap_at: string | null;
  otp_sent_at: string | null;
  otp_used_as_sole_confirmation: boolean | null;
  bank_changed_at: string | null; // most recent payee bank change, null = none
  bank_change_confirmed_by_independent_callback: boolean | null;
  beneficiary_changed_at: string | null; // most recent change, null = none
  beneficiary_change_channel: 'branch_in_person' | 'signed_form' | 'call_centre' | 'online' | 'agent' | null;
  new_beneficiary_linked_to_agent_or_parlour: boolean | null;
  new_beneficiary_shares_bank_with_other_claims: number | null;
}

/** Is a callback number independent of the claim? Exported for the UI and tests. */
export function callbackIsIndependent(plan: CallbackPlan, claimLodgedAt: string | null): { independent: boolean; reason: string } {
  if (!INDEPENDENT_SOURCES.includes(plan.number_source)) {
    return { independent: false, reason: `Number came from ${plan.number_source.replace(/_/g, ' ')}; use the number on file from before the claim or a published number.` };
  }
  if (plan.number_source === 'policy_record_before_claim' && plan.number_changed_at && claimLodgedAt) {
    const d = daysBetween(plan.number_changed_at, claimLodgedAt);
    if (d !== null && d < 30) return { independent: false, reason: `Number on file changed ${Math.max(0, Math.round(d))} day(s) before the claim; use the number from before that change.` };
  }
  return { independent: true, reason: `Independent source: ${plan.number_source.replace(/_/g, ' ')}.` };
}

export function paymentSafetyChecks(f: PaymentSafetyFacts): CheckResult[] {
  const out: CheckResult[] = [];

  const c1 = { id: 'C1', rule: 'Callback number does not come from an independent source', severity: 'priority_review' as const, innocent: 'Claimants often give their current number in good faith.', next_step: 'Call the number on file from before the claim, or the published number of the hospital, mortuary or employer.' };
  if (f.callbacks.length === 0) out.push(gap(c1, 'no callback planned or recorded'));
  else {
    const bad = f.callbacks.map((c) => ({ c, r: callbackIsIndependent(c, f.claim_lodged_at) })).filter((x) => !x.r.independent);
    out.push(bad.length ? lead(c1, bad.map((b) => `${b.c.purpose}: ${b.r.reason}`).join(' ')) : clear(c1, 'All callbacks use independent numbers'));
  }

  const c2 = { id: 'C2', rule: 'One-time PIN sent to a number changed or swapped in the last 30 days', severity: 'priority_review' as const, innocent: 'People change numbers and replace lost SIM cards all the time.', next_step: 'Do not rely on the PIN; confirm by callback on the number from before the change.' };
  if (!f.otp_sent_at) out.push(notApplicable(c2, 'No one-time PIN used on this claim.'));
  else {
    const changed = daysBetween(f.otp_sent_to_number_changed_at, f.otp_sent_at);
    const swapped = daysBetween(f.otp_number_sim_swap_at, f.otp_sent_at);
    const recent = [changed !== null && changed >= 0 && changed <= 30 ? `number changed ${Math.round(changed)} day(s) before` : '', swapped !== null && swapped >= 0 && swapped <= 30 ? `SIM swapped ${Math.round(swapped)} day(s) before` : ''].filter(Boolean);
    out.push(recent.length ? lead(c2, `PIN sent after: ${recent.join('; ')}`) : clear(c2, 'PIN number stable for 30+ days'));
  }

  const c3 = { id: 'C3', rule: 'One-time PIN used as the only confirmation of identity', innocent: 'Low-value changes are often confirmed by PIN alone under the current process.', next_step: 'Add a second confirmation before any payout or bank change.' };
  if (!f.otp_sent_at) out.push(notApplicable(c3, 'No one-time PIN used on this claim.'));
  else out.push(check(c3, f.otp_used_as_sole_confirmation !== null, f.otp_used_as_sole_confirmation === true, f.otp_used_as_sole_confirmation ? 'PIN was the only confirmation' : 'Second confirmation used', 'confirmation method not recorded'));

  const p1 = { id: 'P5', rule: 'Bank details changed after the claim was lodged', severity: 'priority_review' as const, innocent: 'The family may have opened an account for the payout, or the first account was closed.', next_step: 'Confirm the new account by callback on the number on file from before the claim, then verify the account holder.' };
  if (!f.bank_changed_at) out.push(clear(p1, 'No bank-detail change recorded'));
  else {
    const h = hoursBetween(f.claim_lodged_at, f.bank_changed_at);
    if (h === null) out.push(gap(p1, 'claim lodgement or change time missing'));
    else if (h < 0) out.push(clear(p1, `Changed ${Math.round(Math.abs(h) / 24)} day(s) before the claim (other rules cover changes before a claim)`));
    else out.push(lead(p1, `Changed ${h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`} after the claim was lodged`));
  }

  const p2 = { id: 'P6', rule: 'Bank change not confirmed by an independent callback', innocent: 'The callback may not have been made yet.', next_step: 'Make the callback before release.' };
  if (!f.bank_changed_at) out.push(notApplicable(p2, 'No bank-detail change recorded.'));
  else out.push(check(p2, f.bank_change_confirmed_by_independent_callback !== null, f.bank_change_confirmed_by_independent_callback === false, f.bank_change_confirmed_by_independent_callback ? 'Confirmed' : 'Not confirmed', 'callback status not recorded'));

  const d1 = { id: 'BD1', rule: 'Beneficiary changed within 90 days before the claim, or after it', severity: 'priority_review' as const, innocent: 'People update beneficiaries when they fall ill, marry, divorce or after a death in the family.', next_step: 'Check who made the change, through which channel, and confirm with the policy owner\u2019s records.' };
  if (!f.beneficiary_changed_at) out.push(clear(d1, 'No beneficiary change recorded'));
  else {
    const d = daysBetween(f.beneficiary_changed_at, f.claim_lodged_at);
    out.push(d === null ? gap(d1, 'claim or change date missing') : d < 0 ? lead(d1, `Beneficiary changed ${Math.round(Math.abs(d))} day(s) AFTER the claim was lodged`) : d <= 90 ? lead({ ...d1, severity: 'review' }, `Beneficiary changed ${Math.round(d)} day(s) before the claim`) : clear(d1, `Changed ${Math.round(d)} days before the claim`));
  }

  const d2 = { id: 'BD2', rule: 'Beneficiary change made by phone, online or through an agent', innocent: 'Remote channels are normal and convenient.', next_step: 'Ask for the call recording or audit trail of the change.' };
  if (!f.beneficiary_changed_at) out.push(notApplicable(d2, 'No beneficiary change recorded.'));
  else out.push(check(d2, f.beneficiary_change_channel !== null, f.beneficiary_change_channel === 'call_centre' || f.beneficiary_change_channel === 'online' || f.beneficiary_change_channel === 'agent', `Channel: ${f.beneficiary_change_channel ?? 'unknown'}`, 'change channel not recorded'));

  const d3 = { id: 'BD3', rule: 'New beneficiary linked to the agent or parlour on the claim', severity: 'priority_review' as const, innocent: 'In small towns the agent or parlour owner may really be family.', next_step: 'Confirm the relationship with the policy owner\u2019s records or family.' };
  if (!f.beneficiary_changed_at) out.push(notApplicable(d3, 'No beneficiary change recorded.'));
  else out.push(check(d3, f.new_beneficiary_linked_to_agent_or_parlour !== null, f.new_beneficiary_linked_to_agent_or_parlour === true, f.new_beneficiary_linked_to_agent_or_parlour ? 'Linked' : 'No link found', 'link check not run'));

  const d4 = { id: 'BD4', rule: 'New beneficiary\u2019s bank account appears on other claims', innocent: 'Family members may share one account.', next_step: 'Check whether the other claims involve the same family.' };
  if (!f.beneficiary_changed_at) out.push(notApplicable(d4, 'No beneficiary change recorded.'));
  else out.push(check(d4, f.new_beneficiary_shares_bank_with_other_claims !== null, (f.new_beneficiary_shares_bank_with_other_claims ?? 0) > 0, `${f.new_beneficiary_shares_bank_with_other_claims ?? 0} other claim(s)`, 'bank comparison not run'));

  return out;
}
