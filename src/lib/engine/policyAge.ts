import type { ClaimRow } from './leakageEngine';

// Policy age at claim and the waiting-period bands for life and funeral claims.
//
// PPR Rule 2A.6 caps a funeral waiting period at 6 months for natural death and
// allows none for accidental death. So in the first 6 completed months a policy
// normally pays accidental death only. A product may use a shorter waiting
// period or a waiver (for example a continuation from another insurer), so a
// band is a reason to look, never a finding.
//
// Nothing here estimates how many early claims are fraudulent. Counts and rands
// come only from the file that was supplied.

export const WAITING_PERIOD_MONTHS = 6; // the PPR Rule 2A.6 maximum; a product may use less
export const FIRST_YEAR_MONTHS = 12;

export type PolicyAgeBand = 'waiting' | 'months_7_12' | 'over_12' | 'unknown';

export const POLICY_AGE_BAND_LABELS: Record<PolicyAgeBand, string> = {
  waiting: 'Months 1–6 (inside waiting period)',
  months_7_12: 'Months 7–12',
  over_12: 'Over 12 months',
  unknown: 'Unknown',
};

export type DeathCause = 'natural' | 'accidental' | 'not_stated';

export type PolicyAge = {
  days: number | null;
  completed_months: number | null;
  band: PolicyAgeBand;
  label: string;
};

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

// Completed calendar months from inception to the claim (or death) date.
// 15 Jan to 14 Jul is 5 completed months; 15 Jan to 15 Jul is 6.
const toIso = (raw: string | undefined): string => {
  const s = String(raw ?? '').trim();
  if (ISO.test(s)) return s;
  const t = Date.parse(s);
  return s && Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '';
};

export function completedMonths(inception: string, claim: string): number | null {
  const a = ISO.exec(toIso(inception));
  const b = ISO.exec(toIso(claim));
  if (!a || !b) return null;
  const months = (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2])) - (Number(b[3]) < Number(a[3]) ? 1 : 0);
  return months;
}

export function policyAge(row: ClaimRow | { policy_inception_date?: string; claim_date?: string } | undefined, waitingMonths = WAITING_PERIOD_MONTHS): PolicyAge {
  const inception = toIso(row?.policy_inception_date);
  const claim = toIso(row?.claim_date);
  const months = completedMonths(inception, claim);
  const days = months == null ? null : Math.round((Date.parse(claim) - Date.parse(inception)) / 86400000);
  // A claim dated before the policy started is a data question, not a band.
  if (months == null || days == null || !Number.isFinite(days) || days < 0) {
    return { days: days != null && Number.isFinite(days) ? days : null, completed_months: months, band: 'unknown', label: POLICY_AGE_BAND_LABELS.unknown };
  }
  const band: PolicyAgeBand = months < waitingMonths ? 'waiting' : months < FIRST_YEAR_MONTHS ? 'months_7_12' : 'over_12';
  return { days, completed_months: months, band, label: POLICY_AGE_BAND_LABELS[band] };
}

// The waiting-period rule is about funeral cover. A row whose product is plainly
// life cover (not funeral, burial or family) is left out; a blank product counts.
export function waitingRuleApplies(product: string | undefined): boolean {
  const p = String(product ?? '').toLowerCase();
  if (!p.trim() || /funeral|burial|family|parlour|cash plan/.test(p)) return true;
  return !/life/.test(p);
}

export const isFirstYear = (band: PolicyAgeBand) => band === 'waiting' || band === 'months_7_12';

// Reads the optional cause-of-death column. "Unnatural" and "non-natural" are
// checked before "natural" so they are not misread. Anything unclear (for
// example "pending" or "under investigation") is not stated.
export function deathCause(raw: string | undefined): DeathCause {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return 'not_stated';
  if (/un-?natural|non-?natural|accident|injur|road|motor|vehicle|\bmva\b|\brta\b|drown|burn|assault|homicide|murder|violen|gunshot|stab|suicide|\bfall\b/.test(s)) return 'accidental';
  if (/natural|illness|disease|sick|cancer|stroke|heart|cardiac|\btb\b|tubercul|hiv|aids|covid|diabet|pneumon|renal|kidney|old age|organ failure/.test(s)) return 'natural';
  return 'not_stated';
}
