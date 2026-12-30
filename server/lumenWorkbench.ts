import express from 'express';
import { createHash } from 'node:crypto';
import { authUserOf } from './auth';
import { insurerData } from './dataMode';
import { accessOf, isSpecRole, DEMO_ROLE_MAP, type SpecRole } from './rbacMatrix';
import { userRateLimit } from './userRateLimit';
import { answerQuestion } from './lumenEngine';
import { PROMPT_LIBRARY } from './lumenCompiler';
import type { NahaShieldStore } from './store';
import type { RoleId } from '../src/lib/engine/types';

/**
 * ClaimTrace Intelligence Workbench routes (Phase 1).
 *
 * The analysis runs in-process in this same server (server/lumenEngine.ts
 * over the deterministic synthetic snapshot in server/lumenSnapshot.ts) —
 * there is no second service to deploy or pay for. ClaimTrace remains the
 * authority: the signed-in user's role is checked against the RBAC matrix
 * (`analytics_workbench`), the tenant comes only from the verified sign-in
 * (or the demo workspace in synthetic mode), summary-only roles never see
 * claim references, every question is audit-logged, and Phase 1 serves the
 * synthetic demo dataset only — insurer mode is refused outright.
 */

const DATASET = 'synthetic-demo';

export interface LumenWorkbenchDeps {
  store: Pick<NahaShieldStore, 'logAudit'>;
  workspace: () => string;
  actor: (req: express.Request) => { role: RoleId; userId: string };
  env?: NodeJS.ProcessEnv;
}

function specRoleOf(raw: unknown): SpecRole | null {
  if (isSpecRole(raw)) return raw;
  if (typeof raw === 'string') {
    const mapped = (DEMO_ROLE_MAP as Record<string, string>)[raw];
    if (isSpecRole(mapped)) return mapped;
  }
  return null;
}

/** Claim identifiers must never reach summary-only (executive) answers. */
function stripClaimRefs(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripClaimRefs);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (key === 'claim_refs' || key === 'example_claim_refs' || key === 'claim_id' || key === 'claim_ids') continue;
      out[key] = stripClaimRefs(v);
    }
    return out;
  }
  return value;
}

export function lumenWorkbenchRoutes(deps: LumenWorkbenchDeps): express.Router {
  const env = deps.env ?? process.env;
  const r = express.Router();
  r.use(userRateLimit(env));
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

  type Gate =
    | { ok: true; role: SpecRole; access: 'yes' | 'summary'; tenantId: string; userId: string; auditRole: RoleId }
    | { ok: false; status: number; code: string; error: string };

  function gate(req: express.Request): Gate {
    if (insurerData(env)) return { ok: false, status: 503, code: 'WORKBENCH_SYNTHETIC_ONLY', error: 'The Intelligence Workbench pilot runs on synthetic demonstration data only. Real insurer datasets require separate approval.' };
    const signedIn = authUserOf(req);
    const actorCtx = deps.actor(req);
    const role = specRoleOf(signedIn?.user.role) ?? specRoleOf(actorCtx.role);
    if (!role || accessOf(role, 'analytics_workbench') === 'no') {
      return { ok: false, status: 403, code: 'ROLE_DENIED', error: 'Your role cannot use portfolio analytics. Ask a claims manager or investigator.' };
    }
    const tenantId = String(signedIn?.user.tenant_id ?? deps.workspace() ?? '');
    if (!tenantId) return { ok: false, status: 401, code: 'SIGN_IN_REQUIRED', error: 'Sign in to use the Intelligence Workbench.' };
    return {
      ok: true,
      role,
      access: accessOf(role, 'analytics_workbench') === 'summary' ? 'summary' : 'yes',
      tenantId,
      userId: actorCtx.userId || signedIn?.user.user_id || 'demo-user',
      auditRole: actorCtx.role,
    };
  }

  r.get('/status', (req, res) => {
    const g = gate(req);
    if (!g.ok) return res.status(g.status).json({ code: g.code, error: g.error });
    return res.json({ enabled: true, dataset: DATASET, access: g.access });
  });

  r.post('/prompts', (req, res) => {
    const g = gate(req);
    if (!g.ok) return res.status(g.status).json({ code: g.code, error: g.error });
    const groups = PROMPT_LIBRARY.map((group) => ({ name: group.name, questions: group.questions }));
    return res.json({ groups, dataset: DATASET });
  });

  r.post('/ask', async (req, res) => {
    const g = gate(req);
    if (!g.ok) return res.status(g.status).json({ code: g.code, error: g.error });
    const question = String(req.body?.question ?? '').trim();
    if (question.length < 3 || question.length > 500) {
      return res.status(400).json({ code: 'QUESTION_INVALID', error: 'Enter a question of 3 to 500 characters.' });
    }
    let result: ReturnType<typeof answerQuestion>;
    try {
      result = answerQuestion(question);
    } catch {
      return res.status(500).json({ code: 'ANALYSIS_FAILED', error: 'The analysis could not be completed.' });
    }
    if (g.access === 'summary') {
      result = {
        ...result,
        rows: result.rows.map((row) => stripClaimRefs(row)) as typeof result.rows,
        columns: result.columns.filter((c) => !['claim_refs', 'example_claim_refs', 'claim_id', 'claim_ids'].includes(c)),
      };
    }
    try {
      await deps.store.logAudit({
        actor_role: g.auditRole,
        actor_id: g.userId,
        action: 'WORKBENCH_ASK',
        object_type: 'lumen_workbench',
        object_id: DATASET,
        details: {
          dataset: DATASET,
          question_sha256: createHash('sha256').update(question).digest('hex'),
          intent: typeof result.intent === 'string' ? result.intent : null,
          rows: typeof result.row_count === 'number' ? result.row_count : null,
          access: g.access,
        },
      });
    } catch { /* audit failure must not break the answer; storage errors surface elsewhere */ }
    return res.json(result);
  });

  return r;
}
