// Step 1 of the corrections plan: what a signed-out request may see, and what
// the sample cookie may open.
//
//   - A signed-out request with no valid sample opt-in gets an empty shell:
//     no organisation, workspace, user or workflow data (F1). The shell never
//     carries a desk user's identity either: the actor is a fixed signed-out
//     visitor, so a role header cannot make the reply name a synthetic user.
//   - ct_sample=1 opens the synthetic sample book only on a synthetic-data
//     host, and only the synthetic rows: uploaded/intake rows that happen to
//     sit in the demo store, the audit trail, user and workflow records are
//     stripped before anything leaves (F22). On a host that may hold an
//     insurer's own records the cookie is ignored entirely.
import { syntheticData } from './dataMode';
import { SYNTHETIC_CONSENT_POLICIES } from '../db/seeds/syntheticData';
import type { ConsentPolicyInput } from '../src/lib/engine/types';

export type StateActorContext = { role: string; userId: string; displayName: string };

/** True when this browser opted into the sample walkthrough (ct_sample=1). */
export function sampleCookieOptedIn(headers: { cookie?: unknown }): boolean {
  return /(?:^|;\s*)ct_sample=1(?:;|$)/.test(String(headers.cookie || ''));
}

/**
 * The sample cookie may open sample data only where sample data is all there
 * is: a synthetic-data host (CLAIMTRACE_DATA_MODE=synthetic). Any other mode,
 * including an invalid one, never honours the cookie.
 */
export function sampleVisitorAllowed(
  headers: { cookie?: unknown },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return syntheticData(env) && sampleCookieOptedIn(headers);
}

/** The one actor a signed-out shell may name: nobody signed in, no desk user. */
export const SIGNED_OUT_ACTOR: StateActorContext = {
  role: 'head_of_forensics',
  userId: 'signed-out-visitor',
  displayName: 'Signed-out visitor',
};

/**
 * The whole signed-out reply without a valid sample opt-in: the empty arrays
 * the client renders from and nothing about any workspace, organisation,
 * user or workflow. The actor argument is accepted for call-site symmetry
 * and deliberately not echoed: a stranger's role header must not make this
 * reply name (or become) a desk user.
 */
export function signedOutStatePayload(_actor?: StateActorContext) {
  return {
    signed_out: true as const,
    claims_preview: [],
    ledger_entries: [],
    recovery_cases: [],
    decisions: [],
    evidence_items: [],
    guardrails: [],
    audit_log: [],
    agent_proposals: [],
    agent_runs: [],
    consent_policies: [],
    vault_verification: { valid: false },
    active_actor: { ...SIGNED_OUT_ACTOR },
  };
}

/** A reference that belongs to the synthetic demo book, never to an uploaded file. */
const isSyntheticRef = (value: unknown): boolean =>
  typeof value === 'string'
  && (value.startsWith('SYN-') || value.startsWith('SAMPLE-') || value.includes('-SYN-'));

/** The fields the sample filter reads; real snapshot rows carry more. */
interface ClaimRowLike { claim_id: string; sample_book?: boolean }
interface LedgerRowLike { entry_id: string; case_ref: string }
interface RecoveryRowLike { case_id: string; claim_ref: string }
interface EvidenceRowLike { case_ref: string }
interface DecisionRowLike { target_ref: string }
interface AgentRowLike { claim_id: string }

export interface SampleSnapshotLike {
  org_id: string;
  org_name: string;
  residency_region: string;
  psi_phase3_unlocked: boolean;
  recovery_cases: RecoveryRowLike[];
  ledger_entries: LedgerRowLike[];
  consent_policies: Array<Partial<ConsentPolicyInput> & { policy_id: string }>;
  claims_preview: ClaimRowLike[];
  evidence_items: EvidenceRowLike[];
  decisions: DecisionRowLike[];
  audit_log: unknown[];
  tamper_backup_items: unknown;
  anomaly_threshold_pct: number;
  anomaly_alerts: unknown[];
  kpi_audit_notes: unknown[];
  approval_workflows: Record<string, unknown>;
  agent_runs: AgentRowLike[];
  agent_proposals: AgentRowLike[];
  users?: unknown;
  guardrails?: unknown;
  db_mode?: string;
  vault_verification?: unknown;
  tamper_simulated?: boolean;
}

