import { canRoleApproveAgentProposal } from '../lib/engine/claimsAgents';
import type { RoleId } from '../lib/engine/types';

export class UnconfirmedProposalReviewError extends Error {
  constructor() {
    super('The review response did not confirm the submitted claim, proposal and decision. Do not submit again until the recorded outcome has been checked.');
    this.name = 'UnconfirmedProposalReviewError';
  }
}

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

/** Bounded success-correlation check, NOT a signed receipt, full nested context
 * schema, authority grant, proof of durability or permission to retry.
 */
export function assertClaimAgentReviewConfirmation(
  value: unknown,
  expected: { claimId: string; proposalId: string; decision: 'approve' | 'reject' },
): void {
  function refuse(): never { throw new UnconfirmedProposalReviewError(); }
  try {
    if (!text(expected.claimId) || !text(expected.proposalId) || !['approve', 'reject'].includes(expected.decision)) refuse();
    const response = record(value);
    const proposal = record(response?.proposal);
    const context = record(response?.context);
    const claim = record(context?.claim);
    const status = expected.decision === 'approve' ? 'approved' : 'rejected';
    if (response?.ok !== true || !proposal || !context || claim?.claim_id !== expected.claimId ||
        proposal.claim_id !== expected.claimId || proposal.proposal_id !== expected.proposalId || proposal.status !== status) refuse();
    // Check containers consumed by the sidebar, not every nested finding/run.
    for (const key of ['proposals', 'runs', 'related_evidence', 'related_policies', 'related_recovery_cases', 'adapters', 'claim_audit_trail']) {
      if (!Array.isArray(context[key])) refuse();
    }
    if (!record(context.timer)) refuse();
    const projections = (context.proposals as unknown[]).map(record).filter(p => p?.proposal_id === expected.proposalId);
    if (projections.length !== 1) refuse();
    const projected = projections[0]!;
    for (const key of ['proposal_id', 'claim_id', 'status', 'committed_ref', 'reviewer_note', 'reviewed_at', 'reviewed_by_id', 'reviewed_by_name', 'reviewed_by_role']) {
      if (proposal[key] !== projected[key]) refuse();
    }
    for (const key of ['reviewer_note', 'reviewed_at', 'reviewed_by_id', 'reviewed_by_name']) if (!text(proposal[key])) refuse();
    if (!Number.isFinite(Date.parse(proposal.reviewed_at as string)) ||
        !canRoleApproveAgentProposal(proposal.reviewed_by_role as RoleId) ||
        !(proposal.committed_ref === null || text(proposal.committed_ref)) ||
        (status === 'rejected' && proposal.committed_ref !== null)) refuse();
  } catch {
    // Do not echo malformed response contents or exception properties to UI.
    throw new UnconfirmedProposalReviewError();
  }
}
