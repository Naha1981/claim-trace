import express from 'express';
import { createHash, createHmac } from 'node:crypto';
import { authUserOf } from './auth';
import { insurerData } from './dataMode';
import { accessOf, isSpecRole, DEMO_ROLE_MAP, type SpecRole } from './rbacMatrix';
import { userRateLimit } from './userRateLimit';
import type { NahaShieldStore } from './store';
import type { RoleId } from '../src/lib/engine/types';

/**
 * ClaimTrace Intelligence Workbench proxy (Phase 1 — Lumen pilot).
 *
 * ClaimTrace remains the authority: the signed-in user's role is checked
 * against the RBAC matrix (`analytics_workbench`), the tenant comes only from
 * the verified sign-in (or the demo workspace in synthetic mode), and every
 * question is audit-logged. The isolated Python/Lumen service
 * (lumen-service/) receives a short-lived HMAC-signed assertion and a
 * pseudonymised synthetic snapshot only. It can never write to ClaimTrace,
 * and this proxy never sends it insurer data: Phase 1 is synthetic-only.
 */

const AUDIENCE = 'claimtrace-lumen';
const DATASET = 'synthetic-demo';
const UPSTREAM_TIMEOUT_MS = 25_000;

export interface LumenWorkbenchDeps {
  store: Pick<NahaShieldStore, 'logAudit'>;
  workspace: () => string;
  actor: (req: express.Request) => { role: RoleId; userId: string };
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}

function specRoleOf(raw: unknown): SpecRole | null {
  if (isSpecRole(raw)) return raw;
  if (typeof raw === 'string') {
    const mapped = (DEMO_ROLE_MAP as Record<string, string>)[raw];
    if (isSpecRole(mapped)) return mapped;
  }
  return null;
}

function signAssertion(secret: string, payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', secret).update(encoded).digest('hex');
  return `${encoded}.${signature}`;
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
  const doFetch = deps.fetchFn ?? fetch;
  const r = express.Router();
  r.use(userRateLimit(env));
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

  const serviceUrl = () => String(env.CLAIMTRACE_LUMEN_URL ?? 'http://127.0.0.1:5006').replace(/\/$/, '');
  const secret = () => String(env.CLAIMTRACE_LUMEN_SERVICE_SECRET ?? '');
  const enabled = () => secret().length >= 24;

  type Gate =
    | { ok: true; role: SpecRole; access: 'yes' | 'summary'; tenantId: string; userId: string; auditRole: RoleId }
    | { ok: false; status: number; code: string; error: string };

  function gate(req: express.Request): Gate {
    if (!enabled()) return { ok: false, status: 503, code: 'LUMEN_NOT_CONFIGURED', error: 'The Intelligence Workbench service is not configured on this server. An administrator sets CLAIMTRACE_LUMEN_SERVICE_SECRET and starts the Lumen service.' };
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

  function assertion(g: Extract<Gate, { ok: true }>): string {
    return signAssertion(secret(), {
      v: 1,
      tenant_id: g.tenantId,
      user_id: g.userId,
      role: g.role,
      aud: AUDIENCE,
      exp: Math.floor(Date.now() / 1000) + 90,
    });
  }

  async function callService(path: string, body: Record<string, unknown>): Promise<{ status: number; body: any }> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
    try {
      const res = await doFetch(`${serviceUrl()}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const parsed = await res.json().catch(() => ({}));
      return { status: res.status, body: parsed };
    } finally {
      clearTimeout(timer);
    }
  }

  r.get('/status', (req, res) => {
    const g = gate(req);
    if (!g.ok) {
      if (g.code === 'LUMEN_NOT_CONFIGURED') return res.json({ enabled: false, reason: 'not_configured' });
      return res.status(g.status).json({ code: g.code, error: g.error });
    }
    return res.json({ enabled: true, dataset: DATASET, access: g.access });
  });

  r.post('/prompts', async (req, res) => {
    const g = gate(req);
    if (!g.ok) return res.status(g.status).json({ code: g.code, error: g.error });
    try {
      const upstream = await callService('/v1/prompts', { assertion: assertion(g) });
      if (upstream.status !== 200) return res.status(502).json({ code: 'LUMEN_REJECTED', error: 'The intelligence service rejected the request.' });
      return res.json(upstream.body);
    } catch {
      return res.status(503).json({ code: 'LUMEN_UNAVAILABLE', error: 'The intelligence service is unavailable right now. ClaimTrace itself is unaffected.' });
    }
  });

  r.post('/ask', async (req, res) => {
    const g = gate(req);
    if (!g.ok) return res.status(g.status).json({ code: g.code, error: g.error });
    const question = String(req.body?.question ?? '').trim();
    if (question.length < 3 || question.length > 500) {
      return res.status(400).json({ code: 'QUESTION_INVALID', error: 'Enter a question of 3 to 500 characters.' });
    }
    let upstream: { status: number; body: any };
    try {
      upstream = await callService('/v1/ask', { assertion: assertion(g), question, dataset: DATASET });
    } catch {
      return res.status(503).json({ code: 'LUMEN_UNAVAILABLE', error: 'The intelligence service is unavailable right now. ClaimTrace itself is unaffected.' });
    }
    if (upstream.status !== 200) {
      const code = typeof upstream.body?.code === 'string' ? upstream.body.code : 'LUMEN_REJECTED';
      const error = typeof upstream.body?.error === 'string' ? upstream.body.error : 'The intelligence service rejected the request.';
      return res.status(code === 'DATASET_NOT_AVAILABLE' ? 400 : 502).json({ code, error });
    }
    let result = upstream.body;
    if (g.access === 'summary') {
      result = {
        ...result,
        rows: Array.isArray(result.rows) ? result.rows.map((row: unknown) => stripClaimRefs(row)) : result.rows,
        columns: Array.isArray(result.columns)
          ? result.columns.filter((c: string) => !['claim_refs', 'example_claim_refs', 'claim_id', 'claim_ids'].includes(c))
          : result.columns,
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
