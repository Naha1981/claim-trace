// PPR clock (Policyholder Protection Rules) for the claims workspace.
// The decision deadline is 2 SA business days after ALL required documents
// are received. The clock starts (or restarts) only when the required
// document set becomes complete; it never resets automatically. An
// investigation pause is capped at 2 business days. Escalation events fire
// before breach: at 75% of business time elapsed and 4 business hours
// before the deadline. SA business calendar from src/lib/engine/timers.

import { addSaBusinessDays, isSaBusinessDay } from '../src/lib/engine/timers';

export const PPR_BUSINESS_DAYS = 2;
export const MAX_PAUSE_BUSINESS_DAYS = 2;
export const ESCALATION_ELAPSED_FRACTION = 0.75;
export const ESCALATION_HOURS_BEFORE = 4;

// SA business hours 08:00-17:00 SAST. SAST is UTC+2 all year (no DST), so
// the UTC window is 06:00-15:00. The engine's holiday calendar keys on UTC
// dates; this module follows the same convention.
const BIZ_WINDOW_START_UTC_H = 6;
const BIZ_WINDOW_END_UTC_H = 15;

export const REQUIRED_DOCUMENTS_BY_CLAIM_TYPE: Record<string, string[]> = {
  funeral: ['death_certificate', 'claimant_id'],
  death: ['death_certificate', 'claimant_id'],
  default: ['claim_form'],
};

const boundedDocumentType = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
  && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value);

// Technical metadata bound, not an insurer-approved document/deadline policy.
export function validRequiredDocuments(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 256
    && value.every(boundedDocumentType) && new Set(value).size === value.length;
}

export function requiredDocumentsFor(claimType: string): string[] {
  const key = claimType.trim().toLowerCase();
  const template = Object.hasOwn(REQUIRED_DOCUMENTS_BY_CLAIM_TYPE, key)
    ? REQUIRED_DOCUMENTS_BY_CLAIM_TYPE[key] : REQUIRED_DOCUMENTS_BY_CLAIM_TYPE.default;
  return [...template]; // Never share the mutable template array with a claim.
}

export function documentSetComplete(required: string[], presentTypes: string[]): boolean {
  return validRequiredDocuments(required) && Array.isArray(presentTypes) && presentTypes.every(boundedDocumentType)
    && required.every((d) => presentTypes.includes(d));
}

function endOfBusinessDayUtc(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), BIZ_WINDOW_END_UTC_H, 0, 0, 0));
}

/** Deadline: 17:00 SAST on the 2nd SA business day after startIso. */
export function pprDeadline(startIso: string): Date {
  return endOfBusinessDayUtc(addSaBusinessDays(startIso, PPR_BUSINESS_DAYS));
}

/** Extend an existing deadline by whole business days (end of business day). */
export function extendDeadlineBusinessDays(dueIso: string, businessDays: number): Date {
  return endOfBusinessDayUtc(addSaBusinessDays(dueIso, businessDays));
}

/** Business hours (08:00-17:00 SAST, SA business days) between two instants. */
export function businessHoursBetween(startIso: string, endIso: string): number {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  let totalMs = 0;
  const dayMs = 24 * 3600 * 1000;
  const startDate = new Date(startMs);
  let dayStart = Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate());
  for (; dayStart <= endMs; dayStart += dayMs) {
    if (!isSaBusinessDay(new Date(dayStart))) continue;
    const winStart = dayStart + BIZ_WINDOW_START_UTC_H * 3600 * 1000;
    const winEnd = dayStart + BIZ_WINDOW_END_UTC_H * 3600 * 1000;
    const overlap = Math.min(endMs, winEnd) - Math.max(startMs, winStart);
    if (overlap > 0) totalMs += overlap;
  }
  return Math.round((totalMs / 3600000) * 100) / 100;
}

export type ClockState = 'waiting_documents' | 'running' | 'due_soon' | 'overdue' | 'paused';

export interface ClockLike {
  clock_status: string;
  clock_started_at: string | null;
  clock_due_at: string | null;
  clock_paused_at?: string | null;
  escalations_sent: string[];
}

export type ClockEscalation = 'elapsed_75pct' | 'four_hours_before_breach' | 'breached';

export interface ClockEvaluation {
  status: ClockState;
  newEscalations: ClockEscalation[];
}

export function evaluateClock(c: ClockLike, nowIso: string): ClockEvaluation {
  if (!c.clock_started_at || !c.clock_due_at) {
    return { status: 'waiting_documents', newEscalations: [] };
  }
  if (c.clock_status === 'paused' && c.clock_paused_at) {
    return { status: 'paused', newEscalations: [] };
  }
  const nowMs = Date.parse(nowIso);
  const dueMs = Date.parse(c.clock_due_at);
  const newEscalations: ClockEscalation[] = [];
  if (nowMs >= dueMs) {
    if (!c.escalations_sent.includes('breached')) newEscalations.push('breached');
    return { status: 'overdue', newEscalations };
  }
  const total = businessHoursBetween(c.clock_started_at, c.clock_due_at);
  const elapsed = businessHoursBetween(c.clock_started_at, nowIso);
  const remaining = businessHoursBetween(nowIso, c.clock_due_at);
  if (total > 0 && elapsed / total >= ESCALATION_ELAPSED_FRACTION && !c.escalations_sent.includes('elapsed_75pct')) {
    newEscalations.push('elapsed_75pct');
  }
  if (remaining <= ESCALATION_HOURS_BEFORE && !c.escalations_sent.includes('four_hours_before_breach')) {
    newEscalations.push('four_hours_before_breach');
  }
  const dueSoon = (total > 0 && elapsed / total >= ESCALATION_ELAPSED_FRACTION) || remaining <= ESCALATION_HOURS_BEFORE;
  return { status: dueSoon ? 'due_soon' : 'running', newEscalations };
}
