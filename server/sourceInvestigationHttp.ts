import { createHash } from 'node:crypto';
import type express from 'express';
import type { NahaShieldStore } from './store';
import type { RoleId } from '../src/lib/engine/types';
import type { FreeModelChainReply } from './freeModelChain';
import { enforceIdentitySession } from './identity';
import { authUserOf } from './auth';
import { DEMO_ROLE_MAP } from './rbacMatrix';
import { modelMode } from './modelPolicy';
import { selectInvestigationSources, investigationLayoutPrompt, validatedModelLayout, type SourceInvestigationReply } from '../src/lib/engine/sourceInvestigation';
import { investigationSurfaceMessage, planInvestigationPanels } from '../src/lib/engine/investigationSurface';
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const allowedRoles = new Set<RoleId>(['head_of_forensics', 'legal_recoveries', 'compliance_dpo']);
const token = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v);

/** Read-only current workspace projection + model layout, not an agent command.
 * Outer auth/session/same-origin/isolation middleware remains authoritative.
 * No raw question/source/identifier/amount is sent to a layout model. */
export function sourceInvestigationHandler(deps: {
  store: NahaShieldStore;
  actor: (req: express.Request) => { role: RoleId; userId: string; displayName: string };
  workspace: () => string;
  runModel: (prompt: string) => Promise<FreeModelChainReply>;
  mode?: typeof modelMode;
  dataMode?: () => string | undefined;
}): express.RequestHandler {
  const scopedActor = (req: express.Request) => {
    // A signed account always wins over simultaneous sample-tenant/display
    // headers, including in installations where login is globally optional.
    const signed = authUserOf(req);
    if (signed) {
      const role = signed.via === 'token' ? (Object.keys(DEMO_ROLE_MAP) as RoleId[]).find(r => DEMO_ROLE_MAP[r] === signed.user.role) : undefined;
      return { role: role ?? 'finance_cfo' as RoleId, userId: signed.user.user_id, displayName: signed.user.email };
    }
    return deps.actor(req); // fictional-workspace actor only
  };
  const busy = new Set<string>(); // process-local capacity only, no durable authority/state
  return async (req, res) => {
    let lease: string | undefined;
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const fail = (status: number, error: string) => res.status(status).json({ error });
      if ((deps.dataMode?.() ?? process.env.CLAIMTRACE_DATA_MODE) === 'insurer') return fail(403, 'Insurer-data investigation integration is not approved for this sample workspace.');
      const actor = scopedActor(req), workspace = deps.workspace();
      if (!allowedRoles.has(actor.role)) return fail(403, 'This source view requires an authorised investigation, legal or compliance actor. A display role cannot grant access.');
      const b = req.body;
      if (!token(req.params.claimId) || !b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).sort().join('|') !== 'question|request_id|surface_id'
        || typeof b.question !== 'string' || b.question.length > 600 || /[\uD800-\uDFFF]/u.test(b.question) || !token(b.request_id) || typeof b.surface_id !== 'string' || !/^ct-investigation-[A-Za-z0-9_-]{1,64}$/.test(b.surface_id)) return fail(400, 'Invalid investigation layout request.');
      lease = hash([workspace, actor.userId]);
      if (busy.has(lease) || busy.size >= 128) { lease = undefined; return fail(429, 'An investigation request is already running or capacity is unavailable. Wait before requesting another view.'); }
      busy.add(lease);
      deps.store.assertAvailable();
      let sources: ReturnType<typeof selectInvestigationSources>;
      try { sources = selectInvestigationSources(deps.store.getSnapshot(), req.params.claimId); }
      catch (error) {
        if (error instanceof Error && error.message === 'CLAIM_NOT_FOUND') return fail(404, 'The selected claim was not found in this workspace.');
        return fail(409, 'The selected source snapshot is incomplete, conflicted or exceeds the review limit. No substitute sources were used.');
      }
      const snapshotHash = hash(sources), scopeHash = hash([workspace, actor.userId, actor.role]);
      const panels = planInvestigationPanels(b.question);
      let wire = investigationSurfaceMessage(b.surface_id, panels);
      let execution: SourceInvestigationReply['execution'] = { mode: 'rules_only', provider: 'ClaimTrace local rules', model: 'layout-rules-v1', reason: 'Model execution is disabled by policy. Sources are loaded from the current workspace; no AI call was made.' };
      const mode = (deps.mode ?? modelMode)();
      if (mode !== 'rules_only') {
        try {
          const reply = await deps.runModel(investigationLayoutPrompt(b.question, sources));
          wire = validatedModelLayout(reply.text, b.surface_id, panels);
          // Provider/model labels are untrusted metadata too: not free model prose.
          if (typeof reply.provider !== 'string' || !reply.provider.trim() || reply.provider.length > 120 || typeof reply.model !== 'string' || !reply.model.trim() || reply.model.length > 160) throw Error('MODEL_METADATA');
          execution = { mode: 'model', provider: reply.provider, model: reply.model, reason: 'Model selected an allowlisted layout from category tokens and source counts only. All displayed facts come from host-owned workspace records, not model text.' };
        } catch {
          wire = investigationSurfaceMessage(b.surface_id, panels);
          execution = { mode: 'fallback', provider: 'ClaimTrace local rules', model: 'layout-rules-v1', reason: 'Model unavailable, blocked or invalid. A rules-only source view is shown; no AI-generated facts or actions were accepted.' };
        }
      }
      if (req.aborted || res.destroyed) return;
      let sessionCurrent = false;
      enforceIdentitySession()(req, res, () => { sessionCurrent = true; });
      if (!sessionCurrent) return; // revocation/expiry during model wait
      if ((deps.dataMode?.() ?? process.env.CLAIMTRACE_DATA_MODE) === 'insurer') return fail(403, 'Insurer-data investigation integration is not approved for this sample workspace.');
      deps.store.assertAvailable();
      const nowActor = scopedActor(req);
      if (hash([deps.workspace(), nowActor.userId, nowActor.role]) !== scopeHash || !allowedRoles.has(nowActor.role)) return fail(409, 'Investigation scope changed. Reload the selected claim.');
      const fresh = selectInvestigationSources(deps.store.getSnapshot(), req.params.claimId);
      if (hash(fresh) !== snapshotHash) return fail(409, 'Claim sources changed while the view was assembled. Reload them before continuing.');
      const body: SourceInvestigationReply = { version: 1, claim_id: req.params.claimId, request_id: b.request_id, scope_fingerprint: scopeHash, snapshot_sha256: snapshotHash,
        execution, layout_wire: wire, sources: fresh, release_authorised: false, real_outcome_proven: false };
      res.json(body);
    } catch {
      if (!res.headersSent && !res.destroyed) res.status(503).json({ error: 'Source-connected investigation is unavailable. No model facts, decisions or substitute case data were returned.' });
    } finally { if (lease) busy.delete(lease); }
  };
}
