import type { IngestedAttachmentMeta } from './evidenceIngestion';

export type RoleId =
  | 'head_of_forensics'
  | 'legal_recoveries'
  | 'finance_cfo'
  | 'underwriter'
  | 'compliance_dpo';

export type EvidenceTag =
  | 'Verified Fact'
  | 'Documented Allegation'
  | 'Inference'
  | 'Hypothesis'
  | 'Unknown';

export type TitleType = 'Freehold' | 'Sectional' | 'Communal / PTO' | 'None';

export type EmploymentType =
  | 'Salaried'
  | 'Self-Employed'
  | 'Unemployed'
  | 'Incarcerated';

export interface RecoveryCaseInput {
  case_id: string;
  policy_ref: string;
  claim_ref: string;
  defendant_alias: string;
  payout_date: string;
  original_payout: number;
  fraud_basis: string;
  title_type: TitleType;
  primary_residence: boolean;
  est_sale_proceeds: number;
  senior_bonds: number;
  municipal_arrears: number;
  legal_costs: number;
  employment: EmploymentType;
  ring_flag: boolean;
  forced_sale_discount?: number;
  registered_owner?: string;
  legal_owner?: string;
  beneficial_owner?: string;
  assigned_owner?: string;
  prescription_date?: string;
  s300_deadline?: string;
  status?: string;
}

export interface EightLayerAssetProfile {
  registered_owner: string;
  legal_owner: string;
  beneficial_owner: string;
  market_value: number;
  forced_sale_value: number;
  nrv_low: number;
  nrv_high: number;
  legally_accessible: boolean;
  practically_recoverable: number;
}

export interface RecoveryTriageOutput {
  accessible: 0 | 1;
  forced_sale_discount: number;
  forced_sale_proceeds: number;
  conservative_equity: number;
  nrv_low: number;
  nrv_high: number;
  practically_recoverable: number;
  rule_46a_flag: boolean;
  ipilra_pto_flag: boolean;
  early_write_off: boolean;
  futile_spend_avoided: number;
  recommended_route: string;
  s300_forum: 'District (≤R300k)' | 'Regional (≤R1m)' | 'High Court' | null;
  s300_warning: string | null;
  state_referral_pack: string | null;
  eight_layers: EightLayerAssetProfile;
}

export type LedgerBasis = 'Live' | 'Backtest';

export type LedgerEventType =
  | 'Policy cancelled (unauthorised)'
  | 'Claim repudiated'
  | 'Claim withdrawn'
  | 'Commission held/clawed back'
  | 'Cash recovered'
  | 'Futile spend avoided'
  | 'Judgment / order obtained'
  | 'Criminal arrest / conviction'
  | 'Repayment promise'
  | 'False positive review';

export interface LedgerEntryInput {
  entry_id: string;
  case_ref: string;
  basis: LedgerBasis;
  event_type: LedgerEventType;
  description: string;
  amount_at_stake: number;
  legal_costs: number;
  flagged_before_payout: boolean;
  existing_controls_flagged: boolean;
  human_confirmed: boolean;
  bank_reconciled: boolean;
  forensics_signoff: boolean;
  forensics_signoff_by?: string | null;
  finance_signoff: boolean;
  finance_signoff_by?: string | null;
  cleared_fp: boolean;
  review_hours: number;
  event_date: string;
}

export type LedgerLanguageLabel =
  | 'protected / recovered'
  | 'would have protected'
  | 'awaiting dual sign-off'
  | 'no credit — existing controls'
  | 'n/a — not money'
  | 'friction logged'
  | 'exposure';

export interface LedgerEntryEvaluation {
  live_protected: number;
  would_have_protected: number;
  net_cash_recovered: number;
  futile_spend_avoided: number;
  fp_review_cost: number;
  booking_factor: number;
  language_label: LedgerLanguageLabel;
  why_not_counted: string | null;
  is_counted_rand_value: boolean;
}

export interface LedgerSummary {
  /** Snapshot-ID replay diagnostics, NOT economic transaction/receipt reconciliation. */
  integrity?: { duplicate_snapshot_count: number; held_entry_ids: string[] };
  confirmed_fraudulent_loss: number;
  judgment_order_value: number;
  agreed_repayment_plans: number;
  legal_costs_spent: number;
  futile_spend_avoided: number;
  bank_reconciled_cash_received: number;
  incremental_protected_live: number;
  would_have_protected_backtest: number;
  fp_review_cost_total: number;
  cleared_fp_count: number;
  awaiting_signoff_count: number;
}

