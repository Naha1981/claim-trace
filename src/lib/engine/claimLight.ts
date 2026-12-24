import type { ClaimPreviewRecord } from './types';
import type { RouteLight } from './routing/types';

// The indicators one claim's own fields show, in the insurer traffic-light model
// (src/lib/engine/routing, docs/TRAFFIC_LIGHT_MODEL.md). Since 14 Dec 2026:
//   * Every flag on a claim's own fields is a SOFT indicator (amber: pay normally,
//     review after payment). Three or more soft indicators stay amber; only an
//     approved combination rule could make them red, and none is approved.
//   * Step 3 (owner decision D1): a living-person signal is the exception —
//     hold for a person to check before payout (hard rule H-03 in the server
//     catalogue; rule to be confirmed with Lawrence). This per-claim view says
//     the same, so no screen can call that claim amber while the server holds it.
//   * The bank check (AVS-R) is simulated in ClaimTrace, so it is never counted and
//     never shown as verified. A claim whose only gap is that check is
//     "not fully assessed", never green.
//   * Red otherwise needs an approved hard rule on the policy book and verified
//     product terms, which only the server's routing engine applies. The screens
//     show the server's route light, never this view's colour.
// Colour never decides a claim and never blocks a payment.

/** Words for the per-claim view, matching the route labels on screen. */
export const CLAIM_LIGHT_WORD: Record<RouteLight, string> = {
  red: 'Human review required',
  amber: 'Review after payment',
  green: 'No flags detected',
  not_assessed: 'Information incomplete',
};

export interface ClaimLight {
  light: RouteLight;
  /** Short plain indicator names, in a fixed order. Empty when none. */
  reasons: string[];
  /** How many soft indicators the claim's own fields show. */
  hits: number;
  /** Checks that ran on simulated or missing data, so they count for nothing. */
  gaps: string[];
}

export function claimLight(c: ClaimPreviewRecord): ClaimLight {
  const reasons: string[] = [];
  if (c.living_person_signal) reasons.push('Person may be alive');
  if (c.dha_office_outlier) reasons.push('Unusual registration office');
  if (c.bi1663_box24_word_of_mouth) reasons.push('Death reported by word of mouth');
  if (c.certifier_cluster_id) reasons.push('Shared certifier');
  if (c.agent_churn_flag) reasons.push('Agent pattern');
  const gaps = c.avs_r_status ? ['Bank check is simulated, not verified'] : ['Bank check not available'];
  const hits = reasons.length;
  const light: RouteLight = c.living_person_signal ? 'red' : hits > 0 ? 'amber' : gaps.length ? 'not_assessed' : 'green';
  return { light, reasons, hits, gaps };
}

/** How many indicator checks claimLight reads on every claim (the bank check is not counted). */
export const CLAIM_CHECK_COUNT = 5;

/** One plain line: which indicators this claim's own fields show and what they mean. */
export function scoreWhy(c: ClaimPreviewRecord): string {
  const { reasons, hits, gaps } = claimLight(c);
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  const gap = gaps.length ? ` ${gaps.join('; ')}.` : '';
  if (hits === 0) return `No indicator on this claim's own fields (${CLAIM_CHECK_COUNT} checked).${gap}`;
  // Step 3 (D1): the same reasons, and the same hold, on every surface.
  if (c.living_person_signal) return `${hits} indicator${hits === 1 ? '' : 's'}: ${reasons.map(lower).join('; ')}. Person may be alive means hold for a person to check before payout; any other soft indicators are reviewed after payment.${gap}`;
  return `${hits} soft indicator${hits === 1 ? '' : 's'}: ${reasons.map(lower).join('; ')}. Soft indicators mean review after payment, never a block.${gap}`;
}

export interface LightCounts { red: number; amber: number; green: number; not_assessed: number; value: Record<RouteLight, number> }

/** Counts and rands per light, using whichever light function the caller passes (the screens pass the server's route). */
export function countLights<T extends { claim_amount: number }>(claims: T[], lightOf: (c: T) => RouteLight | null): LightCounts {
  const out: LightCounts = { red: 0, amber: 0, green: 0, not_assessed: 0, value: { red: 0, amber: 0, green: 0, not_assessed: 0 } };
  for (const c of claims) {
    const l = lightOf(c);
    if (!l) continue;
    out[l] += 1;
    out.value[l] += c.claim_amount;
  }
  return out;
}

const ORDER: Record<RouteLight, number> = { red: 0, not_assessed: 1, amber: 2, green: 3 };
/** Red, then not fully assessed, then amber, then green; ties keep the caller's order. */
export function byLight<T>(lightOf: (c: T) => RouteLight | null): (a: T, b: T) => number {
  return (a, b) => ORDER[lightOf(a) ?? 'not_assessed'] - ORDER[lightOf(b) ?? 'not_assessed'];
}

/** Colour for one recovery case, from the existing triage figures only (no new calculation).
 *  Green: the triage shows money practically recoverable. Grey: the route is to stop legal spend.
 *  Amber: anything else needs a person to check the route. A person decides. */
export function recoveryVerdict(practicallyRecoverable: number, route: string): { word: string; tone: string; light: 'green' | 'amber' | 'grey' } {
  if (practicallyRecoverable > 0) return { word: 'Worth recovering', tone: 'is-green', light: 'green' };
  if (/write-?off/i.test(route)) return { word: 'Stop spending', tone: 'is-grey', light: 'grey' };
  return { word: 'Check route', tone: 'is-amber', light: 'amber' };
}

export type DeadlineBucket = 'overdue' | 'soon' | 'later';
export const DEADLINE_WORD: Record<DeadlineBucket, string> = { overdue: 'Overdue', soon: 'Due in 2 days', later: 'Later' };

/** Working days left: 0 or less is overdue, 1–2 is soon, more is later. */
export function deadlineBucket(daysLeft: number): DeadlineBucket {
  return daysLeft <= 0 ? 'overdue' : daysLeft <= 2 ? 'soon' : 'later';
}

export type Cell = { claims: number; value: number };
export type LightMatrix = Record<RouteLight, Record<DeadlineBucket, Cell>>;

/** Colour × deadline: how many open claims, and their rands, in each box. Counts only what is passed in. */
export function lightDeadlineMatrix(claims: ClaimPreviewRecord[], daysLeft: (c: ClaimPreviewRecord) => number, lightOf: (c: ClaimPreviewRecord) => RouteLight | null): LightMatrix {
  const empty = (): Record<DeadlineBucket, Cell> => ({ overdue: { claims: 0, value: 0 }, soon: { claims: 0, value: 0 }, later: { claims: 0, value: 0 } });
  const m: LightMatrix = { red: empty(), amber: empty(), green: empty(), not_assessed: empty() };
  for (const c of claims) {
    const l = lightOf(c);
    if (!l) continue;
    const cell = m[l][deadlineBucket(daysLeft(c))];
    cell.claims += 1;
    cell.value += c.claim_amount;
  }
  return m;
}
