/**
 * Server-side claim binding for Evidence Vault writes.
 *
 * currentClaimRefs must come from the caller's AsyncLocalStorage-scoped
 * NahaShieldStore snapshot. Workspace claims are accepted only when their
 * tenant_id exactly matches the signed-in bearer identity. No caller-supplied
 * tenant header or role header participates in this check.
 */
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
