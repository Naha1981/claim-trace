// Claims ranked by deadline (fewest business days left first), then by amount. Each claim's clock is
// worked out once, not inside the sort comparison: on a 7,000-claim book the comparison version made
// about 180,000 clock evaluations and froze Home for seconds (17 Dec 2026 load test).
import { evaluateClaimTimers } from './timers';
import type { ClaimPreviewRecord, ClaimTimerStatus } from './types';

export type RankedClaim<T> = { claim: T; timer: ClaimTimerStatus; daysLeft: number };

export function daysLeftOf(timer: ClaimTimerStatus): number {
  return timer.dispute_business_days_remaining ?? timer.initial_business_days_remaining ?? 99;
}

export function rankByDeadline<T extends Pick<ClaimPreviewRecord, 'submitted_at' | 'has_dispute_notice' | 'dispute_opened_at' | 'claim_amount'>>(
  claims: readonly T[],
  nowIso: string,
): RankedClaim<T>[] {
  return claims
    .map((claim) => { const timer = evaluateClaimTimers(claim, nowIso); return { claim, timer, daysLeft: daysLeftOf(timer) }; })
    .sort((a, b) => (a.daysLeft - b.daysLeft) || (b.claim.claim_amount - a.claim.claim_amount));
}
