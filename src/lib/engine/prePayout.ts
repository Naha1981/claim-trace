// Screening before payout, inside the 48-hour funeral deadline.
//
// Every open claim is checked against the whole book (old claims included), so
// a new claim that reuses a phone or bank account from earlier claims is caught
// before the money goes out. Screening takes milliseconds: it adds no time to
// the deadline and never changes a claim's own timeline or status. Each open
// claim gets a colour, the hours left on its 48-hour clock, a SAPS hold when the
// death was unnatural, and the checks to send to the issuer. A person decides.

import { analyseRows, claimStatusKind, type ClaimRow } from './leakageEngine';
import { moneyOrNull } from './claimDataChecks';
import { buildSixMonthReview } from './sixMonthReview';
import { deathCause } from './policyAge';
import type { ProductThresholds, RiskTier } from './riskTiering';
import type { Light } from './trafficLight';
import { checksForClaim, type IssuerCheck } from './issuerChecks';

export const SLA_HOURS = 48;
export const TARGET_HOURS = 12;
/** Fewer hours than this left on the clock is "due soon". */
export const DUE_SOON_HOURS = 12;

export type SlaState = 'overdue' | 'due_soon' | 'on_track' | 'no_clock';
export const SLA_LABEL: Record<SlaState, string> = {
  overdue: 'Past 48 hours',
  due_soon: 'Due within 12 hours',
  on_track: 'On track',
  no_clock: 'No received date in file',
};

export type SapsHold = { needed: boolean; case_number: 'recorded' | 'missing' | 'not_needed'; station: string | null };

export type PayoutItem = {
  claim_ref: string;
  policy_ref: string;
  product: string;
  amount_zar: number | null;
  light: Light;
  risk_tier: RiskTier | null;
  rules: string[];
  next_step: string;
  advice: string;
  clock_from: 'received' | 'reported' | null;
  clock_start: string | null;
  deadline: string | null;
  hours_left: number | null;
  sla: SlaState;
  saps: SapsHold;
  checks: IssuerCheck[];
};

export type PayoutScreen = {
  label: 'SYNTHETIC' | 'UPLOADED';
  as_of: string;
  book_claims: number;
  screened: number;
  screen_ms: number;
  queue: PayoutItem[];
  lights: Record<Light, { claims: number; value_zar: number }>;
  sla: Record<SlaState, number>;
  saps_holds: number;
  checks_to_send: number;
  note: string;
};

const DAY = 86_400_000;
// Dates without a time are counted from the start of that day (SA time), so
// the hours shown are never more than the real time left.
const startOfDay = (d: string) => Date.parse(`${d}T00:00:00+02:00`);

const ORDER: Record<string, number> = { red: 0, amber: 1, hold: 2, green: 3 };

