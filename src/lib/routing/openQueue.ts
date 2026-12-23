// The ONE queue of claims waiting for a person (Step 2, F5 / decision D4): open human reviews —
// held (red) claims first, then nearest deadline, then highest amount. The sidebar badge, the
// Needs your OK page, Daily Triage's "Needs your OK" table and Home all read this same list, so
// one claim has one state and one count everywhere.
import type { RoutingOverview, RoutingReview, RoutingRow } from './useClaimRouting';

export interface OpenQueueEntry {
  review: RoutingReview;
  /** The claim's route row (light, one-line reason, amount) when the overview carries it. */
  row: RoutingRow | undefined;
  light: 'red' | 'amber';
  /** Epoch ms of the review deadline; Infinity when a deadline is missing. */
  deadline: number;
}

export function openReviewQueue(overview: RoutingOverview | null | undefined): OpenQueueEntry[] {
  if (!overview?.reviews?.length) return [];
  const byRef = new Map((overview.claims ?? []).map((c) => [c.claim_ref, c]));
  return overview.reviews
    .filter((r) => r.status !== 'disposed' && r.status !== 'closed')
    .map((r) => ({
      review: r,
      row: byRef.get(r.claim_ref),
      light: (r.kind === 'red_pre_payout' ? 'red' : 'amber') as 'red' | 'amber',
      deadline: Date.parse(r.deadline_at) || Number.POSITIVE_INFINITY,
    }))
    .sort((a, b) =>
      (a.light === b.light ? 0 : a.light === 'red' ? -1 : 1)
      || a.deadline - b.deadline
      || b.review.amount_cents - a.review.amount_cents);
}

/** How many claims are waiting — the single count every surface shows. */
export function openReviewCount(overview: RoutingOverview | null | undefined): number {
  return openReviewQueue(overview).length;
}