/**
 * The opted-in sample reply: the demo org's synthetic book only. Claims,
 * ledger rows, recovery cases, evidence, decisions and agent rows survive
 * only when their own reference is a synthetic one (or the row is marked as
 * the sample book); everything operational — users, approval workflows for
 * other rows, the audit trail (which carries intake entries), KPI notes and
 * anomaly alerts — is emptied, so the cookie cannot open intake logs or any
 * non-synthetic record even on a demo host.
 */
/** Public-safe copy of one consent policy: capture coordinates never leave the server. */
function publicConsentPolicy(policy: ConsentPolicyInput): ConsentPolicyInput {
  const hasReference = Number.isFinite(policy.assured_address_latitude) && Number.isFinite(policy.assured_address_longitude);
  const {
    assured_address_latitude: _lat,
    assured_address_longitude: _lon,
    assured_residential_address: _address,
    assured_address_accuracy_m: _accuracy,
    assured_address_source: _addressSource,
    assured_address_verified_at: _addressVerifiedAt,
    consent_location_last_latitude: _captureLat,
    consent_location_last_longitude: _captureLon,
    ...safePolicy
  } = policy;
  return { ...safePolicy, assured_address_reference_set: hasReference };
}

/**
 * The visitor sample mirrors the signed-in demo's consent book: synthetic
 * policies only, so consent rows from an uploaded file never open through
 * the sample cookie. When the snapshot carries no synthetic book, the demo
 * seed itself is the sample.
 */
function sampleConsentPolicies(policies: SampleSnapshotLike['consent_policies']): ConsentPolicyInput[] {
  const synthetic = policies.filter((p) => isSyntheticRef(p.policy_id));
  const source = (synthetic.length ? synthetic : structuredClone(SYNTHETIC_CONSENT_POLICIES)) as ConsentPolicyInput[];
  return source.map(publicConsentPolicy);
}

export function sampleVisitorStatePayload(snap: SampleSnapshotLike, actor: StateActorContext) {
  const claims = snap.claims_preview.filter((c) => c.sample_book === true || isSyntheticRef(c.claim_id));
  const ledger = snap.ledger_entries.filter((e) => isSyntheticRef(e.entry_id) || isSyntheticRef(e.case_ref));
  const evidence = snap.evidence_items.filter((e) => isSyntheticRef(e.case_ref));
  const ledgerIds = new Set(ledger.map((e) => String(e.entry_id)));
  const workflows = Object.fromEntries(
    Object.entries(snap.approval_workflows).filter(([entryId]) => ledgerIds.has(entryId)),
  );
  return {
    ...snap,
    claims_preview: claims,
    ledger_entries: ledger,
    recovery_cases: snap.recovery_cases.filter((r) => isSyntheticRef(r.case_id) || isSyntheticRef(r.claim_ref)),
    decisions: snap.decisions.filter((d) => isSyntheticRef(d.target_ref)),
    evidence_items: evidence,
    audit_log: [],
    anomaly_alerts: [],
    kpi_audit_notes: [],
    approval_workflows: workflows,
    agent_runs: snap.agent_runs.filter((r) => isSyntheticRef(r.claim_id)),
    agent_proposals: snap.agent_proposals.filter((p) => isSyntheticRef(p.claim_id)),
    consent_policies: sampleConsentPolicies(snap.consent_policies),
    tamper_backup_items: null,
    tamper_simulated: false,
    users: [],
    vault_verification: evidence.length === snap.evidence_items.length
      ? snap.vault_verification
      : { valid: false },
    active_actor: actor,
  };
}
