import type express from 'express';
import type { NahaShieldStore } from './store';
import type { RoleId } from '../src/lib/engine/types';

/** Existing scoped read/optional audit only. Outer identity/workspace middleware
 * remains in server.ts; methods are resolved from its proxy during the request.
 */
export function claimAgentContextHandler(
  store: NahaShieldStore,
  getActorContext: (req: express.Request) => { role: RoleId; userId: string; displayName: string },
): express.RequestHandler {
  return async (req, res) => {
    let initialRead = false;
    let auditDispatched = false;
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      store.assertAvailable();
      const actor = getActorContext(req);
      const { claimId } = req.params;
      const recordAudit = req.query.audit === '1';
      initialRead = true;
      const context = store.getClaimAgentContext(claimId);
      initialRead = false;
      if (recordAudit) {
        store.assertAvailable();
        auditDispatched = true;
        await store.logAudit({
          actor_role: actor.role,
          actor_id: actor.userId,
          action: 'CLAIM_AGENT_CONTEXT_FETCHED',
          object_type: 'claim_preview',
          object_id: claimId,
          details: {
            claim_id: claimId,
            evidence_count: context.related_evidence.length,
            adapter_mode: 'simulated',
          },
        });
      }
      store.assertAvailable();
      res.json({ ok: true, ...store.getClaimAgentContext(claimId) });
    } catch (error) {
      let available = false;
      try { store.assertAvailable(); available = true; } catch { /* unavailable instance */ }
      let status = 500;
      let message = 'Claim context could not be loaded. Check workspace status before requesting it again.';
      // Audit dispatch may have persisted even if its await or the final read
      // rejects. Never disguise that uncertainty as a missing claim.
      if (auditDispatched) {
        status = 503;
        message = 'Context response unavailable. An access-audit entry may already have been recorded. Check its outcome before repeating an audited refresh.';
      } else if (!available) {
        status = 503;
        message = 'Claim context is unavailable. Check workspace availability before requesting context again.';
      } else if (initialRead) {
        let missing = false;
        try { missing = error instanceof Error && typeof error.message === 'string' && /^Claim [\s\S]+ not found$/.test(error.message); } catch { /* fixed unknown response for unusual errors */ }
        if (missing) { status = 404; message = 'The requested claim was not found in this workspace.'; }
      }
      if (!res.headersSent) res.status(status).json({ error: message });
    }
  };
}
