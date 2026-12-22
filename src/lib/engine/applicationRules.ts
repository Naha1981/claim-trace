// Application-stage misrepresentation checks (ASISA: fraudulent applications —
// misrepresentation, non-disclosure, impersonation or identity theft) and
// agent premium-diversion checks (remuneration/agent dishonesty).
//
// These compare what was declared at application against evidence the
// insurer already holds. They are consistency checks: age, health or
// occupation are never used as predictors on their own. Medical evidence is
// special personal information under POPIA and is processed locally only.
// Materiality of any non-disclosure is an underwriter's and counsel's call.

import { type CheckResult, check, clear, daysBetween, gap, lead, notApplicable } from './checkResult';
import { saIdChecksumValid } from './docForensics';

/** Date of birth encoded in an SA ID number (YYMMDD...), or null when the number is malformed. */
export function saIdDateOfBirth(idNumber: string, today = new Date()): string | null {
  if (!/^\d{13}$/.test(idNumber)) return null;
  const yy = Number(idNumber.slice(0, 2));
  const mm = Number(idNumber.slice(2, 4));
  const dd = Number(idNumber.slice(4, 6));
  const nowYY = today.getUTCFullYear() % 100;
  const century = yy > nowYY ? 1900 : 2000;
  const year = century + yy;
  const date = new Date(Date.UTC(year, mm - 1, dd));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== mm - 1 || date.getUTCDate() !== dd) return null;
  return date.toISOString().slice(0, 10);
}

export type OccupationClass = 'class_1_office' | 'class_2_light_manual' | 'class_3_skilled_manual' | 'class_4_hazardous';

/** How the policy was taken out: individual/retail has no employer sections;
 * group/employer application forms carry Sections G and H (employer declarations). */
export type PolicyChannel = 'individual_retail' | 'group_employer';

export interface ApplicationFacts {
  application_date: string | null;
  product_asks_health_questions: boolean;
  id_number: string | null; // processed locally; never sent to any outside service
  declared_date_of_birth: string | null;
  declared_conditions: string[];
  evidence_conditions: { condition: string; diagnosed_at: string }[]; // from claim-stage medical evidence
  declared_smoker: boolean | null;
  evidence_smoker_before_application: boolean | null; // e.g. clinic note pre-dating the application
  declared_monthly_income_cents: number | null;
  evidence_monthly_income_cents: number | null; // e.g. payslip or employer letter
  sum_assured_cents: number | null;
  declared_occupation_class: OccupationClass | null;
  evidence_occupation_class_at_application: OccupationClass | null;
  id_linked_to_other_names: number | null; // entity resolution: same ID, different names on other policies
  application_signature_matches_on_agent_book: number | null; // same signature image on other applications by this agent
  policy_channel?: PolicyChannel | null; // individual/retail vs group/employer
  employer_sections_g_h_present?: boolean | null; // employer declaration sections on a group application
}

/** Cover above this multiple of declared annual income is an over-insurance lead (review aid, not calibrated). */
export const INCOME_MULTIPLE_LIMIT = 20;