export type BeneficiaryRelationship =
  | 'Spouse / Child'
  | 'Parent / Sibling'
  | 'Other Family'
  | 'Non-immediate';

export type ConsentLanguage =
  | 'English'
  | 'isiZulu'
  | 'isiXhosa'
  | 'Sesotho'
  | 'Afrikaans';

export interface ConsentPolicyInput {
  policy_id: string;
  product_type: string;
  proposer_alias: string;
  assured_alias: string;
  payer_alias: string;
  // Three-state facts: null means the source did not supply this fact
  // (unknown) — never an assumed yes or no. Engines must classify only on
  // explicit values and report anything else as Not Fully Assessed.
  proposer_ne_assured: boolean | null;
  payer_ne_assured: boolean | null;
  cover_amount: number | null;
  accidental_multiplier: number | null;
  cover_increase_12m: boolean | null;
  unrelated_lives_same_payer: number | null;
  beneficiary_relationship: BeneficiaryRelationship | null;
  independent_contact_on_file: boolean | null;
  contact_source: string;
  consent_record_exists: boolean | null;
  consent_via_independent_channel: boolean | null;
  preferred_language: ConsentLanguage | null;
  duress_alert: boolean | null;
  /** Claim amount on the importing row, kept as provenance only. Never cover: cover_amount stays null unless the file supplied a sum assured. */
  import_claim_amount?: number | null;
  cert_hash?: string | null;
  /** Private server-side reference coordinates; never returned by the public bootstrap. */
  assured_residential_address?: string | null;
  assured_address_latitude?: number | null;
  assured_address_longitude?: number | null;
  assured_address_accuracy_m?: number | null;
  assured_address_source?: string | null;
  assured_address_verified_at?: string | null;
  /** Safe public indicator; exact home coordinates are deliberately redacted. */
  assured_address_reference_set?: boolean;
  /** Latest device-reported location assessment; exact coordinates remain server-private. */
  consent_location_last_latitude?: number | null;
  consent_location_last_longitude?: number | null;
  consent_location_last_accuracy_m?: number | null;
  consent_location_last_status?: 'consistent' | 'discrepancy' | 'inconclusive' | null;
  consent_location_last_distance_m?: number | null;
  consent_location_last_captured_at?: string | null;
  consent_location_last_photo_sha256?: string | null;
  consent_location_last_evidence_id?: string | null;
  /** Optional sample attribute strictly ignored by PEPUDA-compliant consent rules */
  assured_age_band?: string;
  /**
   * Open/resolved consent-facts conflict held for human review. Present only
   * when rows or files disagreed about this policy's facts: the disputed
   * fields sit at null (unknown) until a person records which facts stand.
   */
  conflict_review?: ConsentConflictReview;
}

/** The fact fields whose values a consent conflict can dispute, side by side. */
export const CONSENT_FACT_FIELDS = [
  'proposer_ne_assured', 'payer_ne_assured', 'cover_amount', 'accidental_multiplier',
  'cover_increase_12m', 'unrelated_lives_same_payer', 'beneficiary_relationship',
  'independent_contact_on_file', 'consent_record_exists', 'consent_via_independent_channel',
  'preferred_language', 'duress_alert',
] as const;
export type ConsentFactField = (typeof CONSENT_FACT_FIELDS)[number];
export type ConsentFactValue = boolean | number | string | null;

/** One source's asserted facts: a file row, or the record already on file. */
export interface ConsentFactObservation {
  /** 'On record' for the stored facts, otherwise the claim reference from the file. */
  source: string;
  claim_ref?: string;
  facts: Partial<Record<ConsentFactField, ConsentFactValue>>;
}

/** A recorded human decision on a consent conflict: which facts stand, decided by whom, when, and why. */
export interface ConsentConflictResolution {
  values: Partial<Record<ConsentFactField, ConsentFactValue>>;
  decided_by: string;
  decided_by_role: string;
  decided_at: string;
  reason: string;
}

