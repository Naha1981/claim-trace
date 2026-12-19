import type { RoleId } from '../src/lib/engine/types';
// Role-based access control matrix from Thabiso's implementation spec
// (2026-11-28, PRD v1.2 section 30). Encoded as data so the backend
// authorises every request against it: access by role, tenant and object;
// every adverse action needs explicit approval rights; executives get
// summaries, not raw evidence.
//
// Access values:
//   yes     full access
//   no      denied
//   limited narrowed access (e.g. partial evidence)
//   summary aggregated value data only, never raw evidence

export type Access = 'yes' | 'no' | 'limited' | 'summary';

/** The one list of roles. Sign-up, role assignment, the access matrix and the tests all read this. */
export const SPEC_ROLES = [
  'policyholder',
  'beneficiary',
  'agent',
  'assessor',
  'claims_manager',
  'investigator',
  'senior_investigator',
  'head_of_recoveries',
  'finance',
  'compliance',
  'legal',
  'executive',
  'insurer_admin',
  'nahalabs_support',
] as const;
export type SpecRole = (typeof SPEC_ROLES)[number];
export const isSpecRole = (r: unknown): r is SpecRole => typeof r === 'string' && (SPEC_ROLES as readonly string[]).includes(r);

export type Capability =
  | 'view_own_policy'
  | 'view_own_claim'
  | 'submit_claim'
  | 'upload_claim_document'
  | 'view_claim_indicators'
  | 'view_evidence'
  | 'raise_indicator'
  | 'hold_claim'
  | 'request_documents'
  | 'escalate_claim'
  | 'approve_hold'
  | 'reduce_claim'
  | 'decline_claim'
  | 'refer_to_saps'
  | 'view_recovery_case'
  | 'create_recovery_case'
  | 'recommend_recovery_route'
  | 'approve_recovery_route'
  | 'record_recovery_payment'
  | 'reconcile_recovery_payment'
  | 'write_off_recovery'
  | 'confirm_saving'
  | 'view_savings_ledger'
  | 'view_audit_log'
  | 'manage_users'
  | 'manage_integrations'
  | 'manage_model_thresholds'
  | 'approve_model_change'
  | 'kill_switch'
  // Traffic-light routing (server/claimRouting.ts). ClaimTrace recommends; these
  // record a person's review. None of them declines, holds or pays a claim.
  | 'red_review_clear'
  | 'red_review_act'
  | 'amber_review_act'
  // Insurer staff registering a claim from their own claims system or file
  // (POST /api/v1/claims). Separate from submit_claim, which is a beneficiary's
  // or agent's own lodgement and also gates appeals.
  | 'register_claim'
  | 'record_payment_status';

type Row = Partial<Record<SpecRole, Access>>;

export const ROLE_LABELS: Record<SpecRole, string> = {
  policyholder: 'Policyholder',
  beneficiary: 'Beneficiary',
  agent: 'Agent',
  assessor: 'Claims assessor',
  claims_manager: 'Claims manager',
  investigator: 'Investigator',
  senior_investigator: 'Senior investigator',
  head_of_recoveries: 'Head of Recoveries',
  finance: 'Finance partner',
  compliance: 'Compliance officer',
  legal: 'Legal',
  executive: 'Executive',
  insurer_admin: 'Insurer administrator',
  nahalabs_support: 'NahaLabs support',
};

