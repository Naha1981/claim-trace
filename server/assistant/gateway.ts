// ClaimTrace Assistant gateway: the only door to the Assistant (owner rules 1, 2, 3, 7, 8, 9, 10).
//
// People sign in once, in ClaimTrace. This router runs after ClaimTrace's sign-in and
// tenant middleware, so the insurer always comes from the verified login, never from the
// request. Each insurer has its own Assistant service (its own copy and storage); the
// gateway talks only to that insurer's copy, server to server, with that insurer's secret.
//
// What the gateway guarantees:
//  - Synthetic data only: refuses on an insurer-data host (the release gate stays BLOCKED).
//  - Bots only propose. Every step that would send, pay, hold, contact or change a claim is
//    stored as "awaiting approval"; approving records the decision and executes nothing.
//  - Chat text never goes to stdout/stderr. It is kept in this insurer's audit ledger only.
//  - The only network call it makes is to the configured private address of that insurer's copy.
import { aiAgentsMenuOn } from '../uiSettings';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from '../auth';
import { slidingLimiter } from '../slidingLimiter';
import { canRoleApproveAgentProposal } from '../../src/lib/engine/claimsAgents';
import type { RoleId } from '../../src/lib/engine/types';
import { CLAIMTRACE_ASSISTANT_BOT, type CaseContext } from './backend';
import { PolicyViolation, PRESETS, sanitizeBackendResult, type Proposal } from './policy';

export const SYNTHETIC_LABEL = 'SYNTHETIC DATA, no real people';

