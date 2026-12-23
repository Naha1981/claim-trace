// UX v2 calls to the existing server routes. The server takes the organisation and role from the
// sign-in on every request; nothing here sends a tenant or a role it chose.
import { readHeaders, reloadClaimRouting } from '../../lib/routing/useClaimRouting';
import { friendlyMessage } from '../../lib/friendlyError';

const key = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);

async function post<T>(path: string, body: unknown, idempotent = true): Promise<T> {
  const res = await fetch(`/api/v1/claim-routing${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...readHeaders(), ...(idempotent ? { 'idempotency-key': key() } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({})) as { error?: { message?: string } | string; message?: string };
  if (!res.ok) {
    const own = typeof data.error === 'object' ? data.error?.message : typeof data.error === 'string' ? data.error : data.message;
    throw new Error(own && own.length < 400 ? own : friendlyMessage(res.status, data));
  }
  return data as T;
}

/** Writes one line to the routing audit: an export, a print, a PDF download or a copied draft. */
export function auditUi(action: 'export_csv' | 'download_pdf' | 'print' | 'copy_draft', extra: { claim_ref?: string; route?: string; rows?: number } = {}): Promise<unknown> {
  // 21 Dec: the server refuses any write without an Idempotency-Key (global rule), so this record must
  // carry one. Without it every export, print and PDF audit line was refused with a 400 and silently lost.
  return post('/ui-audit', { action, ...extra });
}

export function actOnReview(reviewId: string, kind: 'red_pre_payout' | 'amber_post_payment', action: string, reason: string, evidenceRefs: string[] = []): Promise<unknown> {
  return post(`/reviews/${encodeURIComponent(reviewId)}/${kind === 'red_pre_payout' ? 'disposition' : 'action'}`, {
    action,
    reason,
    ...(evidenceRefs.length ? { evidence_refs: evidenceRefs } : {}),
  }).then((x) => { void reloadClaimRouting(); return x; });
}

export function recordPayment(claimRef: string, body: { payment_ref: string; amount_paid_cents: number; paid_at: string }): Promise<unknown> {
  return post(`/claims/${encodeURIComponent(claimRef)}/payment-recorded`, body).then((x) => { void reloadClaimRouting(); return x; });
}

export function logManualVerification(claimRef: string, body: { check: string; outcome: string; reference: string; verifier_name: string; verified_on: string; proof_name: string; proof_sha256: string; note?: string; rule_id?: string | null }): Promise<unknown> {
  return post(`/claims/${encodeURIComponent(claimRef)}/manual-verifications`, body);
}

export function logCorrection(claimRef: string, body: { field: string; read_value: string; corrected_value: string; reason: string; rule_id?: string | null; evidence_ref?: string | null }): Promise<unknown> {
  return post(`/claims/${encodeURIComponent(claimRef)}/corrections`, body);
}

/** Runs the routing again over the claims on file (the same engine, the same rules). */
export function recheck(): Promise<unknown> {
  return post('/assess', {}).then((x) => { void reloadClaimRouting(); return x; });
}

/** SHA-256 of a file on this device, as sha256:<hex>. */
export async function sha256Of(bytes: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return 'sha256:' + [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function downloadText(name: string, text: string, type = 'text/csv'): void {
  const u = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = u; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(u), 5000);
}