export function applicationChecks(f: ApplicationFacts, today = new Date()): CheckResult[] {
  const out: CheckResult[] = [];
  const underwriter = 'An underwriter decides whether any difference was material, with counsel where needed.';

  const a1 = { id: 'A1', rule: 'SA ID number fails its check digit', severity: 'priority_review' as const, innocent: 'A single mistyped digit fails the check.', next_step: 'Compare with a certified ID copy.' };
  out.push(check(a1, f.id_number !== null, f.id_number !== null && !saIdChecksumValid(f.id_number), f.id_number && saIdChecksumValid(f.id_number) ? 'Check digit valid' : 'Check digit invalid', 'ID number not captured'));

  const a2 = { id: 'A2', rule: 'Declared date of birth differs from the date in the ID number', innocent: 'Agents sometimes capture the application date or swap day and month.', next_step: 'Compare with a certified ID copy. This is a consistency check, never age as a risk factor.' };
  const idDob = f.id_number ? saIdDateOfBirth(f.id_number, today) : null;
  out.push(check(a2, idDob !== null && f.declared_date_of_birth !== null, idDob !== null && idDob !== f.declared_date_of_birth, idDob === f.declared_date_of_birth ? 'Dates agree' : `Declared ${f.declared_date_of_birth}, ID shows ${idDob}`, 'ID number or declared date of birth missing'));

  const a3 = { id: 'A3', rule: 'Condition diagnosed before the application but not declared', innocent: 'People do not always know or understand a diagnosis, and some products ask no health questions.', next_step: underwriter };
  if (!f.product_asks_health_questions) out.push(notApplicable(a3, 'This product asks no health questions.'));
  else if (!f.application_date) out.push(gap(a3, 'application date missing'));
  else {
    const declared = new Set(f.declared_conditions.map((c) => c.trim().toLowerCase()));
    const undeclared = f.evidence_conditions.filter((e) => { const d = daysBetween(e.diagnosed_at, f.application_date); return d !== null && d > 0 && !declared.has(e.condition.trim().toLowerCase()); });
    out.push(undeclared.length ? lead(a3, `Undeclared before application: ${undeclared.map((u) => `${u.condition} (${u.diagnosed_at})`).join(', ')}`) : clear(a3, 'No undeclared earlier diagnosis in the evidence'));
  }

  const a4 = { id: 'A4', rule: 'Declared non-smoker, evidence shows smoking before the application', innocent: 'A person may have stopped before applying, or a note may be about someone else.', next_step: underwriter };
  if (!f.product_asks_health_questions) out.push(notApplicable(a4, 'This product asks no health questions.'));
  else out.push(check(a4, f.declared_smoker !== null && f.evidence_smoker_before_application !== null, f.declared_smoker === false && f.evidence_smoker_before_application === true, f.declared_smoker === false && f.evidence_smoker_before_application ? 'Declared non-smoker; earlier evidence says smoker' : 'Consistent', 'smoking declaration or evidence missing'));

  const a5 = { id: 'A5', rule: 'Income much lower than declared, or cover far above income', innocent: 'Income changes over time; informal income is often not on a payslip.', next_step: underwriter };
  const declared = f.declared_monthly_income_cents;
  const evidence = f.evidence_monthly_income_cents;
  const lowEvidence = declared !== null && evidence !== null && declared > 0 && evidence < declared * 0.5;
  const overInsured = declared !== null && f.sum_assured_cents !== null && declared > 0 && f.sum_assured_cents > declared * 12 * INCOME_MULTIPLE_LIMIT;
  out.push(check(a5, declared !== null && (evidence !== null || f.sum_assured_cents !== null), lowEvidence || overInsured, [lowEvidence ? `evidence income is ${Math.round((evidence! / declared!) * 100)}% of declared` : '', overInsured ? `cover is more than ${INCOME_MULTIPLE_LIMIT}x declared annual income` : ''].filter(Boolean).join('; ') || 'Consistent', 'income or cover missing'));

  const a6 = { id: 'A6', rule: 'Occupation at application differs from what was declared', innocent: 'Job titles are vague; the person may have changed jobs after applying, which does not matter.', next_step: underwriter };
  out.push(check(a6, f.declared_occupation_class !== null && f.evidence_occupation_class_at_application !== null, f.declared_occupation_class !== f.evidence_occupation_class_at_application, f.declared_occupation_class === f.evidence_occupation_class_at_application ? 'Same occupation class' : `Declared ${f.declared_occupation_class}, evidence ${f.evidence_occupation_class_at_application}`, 'occupation evidence missing'));

  const a7 = { id: 'A7', rule: 'Same ID number under different names on other policies', severity: 'priority_review' as const, innocent: 'Name changes after marriage and spelling differences are common.', next_step: 'Compare certified ID copies and the Home Affairs record through the authorised channel.' };
  out.push(check(a7, f.id_linked_to_other_names !== null, (f.id_linked_to_other_names ?? 0) > 0, `${f.id_linked_to_other_names ?? 0} other name(s)`, 'entity resolution not run'));

  const a8 = { id: 'A8', rule: 'Same application signature on several applications by one agent', innocent: 'Scanned signature blocks from a template can look identical.', next_step: 'Compare the originals and contact the policyholders on the numbers on file.' };
  out.push(check(a8, f.application_signature_matches_on_agent_book !== null, (f.application_signature_matches_on_agent_book ?? 0) > 0, `${f.application_signature_matches_on_agent_book ?? 0} other application(s)`, 'signature comparison not run'));

  // A9: employer Sections G and H exist only on group/employer applications.
  // An individual or retail policy never has them, and they are never counted
  // as missing documents on such a policy.
  const a9 = { id: 'A9', rule: 'Employer Sections G and H on a group application', innocent: 'An individual or retail application has no employer section, and a group schedule may be attached after the application.', next_step: 'Check the application pack for the employer declaration sections; nothing is counted as missing on an individual or retail policy.' };
  if (f.policy_channel === 'individual_retail') out.push(notApplicable(a9, 'Individual or retail policy: employer Sections G and H do not apply and are never counted as missing.'));
  else if (f.policy_channel === undefined || f.policy_channel === null) out.push(gap(a9, 'policy channel not captured'));
  else if (f.employer_sections_g_h_present === undefined || f.employer_sections_g_h_present === null) out.push(gap(a9, 'employer Sections G and H status not captured'));
  else if (f.employer_sections_g_h_present) out.push(clear(a9, 'Employer Sections G and H on file'));
  else out.push(lead(a9, 'Group application without employer Sections G and H on file'));

  return out;
}