export interface ConsentConflictReview {
  status: 'open' | 'resolved';
  detected_at: string;
  source: 'same_file_rows' | 'reimport';
  observations: ConsentFactObservation[];
  disputed_fields: ConsentFactField[];
  resolution?: ConsentConflictResolution;
  /** Earlier decisions, kept when a later file reopens the conflict. */
  history?: ConsentConflictResolution[];
}

export interface ConsentPolicyEvaluation {
  third_party: boolean;
  /** Assessed only when every fact the classification needs was supplied; otherwise Grey. */
  assessment_status: 'Assessed' | 'Not Fully Assessed';
  contact_independence_status:
    | 'n/a'
    | 'Independent contact on file'
    | 'Contact Independence Unverified — Escalate'
    | 'Independent contact unknown — Not fully assessed';
  consent_tier: 'n/a' | 'Standard' | 'Escalated' | 'Not Fully Assessed';
  /** Tier inputs complete? A Standard/Escalated tier needs every escalation-rule input supplied. */
  tier_assessment_status: 'Assessed' | 'Not Fully Assessed';
  consent_gap_status: 'OK' | 'CONSENT GAP' | 'CHANNEL NOT INDEPENDENT' | 'NOT FULLY ASSESSED';
  exposure_at_gap: number;
  escalation_reasons: string[];
  /** True while imported facts disagree and no person has decided which stand. */
  open_conflict: boolean;
  disputed_fields: ConsentFactField[];
}

/**
 * How an evidence record's `case_ref` binds to this workspace: a claim in the
 * workspace book ('claim'), a consent policy ('policy'), or an explicitly
 * authorised synthetic test reference ('synthetic'). Recorded at seal time by
 * the store-level binding guard (server/evidenceClaimBinding.ts); older
 * records without it are classified from the workspace books on read.
 */
export type EvidenceBindingKind = 'claim' | 'policy' | 'synthetic';

export interface EvidenceItemRecord {
  evidence_id: string;
  org_id: string;
  case_ref: string;
  binding_kind?: EvidenceBindingKind;
  title: string;
  content_summary: string;
  evidence_tag: EvidenceTag;
  source_adapter: string;
  sha256_content: string;
  prev_chain_hash: string;
  chain_hash: string;
  uploader_id: string;
  access_authority: string;
  custody_log: Array<{ actor: string; action: string; ts: string }>;
  created_at: string;
  attachment_meta?: IngestedAttachmentMeta;
  /** True when the original document bytes are retained and hash-verified. */
  original_stored?: boolean;
}

export interface VaultVerificationResult {
  /** Merkle root over the vault's chain hashes; null when the vault is empty. */
  merkle_root: string | null;
  valid: boolean;
  checked_count: number;
  failed_index: number | null;
  failed_evidence_id: string | null;
  reason: string | null;
}

export interface EvidenceItemIntegrityResult {
  evidence_id: string;
  case_ref: string;
  title: string;
  chain_link_valid: boolean;
  original_status:
    | 'verified'
    | 'hash_mismatch'
    | 'missing_original'
    | 'not_retained';
  expected_binary_sha256: string | null;
  actual_binary_sha256: string | null;
  byte_size_on_disk: number | null;
  examination_hash_status: 'verified' | 'hash_mismatch' | 'not_recorded';
  expected_examination_sha256: string | null;
  actual_examination_sha256: string | null;
  mismatch_reasons: string[];
}

export interface EvidenceIntegritySweepResult {
  checked_at: string;
  valid: boolean;
  chain: VaultVerificationResult;
  totals: {
    items_checked: number;
    originals_expected: number;
    originals_verified: number;
    originals_mismatched: number;
    originals_missing: number;
    examination_hashes_checked: number;
    examination_hashes_mismatched: number;
  };
  mismatches: EvidenceItemIntegrityResult[];
  items: EvidenceItemIntegrityResult[];
}

export interface TippingOffLintResult {
  ok: boolean;
  violations: string[];
}

/**
 * Columns from an insurer's own claims file that the routing rules read. The
 * built-in sample claims have none of these: they use the fixture table in
 * scenarios.ts. An imported row carries what its file actually held, and a
 * column the file did not have stays absent here rather than being invented.
 */
