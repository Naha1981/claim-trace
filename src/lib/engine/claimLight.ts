import type { ClaimPreviewRecord } from './types';
import type { Light } from './trafficLight';

// One red / amber / green light per open claim, so a busy claims manager sees
// what to look at first without reading. Same meaning as the look-back front page
// (trafficLight.ts) and the Before payout queue:
//   Red    the file contradicts itself (bank account does not match, or the
//          person may still be alive), or three or more checks fired.
//   Amber  something to check. Many of these have an innocent explanation.
//   Green  no check found anything.
// Colour sets the order a person works in. It never decides a claim and never
// blocks a payment. Thresholds are illustrative, not calibrated.

export const CLAIM_LIGHT_WORD: Record<Light, string> = {
  red: 'Check first',
  amber: 'Investigate',
  green: 'Nothing found',
};

export interface ClaimLight {
  light: Light;
  /** Short plain reasons, strongest first. Empty when green. */
  reasons: string[];
  /** How many checks fired (strong and ordinary). */
  hits: number;
}

/** Three or more ordinary checks on one claim also make it red (illustrative, not calibrated). */
export const RED_AT_HITS = 3;

export function claimLight(c: ClaimPreviewRecord): ClaimLight {
  const strong: string[] = [];
  const check: string[] = [];
  if (c.living_person_signal) strong.push('Person may be alive');
  if (c.avs_r_status === 'MISMATCH') strong.push('Bank account does not match');
  if (c.dha_office_outlier) check.push('Unusual registration office');
  if (c.bi1663_box24_word_of_mouth) check.push('Death reported by word of mouth');
  if (c.certifier_cluster_id) check.push('Shared certifier');
  if (c.agent_churn_flag) check.push('Agent pattern');
  if (c.avs_r_status === 'UNVERIFIED') check.push('Bank account not checked yet');
  const reasons = [...strong, ...check];
  const hits = reasons.length;
  const light: Light = strong.length > 0 || hits >= RED_AT_HITS ? 'red' : hits > 0 ? 'amber' : 'green';
  return { light, reasons, hits };
}

/** How many checks claimLight runs on every claim. */
export const CLAIM_CHECK_COUNT = 7;

/** One plain line for the queue: why this claim got its colour, from the same rules as claimLight. */
export function scoreWhy(c: ClaimPreviewRecord): string {
  const { light, reasons, hits } = claimLight(c);
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  const strongCount = [c.living_person_signal, c.avs_r_status === 'MISMATCH'].filter(Boolean).length;
  if (light === 'green') return `${CLAIM_LIGHT_WORD.green}: none of the ${CLAIM_CHECK_COUNT} checks fired.`;
  const list = reasons.map(lower).join('; ');
  if (light === 'red' && strongCount > 0) return `${CLAIM_LIGHT_WORD.red}: ${list}. The file contradicts itself, which makes a claim red.`;
  if (light === 'red') return `${CLAIM_LIGHT_WORD.red}: ${hits} of ${CLAIM_CHECK_COUNT} checks fired (${list}). ${RED_AT_HITS} or more make a claim red.`;
  return `${CLAIM_LIGHT_WORD.amber}: ${list}. ${hits} of ${CLAIM_CHECK_COUNT} checks fired; ${RED_AT_HITS} would make it red.`;
}

export interface LightCounts { red: number; amber: number; green: number; value: Record<Light, number> }

export function countLights(claims: ClaimPreviewRecord[]): LightCounts {
  const out: LightCounts = { red: 0, amber: 0, green: 0, value: { red: 0, amber: 0, green: 0 } };
  for (const c of claims) {
    const l = claimLight(c).light;
    out[l] += 1;
    out.value[l] += c.claim_amount;
  }
  return out;
}

const ORDER: Record<Light, number> = { red: 0, amber: 1, green: 2 };
/** Red before amber before green; ties keep the caller's order (deadline, then rands). */
export function byLight(a: ClaimPreviewRecord, b: ClaimPreviewRecord): number {
  return ORDER[claimLight(a).light] - ORDER[claimLight(b).light];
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
export type LightMatrix = Record<Light, Record<DeadlineBucket, Cell>>;

/** Colour × deadline: how many open claims, and their rands, in each box. Counts only what is passed in. */
export function lightDeadlineMatrix(claims: ClaimPreviewRecord[], daysLeft: (c: ClaimPreviewRecord) => number): LightMatrix {
  const empty = (): Record<DeadlineBucket, Cell> => ({ overdue: { claims: 0, value: 0 }, soon: { claims: 0, value: 0 }, later: { claims: 0, value: 0 } });
  const m: LightMatrix = { red: empty(), amber: empty(), green: empty() };
  for (const c of claims) {
    const cell = m[claimLight(c).light][deadlineBucket(daysLeft(c))];
    cell.claims += 1;
    cell.value += c.claim_amount;
  }
  return m;
}
