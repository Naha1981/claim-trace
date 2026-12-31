/**
 * Server-side claim binding for Evidence Vault writes.
 *
 * currentClaimRefs must come from the caller's AsyncLocalStorage-scoped
 * NahaShieldStore snapshot. Workspace claims are accepted only when their
 * tenant_id exactly matches the signed-in bearer identity. No caller-supplied
 * tenant header or role header participates in this check.
 */
import type { EvidenceBindingKind } from '../src/lib/engine/types';

export type { EvidenceBindingKind };

export function evidenceCaseRefAllowed(input: {
  caseRef: unknown;
  tenantId: string | null;
  currentClaimRefs: ReadonlySet<string>;
  workspaceClaimTenantId: string | null;
}): boolean {
  const caseRef = typeof input.caseRef === 'string' ? input.caseRef.trim() : '';
  if (!caseRef || caseRef.length > 60) return false;
  if (input.currentClaimRefs.has(caseRef)) return true;
  return Boolean(input.tenantId && input.workspaceClaimTenantId === input.tenantId);
}

/**
 * Store-level defence in depth (CT-UX-006a). The HTTP guard above runs at the
 * route; this classifier runs inside NahaShieldStore.appendEvidence so every
 * internal caller is held to the same binding rules before anything is
 * sealed:
 *
 * - 'claim'    — the reference is a claim in this workspace's book. The one
 *   exception is `workspaceClaimVerified`, set only by the vault HTTP routes
 *   after their tenant-match check for claims held in the workspace registry
 *   rather than in this store's snapshot.
 * - 'policy'   — the reference is a consent policy in this workspace's book
 *   (the legitimate policy-linked consent evidence namespace).
 * - 'synthetic'— an explicitly authorised synthetic test reference: either a
 *   reviewed allowlisted ref, or a SYN-… reference from a caller that has
 *   declared the synthetic binding (the hosted/workforce synthetic routes,
 *   which validate their synthetic-only boundary before sealing). A
 *   hardcoded synthetic ref with no declaration is refused — it does not
 *   bypass workspace validation.
 *
 * With no declaration the kind is inferred from the workspace books; a
 * reference in neither book is refused as an orphan. The resolved kind is
 * recorded on the sealed item (`binding_kind`) so the vault can show which
 * namespace each record belongs to.
 */
export interface EvidenceBindingDeclaration {
  kind: EvidenceBindingKind;
  workspaceClaimVerified?: boolean;
}

/** Reviewed synthetic refs sealed by name (hosted acceptance, telecom sample). */
export const AUTHORISED_SYNTHETIC_EVIDENCE_REFS: readonly string[] = [
  'SYN-RC-004',
  'CLM-2026-0008',
];

const SYNTHETIC_EVIDENCE_REF = /^SYN(?:-[A-Z0-9]+(?:-[A-Z0-9]+)*)?$/;

export function isAuthorisedSyntheticEvidenceRef(caseRef: string): boolean {
  return AUTHORISED_SYNTHETIC_EVIDENCE_REFS.includes(caseRef) || SYNTHETIC_EVIDENCE_REF.test(caseRef);
}

export function classifyEvidenceBinding(input: {
  caseRef: unknown;
  declaredKind?: EvidenceBindingKind | string | null;
  workspaceClaimVerified?: boolean;
  currentClaimRefs: ReadonlySet<string>;
  currentPolicyRefs: ReadonlySet<string>;
}): EvidenceBindingKind {
  const caseRef = typeof input.caseRef === 'string' ? input.caseRef.trim() : '';
  if (!caseRef || caseRef.length > 60) {
    throw new Error('EVIDENCE_BINDING_REFUSED: evidence case reference is missing or too long');
  }
  const declared = input.declaredKind ?? null;
  if (declared !== null && declared !== 'claim' && declared !== 'policy' && declared !== 'synthetic') {
    throw new Error(`EVIDENCE_BINDING_REFUSED: unknown evidence binding kind for ${caseRef}`);
  }
  const isClaim = input.currentClaimRefs.has(caseRef);
  const isPolicy = input.currentPolicyRefs.has(caseRef);
  if (declared === 'claim') {
    if (isClaim || input.workspaceClaimVerified === true) return 'claim';
    throw new Error(`EVIDENCE_BINDING_REFUSED: claim ${caseRef} is not in this workspace`);
  }
  if (declared === 'policy') {
    if (isPolicy) return 'policy';
    throw new Error(`EVIDENCE_BINDING_REFUSED: policy ${caseRef} is not in this workspace`);
  }
  if (declared === 'synthetic') {
    if (isClaim || isPolicy) {
      throw new Error(`EVIDENCE_BINDING_REFUSED: ${caseRef} is a workspace ${isClaim ? 'claim' : 'policy'}, not synthetic evidence`);
    }
    if (isAuthorisedSyntheticEvidenceRef(caseRef)) return 'synthetic';
    throw new Error(`EVIDENCE_BINDING_REFUSED: synthetic reference ${caseRef} is not authorised`);
  }
  if (isClaim) return 'claim';
  if (isPolicy) return 'policy';
  throw new Error(
    `EVIDENCE_BINDING_REFUSED: reference ${caseRef} belongs to no claim or policy in this workspace (orphan evidence refused; synthetic references need an explicit synthetic binding)`,
  );
}
