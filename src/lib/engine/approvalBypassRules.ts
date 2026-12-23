// Maker-checker bypass audit: one internal login repeatedly approving or paying
// packs that were missing mandatory documents. This is an aggregation over
// recorded decisions — a lead for compliance sampling, never a finding about a
// person and never an automatic action. Nothing here declines, holds or pays.

import { type CheckResult, clear, lead, notApplicable } from './checkResult';

export interface ApprovalEvent {
  /** Internal staff login that recorded the decision. */
  actor_id: string;
  /** Decision kind as recorded, for example 'approve', 'pay', 'signoff'. */
  action: string;
  claim_ref: string;
  /** True only when every mandatory document was on file at approval time. */
  pack_complete: boolean;
}

/** Incomplete-pack approvals by one login before the rule leads. Configurable. */
export const DEFAULT_INCOMPLETE_PACK_APPROVAL_LIMIT = 5;

export function approverBypassChecks(
  events: ApprovalEvent[],
  limit: number = DEFAULT_INCOMPLETE_PACK_APPROVAL_LIMIT,
): CheckResult[] {
  const ab1 = {
    id: 'AB1',
    rule: 'One staff login approving incomplete document packs repeatedly',
    severity: 'priority_review' as const,
    innocent: 'A busy desk batches straightforward payments at month-end, and document capture can lag the decision shown on screen.',
    next_step: `Segregated for Internal Audit review: sample these claims (threshold ${limit}), confirm the mandatory documents were on file when each decision was made, and record the outcome.`,
  };

  if (!events.length) return [notApplicable(ab1, 'No approval events on file.')];
  if (!Number.isSafeInteger(limit) || limit < 1) return [notApplicable(ab1, 'No valid approval threshold configured.')];

  const byActor = new Map<string, { decisions: number; incomplete: number; claims: Set<string> }>();
  for (const e of events) {
    const a = byActor.get(e.actor_id) ?? { decisions: 0, incomplete: 0, claims: new Set<string>() };
    a.decisions += 1;
    if (!e.pack_complete) {
      a.incomplete += 1;
      a.claims.add(e.claim_ref);
    }
    byActor.set(e.actor_id, a);
  }

  const over = [...byActor.entries()]
    .filter(([, a]) => a.incomplete >= limit)
    .sort((x, y) => y[1].incomplete - x[1].incomplete || x[0].localeCompare(y[0]));

  if (!over.length) {
    const max = Math.max(0, ...[...byActor.values()].map((a) => a.incomplete));
    return [clear(ab1, `No login reached ${limit} incomplete-pack approvals (highest: ${max})`)];
  }
  return over.map(([actor, a]) =>
    lead(ab1, `${actor} approved or paid ${a.incomplete} pack(s) missing mandatory documents across ${a.claims.size} claim(s) (${a.decisions} decision(s) recorded)`),
  );
}
