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
import { CLAIMTRACE_ASSISTANT_BOT, TASKS, isTask, type CaseContext, type PeerCase, type TaskId } from './backend';
import { BUILD_ROLES, REVIEW_ROLES, STOP_ROLES, refusal, type BotView } from './bots';
import { registerLink } from './allowlist';
import { PolicyViolation, PRESETS, sanitizeBackendResult, type Proposal, type VerifyResult } from './policy';

export const SYNTHETIC_LABEL = 'SYNTHETIC DATA, no real people';

export interface GatewayDeps {
  env?: NodeJS.ProcessEnv;
  /** Synthetic case context from the signed-in tenant's workspace. Throws when the case is unknown. */
  caseContext: (req: express.Request, caseId: string) => CaseContext;
  /** Minimal facts about the other sample cases in the signed-in workspace (for "Find connections"). */
  peers?: (req: express.Request) => PeerCase[];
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

/** Adds the register start page to check cards. The link only ever comes from the approved list. */
const present = (p: Proposal) => (p.kind === 'verify' ? { ...p, link: registerLink(p.register) } : p);
const VERIFY_RESULTS: Record<string, VerifyResult> = { found: 'found', not_found: 'not_found', unclear: 'unclear' };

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

  // Server-to-server call to this insurer's own copy, with this insurer's secret. Nothing else.
  const callService = async (svc: { origin: string; secret: string }, tenant: string, p: string, body?: unknown, timeoutMs = 30_000) => {
    const r = await doFetch(`${svc.origin}${p}`, {
      method: body === undefined ? 'GET' : 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { authorization: `Bearer ${svc.secret}`, 'x-ct-tenant': tenant, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let json: Record<string, unknown> = {};
    try { json = await r.json(); } catch { /* unreadable: treated as a failure below */ }
    return { status: r.status, ok: r.ok, json };
  };
  type BotList = { bots: Array<BotView & { used_today: number }>; all_stopped: { by: string; at: string } | null; templates: unknown[] };
  const botList = async (svc: { origin: string; secret: string }, tenant: string, timeoutMs = 10_000): Promise<BotList> => {
    const r = await callService(svc, tenant, '/v1/bots', undefined, timeoutMs);
    if (!r.ok || !Array.isArray(r.json.bots)) throw new Error('bots_unavailable');
    return r.json as unknown as BotList;
  };

  router.get('/status', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const on = assistantSwitchOn(env);
    const svc = serviceFor(s.tenant, env);
    let list: BotList | null = null;
    if (on && svc) { try { list = await botList(svc, s.tenant, 3_000); } catch { list = null; } }
    res.json({
      available: on && !!svc,
      reason: !on ? 'switched_off' : !svc ? 'not_set_up_for_your_organisation' : null,
      bot: { id: CLAIMTRACE_ASSISTANT_BOT.id, name: CLAIMTRACE_ASSISTANT_BOT.name, preset: PRESETS[CLAIMTRACE_ASSISTANT_BOT.preset].label },
      awaiting_approval: s.ledger.proposals().filter((p) => p.status === 'awaiting_approval').length,
      tasks: (Object.keys(TASKS) as Array<keyof typeof TASKS>).filter((t) => t !== 'ask').map((id) => ({ id, label: TASKS[id].label })),
      room: (list?.bots ?? []).filter((b) => b.settings.in_room && b.usable).map((b) => ({ id: b.id, name: b.name, preset: b.preset_label })),
      all_stopped: list?.all_stopped ?? null,
      service_reachable: list !== null,
      label: SYNTHETIC_LABEL,
    });
  });

  // Bots: everyone signed in sees the list (to chat); the buttons depend on the person's role.
  router.get('/bots', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    const svc = serviceFor(s.tenant, env);
    if (!assistantSwitchOn(env)) return res.status(503).json({ error: 'The Assistant is switched off by an administrator.', code: 'ASSISTANT_OFF' });
    if (!svc) return res.status(503).json({ error: 'The Assistant is not set up for your organisation yet.', code: 'NOT_SET_UP' });
    try {
      const list = await botList(svc, s.tenant);
      res.json({
        ...list,
        me: { id: actor.userId, role: actor.role },
        can: { build: BUILD_ROLES.includes(actor.role), review: REVIEW_ROLES.includes(actor.role), stop: STOP_ROLES.includes(actor.role), start: BUILD_ROLES.includes(actor.role) },
        tasks: (Object.keys(TASKS) as Array<keyof typeof TASKS>).filter((t) => t !== 'ask').map((id) => ({ id, label: TASKS[id].label })),
        presets: (Object.keys(PRESETS) as Array<keyof typeof PRESETS>).map((id) => ({ id, label: PRESETS[id].label, plain: PRESETS[id].plain })),
        model: 'none: answers come from ClaimTrace\'s rules (decision D1 pending)',
        label: SYNTHETIC_LABEL,
      });
    } catch { res.status(502).json({ error: 'Could not reach your Assistant copy. Nothing was changed.', code: 'SERVICE_UNAVAILABLE' }); }
  });

  const BOT_ACTIONS = new Set(['create', 'update', 'submit', 'publish', 'send_back', 'reopen', 'retire', 'stop', 'start', 'set_limits', 'stop_all', 'start_all']);
  router.post('/bots/action', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    const svc = serviceFor(s.tenant, env);
    if (!svc) return res.status(503).json({ error: 'The Assistant is not set up for your organisation yet.', code: 'NOT_SET_UP' });
    const b = req.body ?? {};
    const action = String(b.action ?? '');
    if (!BOT_ACTIONS.has(action)) return res.status(400).json({ error: 'Unknown action.', code: 'BOT_ACTION' });
    // Role check here as well as in the copy (two locks).
    const roles = ['stop', 'stop_all'].includes(action) ? STOP_ROLES : ['publish', 'send_back'].includes(action) ? REVIEW_ROLES : BUILD_ROLES;
    if (!roles.includes(actor.role)) return res.status(403).json({ error: 'Your role cannot do that.', code: 'ROLE_NOT_ALLOWED' });
    const body: Record<string, unknown> = { action, actor: { id: actor.userId, role: actor.role } };
    for (const k of ['bot_id', 'spec', 'note', 'limits']) if (b[k] !== undefined) body[k] = b[k];
    try {
      const r = await callService(svc, s.tenant, '/v1/bots/action', body);
      const at = now().toISOString();
      const botId = typeof r.json.bot_id === 'string' ? r.json.bot_id : typeof b.bot_id === 'string' ? b.bot_id.slice(0, 64) : null;
      s.ledger.append({ at, tenant: s.tenant, user: actor.userId, role: actor.role, bot: botId, type: 'bot_admin', action, outcome: r.ok ? String(r.json.summary ?? 'done') : `refused: ${String(r.json.code ?? r.status)}`, executed: false });
      if (!r.ok) return res.status(r.status >= 400 && r.status < 500 ? r.status : 502).json({ error: String(r.json.error ?? 'The bot change failed. Nothing was changed.'), code: String(r.json.code ?? 'BOT_ADMIN_FAILED') });
      await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: `ASSISTANT_BOT_${action.toUpperCase()}`, object_type: 'assistant_bot', object_id: botId ?? 'all', details: { summary: r.json.summary, executed: false } });
      res.json(r.json);
    } catch { res.status(502).json({ error: 'Could not reach your Assistant copy. Nothing was changed.', code: 'SERVICE_UNAVAILABLE' }); }
  });

  router.post('/ask', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    if (!assistantSwitchOn(env)) return res.status(503).json({ error: 'The Assistant is switched off by an administrator.', code: 'ASSISTANT_OFF' });
    const svc = serviceFor(s.tenant, env);
    if (!svc) return res.status(503).json({ error: 'The Assistant is not set up for your organisation yet.', code: 'NOT_SET_UP' });
    if (!limiter.allow(`${s.tenant}:${actor.userId}`)) return res.status(429).json({ error: 'Too many questions. Wait a few minutes.', code: 'RATE_LIMIT' });
    const caseId = String(req.body?.case_id ?? '');
    const task: TaskId = isTask(req.body?.task) ? req.body.task : 'ask';
    const room = req.body?.room === true;
    const question = String(req.body?.question ?? '').trim() || TASKS[task].question;
    if (!CASE_RE.test(caseId)) return res.status(400).json({ error: 'Pick a case first.' });
    if (!question || question.length > 2000) return res.status(400).json({ error: 'Ask a question of up to 2,000 characters.' });
    const chosen = typeof req.body?.bot_id === 'string' ? req.body.bot_id.slice(0, 64) : CLAIMTRACE_ASSISTANT_BOT.id;
    let ctx: CaseContext;
    try { ctx = deps.caseContext(req, caseId); } catch { return res.status(404).json({ error: 'That case is not in your workspace.' }); }
    if (ctx?.synthetic_only !== true) return res.status(403).json({ error: 'Sample cases only.', code: 'SYNTHETIC_ONLY' });
    if (task === 'find_connections' && deps.peers) {
      // Only the four fields the connections check needs, from this insurer's own sample book.
      ctx = { ...ctx, peers: deps.peers(req).slice(0, 500).map((p) => ({ claim_id: String(p.claim_id), parlour_name: p.parlour_name, certifier_cluster_id: p.certifier_cluster_id ?? null, avs_r_status: p.avs_r_status })) };
    }
    const saw = {
      case_id: caseId,
      evidence_items: ctx.related_evidence.length,
      policies: ctx.related_policies.length,
      recovery_cases: ctx.related_recovery_cases.length,
      context_sha256: sha256(JSON.stringify(ctx)),
    };
    const base = { at: now().toISOString(), tenant: s.tenant, user: actor.userId, role: actor.role, bot: room ? 'group-room' : chosen, case_id: caseId, task, room };
    try {
      // Which bots may answer: from this insurer's own copy (published, running, allowed for this person and task).
      const list = await botList(svc, s.tenant);
      const byId = new Map(list.bots.map((b) => [b.id, b]));
      if (list.all_stopped) throw new PolicyViolation('ALL_BOTS_STOPPED', 'All bots are stopped by an administrator.');
      let botIds: string[];
      if (room) {
        botIds = list.bots.filter((b) => b.settings.in_room && !refusal(b, actor.role, task)).map((b) => b.id).slice(0, 8);
        if (!botIds.length) throw new PolicyViolation('ROOM_EMPTY', 'No bot in the group room can answer right now.');
      } else {
        const no = refusal(byId.get(chosen) ?? null, actor.role, task);
        if (no) { s.ledger.append({ ...base, type: 'refused', question, saw, outcome: no.code, executed: false }); return res.status(no.status).json({ error: no.error, code: no.code }); }
        botIds = [chosen];
      }
      const r = await callService(svc, s.tenant, '/v1/ask', { ...(room ? { bot_ids: botIds } : { bot_id: botIds[0] }), actor: { id: actor.userId, role: actor.role }, task, question, case_context: ctx, conversation_id: req.body?.conversation_id });
      if (!r.ok) {
        if (typeof r.json.code === 'string' && r.status >= 400 && r.status < 500) throw new PolicyViolation(r.json.code, String(r.json.error ?? 'Refused.'));
        throw new Error(`service_status_${r.status}`);
      }
      const raw = r.json as Record<string, unknown> & { answers?: unknown[]; conversation_id?: unknown; backend?: unknown };
      const rawAnswers = (Array.isArray(raw?.answers) ? raw.answers : [raw]) as Array<Record<string, unknown>>;
      const answers: Array<{ bot: { id: string; name: string }; reply: string; indicators: string[]; sources: string[]; stand_in: boolean }> = [];
      const proposals: Proposal[] = [];
      for (const a of rawAnswers.slice(0, botIds.length)) {
        // Each bot is held to its own preset; a bot the room did not ask for is refused.
        const id = String(a?.bot_id ?? botIds[0]);
        const bot = botIds.includes(id) ? byId.get(id) : undefined;
        if (!bot) throw new PolicyViolation('UNKNOWN_BOT', 'An answer came from a bot that was not asked. Nothing was accepted.');
        // Each bot is held to its own permission level. In the group room only the ClaimTrace
        // Assistant raises cards; the others explain.
        const safe = sanitizeBackendResult(a as never, { preset: bot.preset, botId: bot.id, caseId, now, newId: () => `prp_${crypto.randomBytes(8).toString('hex')}` });
        answers.push({ bot: { id: bot.id, name: bot.name }, reply: safe.reply, indicators: safe.indicators, sources: safe.sources, stand_in: safe.stand_in });
        if (room && bot.id !== CLAIMTRACE_ASSISTANT_BOT.id) continue;
        for (const p of safe.proposals) if (!proposals.some((q) => q.kind === p.kind && q.title === p.title)) proposals.push(p);
      }
      if (!answers.length) throw new PolicyViolation('BAD_BACKEND_RESULT', 'The assistant service returned no answer.');
      const lead = answers.find((a) => a.bot.id === CLAIMTRACE_ASSISTANT_BOT.id) ?? answers[answers.length - 1];
      // Asking again does not pile up cards: a card already waiting for the same case and step is reused.
      const existing = s.ledger.proposals();
      const fresh: Proposal[] = [];
      for (let i = 0; i < proposals.length; i += 1) {
        const p = proposals[i];
        const same = existing.find((q) => q.status === 'awaiting_approval' && q.case_id === p.case_id && q.kind === p.kind && q.title === p.title);
        if (same) proposals[i] = same; else fresh.push(p);
      }
      if (fresh.length) s.ledger.saveProposals([...existing, ...fresh]);
      s.ledger.append({ ...base, type: 'ask', question, saw, reply: lead.reply, answers: answers.map((a) => ({ bot: a.bot.id, reply: a.reply })), indicators: lead.indicators, proposals: proposals.map((p) => ({ id: p.proposal_id, kind: p.kind })), backend: String(raw.backend ?? ''), stand_in: lead.stand_in, outcome: 'answered', executed: false });
      await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: 'ASSISTANT_ASKED', object_type: 'claim', object_id: caseId, details: { bot: base.bot, task, bots: answers.length, proposals: proposals.length, stand_in: lead.stand_in, executed: false } });
      res.json({ reply: lead.reply, indicators: lead.indicators, sources: lead.sources, stand_in: lead.stand_in, answers, skipped: Array.isArray(raw.skipped) ? raw.skipped : [], proposals: proposals.map(present), task, room, conversation_id: typeof raw.conversation_id === 'string' ? raw.conversation_id : undefined, bot: lead.bot, label: SYNTHETIC_LABEL });
    } catch (e) {
      const code = e instanceof PolicyViolation ? e.code : 'SERVICE_UNAVAILABLE';
      s.ledger.append({ ...base, type: 'refused', question, saw, outcome: code, executed: false });
      // Fixed messages only: never the question, the case data or upstream error text.
      const STATUS: Record<string, number> = { ALL_BOTS_STOPPED: 423, ROOM_EMPTY: 423, BOT_STOPPED: 423, BOT_NOT_PUBLISHED: 423, BOT_DAY_LIMIT: 429, BOT_HOUR_LIMIT: 429, BOT_ROLE: 403, BOT_TASK: 400 };
      if (e instanceof PolicyViolation) return res.status(STATUS[code] ?? 422).json({ error: e.message, code });
      res.status(502).json({ error: 'The Assistant could not answer just now. Nothing was done.', code });
    }
  });

  router.get('/proposals', (req, res) => {
    const s = scope(req, res); if (!s) return;
    // Waiting cards first, most urgent kind first (money held, then drafts, then checks), newest first.
    const urgency: Record<string, number> = { hold: 0, pay: 1, send: 2, contact: 3, verify: 4, change_claim: 5 };
    const list = s.ledger.proposals().sort((a, b) => Number(b.status === 'awaiting_approval') - Number(a.status === 'awaiting_approval')
      || (urgency[a.kind] ?? 9) - (urgency[b.kind] ?? 9) || b.created_at.localeCompare(a.created_at));
    res.json({ proposals: list.slice(0, 100).map(present), label: SYNTHETIC_LABEL });
  });

  router.post('/proposals/:id/decision', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    const decision = String(req.body?.decision ?? '');
    if (!canRoleApproveAgentProposal(actor.role)) return res.status(403).json({ error: 'Your role cannot approve Assistant proposals.', code: 'ROLE_NOT_ALLOWED' });
    const list = s.ledger.proposals();
    const p = list.find((x) => x.proposal_id === req.params.id);
    if (!p) return res.status(404).json({ error: 'No such proposal in your organisation.' });
    // Action cards: approve or decline. Check cards: the person records what they found, or skips.
    const allowed = p.kind === 'verify' ? ['found', 'not_found', 'unclear', 'skip'] : ['approve', 'decline'];
    if (!allowed.includes(decision)) return res.status(400).json({ error: `Choose ${allowed.join(', ')}.` });
    if (p.status !== 'awaiting_approval') return res.status(409).json({ error: 'Already decided.' });
    if (p.kind === 'verify') {
      p.status = decision === 'skip' ? 'declined' : 'recorded';
      if (decision !== 'skip') p.result = VERIFY_RESULTS[decision];
    } else p.status = decision === 'approve' ? 'approved' : 'declined';
    p.decided_by = actor.userId;
    p.decided_at = now().toISOString();
    s.ledger.saveProposals(list);
    s.ledger.append({ at: p.decided_at, tenant: s.tenant, user: actor.userId, role: actor.role, bot: p.bot_id, case_id: p.case_id, type: 'decision', proposal_id: p.proposal_id, kind: p.kind, decision: p.result ? `${p.status}:${p.result}` : p.status, executed: false });
    await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: p.status === 'approved' ? 'ASSISTANT_PROPOSAL_APPROVED' : p.status === 'recorded' ? 'ASSISTANT_CHECK_RECORDED' : 'ASSISTANT_PROPOSAL_DECLINED', object_type: 'claim', object_id: p.case_id, details: { proposal_id: p.proposal_id, kind: p.kind, result: p.result ?? null, executed: false } });
    res.json({ proposal: present(p), executed: false, note: p.status === 'approved' ? 'Approved and recorded. Nothing was sent or changed automatically. A person carries out the step in ClaimTrace.' : p.status === 'recorded' ? 'Your check result is recorded.' : 'Declined and recorded.' });
  });

  // A person opened the register page for a check card: logged with the time (who, which register).
  router.post('/proposals/:id/opened', (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    const p = s.ledger.proposals().find((x) => x.proposal_id === req.params.id);
    if (!p || p.kind !== 'verify') return res.status(404).json({ error: 'No such check in your organisation.' });
    const link = registerLink(p.register);
    s.ledger.append({ at: now().toISOString(), tenant: s.tenant, user: actor.userId, role: actor.role, bot: p.bot_id, case_id: p.case_id, type: 'opened_register', proposal_id: p.proposal_id, register: link?.id ?? null, url: link?.url ?? null, executed: false });
    res.json({ ok: true, link });
  });

  router.get('/audit', (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    if (!canRoleApproveAgentProposal(actor.role)) return res.status(403).json({ error: 'Your role cannot export the Assistant audit log.', code: 'ROLE_NOT_ALLOWED' });
    const rows = s.ledger.rows();
    if (req.query.format === 'csv') {
      const head = ['when', 'type', 'who_asked', 'role', 'bot', 'task', 'case', 'question', 'what_it_saw', 'what_it_did', 'proposal', 'decision', 'executed'];
      const lines = rows.map((r) => [
        r.at, r.type, r.user, r.role, r.bot, r.task ?? '', r.case_id, r.question ?? '',
        r.saw ? JSON.stringify(r.saw) : '',
        r.type === 'ask' ? `${(Array.isArray(r.answers) ? (r.answers as Array<{ bot: string; reply: string }>).map((a) => `[${a.bot}] ${a.reply}`).join(' / ') : String(r.reply ?? '')).slice(0, 1500)} | proposals: ${JSON.stringify(r.proposals ?? [])}` : r.type === 'opened_register' ? `opened ${String(r.url ?? '')}` : r.type === 'bot_admin' ? `bot ${String(r.action ?? '')}: ${String(r.outcome ?? '')}` : String(r.outcome ?? ''),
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
