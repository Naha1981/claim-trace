// Staff-volume audit ("Joe Soap" rule) — a pure read model over recorded facts.
//
// Every human disposition is already written to the audit trail with the person,
// the action and the claim. This pass reads those records back and answers one
// question: is any single person clearing (or closing) an unusual number of
// claims whose latest assessment was still not fully assessed — required checks
// incomplete, mandatory items missing — which is the pattern of a checklist
// being bypassed at volume?
//
// It changes nothing and accuses nobody: a high count can have innocent reasons
// (a bulk-clearing desk, a data migration). It exists so a supervisor can look,
// the same way the rest of ClaimTrace surfaces a pattern for a person to judge.

export interface StaffReviewActionLike {
  action: string;
  by: string;
  by_role: string;
  at: string;
}

export interface StaffReviewLike {
  claim_ref: string;
  actions?: StaffReviewActionLike[];
}

export interface StaffAssessmentLike {
  completeness?: string;
}

export interface StaffVolumeUser {
  user_id: string;
  role: string;
  /** Clearing/closing dispositions recorded. */
  clearings: number;
  /** Of those, how many were on claims whose latest assessment was not fully assessed. */
  cleared_incomplete: number;
  /** Cleared-incomplete count at or over the flag threshold. */
  flagged: boolean;
  last_at: string | null;
}

export interface StaffVolumeReport {
  /** Cleared-incomplete dispositions at which a person is flagged for review. */
  threshold: number;
  users: StaffVolumeUser[];
  flagged: StaffVolumeUser[];
  clearing_actions: number;
}

/** Flag threshold: five clearings on incomplete claims. Deliberately low — this
 *  is a "go and look" prompt for a supervisor, not a finding. */
export const STAFF_VOLUME_FLAG_THRESHOLD = 5;

/** Actions that close a finding in the person's favour (same set the server requires cited evidence for). */
export const STAFF_CLEARING_ACTIONS: ReadonlySet<string> = new Set([
  'clear_for_normal_processing',
  'innocent_explanation',
  'close_with_reason',
]);

export function staffVolumeAudit(
  reviews: readonly StaffReviewLike[],
  latestByRef: ReadonlyMap<string, StaffAssessmentLike>,
  threshold: number = STAFF_VOLUME_FLAG_THRESHOLD,
): StaffVolumeReport {
  const byUser = new Map<string, StaffVolumeUser>();
  let clearingActions = 0;
  for (const review of reviews ?? []) {
    const incomplete = latestByRef.get(review.claim_ref)?.completeness !== 'complete';
    for (const a of review.actions ?? []) {
      if (!STAFF_CLEARING_ACTIONS.has(a.action) || !a.by) continue;
      clearingActions++;
      const cur = byUser.get(a.by) ?? {
        user_id: a.by, role: a.by_role, clearings: 0, cleared_incomplete: 0, flagged: false, last_at: null,
      };
      cur.clearings++;
      if (incomplete) cur.cleared_incomplete++;
      if (!cur.last_at || a.at > cur.last_at) cur.last_at = a.at;
      byUser.set(a.by, cur);
    }
  }
  const users = [...byUser.values()]
    .map((u) => ({ ...u, flagged: u.cleared_incomplete >= threshold }))
    .sort((x, y) => y.cleared_incomplete - x.cleared_incomplete || y.clearings - x.clearings || x.user_id.localeCompare(y.user_id));
  return {
    threshold,
    users,
    flagged: users.filter((u) => u.flagged),
    clearing_actions: clearingActions,
  };
}
