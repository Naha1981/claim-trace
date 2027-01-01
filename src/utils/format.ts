import type { RoleId } from '../lib/engine/types';
import { authHeader } from '../lib/auth/clientAuth';
import { friendlyMessage } from '../lib/friendlyError';

function sampleToken(): string { try { return sessionStorage.getItem('ct-sample-token') ?? ''; } catch { return ''; } }
/** Rand with space thousands separators, the same on every browser: "R 1 250 000". */
export function formatZar(amount: number): string {
  const rounded = Math.round(amount);
  const abs = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return rounded < 0 ? `-R ${abs}` : `R ${abs}`;
}

/**
 * Rand with exact cents for fee, attribution and invoice figures: "R 118 462.50".
 * The money engine works in integer cents, so these figures are never rounded to
 * whole rand (a 15% fee on R 789 750 is R 118 462.50, not R 118 463).
 */
export function formatZarExact(amount: number): string {
  const cents = Math.round(amount * 100);
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const rands = Math.floor(abs / 100).toLocaleString('en-ZA');
  const rem = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}R ${rands}.${rem}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Plain date for people: "8 Dec 2026". Accepts ISO strings or Date; returns '' for nothing valid. */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
/** Date and time for people: "8 Dec 2026, 09:23". */
/**
 * One time zone for every event time (Step 2, F10): the moment the event happened, always
 * rendered in Africa/Johannesburg (SAST) with date and time — never the viewer's browser
 * zone, never a date-only truncation — and labelled "SAST" so the zone is visible, not
 * implied. Audit screens, decision logs, assessment history and review deadlines all use
 * this; `formatDateTime` stays for plain data dates.
 */
export function formatEventWhen(value: string | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return 'Never';
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(t)) return 'Unknown date';
  const body = new Date(t).toLocaleString('en-ZA', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Johannesburg',
  });
  return `${body} SAST`;
}

/**
 * The actual time remaining until a deadline (Step 4): "Due in 1d 4h", "Due in 5h 12m", or —
 * only once the moment has actually passed — "Overdue by 2d 3h". A deadline reached exactly
 * now is due, not overdue. The absolute deadline itself is shown with `formatEventWhen`
 * (SAST-labelled); this is the elapsed remainder, so it carries no zone of its own.
 */
export function timeRemainingLabel(deadline: string | number | Date | null | undefined, now: string | number | Date): string {
  const end = deadline instanceof Date ? deadline.getTime() : typeof deadline === 'number' ? deadline : deadline ? Date.parse(deadline) : NaN;
  const start = now instanceof Date ? now.getTime() : typeof now === 'number' ? now : Date.parse(now);
  if (!Number.isFinite(end)) return 'No deadline on record';
  if (!Number.isFinite(start)) return 'Time remaining not worked out';
  const diff = end - start;
  const abs = Math.abs(diff);
  const days = Math.floor(abs / 86_400_000);
  const hours = Math.floor((abs % 86_400_000) / 3_600_000);
  const mins = Math.floor((abs % 3_600_000) / 60_000);
  const span = days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${mins}m` : mins > 0 ? `${mins}m` : '<1m';
  return diff < 0 ? `Overdue by ${span}` : `Due in ${span}`;
}

export function formatDateTime(value: string | Date | null | undefined): string {
  const day = formatDate(value);
  if (!day) return '';
  const d = value instanceof Date ? value : new Date(value as string);
  return `${day}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function formatZarCompact(amount: number): string {
  if (Math.abs(amount) >= 1_000_000) {
    return `R ${(amount / 1_000_000).toFixed(2)}m`;
  }
  if (Math.abs(amount) >= 1_000) {
    return `R ${(amount / 1_000).toFixed(0)}k`;
  }
  return formatZar(amount);
}

export function shortHash(hash: string): string {
  if (!hash || hash.length < 14) return hash;
  return `${hash.slice(0, 8)}...${hash.slice(-6)}`;
}

export const ROLE_LABELS: Record<RoleId, string> = {
  head_of_forensics: 'Head of Forensics',
  legal_recoveries: 'Legal / Recoveries',
  finance_cfo: 'Finance / CFO',
  underwriter: 'Underwriter',
  compliance_dpo: 'Compliance / DPO',
};

/** The role, sign-in and access headers every API call sends. Also used for non-JSON downloads (PDF, CSV). */
export function apiHeaders(role: RoleId): Record<string, string> {
  let accessCode = '';
  try { accessCode = localStorage.getItem('nahashield-access-code') ?? ''; } catch { /* storage unavailable */ }
  return {
    'x-nahashield-role': role,
    ...(sampleToken() ? { 'x-sample-tenant-token': sampleToken() } : {}),
    ...authHeader(),
    ...(accessCode ? { 'x-nahashield-access-code': accessCode } : {}),
  };
}

export async function apiFetch<T>(
  url: string,
  role: RoleId,
  options?: RequestInit,
): Promise<T> {
  // Static preview mode (GitHub Pages): no server exists. State reads come from
  // the bundled snapshot; writes are simulated with clearly synthetic receipts so
  // every control still responds. Nothing here touches a real record.
  if (import.meta.env?.VITE_STATIC_PREVIEW) {
    const method = (options?.method ?? 'GET').toUpperCase();
    if (method === 'GET' && url === '/api/state') {
      const res = await fetch(`${import.meta.env.BASE_URL}data/state.json`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Static preview snapshot missing (${res.status})`);
      return data as T;
    }
    if (method !== 'GET') {
      if (url === '/api/decisions') {
        return { ok: true, decision: { decision_id: 'STATIC-PREVIEW-RECEIPT' } } as T;
      }
      if (url === '/api/audit/export-pdf') {
        return { ok: true, report_id: 'STATIC-PREVIEW-REPORT' } as T;
      }
      return { ok: true } as T;
    }
  }
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...apiHeaders(role),
      ...(options?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(friendlyMessage(res.status, data)), { status: res.status });
  }
  return data as T;
}
