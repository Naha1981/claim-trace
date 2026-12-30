import { DEFAULT_ORG_RULES } from './rules';
import type { ConsentFactField, ConsentPolicyEvaluation, ConsentPolicyInput } from './types';
import { round2 } from './num';


/**
 * Evaluates M2 Consent & Cover Integrity rules.
 * PEPUDA guardrail: this function MUST NEVER inspect age or age_band.
 */
export function evaluateConsentPolicy(
  input: ConsentPolicyInput,
): ConsentPolicyEvaluation {
  // Three-state facts: a missing fact is null (unknown), never an assumed
  // yes or no. Only explicit values may classify a policy; anything else is
  // Not Fully Assessed rather than first-party/OK by default.
  const third_party = input.proposer_ne_assured === true || input.payer_ne_assured === true;
  const relationship_unknown =
    !third_party && (input.proposer_ne_assured === null || input.payer_ne_assured === null);
  // An open consent-facts conflict is itself incompleteness: while rows or
  // files disagree and no person has decided, the policy cannot read clean
  // even if every undisputed fact happens to be supplied.
  const open_conflict = input.conflict_review?.status === 'open';
  const disputed_fields: ConsentFactField[] = open_conflict ? [...(input.conflict_review?.disputed_fields ?? [])] : [];
  const facts_incomplete =
    open_conflict ||
    relationship_unknown ||
    (third_party &&
      (input.consent_record_exists === null ||
        input.independent_contact_on_file === null ||
        (input.consent_record_exists === true && input.consent_via_independent_channel === null)));
  const assessment_status: ConsentPolicyEvaluation['assessment_status'] = facts_incomplete
    ? 'Not Fully Assessed'
    : 'Assessed';

  const contact_independence_status: ConsentPolicyEvaluation['contact_independence_status'] = !third_party
    ? relationship_unknown
      ? 'Independent contact unknown — Not fully assessed'
      : 'n/a'
    : input.independent_contact_on_file === true
      ? 'Independent contact on file'
      : input.independent_contact_on_file === false
        ? 'Contact Independence Unverified — Escalate'
        : 'Independent contact unknown — Not fully assessed';

  const escalation_reasons: string[] = [];
  if (input.proposer_ne_assured === true && input.payer_ne_assured === true) {
    escalation_reasons.push('Proposer ≠ Assured ≠ Payer');
  }
  if (input.cover_increase_12m === true) {
    escalation_reasons.push('Cover spike within 12 months');
  }
  if (
    input.unrelated_lives_same_payer !== null &&
    input.unrelated_lives_same_payer >=
      DEFAULT_ORG_RULES.unrelated_lives_escalation_threshold
  ) {
    escalation_reasons.push(
      `Same payer funding ≥${DEFAULT_ORG_RULES.unrelated_lives_escalation_threshold} unrelated lives`,
    );
  }
  if (input.beneficiary_relationship === 'Non-immediate') {
    escalation_reasons.push('Non-immediate beneficiary');
  }

  // Tier completeness is its own axis: Standard may only be awarded when every
  // escalation-rule input was supplied. A known trigger still escalates (a
  // confirmed finding is never hidden), but an absent trigger with missing
  // inputs is Not Fully Assessed, not Standard-by-default.
  const tier_inputs_incomplete =
    input.proposer_ne_assured === null ||
    input.payer_ne_assured === null ||
    input.cover_increase_12m === null ||
    input.unrelated_lives_same_payer === null ||
    input.beneficiary_relationship === null;
  const tier_assessment_status: ConsentPolicyEvaluation['tier_assessment_status'] = tier_inputs_incomplete
    ? 'Not Fully Assessed'
    : 'Assessed';
  const consent_tier: ConsentPolicyEvaluation['consent_tier'] = !third_party
    ? 'n/a'
    : escalation_reasons.length > 0
      ? 'Escalated'
      : tier_inputs_incomplete
        ? 'Not Fully Assessed'
        : 'Standard';

  let consent_gap_status: ConsentPolicyEvaluation['consent_gap_status'];
  if (!third_party) {
    consent_gap_status = relationship_unknown ? 'NOT FULLY ASSESSED' : 'OK';
  } else if (input.consent_record_exists === false) {
    consent_gap_status = 'CONSENT GAP';
  } else if (input.consent_record_exists === null) {
    consent_gap_status = 'NOT FULLY ASSESSED';
  } else if (input.consent_via_independent_channel === false) {
    consent_gap_status = 'CHANNEL NOT INDEPENDENT';
  } else if (input.consent_via_independent_channel === null) {
    consent_gap_status = 'NOT FULLY ASSESSED';
  } else {
    consent_gap_status = 'OK';
  }

  // Confirmed exposure: a determinate gap with a supplied cover amount. The
  // accidental multiplier applies when supplied; without one the exposure is
  // the cover itself. Unknown cover contributes nothing and is reported as
  // unknown (see exposure_unknown), never as R0-clean. The claim amount is
  // never cover.
  const determinate_gap = consent_gap_status === 'CONSENT GAP' || consent_gap_status === 'CHANNEL NOT INDEPENDENT';
  const exposure_at_gap =
    determinate_gap && input.cover_amount !== null
      ? round2(input.cover_amount * Math.max(input.accidental_multiplier ?? 1, 1))
      : 0;

  return {
    third_party,
    assessment_status,
    contact_independence_status,
    consent_tier,
    tier_assessment_status,
    consent_gap_status,
    exposure_at_gap,
    escalation_reasons,
    open_conflict,
    disputed_fields,
  };
}

