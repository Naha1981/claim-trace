// Step 13 (P-Consent, F72): the ONE consent screen's shared logic — the five KPI card
// filters, the row order and the per-policy detail facts. Both the v2 lead and any other
// caller read the same predicates, so a card's count and the rows it shows can never
// disagree. Plain language only: no "Tier (Age-Free)" jargon, no age input anywhere
// (PEPUDA — age never triggers escalation).
import type { ConsentPolicyEvaluation, ConsentPolicyInput } from '../engine/types';
import { evaluateConsentPolicy } from '../engine/consent';
import { formatZar } from '../../utils/format';

export type ConsentKpiKey = 'all' | ConsentFilterKey;
export const CONSENT_FILTER_KEYS = ['third', 'missing', 'unverified', 'escalated', 'exposure'] as const;
export type ConsentFilterKey = (typeof CONSENT_FILTER_KEYS)[number];

/** The five cards, in the order they sit at the top of the screen. */
export const CONSENT_KPI_LABELS: Record<ConsentFilterKey, string> = {
  third: 'Third-Party Policies',
  missing: 'Missing Consent',
  unverified: 'Unverified Contact',
  escalated: 'Escalated',
  exposure: 'Exposure at Gap',
};

export interface ConsentScreenRow {
  policy: ConsentPolicyInput;
  out: ConsentPolicyEvaluation;
}

/** Duress first, then escalated, consent gap, unverified channel; ties by exposure, then id. */
const rank = (row: ConsentScreenRow): number =>
  row.policy.duress_alert === true
    ? 0
    : row.out.consent_tier === 'Escalated'
      ? 1
      : row.out.consent_gap_status === 'CONSENT GAP'
        ? 2
        : row.out.consent_gap_status === 'CHANNEL NOT INDEPENDENT'
          ? 3
          : row.out.assessment_status === 'Not Fully Assessed'
            ? 4
            : 5;

export function consentScreenRows(policies: readonly ConsentPolicyInput[]): ConsentScreenRow[] {
  return policies
    .map((policy) => ({ policy, out: evaluateConsentPolicy(policy) }))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        b.out.exposure_at_gap - a.out.exposure_at_gap ||
        a.policy.policy_id.localeCompare(b.policy.policy_id),
    );
}

/** One predicate per card: the card's number and the rows it filters to are the same set. */
export function consentKpiMatches(row: ConsentScreenRow, key: ConsentKpiKey): boolean {
  switch (key) {
    case 'all':
      return true;
    case 'third':
      return row.out.third_party;
    case 'missing':
      return row.out.consent_gap_status === 'CONSENT GAP';
    case 'unverified':
      return row.out.contact_independence_status === 'Contact Independence Unverified — Escalate';
    case 'escalated':
      return row.out.consent_tier === 'Escalated';
    case 'exposure':
      return row.out.exposure_at_gap > 0;
  }
}

export interface ConsentAuditCounts {
  total_policies: number;
  third_party_count: number;
  consent_gap_count: number;
  unverified_contact_count: number;
  escalated_count: number;
  not_fully_assessed_count: number;
  /** Determinate-gap policies whose cover was not supplied: exposure unknown, excluded from the confirmed total. */
  exposure_unknown_count: number;
  total_exposure_at_gap: number;
}

/** The value printed on each card, derived from the same counts the filters use. */
export function consentKpiValue(key: ConsentFilterKey, s: ConsentAuditCounts): string {
  switch (key) {
    case 'third':
      return `${s.third_party_count} / ${s.total_policies}`;
    case 'missing':
      return String(s.consent_gap_count);
    case 'unverified':
      return String(s.unverified_contact_count);
    case 'escalated':
      return String(s.escalated_count);
    case 'exposure':
      return formatZar(s.total_exposure_at_gap);
  }
}

export interface ConsentDetailFact {
  label: string;
  value: string;
}

/** The plain-English facts shown inside a clicked policy row. Never includes age. */
export function consentDetailFacts(
  policy: ConsentPolicyInput,
  out: ConsentPolicyEvaluation,
): ConsentDetailFact[] {
  return [
    { label: 'Product', value: policy.product_type },
    {
      label: 'Policyholder Verification Tier',
      value:
        out.consent_tier === 'Not Fully Assessed'
          ? 'Not fully assessed — tier inputs not supplied'
          : out.consent_tier === 'Escalated' && out.tier_assessment_status === 'Not Fully Assessed'
            ? 'Escalated (some tier inputs not supplied)'
            : out.consent_tier,
    },
    {
      // The confirmed consent result, kept visible even when the overall
      // assessment is incomplete — but never presented as a clean bill when
      // the assessment as a whole is Not Fully Assessed.
      label: 'Consent',
      value: (() => {
        const confirmed =
          out.consent_gap_status === 'NOT FULLY ASSESSED'
            ? 'Not fully assessed — evidence missing in file'
            : out.consent_gap_status === 'CONSENT GAP'
              ? 'No consent on record'
              : out.consent_gap_status === 'CHANNEL NOT INDEPENDENT'
                ? 'Channel not independent'
                : policy.consent_record_exists === false
                  ? 'No consent record on file'
                  : policy.consent_record_exists === null
                    ? 'Consent record not supplied in file'
                    : 'Consent on record';
        return out.assessment_status === 'Not Fully Assessed' && out.consent_gap_status !== 'NOT FULLY ASSESSED'
          ? `${confirmed} — overall assessment incomplete`
          : confirmed;
      })(),
    },
    {
      label: 'Contact independence',
      value: `${out.contact_independence_status} (source: ${policy.contact_source})`,
    },
    {
      label: 'Duress alert',
      value:
        policy.duress_alert === true
          ? 'Duress alert recorded'
          : policy.duress_alert === false
            ? 'No duress alert on record'
            : 'Unknown — not supplied in file',
    },
    {
      label: 'Parties',
      value: out.third_party
        ? `${policy.proposer_alias} → ${policy.assured_alias} (${policy.beneficiary_relationship ?? 'relationship not supplied in file'})`
        : out.assessment_status === 'Not Fully Assessed'
          ? 'Relationship to the life assured not supplied in file'
          : 'First-party cover',
    },
    {
      label: 'Cover',
      value:
        policy.cover_amount !== null
          ? `${formatZar(policy.cover_amount)}${policy.accidental_multiplier !== null ? ` (${policy.accidental_multiplier}x accidental)` : ' (accidental multiplier not supplied)'}`
          : policy.import_claim_amount !== null && policy.import_claim_amount !== undefined
            ? `Not supplied — claim amount in file ${formatZar(policy.import_claim_amount)} is an estimate only, not verified cover`
            : 'Not supplied in file',
    },
    { label: 'Preferred language', value: policy.preferred_language ?? 'Not supplied in file' },
    {
      label: 'Exposure at gap',
      value:
        out.exposure_at_gap > 0
          ? policy.accidental_multiplier === null
            ? `${formatZar(out.exposure_at_gap)} (cover amount — accidental multiplier not supplied, counted at cover)`
            : formatZar(out.exposure_at_gap)
          : out.consent_gap_status === 'CONSENT GAP' || out.consent_gap_status === 'CHANNEL NOT INDEPENDENT'
            ? 'Unknown — cover not supplied in file, not counted'
            : formatZar(0),
    },
  ];
}