export function screenBeforePayout(
  rows: ClaimRow[],
  options: { now?: Date; synthetic?: boolean; thresholds?: ProductThresholds } = {},
): PayoutScreen {
  const now = options.now ?? new Date();
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const analysis = analyseRows(rows);
  const review = buildSixMonthReview(rows, { analysis, synthetic: options.synthetic, thresholds: options.thresholds });
  const flagged = new Map(review.suspicious.map((s) => [s.claim_ref, s]));

  const byRef = new Map<string, ClaimRow[]>();
  for (const r of rows) byRef.set(r.claim_ref, [...(byRef.get(r.claim_ref) ?? []), r]);

  const queue: PayoutItem[] = [];
  for (const [ref, claimRows] of byRef) {
    if (!ref || !claimRows.every((r) => claimStatusKind(r.status || '') === 'pending')) continue;
    const first = claimRows[0];
    const s = flagged.get(ref);
    const light: Light = s?.light ?? 'green';
    const clockFrom = first.received_at ? 'received' : first.report_date ? 'reported' : null;
    const clockStart = first.received_at || first.report_date || null;
    const deadlineMs = clockStart && /^\d{4}-\d{2}-\d{2}$/.test(clockStart) ? startOfDay(clockStart) + SLA_HOURS * 3_600_000 : NaN;
    const hoursLeft = Number.isFinite(deadlineMs) ? Math.floor((deadlineMs - now.getTime()) / 3_600_000) : null;
    const sla: SlaState = hoursLeft == null ? 'no_clock' : hoursLeft < 0 ? 'overdue' : hoursLeft < DUE_SOON_HOURS ? 'due_soon' : 'on_track';
    const unnatural = deathCause(first.cause_of_death) === 'accidental';
    const caseNo = (first.saps_case_number || '').trim();
    const saps: SapsHold = { needed: unnatural, case_number: !unnatural ? 'not_needed' : caseNo ? 'recorded' : 'missing', station: (first.saps_station || '').trim() || null };
    const rules = s?.rules ?? [];
    const checks = checksForClaim(ref, [...rules, ...(unnatural && !rules.some((r) => r.startsWith('SAPS') || r.includes('SAPS')) ? ['Unnatural death: SAPS case to confirm'] : [])]);
    const suppliedAmounts = claimRows.map((row) => moneyOrNull(row.amount_zar));
    const knownAmounts = suppliedAmounts.filter((amount): amount is number => amount !== null);
    const advice = light === 'red'
      ? 'A person checks this before any payment. Send the checks below today.'
      : light === 'amber'
        ? 'Pay normally. A person reviews the checks below after payment; they never delay or block it.'
        : saps.needed
          ? 'Nothing else found. Confirm the SAPS case with the station, then pay.'
          : 'No check found anything. Pay within the normal process.';
    queue.push({
      claim_ref: ref,
      policy_ref: first.policy_ref || '',
      product: (first.product || '').trim() || 'Not stated',
      amount_zar: knownAmounts.length === claimRows.length ? Math.max(...knownAmounts) : null,
      light,
      risk_tier: s?.risk_tier ?? null,
      rules,
      next_step: s?.recommended_next_step ?? (saps.needed ? 'Confirm the SAPS case number with the station.' : 'Pay within the normal process.'),
      advice,
      clock_from: clockFrom,
      clock_start: clockStart,
      deadline: Number.isFinite(deadlineMs) ? new Date(deadlineMs).toISOString() : null,
      hours_left: hoursLeft,
      sla,
      saps,
      checks: light === 'green' && !saps.needed ? [] : checks,
    });
  }
  const rank = (q: PayoutItem) => ORDER[q.light === 'green' && q.saps.needed ? 'hold' : q.light];
  queue.sort((a, b) => rank(a) - rank(b) || (a.hours_left ?? 1e9) - (b.hours_left ?? 1e9) || (b.amount_zar ?? 0) - (a.amount_zar ?? 0));

  const lights = { red: { claims: 0, value_zar: 0 }, amber: { claims: 0, value_zar: 0 }, green: { claims: 0, value_zar: 0 } };
  const sla: Record<SlaState, number> = { overdue: 0, due_soon: 0, on_track: 0, no_clock: 0 };
  for (const q of queue) { lights[q.light].claims++; lights[q.light].value_zar += q.amount_zar ?? 0; sla[q.sla]++; }
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    label: options.synthetic ? 'SYNTHETIC' : 'UPLOADED',
    as_of: now.toISOString(),
    book_claims: byRef.size,
    screened: queue.length,
    screen_ms: Math.max(1, Math.round(t1 - t0)),
    queue,
    lights,
    sla,
    saps_holds: queue.filter((q) => q.saps.needed).length,
    checks_to_send: queue.reduce((n, q) => n + q.checks.length, 0),
    note: `${queue.filter((claim) => claim.amount_zar === null).length} open claims have an unknown amount; displayed value totals include only readable amounts. Open claims are checked against all ${byRef.size.toLocaleString('en-ZA')} claims in the file, so reuse of a phone, account or ID from older claims is caught. The 48-hour clock starts at the received date (or the reported date when there is none), counted from the start of that day. Colour sets the order a person works in; it never stops a payment.`,
  };
}

/** Whole days between two ISO dates, for KPIs. */
export const daysBetween = (a: string, b: string) => (startOfDay(b) - startOfDay(a)) / DAY;
