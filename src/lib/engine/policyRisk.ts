// P1-4 (Tests 4, 12): consent, insurable-interest and coordinated-harm
// indicators. Every indicator is a lead: flag + innocent explanation + next
// human step. The engine never says "murder" and never blocks a claim.

export interface PolicyFacts {
  claim_id: string;
  policy_issue_date?: string;
  date_of_death?: string;
  waiting_period_days?: number;
  cover_increases_before_death?: Array<{ at: string; amount_cents: number }>;
  other_policies_on_deceased?: number; // count in the same tenant
  payer_funds_unrelated_lives?: boolean;
  beneficiary_relationship?: 'spouse' | 'child' | 'parent' | 'sibling' | 'extended_family' | 'unrelated' | 'unknown';
  proposer_is_third_party?: boolean;
  consent_captured?: boolean;
  consent_template_complete?: boolean;
  insurable_interest_documented?: boolean;
  death_manner?: 'natural' | 'accident' | 'unknown';
  accident_details_inconsistent?: boolean;
  claimant_avoids_questions?: boolean; // possible silent duress signal
}

export interface PolicyIndicator {
  rule_id: string;
  severity: 'review' | 'priority_review';
  flag: string;
  innocent_explanations: string[];
  next_human_step: string;
}

const dayMs = 24 * 3600 * 1000;
const daysBetween = (a?: string, b?: string) => (a && b ? (Date.parse(b) - Date.parse(a)) / dayMs : null);

export function evaluatePolicyRisk(f: PolicyFacts): { indicators: PolicyIndicator[]; never_a_verdict: true } {
  const out: PolicyIndicator[] = [];
  const add = (rule_id: string, flag: string, innocent_explanations: string[], next_human_step: string, severity: PolicyIndicator['severity'] = 'review') =>
    out.push({ rule_id, severity, flag, innocent_explanations, next_human_step });

  const issueToDeath = daysBetween(f.policy_issue_date, f.date_of_death);
  if (issueToDeath !== null && issueToDeath >= 0 && issueToDeath <= 2) {
    add('PI-01', 'Claim lodged within 48 hours of policy issue.',
      ['A policy taken out after a diagnosis or during a funeral plan sale in the community', 'Backdated capture of an older policy'],
      'A person verifies the underwriting date and the sales call recording.');
  }
  if ((f.cover_increases_before_death ?? []).length > 0) {
    add('PI-02', 'Cover was increased shortly before the death.',
      ['A routine annual escalation option', 'A life event (marriage, child) prompting more cover'],
      'A person checks who requested the increase and what underwriting accompanied it.');
  }
  if ((f.other_policies_on_deceased ?? 0) >= 2) {
    add('PI-03', `Multiple policies on the same deceased (${f.other_policies_on_deceased} others in this organisation).`,
      ['Several small funeral policies across family members is common and lawful', 'Employer group cover plus a personal policy'],
      'A person confirms total cover against the life and each policy\'s consent.');
  }
  if (f.payer_funds_unrelated_lives) {
    add('PI-04', 'One payer funds policies on unrelated lives.',
      ['A stokvel or burial society paying for members', 'An employer or church scheme paying premiums'],
      'A person confirms the payer\'s relationship to each life.');
  }
  if (f.beneficiary_relationship === 'unrelated' || f.beneficiary_relationship === 'unknown') {
    add('PI-05', 'Beneficiary is not an immediate family member or the relationship is unrecorded.',
      ['A neighbour or caregiver named out of genuine gratitude', 'A funeral parlour collecting only its costs by agreement'],
      'A person documents the relationship and the nomination conversation.');
  }
  if (f.proposer_is_third_party) {
    add('PI-06', 'The policy was proposed by someone other than the life insured.',
      ['Adult children arranging cover for a parent', 'A spouse arranging family cover'],
      'A person confirms the life insured knew and agreed.');
  }
  if (f.consent_captured === false) {
    add('PI-07', 'No consent record on file for this policy.',
      ['A consent record that predates digitisation', 'A capture failure during onboarding'],
      'A person obtains or reconstructs consent evidence before any assessment continues.', 'priority_review');
  }
  if (f.consent_captured && f.consent_template_complete === false) {
    add('PI-08', 'The consent record is incomplete (template fields missing).',
      ['An older consent version with fewer fields'],
      'A person completes the template or records why a field does not apply.');
  }
  if (f.insurable_interest_documented === false) {
    add('PI-09', 'Insurable interest is not documented.',
      ['Immediate family where interest is presumed and the document was not scanned'],
      'A person records the insurable-interest basis in the file.');
  }
  if (f.death_manner === 'accident' && f.accident_details_inconsistent) {
    add('PI-10', 'Accident details are inconsistent across the documents.',
      ['Second-hand retelling by traumatised family', 'Translation differences between reports'],
      'A person compares the police, medical and family accounts line by line.');
  }
  if (issueToDeath !== null && typeof f.waiting_period_days === 'number' && issueToDeath >= 0 && issueToDeath < f.waiting_period_days && f.death_manner !== 'accident') {
    add('PI-11', 'Death inside the policy waiting period (non-accident).',
      ['A waiting-period waiver from a prior policy carried over'],
      'A person checks whether a waiver applies before the claim proceeds.');
  }
  if (f.claimant_avoids_questions) {
    add('PI-12', 'The claimant avoids routine questions or another person always answers for them.',
      ['Grief, language barriers or a family spokesperson helping', 'Load-shedding or work hours making direct contact hard'],
      'A person offers a private, interpreter-assisted conversation; watch for signs of coercion, and involve social support if needed.');
  }

  return { indicators: out, never_a_verdict: true };
}