export interface GatewayDeps {
  env?: NodeJS.ProcessEnv;
  /** Synthetic case context from the signed-in tenant's workspace. Throws when the case is unknown. */
  caseContext: (req: express.Request, caseId: string) => CaseContext;
  actor: (req: express.Request) => { role: RoleId; userId: string; displayName: string };
  /** ClaimTrace's main audit log (ids only, never chat text). */
  audit?: (req: express.Request, row: { actor_role: RoleId; actor_id: string; action: string; object_type: string; object_id: string; details?: Record<string, unknown> }) => Promise<unknown> | unknown;
  /** Folder for per-insurer ledgers (audit rows and proposals). */
  dataDir: string;
  loginOn: () => boolean;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

const TENANT_RE = /^[a-z0-9_]{2,64}$/;
const CASE_RE = /^[A-Za-z0-9_-]{1,64}$/;

export interface TenantService { tenant: string; origin: string; secret: string }

/** Reads CLAIMTRACE_ASSISTANT_URL_<TENANT> and CLAIMTRACE_ASSISTANT_SECRET_<TENANT>. */
export function serviceFor(tenant: string, env: NodeJS.ProcessEnv): TenantService | null {
  if (!TENANT_RE.test(tenant)) return null;
  const key = tenant.toUpperCase();
  const rawUrl = String(env[`CLAIMTRACE_ASSISTANT_URL_${key}`] ?? '').trim();
  const secret = String(env[`CLAIMTRACE_ASSISTANT_SECRET_${key}`] ?? '');
  if (!rawUrl || secret.length < 24) return null;
  let u: URL;
  try { u = new URL(/^https?:\/\//.test(rawUrl) ? rawUrl : `http://${rawUrl}`); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
  return { tenant, origin: u.origin, secret };
}

/** On only when both switches allow it: the AI agents menu switch (CLAIMTRACE_AI_AGENTS_MENU,
 *  hidden on the hosted demo unless switched on) and the Assistant's own CLAIMTRACE_ASSISTANT. */
export function assistantSwitchOn(env: NodeJS.ProcessEnv): boolean {
  return aiAgentsMenuOn(env) && String(env.CLAIMTRACE_ASSISTANT ?? 'on').trim().toLowerCase() !== 'off';
}

/** One insurer's ledger: append-only audit rows plus the proposals list. Files are 0600. */
export class AssistantLedger {
  private readonly dir: string;
  constructor(root: string, tenant: string) {
    if (!TENANT_RE.test(tenant)) throw new Error('bad tenant');
    this.dir = path.join(path.resolve(root), tenant);
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }
  append(row: Record<string, unknown>): void {
    fs.appendFileSync(path.join(this.dir, 'ledger.jsonl'), `${JSON.stringify(row)}\n`, { mode: 0o600 });
  }
  rows(): Array<Record<string, unknown>> {
    try {
      return fs.readFileSync(path.join(this.dir, 'ledger.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch { return []; }
  }
  proposals(): Proposal[] {
    try { return JSON.parse(fs.readFileSync(path.join(this.dir, 'proposals.json'), 'utf8')); } catch { return []; }
  }
  saveProposals(list: Proposal[]): void {
    fs.writeFileSync(path.join(this.dir, 'proposals.json'), JSON.stringify(list.slice(-500)), { mode: 0o600 });
  }
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@\t\r])/, "'$1")}"`;

export function assistantGateway(deps: GatewayDeps): express.Router {
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const doFetch = deps.fetchImpl ?? fetch;
  const limiter = slidingLimiter({ max: 30, windowMs: 10 * 60_000, maxKeys: 10_000, now: () => now().getTime() });
  const router = express.Router();
  // Every door is rate-limited before any sign-in, secret or storage check.
  router.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' } }));
  router.use(express.json({ limit: '64kb' }));
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });

  // Resolve the signed-in insurer; refuse anything that is not a signed-in, synthetic-data request.
  const scope = (req: express.Request, res: express.Response): { tenant: string; ledger: AssistantLedger } | null => {
    if (deps.loginOn() && !authUserOf(req)) { res.status(401).json({ error: 'Sign in to use the Assistant.' }); return null; }
    if ((env.CLAIMTRACE_DATA_MODE || 'synthetic') !== 'synthetic') {
      res.status(403).json({ error: 'The Assistant runs on sample data only until the release gate opens.', code: 'SYNTHETIC_ONLY' }); return null;
    }
    const tenant = String(req.headers['x-tenant-id'] ?? (deps.loginOn() ? '' : 'ten_demo'));
    if (!TENANT_RE.test(tenant)) { res.status(403).json({ error: 'No organisation on this sign-in.' }); return null; }
    return { tenant, ledger: new AssistantLedger(deps.dataDir, tenant) };
  };

  router.get('/status', (req, res) => {
    const s = scope(req, res); if (!s) return;
    const on = assistantSwitchOn(env);
    const svc = serviceFor(s.tenant, env);
    res.json({
      available: on && !!svc,
      reason: !on ? 'switched_off' : !svc ? 'not_set_up_for_your_organisation' : null,
      bot: { id: CLAIMTRACE_ASSISTANT_BOT.id, name: CLAIMTRACE_ASSISTANT_BOT.name, preset: PRESETS[CLAIMTRACE_ASSISTANT_BOT.preset].label },
      awaiting_approval: s.ledger.proposals().filter((p) => p.status === 'awaiting_approval').length,
      label: SYNTHETIC_LABEL,
    });
  });

  router.post('/ask', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    if (!assistantSwitchOn(env)) return res.status(503).json({ error: 'The Assistant is switched off by an administrator.', code: 'ASSISTANT_OFF' });
    const svc = serviceFor(s.tenant, env);
    if (!svc) return res.status(503).json({ error: 'The Assistant is not set up for your organisation yet.', code: 'NOT_SET_UP' });
    if (!limiter.allow(`${s.tenant}:${actor.userId}`)) return res.status(429).json({ error: 'Too many questions. Wait a few minutes.', code: 'RATE_LIMIT' });
    const caseId = String(req.body?.case_id ?? '');
    const question = String(req.body?.question ?? '').trim();
    if (!CASE_RE.test(caseId)) return res.status(400).json({ error: 'Pick a case first.' });
    if (!question || question.length > 2000) return res.status(400).json({ error: 'Ask a question of up to 2,000 characters.' });
    let ctx: CaseContext;
    try { ctx = deps.caseContext(req, caseId); } catch { return res.status(404).json({ error: 'That case is not in your workspace.' }); }
    if (ctx?.synthetic_only !== true) return res.status(403).json({ error: 'Sample cases only.', code: 'SYNTHETIC_ONLY' });
    const saw = {
      case_id: caseId,
      evidence_items: ctx.related_evidence.length,
      policies: ctx.related_policies.length,
      recovery_cases: ctx.related_recovery_cases.length,
      context_sha256: sha256(JSON.stringify(ctx)),
    };
    const base = { at: now().toISOString(), tenant: s.tenant, user: actor.userId, role: actor.role, bot: CLAIMTRACE_ASSISTANT_BOT.id, case_id: caseId };
    try {
      const r = await doFetch(`${svc.origin}/v1/ask`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: { authorization: `Bearer ${svc.secret}`, 'x-ct-tenant': s.tenant, 'content-type': 'application/json' },
        body: JSON.stringify({ bot_id: CLAIMTRACE_ASSISTANT_BOT.id, question, case_context: ctx, conversation_id: req.body?.conversation_id }),
      });
      if (!r.ok) throw new Error(`service_status_${r.status}`);
      const raw = await r.json();
      const safe = sanitizeBackendResult(raw, { preset: CLAIMTRACE_ASSISTANT_BOT.preset, botId: CLAIMTRACE_ASSISTANT_BOT.id, caseId, now, newId: () => `prp_${crypto.randomBytes(8).toString('hex')}` });
      if (safe.proposals.length) s.ledger.saveProposals([...s.ledger.proposals(), ...safe.proposals]);
      s.ledger.append({ ...base, type: 'ask', question, saw, reply: safe.reply, indicators: safe.indicators, proposals: safe.proposals.map((p) => ({ id: p.proposal_id, kind: p.kind })), backend: String(raw.backend ?? ''), stand_in: safe.stand_in, outcome: 'answered', executed: false });
      await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: 'ASSISTANT_ASKED', object_type: 'claim', object_id: caseId, details: { bot: CLAIMTRACE_ASSISTANT_BOT.id, proposals: safe.proposals.length, stand_in: safe.stand_in, executed: false } });
      res.json({ ...safe, conversation_id: typeof raw.conversation_id === 'string' ? raw.conversation_id : undefined, bot: { id: CLAIMTRACE_ASSISTANT_BOT.id, name: CLAIMTRACE_ASSISTANT_BOT.name }, label: SYNTHETIC_LABEL });
    } catch (e) {
      const code = e instanceof PolicyViolation ? e.code : 'SERVICE_UNAVAILABLE';
      s.ledger.append({ ...base, type: 'refused', question, saw, outcome: code, executed: false });
      // Fixed messages only: never the question, the case data or upstream error text.
      if (e instanceof PolicyViolation) return res.status(422).json({ error: e.message, code });
      res.status(502).json({ error: 'The Assistant could not answer just now. Nothing was done.', code });
    }
  });

  router.get('/proposals', (req, res) => {
    const s = scope(req, res); if (!s) return;
    const list = s.ledger.proposals().sort((a, b) => Number(b.status === 'awaiting_approval') - Number(a.status === 'awaiting_approval') || b.created_at.localeCompare(a.created_at));
    res.json({ proposals: list.slice(0, 100), label: SYNTHETIC_LABEL });
  });

  router.post('/proposals/:id/decision', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    const decision = String(req.body?.decision ?? '');
    if (!['approve', 'decline'].includes(decision)) return res.status(400).json({ error: 'Choose approve or decline.' });
    if (!canRoleApproveAgentProposal(actor.role)) return res.status(403).json({ error: 'Your role cannot approve Assistant proposals.', code: 'ROLE_NOT_ALLOWED' });
    const list = s.ledger.proposals();
    const p = list.find((x) => x.proposal_id === req.params.id);
    if (!p) return res.status(404).json({ error: 'No such proposal in your organisation.' });
    if (p.status !== 'awaiting_approval') return res.status(409).json({ error: 'Already decided.' });
    p.status = decision === 'approve' ? 'approved' : 'declined';
    p.decided_by = actor.userId;
    p.decided_at = now().toISOString();
    s.ledger.saveProposals(list);
    s.ledger.append({ at: p.decided_at, tenant: s.tenant, user: actor.userId, role: actor.role, bot: p.bot_id, case_id: p.case_id, type: 'decision', proposal_id: p.proposal_id, kind: p.kind, decision: p.status, executed: false });
    await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: p.status === 'approved' ? 'ASSISTANT_PROPOSAL_APPROVED' : 'ASSISTANT_PROPOSAL_DECLINED', object_type: 'claim', object_id: p.case_id, details: { proposal_id: p.proposal_id, kind: p.kind, executed: false } });
    res.json({ proposal: p, executed: false, note: p.status === 'approved' ? 'Approved and recorded. Nothing was sent or changed automatically. A person carries out the step in ClaimTrace.' : 'Declined and recorded.' });
  });

  router.get('/audit', (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    if (!canRoleApproveAgentProposal(actor.role)) return res.status(403).json({ error: 'Your role cannot export the Assistant audit log.', code: 'ROLE_NOT_ALLOWED' });
    const rows = s.ledger.rows();
    if (req.query.format === 'csv') {
      const head = ['when', 'type', 'who_asked', 'role', 'bot', 'case', 'question', 'what_it_saw', 'what_it_did', 'proposal', 'decision', 'executed'];
      const lines = rows.map((r) => [
        r.at, r.type, r.user, r.role, r.bot, r.case_id, r.question ?? '',
        r.saw ? JSON.stringify(r.saw) : '',
        r.type === 'ask' ? `${String(r.reply ?? '').slice(0, 500)} | proposals: ${JSON.stringify(r.proposals ?? [])}` : String(r.outcome ?? ''),
        r.proposal_id ?? '', r.decision ?? '', 'false',
      ].map(csvCell).join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="claimtrace-assistant-audit-${s.tenant}.csv"`);
      return res.send([`# ${SYNTHETIC_LABEL}`, head.join(','), ...lines].join('\n'));
    }
    res.json({ rows, label: SYNTHETIC_LABEL });
  });

  return router;
}
