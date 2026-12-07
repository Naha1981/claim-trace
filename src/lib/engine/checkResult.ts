// Shared result shape for the catalogue checks added in December 2026
// (estate, withdrawal, application, premium, deceased identity, timeline,
// callback and payment-diversion checks).
//
// Every result is a LEAD for a named person, never a finding. Missing data is
// a data gap: it is never treated as a clean result or as a lead.

export type CheckStatus = 'lead' | 'clear' | 'gap' | 'not_applicable';

export interface CheckResult {
  id: string;
  rule: string;
  status: CheckStatus;
  /** True only for status 'lead'. Kept for screens that use the older Rule shape. */
  fired: boolean;
  /** True only for status 'gap'. */
  gap: boolean;
  severity: 'review' | 'priority_review';
  detail: string;
  innocent: string;
  next_step: string;
}

export interface CheckSummary {
  leads: number;
  priority_leads: number;
  gaps: number;
  /** Always false: no check in this family can hold, decline or pay a claim. */
  automatic_action: false;
  note: string;
}

type Base = { id: string; rule: string; innocent: string; next_step: string; severity?: CheckResult['severity'] };

export function lead(b: Base, detail: string): CheckResult {
  return { ...b, severity: b.severity ?? 'review', status: 'lead', fired: true, gap: false, detail };
}

export function clear(b: Base, detail: string): CheckResult {
  return { ...b, severity: b.severity ?? 'review', status: 'clear', fired: false, gap: false, detail };
}

export function gap(b: Base, what: string): CheckResult {
  return { ...b, severity: b.severity ?? 'review', status: 'gap', fired: false, gap: true, detail: `Data gap: ${what}. Unknown is not a finding.` };
}

export function notApplicable(b: Base, why: string): CheckResult {
  return { ...b, severity: b.severity ?? 'review', status: 'not_applicable', fired: false, gap: false, detail: why };
}

/** Lead when `fired`, otherwise clear; a gap when the input is unknown (null/undefined). */
export function check(b: Base, known: boolean, fired: boolean, detail: string, missing: string): CheckResult {
  if (!known) return gap(b, missing);
  return fired ? lead(b, detail) : clear(b, detail);
}

export function summarise(results: CheckResult[]): CheckSummary {
  const leads = results.filter((r) => r.status === 'lead');
  return {
    leads: leads.length,
    priority_leads: leads.filter((r) => r.severity === 'priority_review').length,
    gaps: results.filter((r) => r.status === 'gap').length,
    automatic_action: false,
    note: 'Leads for a named person to review. Rule out the innocent explanations first. Nothing is held, declined or paid automatically.',
  };
}

const DAY_MS = 24 * 3600 * 1000;

/** Whole-or-fractional days from a to b (b later = positive). Null if either date is missing or invalid. */
export function daysBetween(a?: string | null, b?: string | null): number | null {
  if (!a || !b) return null;
  const x = Date.parse(a);
  const y = Date.parse(b);
  if (Number.isNaN(x) || Number.isNaN(y)) return null;
  return (y - x) / DAY_MS;
}

export function hoursBetween(a?: string | null, b?: string | null): number | null {
  const d = daysBetween(a, b);
  return d === null ? null : d * 24;
}