// The matrix. A missing cell means no. Roles not listed in the spec's matrix
// (senior_investigator, nahalabs_support) follow the spec's role definitions:
// senior investigator approves serious investigations; support has no evidence
// access by default.
export const RBAC_MATRIX: Record<Capability, Row> = {
  view_own_policy: { policyholder: 'yes', assessor: 'yes', claims_manager: 'yes', investigator: 'yes', head_of_recoveries: 'yes', finance: 'yes', compliance: 'yes', legal: 'yes', executive: 'yes', insurer_admin: 'yes', senior_investigator: 'yes' },
  view_own_claim: { policyholder: 'yes', beneficiary: 'yes', agent: 'yes', assessor: 'yes', claims_manager: 'yes', investigator: 'yes', head_of_recoveries: 'yes', finance: 'yes', compliance: 'yes', legal: 'yes', executive: 'yes', insurer_admin: 'yes', senior_investigator: 'yes' },
  submit_claim: { beneficiary: 'yes', agent: 'yes' },
  upload_claim_document: { beneficiary: 'yes', agent: 'yes', assessor: 'yes', claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes' },
  view_claim_indicators: { assessor: 'yes', claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes', head_of_recoveries: 'yes', compliance: 'yes', legal: 'yes', executive: 'summary' },
  view_evidence: { beneficiary: 'limited', agent: 'limited', assessor: 'yes', claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes', head_of_recoveries: 'yes', finance: 'limited', compliance: 'yes', legal: 'yes', executive: 'summary' },
  raise_indicator: { assessor: 'yes', claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes' },
  hold_claim: { assessor: 'yes', claims_manager: 'yes' },
  request_documents: { assessor: 'yes', claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes' },
  escalate_claim: { assessor: 'yes', claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes' },
  approve_hold: { claims_manager: 'yes' },
  reduce_claim: { claims_manager: 'yes', legal: 'yes' },
  decline_claim: { claims_manager: 'yes', legal: 'yes' },
  refer_to_saps: { investigator: 'yes', senior_investigator: 'yes', compliance: 'yes', legal: 'yes' },
  view_recovery_case: { claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes', head_of_recoveries: 'yes', finance: 'yes', compliance: 'yes', legal: 'yes', executive: 'summary' },
  create_recovery_case: { claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes', head_of_recoveries: 'yes' },
  recommend_recovery_route: { head_of_recoveries: 'yes' },
  approve_recovery_route: { head_of_recoveries: 'yes', legal: 'yes' },
  record_recovery_payment: { head_of_recoveries: 'yes', finance: 'yes' },
  reconcile_recovery_payment: { head_of_recoveries: 'yes', finance: 'yes' },
  write_off_recovery: { head_of_recoveries: 'yes', legal: 'yes' },
  confirm_saving: { finance: 'yes' },
  view_savings_ledger: { claims_manager: 'yes', head_of_recoveries: 'yes', finance: 'yes', compliance: 'yes', executive: 'yes' },
  view_audit_log: { assessor: 'limited', claims_manager: 'limited', investigator: 'limited', senior_investigator: 'limited', head_of_recoveries: 'limited', finance: 'limited', compliance: 'yes', legal: 'yes', insurer_admin: 'yes' },
  manage_users: { insurer_admin: 'yes' },
  manage_integrations: { insurer_admin: 'yes' },
  manage_model_thresholds: { compliance: 'yes' },
  approve_model_change: { compliance: 'yes' },
  kill_switch: { compliance: 'yes', insurer_admin: 'yes' },
  // Clearing a red claim for normal processing is a claims decision-maker's call.
  red_review_clear: { claims_manager: 'yes', senior_investigator: 'yes' },
  // Asking for verification, referring or escalating a red claim.
  red_review_act: { assessor: 'yes', claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes' },
  // Working an amber post-payment review.
  amber_review_act: { assessor: 'yes', claims_manager: 'yes', investigator: 'yes', senior_investigator: 'yes', head_of_recoveries: 'yes' },
  // Recording the insurer's own payment event (synthetic). ClaimTrace never pays.
  record_payment_status: { claims_manager: 'yes', finance: 'yes' },
  // The same staff who may upload a claims file may register one claim through the API.
  register_claim: { insurer_admin: 'yes', claims_manager: 'yes', assessor: 'yes', investigator: 'yes', senior_investigator: 'yes', head_of_recoveries: 'yes' },
};

export function can(role: SpecRole, capability: Capability): boolean {
  return RBAC_MATRIX[capability]?.[role] === 'yes';
}

export function accessOf(role: SpecRole, capability: Capability): Access {
  return RBAC_MATRIX[capability]?.[role] ?? 'no';
}

// Extra roles: an account holds one main role, plus (rarely) extra roles on top.
// Only one case exists: whoever creates a new organisation at sign-up holds
// claims_manager as well as insurer_admin, so the person who set the organisation
// up can work its claims queue straight away (stranger pass, 19 Dec 2026).
// Nothing else grants an extra role: an invited admin, a role change, an existing
// account or organisation never gets one. The extra role belongs to the account
// in the creator's own organisation only; it is never a cross-tenant grant.

/** The only roles that may be held as an extra role. */
export const EXTRA_ROLES_ALLOWED: readonly SpecRole[] = ['claims_manager'];
/** What an organisation's creator holds on top of insurer_admin, set once at sign-up. */
export const CREATOR_EXTRA_ROLES: readonly SpecRole[] = ['claims_manager'];

/** Keeps only allowed extra roles, once each, in a fixed order. Anything else is dropped. */
export function cleanExtraRoles(x: unknown): SpecRole[] {
  if (!Array.isArray(x)) return [];
  return EXTRA_ROLES_ALLOWED.filter((r) => x.includes(r));
}

const ACCESS_RANK: Record<Access, number> = { no: 0, summary: 1, limited: 2, yes: 3 };
/** The widest access any of these roles has to a capability (main role plus extra roles). */
export function accessOfAny(roles: readonly SpecRole[], capability: Capability): Access {
  let best: Access = 'no';
  for (const r of roles) { const a = accessOf(r, capability); if (ACCESS_RANK[a] > ACCESS_RANK[best]) best = a; }
  return best;
}

// Object-level rules from the spec, enforced with the matrix:
//   * a user may access only objects within their tenant;
//   * an agent may access only claims they originated or are assigned to;
//   * an assessor may access only claims assigned to their team;
//   * an investigator may access only cases assigned to them or their team;
//   * finance sees ledger and reconciliation, not full claim evidence;
//   * compliance sees audit, consent and control data;
//   * legal sees adverse-action and referral evidence;
//   * executives receive aggregated value data, not raw evidence;
//   * NahaLabs support has no evidence access unless explicitly time-bound
//     and approved (not implemented: no evidence access, period).
export function canAccessObject(
  role: SpecRole,
  capability: Capability,
  object: { tenant_id: string },
  subject: { tenant_id: string },
): boolean {
  if (object.tenant_id !== subject.tenant_id) return false;
  return accessOf(role, capability) !== 'no';
}

// The sample roles the pilot contact tests with, mapped to the nearest spec role. Sample
// mode keeps working exactly as before; this mapping is only used so the new
// spec endpoints answer consistently while auth is off.
// Typed on the legacy RoleId list, so a legacy role without a mapping does not compile.
export const DEMO_ROLE_MAP: Record<RoleId, SpecRole> & Record<string, SpecRole | undefined> = {
  head_of_forensics: 'investigator',
  legal_recoveries: 'head_of_recoveries',
  finance_cfo: 'finance',
  compliance_dpo: 'compliance',
  underwriter: 'policyholder',
};