export interface ClaimRoutingSource {
  product_code?: string;
  cause_of_death?: string;
  bank_account?: string;
  phone?: string;
  beneficiary_name?: string;
  claim_date?: string;
  /** The file's own date-of-death column (Step 3), when it carried one. */
  date_of_death?: string;
  policy_inception_date?: string;
  death_registered_date?: string;
  dha_office?: string;
  informant?: string;
  doctor?: string;
  funeral_parlour?: string;
  document_ref?: string;
  /** Beneficiary nomination section from the file ('C' or 'D' for a funeral-parlour scheme payout). */
  beneficiary_section?: string;
  /** Section A claimant contact details from the file, matched across policies by the shared-details rules. */
  email?: string;
  physical_address?: string;
  /** Certifying doctor's practice province, and the province of death (S-05 geography check). */
  doctor_province?: string;
  death_province?: string;
  /** Policy taken through an employer: claim-form Sections G/H then apply. */
  employer_policy?: boolean;
  /** Parlour invoice reference from the file (master reference row 11). */
  parlour_invoice_ref?: string;
  /** Sum assured in rand as written on the file (row 15: claim amount compared against it). */
  sum_assured_zar?: string;
  /** Only interim DHA-1577 proof on file, final death certificate not yet matched (row 27). */
  interim_death_certificate?: boolean;
  /** Name of the file this claim arrived in (or 'typed-in claim'); stamped at import so a later removal can name its source. */
  source_file?: string;
}

export interface ClaimPreviewRecord {
  claim_id: string;
  policy_ref: string;
  deceased_alias: string;
  submitted_at: string;
  death_to_reg_days: number;
  inception_to_death_days: number;
  bi1663_box24_word_of_mouth: boolean;
  living_person_signal: boolean;
  dha_office_outlier: boolean;
  certifier_cluster_id: string | null;
  parlour_name: string;
  voluntary_parlour_elected: boolean;
  avs_r_status: 'MATCHED' | 'MISMATCH' | 'UNVERIFIED';
  agent_churn_flag: boolean;
  claim_amount: number;
  has_dispute_notice: boolean;
  dispute_opened_at: string | null;
  dispute_reason: string | null;
  status: string;
  /** Present only on a claim added from the insurer's own file. */
  routing_source?: ClaimRoutingSource;
  /**
   * True only on a claim ClaimTrace itself created as sample data. This is the
   * provenance the sample book is cleared by: never the reference string, which
   * an insurer's own file could happen to match.
   */
  sample_book?: boolean;
}

export interface ClaimTimerStatus {
  initial_deadline_iso: string;
  initial_business_days_elapsed: number;
  initial_business_days_remaining: number;
  initial_breached: boolean;
  dispute_deadline_iso: string | null;
  dispute_business_days_elapsed: number | null;
  dispute_business_days_remaining: number | null;
  dispute_breached: boolean;
  fic_advisory_deadline_iso: string;
  clock_label: string;
}

export interface HumanDecisionRecord {
  decision_id: string;
  org_id: string;
  target_type:
    | 'recovery_route'
    | 'consent_hold'
    | 'claim_deferment'
    | 'claim_repudiation';
  target_ref: string;
  selected_action: string;
  reviewer_id: string;
  reviewer_role: RoleId;
  objective_reasons: string[];
  counsel_note?: string;
  /** Evidence the reviewer cited for this decision (Step 2, F4). */
  evidence_refs?: string[];
  decided_at: string;
}

