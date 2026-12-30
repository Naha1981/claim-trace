// Step 13 (P-Consent, F72): the ONE consent screen's shared logic — the five KPI card
// filters, the row order and the per-policy detail facts. Both the v2 lead and any other
// caller read the same predicates, so a card's count and the rows it shows can never
// disagree. Plain language only: no "Tier (Age-Free)" jargon, no age input anywhere
// (PEPUDA — age never triggers escalation).
import { CONSENT_FACT_FIELDS, type ConsentFactField, type ConsentFactValue, type ConsentPolicyEvaluation, type ConsentPolicyInput } from '../engine/types';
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

/** Duress first, then open fact conflicts (they need a person), escalated, consent gap,
 * unverified channel; ties by exposure, then id. */
const rank = (row: ConsentScreenRow): number =>
  row.policy.duress_alert === true
    ? 0
    : row.out.open_conflict
      ? 1
      : row.out.consent_tier === 'Escalated'
        ? 2
        : row.out.consent_gap_status === 'CONSENT GAP'
          ? 3
          : row.out.consent_gap_status === 'CHANNEL NOT INDEPENDENT'
            ? 4
            : row.out.assessment_status === 'Not Fully Assessed'
              ? 5
              : 6;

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
  /** Policies whose imported facts disagree and no person has decided which stand. */
  conflict_open_count: number;
  conflict_resolved_count: number;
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
    ...(policy.conflict_review
      ? [{
          label: 'Consent facts conflict',
          value:
            policy.conflict_review.status === 'open'
              ? `Needs review — ${policy.conflict_review.disputed_fields.map((f) => CONSENT_FACT_LABELS[f]).join('; ')} disagreed between records. The disputed facts read as unknown until a person decides.`
              : policy.conflict_review.resolution
                ? `Decided ${policy.conflict_review.resolution.decided_at.slice(0, 10)} by ${policy.conflict_review.resolution.decided_by_role} (${policy.conflict_review.resolution.decided_by}): ${policy.conflict_review.resolution.reason}`
                : 'Decided',
        }]
      : []),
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
          : consentExposureUnknown(policy, out)
            ? policy.conflict_review?.status === 'open' &&
              policy.conflict_review.disputed_fields.some((f) => f === 'consent_record_exists' || f === 'consent_via_independent_channel')
              ? 'Unknown — consent facts in dispute, exposure not stated'
              : 'Unknown — cover not supplied in file, not counted'
            : formatZar(0),
    },
  ];
}

/** Plain-English labels for the consent facts a conflict can dispute. */
export const CONSENT_FACT_LABELS: Record<ConsentFactField, string> = {
  proposer_ne_assured: 'Proposer is not the life assured',
  payer_ne_assured: 'Payer is not the life assured',
  cover_amount: 'Cover amount (sum assured)',
  accidental_multiplier: 'Accidental-death multiplier',
  cover_increase_12m: 'Cover increased in the last 12 months',
  unrelated_lives_same_payer: 'Unrelated lives on the same payer',
  beneficiary_relationship: 'Beneficiary relationship',
  independent_contact_on_file: 'Independent contact on file',
  consent_record_exists: 'Consent record exists',
  consent_via_independent_channel: 'Consent via independent channel',
  preferred_language: 'Preferred language',
  duress_alert: 'Duress alert',
};

/** How one fact value reads in the conflict table. Null is 'not supplied', never an assumed yes/no. */
export function formatConsentFactValue(field: ConsentFactField, value: ConsentFactValue): string {
  if (value === null || value === undefined) return 'Not supplied';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (field === 'cover_amount') return formatZar(Number(value));
  if (field === 'accidental_multiplier') return `${value}x`;
  return String(value);
}

export interface ConsentConflictFieldView {
  field: ConsentFactField;
  label: string;
  disputed: boolean;
  /** Distinct non-null values asserted across the observations, in first-seen order. */
  choices: Array<{ value: ConsentFactValue; display: string; sources: string[] }>;
}

export interface ConsentConflictView {
  status: 'open' | 'resolved';
  detected_at: string;
  source: 'same_file_rows' | 'reimport';
  observations: Array<{ source: string; claim_ref?: string }>;
  fields: ConsentConflictFieldView[];
  disputed_fields: ConsentFactField[];
  resolution?: {
    values: Partial<Record<ConsentFactField, ConsentFactValue>>;
    decided_by: string;
    decided_by_role: string;
    decided_at: string;
    reason: string;
  };
  history_count: number;
}

/**
 * The side-by-side review view of a policy's fact conflict: every fact field
 * across every observation, disputed fields marked, with the distinct values
 * a decider may choose from. Null means that source did not supply the fact.
 */
export function consentConflictView(policy: ConsentPolicyInput): ConsentConflictView | null {
  const block = policy.conflict_review;
  if (!block) return null;
  const disputed = new Set(block.disputed_fields);
  const fields: ConsentConflictFieldView[] = CONSENT_FACT_FIELDS.map((field) => {
    const choices: ConsentConflictFieldView['choices'] = [];
    for (const obs of block.observations) {
      const v = obs.facts[field] ?? null;
      if (v === null) continue;
      const found = choices.find((c) => c.value === v);
      const src = obs.claim_ref ? `${obs.claim_ref}` : obs.source;
      if (found) { if (!found.sources.includes(src)) found.sources.push(src); }
      else choices.push({ value: v, display: formatConsentFactValue(field, v), sources: [src] });
    }
    return { field, label: CONSENT_FACT_LABELS[field], disputed: disputed.has(field), choices };
  });
  return {
    status: block.status,
    detected_at: block.detected_at,
    source: block.source,
    observations: block.observations.map((o) => ({ source: o.source, claim_ref: o.claim_ref })),
    fields,
    disputed_fields: [...block.disputed_fields],
    resolution: block.resolution,
    history_count: block.history?.length ?? 0,
  };
}

/**
 * Exposure cannot be stated while an open conflict disputes the consent facts
 * (is there a gap?) or the cover facts behind a determinate gap. A conflict
 * over unrelated facts (duress only, consent confirmed) leaves exposure at R0.
 */
export function consentExposureUnknown(policy: ConsentPolicyInput, out: ConsentPolicyEvaluation): boolean {
  const block = policy.conflict_review;
  if (block?.status !== 'open') {
    return (
      (out.consent_gap_status === 'CONSENT GAP' || out.consent_gap_status === 'CHANNEL NOT INDEPENDENT') &&
      policy.cover_amount === null
    );
  }
  const disputed = block.disputed_fields;
  if (disputed.some((f) => f === 'consent_record_exists' || f === 'consent_via_independent_channel')) return true;
  return (
    (out.consent_gap_status === 'CONSENT GAP' || out.consent_gap_status === 'CHANNEL NOT INDEPENDENT') &&
    (policy.cover_amount === null || disputed.some((f) => f === 'cover_amount' || f === 'accidental_multiplier'))
  );
}
