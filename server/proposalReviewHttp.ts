import type express from 'express';
import type { RoleId } from '../src/lib/engine/types';
import { canRoleApproveAgentProposal } from '../src/lib/engine/claimsAgents';
import type { NahaShieldStore } from './store';

function publicReviewFailure(error: unknown, available: boolean, reviewDispatched: boolean, reviewReturned: boolean): { status: number; error: string } {
  // Availability/response-phase checks outrank error text. A driver may happen
  // to say "not found"; that must not disguise a latched/possibly applied action.
  if (!available || reviewReturned) return {
    status: 503,
    error: 'Review response unavailable. Do not retry or submit again until an authorised reviewer has reconciled the recorded outcome.',
  };
  const unknown = { status: 500, error: 'The review response could not be completed. Do not resubmit until the recorded outcome has been checked.' };
  // Actor/denial-audit/pre-dispatch exceptions are not domain review refusals.
  if (!reviewDispatched) return unknown;
  let message = '';
  try { if (error instanceof Error) { const value = error.message; if (typeof value === 'string') message = value; } }
  catch { /* hostile/unusual error objects get the fixed unknown-error response */ }
  // These classify existing domain refusals, never a successful outcome or safe
  // retry. Every response is fixed text: no interpolated error payload is public.
  if (message.startsWith('PROPOSAL_REVIEW_IN_PROGRESS:')) return { status: 409, error: 'This proposal is already being reviewed. Check its outcome before another review.' };
  if (/^Proposal [\s\S]+ has already been (approved|rejected)\.$/.test(message)) return { status: 409, error: 'This proposal has already been reviewed. Refresh its recorded outcome rather than submitting it again.' };
  if (/^(Agent proposal|Claim) [\s\S]+ not found$/.test(message)) return { status: 404, error: 'The requested proposal or claim was not found in this workspace.' };
  if (message.startsWith('FIC Act Tipping-Off Linter blocked approval:')) return { status: 422, error: 'Draft wording failed the outbound safety check. Revise it before approval.' };
  if (message === 'Please provide a brief human reviewer note / objective reason (min 5 characters).') return { status: 400, error: 'Please provide a human review reason of at least five characters.' };
  if (message === 'Evidence Vault is currently in Tamper Simulation mode. Restore the valid chain before committing agent findings.') return { status: 409, error: 'The synthetic vault is in tamper-simulation mode. Restore its verified chain before reviewing this finding.' };
  if (message.startsWith('RBAC Denied:')) return { status: 403, error: 'This role is not permitted to review investigation proposals.' };
  return unknown;
}

/** Same production path/store/actor selection as before extraction. Outer auth,
 * identity, same-origin and workspace middleware remain in server.ts.
 */
export function proposalReviewHandler(
  store: NahaShieldStore,
  getActorContext: (req: express.Request) => { role: RoleId; userId: string; displayName: string },
): express.RequestHandler {
  return async (req, res) => {
    let reviewDispatched = false;
    let reviewReturned = false;
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      store.assertAvailable();
      const actor = getActorContext(req);
      const { claimId, proposalId } = req.params;
      if (!['approve', 'reject'].includes(req.body?.decision)) return res.status(400).json({ error: 'Choose an explicit review action.' });
      const decision = req.body.decision as 'approve' | 'reject';
      const reviewerNote = String(req.body?.reviewer_note || '').trim();
      if (!reviewerNote || reviewerNote.length > 1000) return res.status(400).json({ error: 'A human review reason is required (1-1000 characters).' });

      if (!canRoleApproveAgentProposal(actor.role)) {
        await store.logAudit({
          actor_role: actor.role,
          actor_id: actor.userId,
          action: 'RBAC_DENIED_AGENT_PROPOSAL_REVIEW',
          object_type: 'agent_proposal',
          object_id: proposalId,
          details: { claim_id: claimId, attempted_decision: decision },
        });
        res.status(403).json({
          error: 'Separation of Duties Enforced: Finance / CFO role cannot approve or reject claim investigation proposals. Switch to Head of Forensics, Legal / Recoveries, Underwriter, or Compliance / DPO.',
        });
        return;
      }

      reviewDispatched = true;
      const proposal = await store.reviewClaimAgentProposal({
        claim_id: claimId,
        proposal_id: proposalId,
        decision,
        reviewer_note: reviewerNote,
        actor_role: actor.role,
        actor_id: actor.userId,
        actor_name: actor.displayName,
      });
      reviewReturned = true;
      res.json({ ok: true, proposal, context: store.getClaimAgentContext(claimId) });
    } catch (error) {
      let available = false;
      try { store.assertAvailable(); available = true; } catch { /* known failed instance or unavailable readiness check */ }
      const failure = publicReviewFailure(error, available, reviewDispatched, reviewReturned);
      if (!res.headersSent) res.status(failure.status).json({ error: failure.error });
    }
  };
}
