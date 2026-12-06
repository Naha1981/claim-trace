import type express from 'express';
import type { NahaShieldStore } from './store';
import type { FreeModelChainReply } from './freeModelChain';
import type { ClaimAgentId, RoleId } from '../src/lib/engine/types';
import { buildClaimAgentModelPrompt, buildDeterministicClaimAnalysis, getClaimAgentById } from '../src/lib/engine/claimsAgents';

export function claimAgentAnalysisHandler(
  store: NahaShieldStore,
  getActorContext: (req: express.Request) => { role: RoleId; userId: string; displayName: string },
  runFreeModelChain: (prompt: string) => Promise<FreeModelChainReply>,
): express.RequestHandler {
  return async (req, res) => {
    let readingContext = false;
    let recordingDispatched = false;
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      store.assertAvailable();
      const startedAt = performance.now();
      const actor = getActorContext(req);
      const { claimId } = req.params;
      const rawAgentId = String(req.body?.agent_id || 'investigator_lead');
      const promptText = String(req.body?.prompt || '').trim().slice(0, 400);

      readingContext = true;
      const context = store.getClaimAgentContext(claimId);
      readingContext = false;

      const agent = getClaimAgentById(rawAgentId);
      const deterministic = buildDeterministicClaimAnalysis({
        claim: context.claim,
        agentId: agent.id as ClaimAgentId,
        userPrompt: promptText,
        relatedEvidence: context.related_evidence,
        relatedPolicies: context.related_policies,
        relatedRecoveryCases: context.related_recovery_cases,
        adapters: context.adapters,
      });

      let providerLabel = 'Deterministic NahaShield Engine';
      let modelLabel = 'claims-rules-v1';

      try {
        const modelPrompt = buildClaimAgentModelPrompt({
          claim: context.claim,
          agent,
          deterministic,
          userPrompt: promptText,
        });
        const reply = await runFreeModelChain(modelPrompt);
        if (reply.text.trim()) {
          deterministic.brief.narrative_summary = reply.text.trim();
          providerLabel = `${reply.provider} + Deterministic Engine`;
          modelLabel = reply.model;
        }
      } catch {
        // Deterministic NahaShield engine provides full 8-part case brief cleanly when free providers are offline/unconfigured
      }

      const durationMs = Math.max(1, Math.round(performance.now() - startedAt));
      store.assertAvailable(); // Do not dispatch after availability changed during model fallback.
      recordingDispatched = true;
      const recorded = await store.recordClaimAgentRun({
        claim_id: claimId,
        agent_id: agent.id,
        prompt_text: promptText,
        provider_label: providerLabel,
        model_label: modelLabel,
        duration_ms: durationMs,
        brief: deterministic.brief,
        proposals: deterministic.proposals,
        actor_role: actor.role,
        actor_id: actor.userId,
      });

      res.status(201).json({
        ok: true,
        run: recorded.run,
        created_proposals: recorded.proposals,
        context: store.getClaimAgentContext(claimId),
      });
    } catch (error) {
      let available = false;
      try { store.assertAvailable(); available = true; } catch { /* unavailable instance */ }
      let status = 500;
      let message = 'The analysis response could not be completed. Check the recorded outcome before submitting another analysis.';
      // Dispatch may have published a run/proposals before its audit rejects.
      // This is a warning, NOT a receipt, rollback, retry or recovery authorisation.
      if (!available || recordingDispatched) {
        status = 503;
        message = 'Analysis response unavailable. Do not retry or submit again until an authorised reviewer has reconciled the recorded outcome.';
      } else if (readingContext) {
        let missing = false;
        try { missing = error instanceof Error && typeof error.message === 'string' && /^Claim [\s\S]+ not found$/.test(error.message); } catch { /* unusual error: fixed unknown response */ }
        if (missing) { status = 404; message = 'The requested claim was not found in this workspace.'; }
      }
      if (!res.headersSent) res.status(status).json({ error: message });
    }
  };
}
