// Browser helpers for the intake snapshot, reconciliation and proof screens.
// Calls are same-origin and carry the signed-in session; the server decides
// tenant and role. Messages shown to people never contain status codes.
import { authHeader } from './auth/clientAuth';
import { friendlyMessage, needsSignIn } from './friendlyError';
import { fmtR as fmtRPlain, isPersonalField, maskBank as maskBankPlain, type ClaimState, type FieldVariance, type IntakeField, type Proof, type ValueState, type VarianceClass } from './engine/intakeReconciliation';

export type { ClaimState, FieldVariance, Proof, ValueState, VarianceClass };
export { FIELD_LABELS, INTAKE_FIELDS, CAPTURE_SOURCES, LOW_CONFIDENCE_BELOW, maskBank } from './engine/intakeReconciliation';
/** Rand amount for the screen; non-breaking spaces keep "R 15 000" on one line. */
export const fmtR = (n: number) => fmtRPlain(n).replace(/ /g, '\u00a0');
export type { IntakeField, CaptureSource } from './engine/intakeReconciliation';

export type ChainView = { valid: boolean; records: number; head_hash: string; merkle_root: string | null; reason: string | null };
export type ClaimSummary = {
  claim_ref: string; label: 'uploaded' | 'demo'; status: ClaimState['status']; captured_at: string; lodged_on: string | null;
  amount_claimed_zar: number; product: string; source_file: string; fields_captured: number; low_confidence: number; awaiting_check: number;
  checked_before_assessment: boolean | null;
  variance: { variances: number; leakage: number; unexplained: number; corrected: number; rand_found_zar: number; rand_protected_zar: number } | null;
};
export type ReconStatus = { database: boolean; label: 'uploaded' | 'demo'; can_see_personal: boolean; can_review: boolean; can_assess: boolean; can_close: boolean; can_lodge: boolean };

export class ReconError extends Error {
  constructor(message: string, readonly signIn: boolean, readonly status: number) { super(message); }
}

export function reconFetch<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  return apiJson<T>('/api/reconciliation' + path, init);
}

/** Party cards (people, providers and contact points on a claim). */
export function partyFetch<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  return apiJson<T>('/api/parties' + path, init);
}

/** Claim network leads (collision rules, Fraud Network Phase 2). */
export function networkFetch<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  return apiJson<T>('/api/network' + path, init);
}

async function apiJson<T>(url: string, init: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? 'GET',
      headers: { ...authHeader(), ...(init.body ? { 'content-type': 'application/json' } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ReconError('Could not reach ClaimTrace. Check your connection and try again.', false, 0);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // The database message is plain words and tells the person what to do.
    const msg = res.status === 503 && typeof (body as { error?: unknown }).error === 'string' ? (body as { error: string }).error : friendlyMessage(res.status, body);
    throw new ReconError(msg, needsSignIn(res.status, body), res.status);
  }
  return body as T;
}

/** Downloads the evidence pack with the session header, then saves it as a file. */
export async function downloadEvidencePack(claimRef: string): Promise<void> {
  const res = await fetch(`/api/reconciliation/claims/${encodeURIComponent(claimRef)}/evidence-pack.pdf`, { headers: authHeader() });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ReconError(friendlyMessage(res.status, body, 'The evidence pack did not download. Try again.'), needsSignIn(res.status, body), res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ClaimTrace_Evidence_Pack_${claimRef.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Opens another screen with a claim selected, without a full reload. */
export function openWithClaim(path: '/intake-snapshot' | '/reconcile' | '/vault', claimRef: string): void {
  window.history.pushState({}, '', `${path}?claim=${encodeURIComponent(claimRef)}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0 });
}

export function claimFromUrl(): string {
  try { return new URLSearchParams(window.location.search).get('claim') ?? ''; } catch { return ''; }
}

export const STATUS_LABEL: Record<ClaimState['status'], string> = {
  open: 'Open', in_assessment: 'In assessment', paid: 'Paid', declined: 'Declined', closed: 'Closed',
};
export const SOURCE_LABEL: Record<string, string> = { voice: 'Voice', chat: 'Chat', document: 'Document', portal: 'Portal', manual: 'Manual' };
export const CLASS_LABEL: Record<VarianceClass, string> = { clean: 'Clean', corrected: 'Corrected', leakage: 'Leakage', unexplained: 'Unexplained', not_proven: 'Not stated' };
export const CLASS_TONE: Record<VarianceClass, string> = { clean: 'is-ok', corrected: 'is-info', leakage: 'is-bad', unexplained: 'is-warn', not_proven: '' };

const STATE_TEXT: Partial<Record<ValueState, string>> = { erased: 'Erased after retention', tampered: 'Does not match its sealed hash', withheld: 'Withheld' };
/** A field value for the screen. Bank accounts always show the last four digits; erased or tampered values say so. */
export function displayValue(field: IntakeField, value: string, state: ValueState = 'shown'): string {
  if (isPersonalField(field) && STATE_TEXT[state]) return STATE_TEXT[state]!;
  return field === 'bank_details' ? maskBankPlain(value) : value;
}
export const ACTION_LABEL: Record<string, string> = { confirmed: 'Confirmed', corrected: 'Corrected', overridden: 'Overrode' };

export const pct = (v: number | null) => (v === null ? '—' : `${Number.isInteger(v) ? v : v.toFixed(1)}%`);
export const shortDate = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : '—');
export const shortHash = (h: string) => (h ? `${h.slice(0, 10)}…${h.slice(-6)}` : '—');
