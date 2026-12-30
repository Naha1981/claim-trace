// Insurer traffic-light operating model: the shared types.
//
// Six separate ideas, kept as separate fields so no screen can blur them:
//   risk light            green / amber / red / not_assessed (what the rules found)
//   completeness          complete / not_fully_assessed (could every required check run?)
//   recommended route     what ClaimTrace suggests the insurer's process does next
//   human review status   where the person's review stands
//   claim status          the insurer's own claim status (ClaimTrace never sets it)
//   payment status        the insurer's own payment record (ClaimTrace never pays)
//
// ClaimTrace recommends; the insurer decides. Nothing here rejects, declines,
// holds or pays a claim. SYNTHETIC DATA only.

export type RouteLight = 'green' | 'amber' | 'red' | 'not_assessed';

/** What happened to one check on one claim. */
export type CheckStatus =
  | 'done_no_flag' // the check ran on the data it needs and found nothing
  | 'done_flag' // the check ran and found something
  | 'not_performed' // the check is not switched on or does not apply to this product
  | 'source_unavailable' // the source it needs is unavailable or only simulated
  | 'info_missing' // the claim lacks a fact the check needs
  | 'incomplete'; // the check started but could not finish (for example terms not verified)

export type Completeness = 'complete' | 'not_fully_assessed';

export type RecommendedRoute = 'normal_process' | 'post_payment_review' | 'pre_payout_review' | 'check_data';

export type HumanReviewStatus = 'none' | 'awaiting_review' | 'in_progress' | 'disposed' | 'closed';

/** The insurer's own payment record, as reported to ClaimTrace. ClaimTrace never pays. */
export type PaymentStatus = 'not_recorded' | 'paid';

/** Where a fact came from. Only insurer records and live verifications count. */
export type FactSource = 'insurer_record' | 'live_verification' | 'simulated' | 'unavailable';

export interface Fact<T> {
  value: T | null;
  source: FactSource;
  /** Record, document or row that holds the fact, so a person can open it. */
  evidence_ref?: string;
}

export type DeathType = 'natural' | 'unnatural' | 'undetermined';

export type LinkKind = 'family' | 'representative' | 'funeral_parlour' | 'group_scheme';

/** A relationship the insurer has on file between this claim and another policy. */
export interface DeclaredLink {
  policy_ref: string;
  kind: LinkKind;
  verified: boolean;
  evidence_ref?: string;
}

/** One other policy in the same insurer's book, used for the shared-details rule. */
export interface BookPolicy {
  policy_ref: string;
  claim_ref?: string;
  bank_account?: string;
  phone?: string;
  beneficiary_id?: string;
  /** Section A contact details held on the policy, for cross-policy matching. */
  email?: string;
  physical_address?: string;
  household?: string;
  evidence_ref: string;
}

export interface DocumentInconsistency {
  id: string;
  summary: string;
  evidence_ref: string;
}

export interface RoutingFacts {
  claim_ref: string;
  policy_ref: string;
  product_code: string | null;
  benefit_code?: string | null;
  amount_cents: number;
  commencement_date: Fact<string>;
  cover_effective_date: Fact<string>;
  death_date: Fact<string>;
  death_type: Fact<DeathType>;
  /** Reinstatement after a lapse. value null with an insurer_record source means "never lapsed". */
  reinstatement_date: Fact<string>;
  /** A waiting-period exception on file (for example cover continued from another insurer). */
  waiting_period_exception: Fact<boolean>;
  bank_account: Fact<string>;
  phone: Fact<string>;
  beneficiary_id: Fact<string>;
  declared_links: DeclaredLink[];
  /** Soft signals. Absent means the claim has no such field; see the catalogue for whether that matters. */
  document_inconsistencies?: Fact<DocumentInconsistency[]>;
  word_of_mouth_report?: Fact<boolean>;
  registration_office_outlier?: Fact<boolean>;
  certifier_cluster?: Fact<string>;
  agent_pattern?: Fact<boolean>;
  living_person_signal?: Fact<boolean>;
  late_registration_days?: Fact<number>;
  /** How many documents the claim file says it carries. Zero means the document check cannot run. */
  documents_supplied?: Fact<number>;
  /** Bank account verification (AVS-R). Present only when one was requested for this claim. */
  bank_verification?: Fact<'matched' | 'mismatch' | 'unverified'>;
  /** Beneficiary nomination section on file ('C'/'D'): a funeral-parlour scheme payout. Absent means the file did not say. */
  beneficiary_section?: Fact<string>;
  /** Section A claimant contact details. Optional soft facts: matched across policies when present on both sides; absence never blocks a check. */
  email?: Fact<string>;
  physical_address?: Fact<string>;
  /** Certifying doctor's practice province and province of death (S-05 geography). */
  certifier_province?: Fact<string>;
  death_province?: Fact<string>;
  /** How many claims in the book share this certifying doctor, set by the cluster marking pass. */
  certifier_cluster_size?: Fact<number>;
  /** Policy taken through an employer: claim-form Sections G/H are then required documents. */
  employer_policy?: Fact<boolean>;
  /** Deceased identity number (check-digit consistency is evaluated by S-01). */
  deceased_id?: Fact<string>;
  /** Funeral parlour invoice reference (duplicates across the book are marked before assessment). */
  parlour_invoice_ref?: Fact<string>;
  /** Sum assured in cents from the policy schedule (claim amount compared against it by S-01). */
  sum_assured_cents?: Fact<number>;
  /** Only interim DHA-1577 proof on file; the final death certificate has not been matched yet. */
  interim_death_certificate?: Fact<boolean>;
}

export interface PolicyBook {
  source: FactSource;
  policies: BookPolicy[];
}

export interface EvidenceRef {
  ref: string;
  label: string;
}

export interface CheckResult {
  rule_id: string;
  rule_name: string;
  kind: 'soft' | 'hard' | 'combination';
  family: string;
  status: CheckStatus;
  /** True when this result counts toward the light (approved, enabled, flagged, not a duplicate). */
  counted: boolean;
  /** Plain sentence: what the check found or why it could not run. */
  detail: string;
  evidence: EvidenceRef[];
  related_policies: string[];
  missing: string[];
  simulated: boolean;
  exemption_applied: string | null;
  /** Why a flag did not count: proposed rule, related to a stronger finding, and so on. */
  not_counted_reason: string | null;
  /** The verification a person should do next for this finding. */
  required_verification: string | null;
}

export interface Assessment {
  claim_ref: string;
  policy_ref: string;
  amount_cents: number;
  light: RouteLight;
  completeness: Completeness;
  recommended_route: RecommendedRoute;
  /** Amber or red with gaps: a person should also check the missing data. */
  also_check_data: boolean;
  checks: CheckResult[];
  counted_hard: string[];
  counted_soft: string[];
  catalogue_id: string;
  catalogue_version: number;
  /** sha256 over the facts, the book entries used and the catalogue version. Same inputs, same assessment. */
  inputs_sha256: string;
  engine: 'deterministic_rules';
  synthetic: true;
}