export function summarizeConsentAudit(policies: ConsentPolicyInput[]) {
  let third_party_count = 0;
  let consent_gap_count = 0;
  let unverified_channel_count = 0;
  let unverified_contact_count = 0;
  let escalated_count = 0;
  let duress_count = 0;
  let total_exposure_at_gap = 0;
  let not_fully_assessed_count = 0;
  let exposure_unknown_count = 0;
  let conflict_open_count = 0;
  let conflict_resolved_count = 0;

  for (const p of policies) {
    const out = evaluateConsentPolicy(p);
    if (out.third_party) third_party_count += 1;
    if (out.consent_gap_status === 'CONSENT GAP') consent_gap_count += 1;
    if (out.consent_gap_status === 'CHANNEL NOT INDEPENDENT') {
      unverified_channel_count += 1;
    }
    if (
      out.contact_independence_status ===
      'Contact Independence Unverified — Escalate'
    ) {
      unverified_contact_count += 1;
    }
    if (out.consent_tier === 'Escalated') escalated_count += 1;
    if (out.assessment_status === 'Not Fully Assessed') not_fully_assessed_count += 1;
    if (p.duress_alert) duress_count += 1;
    total_exposure_at_gap += out.exposure_at_gap;
    if (out.open_conflict) conflict_open_count += 1;
    else if (p.conflict_review?.status === 'resolved') conflict_resolved_count += 1;
    // Exposure is unknown when the gap is determinate but the cover was not
    // supplied OR the cover/multiplier itself is in dispute — and when an open
    // conflict disputes the consent facts that decide whether there is a gap
    // at all. A dispute that touches neither (e.g. duress only, consent
    // confirmed) leaves a determinate R0.
    const gap_facts_disputed = out.disputed_fields.some(
      (f) => f === 'consent_record_exists' || f === 'consent_via_independent_channel',
    );
    const cover_facts_disputed = out.disputed_fields.some(
      (f) => f === 'cover_amount' || f === 'accidental_multiplier',
    );
    if (
      gap_facts_disputed ||
      ((out.consent_gap_status === 'CONSENT GAP' || out.consent_gap_status === 'CHANNEL NOT INDEPENDENT') &&
        (p.cover_amount === null || cover_facts_disputed))
    ) {
      exposure_unknown_count += 1;
    }
  }

  return {
    total_policies: policies.length,
    third_party_count,
    consent_gap_count,
    unverified_channel_count,
    unverified_contact_count,
    escalated_count,
    duress_count,
    not_fully_assessed_count,
    exposure_unknown_count,
    conflict_open_count,
    conflict_resolved_count,
    total_exposure_at_gap: round2(total_exposure_at_gap),
  };
}