export interface AuditLogRecord {
  audit_id: string;
  org_id: string;
  actor_role: RoleId;
  actor_id: string;
  action: string;
  object_type: string;
  object_id: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface KpiAuditNoteRecord {
  note_id: string;
  org_id: string;
  content: string;
  created_at: string;
  author_id: string;
  author_name: string;
  author_role: RoleId;
  include_in_pdf: boolean;
}

export type ClaimAgentId =
  | 'investigator_lead'
  | 'claims_sla_coordinator'
  | 'document_evidence_analyst'
  | 'entity_geospatial_analyst'
  | 'network_payout_analyst'
  | 'tool_integration_auditor';

export type ClaimAgentProposalType =
  | 'append_evidence_finding'
  | 'draft_basdeo_notice'
  | 'flag_human_review_hold';

export type ClaimAgentProposalStatus = 'pending' | 'approved' | 'rejected';

export interface ClaimAgentFinding {
  finding_id: string;
  reason_code: string;
  summary: string;
  evidence_tag: EvidenceTag;
  source_ref: string;
  evidence_type: string;
  coverage_status: 'Verified' | 'Contradicted' | 'Unverified' | 'Unavailable';
  visual_record_disclaimer?: string | null;
}

export interface ClaimAgentBrief {
  case_reference: string;
  purpose_and_checks_run: string[];
  findings: ClaimAgentFinding[];
  conflicting_or_missing_info: string[];
  innocent_explanations: string[];
  what_would_resolve: string[];
  suggested_next_human_step: string;
  audit_references: string[];
  advisory_disclaimer: string;
  narrative_summary: string;
  prompt_injection_warnings: string[];
}

export interface ClaimAgentRunRecord {
  run_id: string;
  org_id: string;
  claim_id: string;
  agent_id: ClaimAgentId;
  agent_name: string;
  requested_by_role: RoleId;
  requested_by_id: string;
  prompt_text: string;
  provider_label: string;
  model_label: string;
  synthetic_only: true;
  duration_ms?: number;
  brief: ClaimAgentBrief;
  created_at: string;
}

export interface ClaimAgentProposalRecord {
  proposal_id: string;
  run_id: string;
  org_id: string;
  claim_id: string;
  agent_id: ClaimAgentId;
  proposal_type: ClaimAgentProposalType;
  title: string;
  rationale: string;
  proposed_payload: {
    case_ref?: string;
    evidence_tag?: EvidenceTag;
    evidence_summary?: string;
    notice_text?: string;
    suggested_status?: string;
    objective_reasons?: string[];
  };
  lint_ok: boolean;
  lint_violations: string[];
  status: ClaimAgentProposalStatus;
  reviewed_by_role: RoleId | null;
  reviewed_by_id: string | null;
  reviewed_by_name: string | null;
  reviewer_note: string | null;
  reviewed_at: string | null;
  committed_ref: string | null;
  created_at: string;
}

export type ClaimAgentActionCategory =
  | 'analysis_run'
  | 'automated_check'
  | 'guardrail_lint'
  | 'human_gate';

export type ClaimAgentActionOutcomeStatus =
  | 'completed'
  | 'verified'
  | 'warning'
  | 'blocked'
  | 'pending'
  | 'approved'
  | 'rejected';

export interface ClaimAgentActionHistoryItem {
  action_id: string;
  claim_id: string;
  run_id: string;
  timestamp: string;
  agent_id: ClaimAgentId;
  agent_name: string;
  category: ClaimAgentActionCategory;
  action_type: string;
  outcome: string;
  outcome_status: ClaimAgentActionOutcomeStatus;
  detail: string;
  reference: string;
}

export interface AgentPerformanceSummary {
  total_runs: number;
  unique_claims_processed: number;
  total_claims_universe: number;
  coverage_pct: number;
  avg_time_to_insight_ms: number;
  median_time_to_insight_ms: number;
  p95_time_to_insight_ms: number;
  total_proposals: number;
  reviewed_proposals: number;
  approved_proposals: number;
  rejected_proposals: number;
  pending_proposals: number;
  manual_override_rate_pct: number;
  human_acceptance_rate_pct: number;
  avg_human_review_latency_minutes: number | null;
}

export interface AgentTimeSeriesPoint {
  run_id: string;
  label: string;
  claim_id: string;
  agent_id: ClaimAgentId;
  agent_name: string;
  provider_label: string;
  time_to_insight_ms: number;
  findings_count: number;
  approvals_count: number;
  overrides_count: number;
  pending_count: number;
  created_at: string;
}

export interface AgentBySpecialistMetric {
  agent_id: ClaimAgentId;
  short_name: string;
  agent_name: string;
  claims_processed: number;
  runs_count: number;
  avg_time_to_insight_ms: number;
  approved_count: number;
  override_count: number;
  pending_count: number;
  override_rate_pct: number;
}

export interface AgentAnalyticsReport {
  summary: AgentPerformanceSummary;
  by_specialist: AgentBySpecialistMetric[];
  timeline: AgentTimeSeriesPoint[];
}