// ---------- Premium diversion (agent level) ----------

export interface PremiumFacts {
  agent_id: string;
  receipted_premiums_cents: number | null; // cash/receipt-book premiums the agent issued receipts for
  insurer_received_premiums_cents: number | null; // what reached the insurer for the same policies and period
  policyholder_paid_but_arrears_count: number | null; // "I paid my agent" while the policy shows arrears
  collections_to_unapproved_account: number | null; // premiums paid into an account not on the insurer's approved list
  debit_orders_from_agent_linked_account: number | null; // debit-order account belongs to the agent or is linked to them
  lapses_after_non_allocation_complaint: number | null;
}

export function premiumDiversionChecks(f: PremiumFacts): CheckResult[] {
  const out: CheckResult[] = [];
  const review = 'A person reconciles the receipt book with the premium ledger and speaks to the agent and policyholders.';

  const pd1 = { id: 'PD1', rule: 'Receipted premiums that never reached the insurer', severity: 'priority_review' as const, innocent: 'Banking delays at month-end and allocation to the wrong policy number.', next_step: review };
  const shortfall = f.receipted_premiums_cents !== null && f.insurer_received_premiums_cents !== null ? f.receipted_premiums_cents - f.insurer_received_premiums_cents : null;
  out.push(check(pd1, shortfall !== null, (shortfall ?? 0) > 0, shortfall !== null && shortfall > 0 ? `R${(shortfall / 100).toLocaleString('en-ZA')} receipted but not received` : 'Receipts and receipts-in agree', 'receipt book or premium ledger missing'));

  const pd2 = { id: 'PD2', rule: 'Two or more policyholders say they paid while the policy shows arrears', innocent: 'Payments with the wrong reference sit in a suspense account.', next_step: 'Check the suspense account before contacting the agent.' };
  out.push(check(pd2, f.policyholder_paid_but_arrears_count !== null, (f.policyholder_paid_but_arrears_count ?? 0) >= 2, `${f.policyholder_paid_but_arrears_count ?? 0} report(s)`, 'complaint data missing'));

  const pd3 = { id: 'PD3', rule: 'Premiums paid into an account not on the approved collection list', severity: 'priority_review' as const, innocent: 'An approved collection agency may be missing from the list.', next_step: 'Confirm the account with Finance and the collections team.' };
  out.push(check(pd3, f.collections_to_unapproved_account !== null, (f.collections_to_unapproved_account ?? 0) > 0, `${f.collections_to_unapproved_account ?? 0} collection(s)`, 'collection account data missing'));

  const pd4 = { id: 'PD4', rule: 'Debit orders drawn from an account linked to the agent', innocent: 'An agent may legitimately pay premiums for their own family.', next_step: 'Check whether the lives covered are the agent\u2019s own family.' };
  out.push(check(pd4, f.debit_orders_from_agent_linked_account !== null, (f.debit_orders_from_agent_linked_account ?? 0) > 0, `${f.debit_orders_from_agent_linked_account ?? 0} polic(ies)`, 'debit-order account data missing'));

  const pd5 = { id: 'PD5', rule: 'Policies lapsing after a complaint that premiums were not allocated', innocent: 'Some customers stop paying after any dispute.', next_step: review };
  out.push(check(pd5, f.lapses_after_non_allocation_complaint !== null, (f.lapses_after_non_allocation_complaint ?? 0) > 0, `${f.lapses_after_non_allocation_complaint ?? 0} lapse(s)`, 'lapse and complaint data missing'));

  return out;
}
