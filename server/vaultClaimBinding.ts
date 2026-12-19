// Evidence Vault claim binding (CT-UX-006, P0, 18 Dec 2026).
// Before this module, POST /api/vault/ingest and /api/vault/evidence sealed evidence to whatever
// case_ref the request carried: a claim of another organisation, a reference that exists nowhere,
// or a hardcoded sample reference when it was missing. The seal then made the wrong binding permanent.
// Now the server resolves the claim from the signed-in organisation's own claims book (the request
// workspace, which workspaceIsolation derives from the session, never from the request body) and
// refuses to seal when the claim cannot be resolved. A suggestion read from a document is never used.
import { createHash } from 'node:crypto';
import type { EvidenceItemRecord, VaultVerificationResult } from '../src/lib/engine/types';
import { verifyEvidenceChain } from '../src/lib/engine/vault';

export interface BookClaim { claim_id: string; policy_ref?: string | null }

export type ClaimBinding =
  | { ok: true; claim_id: string; policy_ref: string | null }
  | { ok: false; status: 422; code: 'CLAIM_REQUIRED' | 'CLAIM_NOT_IN_BOOK' | 'POLICY_NOT_CLAIM' | 'CLAIM_AMBIGUOUS'; error: string };

const MAX_REF = 60;

/**
 * Resolve the claim this evidence belongs to. Exact claim reference in the caller's own book only.
 * Nonexistent and other-organisation references get the same answer, so the reply never says whether
 * a claim exists somewhere else. A policy reference is not a claim; it is refused with a hint.
 */
export function bindEvidenceToClaim(book: readonly BookClaim[], raw: unknown): ClaimBinding {
  const ref = typeof raw === 'string' ? raw.trim() : '';
  if (!ref) {
    return { ok: false, status: 422, code: 'CLAIM_REQUIRED', error: 'Choose the claim this evidence belongs to. Nothing was sealed.' };
  }
  if (ref.length > MAX_REF) {
    return { ok: false, status: 422, code: 'CLAIM_NOT_IN_BOOK', error: 'That claim reference is too long. Nothing was sealed.' };
  }
  const exact = book.filter((c) => c.claim_id === ref);
  if (exact.length === 1) return { ok: true, claim_id: exact[0].claim_id, policy_ref: exact[0].policy_ref ?? null };
  if (exact.length > 1) {
    return { ok: false, status: 422, code: 'CLAIM_AMBIGUOUS', error: `More than one claim in your book has the reference ${ref}. Nothing was sealed; ask your administrator to correct the claims file.` };
  }
  const byPolicy = book.filter((c) => c.policy_ref && c.policy_ref === ref);
  if (byPolicy.length > 0) {
    return {
      ok: false, status: 422, code: 'POLICY_NOT_CLAIM',
      error: byPolicy.length === 1
        ? `${ref} is a policy reference. Choose the claim (${byPolicy[0].claim_id}) instead. Nothing was sealed.`
        : `${ref} is a policy reference with ${byPolicy.length} claims. Choose the claim. Nothing was sealed.`,
    };
  }
  return { ok: false, status: 422, code: 'CLAIM_NOT_IN_BOOK', error: `There is no claim ${ref} in your organisation's claims book. Nothing was sealed.` };
}

/** SHA-256 of the caller's Idempotency-Key, or null when absent or out of bounds. The raw key is never stored. */
export function requestKeyHash(header: unknown): string | null {
  const key = typeof header === 'string' ? header.trim() : '';
  if (!key || key.length > 200) return null;
  return createHash('sha256').update('vault-request:' + key).digest('hex');
}

/** Fingerprint of what the request asks to seal. Same key with a different fingerprint is refused. */
export function requestFingerprint(parts: Record<string, string | number | null | undefined>): string {
  const ordered = Object.keys(parts).sort().map((k) => [k, parts[k] ?? null]);
  return createHash('sha256').update(JSON.stringify(ordered)).digest('hex');
}

/** Tamper and restore demonstrations: synthetic data only, and only the sample insurer administrator account. */
export const DEMO_VAULT_ROLE = 'insurer_admin';
export function demoVaultControl(opts: { syntheticData: boolean; tokenRole: string | null }):
  | { allowed: true }
  | { allowed: false; status: 403 | 404; code: string; error: string } {
  if (!opts.syntheticData) {
    return { allowed: false, status: 404, code: 'NOT_AVAILABLE', error: 'The tamper demonstration does not exist on an insurer service.' };
  }
  if (!opts.tokenRole) {
    return { allowed: false, status: 403, code: 'SIGN_IN_REQUIRED', error: 'Sign in as the sample insurer administrator to run the tamper demonstration.' };
  }
  if (opts.tokenRole !== DEMO_VAULT_ROLE) {
    return { allowed: false, status: 403, code: 'ROLE_NOT_ALLOWED', error: `Your role (${opts.tokenRole.replace(/_/g, ' ')}) cannot run the tamper demonstration. Only the insurer administrator can.` };
  }
  return { allowed: true };
}

/**
 * Tamper demonstration on a disposable copy. The stored vault, its hashes, originals and backups are
 * never touched: the copy is changed in memory, checked, and thrown away.
 */
export function previewTamper(items: readonly EvidenceItemRecord[]): VaultVerificationResult & { demonstration: true; stored_vault_changed: false } {
  const copy = structuredClone(items) as EvidenceItemRecord[];
  if (copy.length < 2) {
    return { ...verifyEvidenceChain(copy), valid: false, reason: 'The demonstration needs at least 2 sealed records.', demonstration: true, stored_vault_changed: false };
  }
  const i = Math.min(1, copy.length - 1);
  copy[i] = { ...copy[i], content_summary: copy[i].content_summary + ' [DEMONSTRATION_ALTERED_FIGURE]' };
  return { ...verifyEvidenceChain(copy), demonstration: true, stored_vault_changed: false };
}
