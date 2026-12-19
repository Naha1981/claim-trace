// What the signed-in role may do on screen. Mirrors the role matrix in
// server/rbacMatrix.ts; the server still decides every request. Pages use this
// only to say "view only" up front instead of refusing after the work.
import { storedAuth, type AuthSession } from './clientAuth';
import { storedRefreshToken } from './tenantAuth';
import { getToken } from '../engine/tenantAccess';

/** Roles that never see the claim book (own claims only, or no evidence at all). */
export const NO_CLAIM_BOOK = ['policyholder', 'beneficiary', 'agent', 'nahalabs_support'] as const;
/** Roles that may record any claim-review decision. */
export const DECIDES = ['claims_manager', 'investigator', 'senior_investigator', 'legal', 'head_of_recoveries'] as const;
/** Roles that may keep a claim open or escalate it, but not clear it. */
export const DECIDES_LIMITED = ['assessor'] as const;
/** Roles that may run the address check (they upload documents or raise indicators). */
export const ADDRESS_CHECK = ['beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator'] as const;
/** Roles that may run the Google address check and record whether the property matches the schedule (raise_indicator). */
export const GOOGLE_ADDRESS_CHECK = ['assessor', 'claims_manager', 'investigator', 'senior_investigator'] as const;
/** Roles that may sign off savings on the Finance sign-off desk. */
export const SIGNS_OFF = ['finance', 'claims_manager'] as const;

export const SPEC_ROLE_LABELS: Record<string, string> = {
  policyholder: 'Policyholder', beneficiary: 'Beneficiary', agent: 'Broker or agent', assessor: 'Assessor',
  claims_manager: 'Claims manager', investigator: 'Investigator', senior_investigator: 'Senior investigator',
  head_of_recoveries: 'Head of recoveries', finance: 'Finance', compliance: 'Compliance', legal: 'Legal',
  executive: 'Executive', insurer_admin: 'Insurer admin', nahalabs_support: 'NahaLabs support',
};

const has = (list: readonly string[], role: string | null | undefined) => !!role && list.includes(role);

/** Every role a session holds: its main role plus any extra grant (only an organisation's creator
 *  has one, the view-only routing_viewer, granted by the server at sign-up). Empty for a visitor. */
export function rolesOfSession(a: Pick<AuthSession, 'role' | 'extraRoles'> | null | undefined): string[] {
  return a ? [a.role, ...(a.extraRoles ?? [])] : [];
}

/** The signed-in account role (one of the 14), or null for a visitor. */
export function signedInRole(): string | null {
  return storedAuth()?.role ?? null;
}

export function roleLabel(role: string | null | undefined): string {
  return role ? (SPEC_ROLE_LABELS[role] ?? role.replace(/_/g, ' ')) : 'Visitor';
}

/** True when signed in to a real organisation account (not a sample role login). */
export function isOrgAccount(): boolean {
  return !!storedAuth() && !!storedRefreshToken();
}

export type DecisionRight = 'all' | 'limited' | 'none' | 'visitor';
export function decisionRight(role: string | null = signedInRole()): DecisionRight {
  if (!role) return 'visitor';
  if (has(DECIDES, role)) return 'all';
  if (has(DECIDES_LIMITED, role)) return 'limited';
  return 'none';
}

/** null = allowed (or a visitor, who may try the sample); otherwise a plain reason. */
export function addressCheckBlock(role: string | null = signedInRole()): string | null {
  if (!role || has(ADDRESS_CHECK, role)) return null;
  return `The address check is for claims and investigation roles. As ${roleLabel(role)} you can read results but not run a check.`;
}

/** null = may run the Google address check; otherwise a plain reason. Visitors are told to sign in. */
export function googleAddressCheckBlock(role: string | null = signedInRole()): string | null {
  if (!role) return null;
  if (has(GOOGLE_ADDRESS_CHECK, role)) return null;
  return `Running an address check and recording the result is for assessors, claims managers and investigators. As ${roleLabel(role)} you can read results. Add a claims user under Settings, Users and roles.`;
}

/** Bearer token for the Finance sign-off desk: the older sample sign-in or the role login. */
export function deskToken(): string {
  return getToken() || storedAuth()?.token || '';
}

/** True when the role login may sign off savings on the desk. */
export function roleMaySignOff(role: string | null = signedInRole()): boolean {
  return has(SIGNS_OFF, role);
}
