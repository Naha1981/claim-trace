// ClaimTrace Assistant gateway: the only door to the Assistant (owner rules 1, 2, 3, 7, 8, 9, 10).
//
// People sign in once, in ClaimTrace. This router runs after ClaimTrace's sign-in and
// tenant middleware, so the insurer always comes from the verified login, never from the
// request. Each insurer has its own Assistant service (its own copy and storage); the
// gateway talks only to that insurer's copy, server to server, with that insurer's secret.
//
// What the gateway guarantees:
//  - The tenant always comes from the verified sign-in; case context is built by that
//    tenant's own store. An insurer workspace is answered from that workspace's own
//    claims through its own Assistant copy (or, when no copy exists and the insurer's
//    administrator has switched model answers on, a redrafted model prompt — see
//    redact.ts: person-bearing fields never reach a model).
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
import { APPROVED_LOOKUP_SITES, registerLink } from './allowlist';
import { checkScheduleInput, checkStoredSchedule, isDue, isScheduleActor, nextRun, scheduleActorId, SCHEDULE_LIMITS, type Schedule } from './schedules';
import { checkRegisterPage, readScreenshot } from './registerCheck';
import { PolicyViolation, PRESETS, sanitizeBackendResult, type Proposal, type VerifyResult } from './policy';
import { AI_DRAFT_LABEL, aiDraftReady, draftForSignedIn, type ModelReply } from '../aiDraft';
import { cloudModelStatus } from '../cloudIntelligence';
import { redactCaseContext } from './redact';
import { redactPii } from '../../src/lib/voice/piiRedact';
import { insurerData, syntheticData } from '../dataMode';
import { personKey } from '../userRateLimit';

export const SYNTHETIC_LABEL = 'SYNTHETIC DATA, no real people';
export const INSURER_LABEL = 'Your organisation\'s own claims';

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
  /** How often due scheduled tasks are checked (ms). 0 or absent = no timer (tests use "Run now"). */
  scheduleTimerMs?: number;
  /** The gated model path (runFreeModelChain by default). Used when this insurer has no Assistant copy of its own. */
  modelReply?: ModelReply;
}

const TENANT_RE = /^[a-z0-9_]{2,64}$/;
const CASE_RE = /^[A-Za-z0-9_-]{1,64}$/;

export interface TenantService { tenant: string; origin: string; secret: string }

/** Reads CLAIMTRACE_ASSISTANT_URL_<TENANT> and CLAIMTRACE_ASSISTANT_SECRET_<TENANT>. */
export function serviceFor(tenant: string, env: NodeJS.ProcessEnv): TenantService | null {
  // Per-insurer Assistant copy: configured per tenant (URL + secret), stamped to that
  // tenant's storage, and fed only that tenant's own case context from its store — in
  // synthetic and insurer workspaces alike. A tenant with no configured copy gets null
  // and the gateway refuses (or uses the gated model-draft path when the insurer's
  // administrator has switched model answers on).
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
  /** Small named records next to the ledger (schedules, paused registers). */
  readMeta<T>(name: 'schedules' | 'paused-registers' | 'model-settings', empty: () => T): T {
    try { return JSON.parse(fs.readFileSync(path.join(this.dir, `${name}.json`), 'utf8')) as T; } catch { return empty(); }
  }
  writeMeta(name: 'schedules' | 'paused-registers' | 'model-settings', v: unknown): void {
    fs.writeFileSync(path.join(this.dir, `${name}.json`), JSON.stringify(v), { mode: 0o600 });
  }
  /** Register-check screenshots, in this insurer's own folder. The name is checked, then the resolved path must stay inside. */
  private shotPath(name: string): string | null {
    if (!SHOT_NAME.test(name)) return null;
    const dir = path.resolve(this.dir, 'register-checks');
    const f = path.resolve(dir, name);
    return f.startsWith(dir + path.sep) ? f : null;
  }
  saveShot(name: string, bytes: Buffer): boolean {
    const f = this.shotPath(name);
    if (!f) return false;
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    fs.writeFileSync(f, bytes, { mode: 0o600 });
    return true;
  }
  readShot(name: string): Buffer | null {
    const f = this.shotPath(name);
    if (!f) return null;
    try { return fs.readFileSync(f); } catch { return null; }
  }
}
const SHOT_NAME = /^prp_[a-f0-9]{8,32}-\d{13}\.(png|jpg)$/;

/** Adds the register start page to check cards. The link only ever comes from the approved list. */
/** Why "Not found" cannot be recorded on this check card, or null. A register page that looked different
 *  never tells us someone is not on that register (owner, 13 Dec). */
const notFoundOff = (p: Proposal, paused: ReadonlySet<string>): string | null => {
  if (p.kind !== 'verify') return null;
  if (p.page_changed) return 'The register page looked different on this check. Not found cannot be recorded from it. Record Found or Can\'t tell.';
  if (p.register && paused.has(p.register)) return 'This register is paused because its page looked different. Not found cannot be recorded until Forensics or Compliance re-checks it.';
  return null;
};
const present = (p: Proposal, paused: ReadonlySet<string> = new Set<string>()) => {
  if (p.kind !== 'verify') return p;
  const off = notFoundOff(p, paused);
  return { ...p, link: registerLink(p.register), ...(off ? { not_found_off: off } : {}) };
};
const VERIFY_RESULTS: Record<string, VerifyResult> = { found: 'found', not_found: 'not_found', unclear: 'unclear' };

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@\t\r])/, "'$1")}"`;

export function assistantGateway(deps: GatewayDeps): express.Router {
  const env = deps.env ?? process.env;
  const dataLabel = () => (insurerData(env) ? INSURER_LABEL : SYNTHETIC_LABEL);
  const now = deps.now ?? (() => new Date());
  const doFetch = deps.fetchImpl ?? fetch;
  const limiter = slidingLimiter({ max: 30, windowMs: 10 * 60_000, maxKeys: 10_000, now: () => now().getTime() });
  const router = express.Router();
  // Every door is rate-limited before any sign-in, secret or storage check.
  router.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' } }));
  // A check result may carry one screenshot (at most 3 MB, base64): only that door takes a bigger body.
  router.use('/proposals/:id/decision', express.json({ limit: '5mb' }));
  router.use(express.json({ limit: '64kb' }));
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });

  // Resolve the signed-in insurer; refuse anything that is not signed in, or a mode nobody chose.
  const scope = (req: express.Request, res: express.Response): { tenant: string; ledger: AssistantLedger } | null => {
    if (deps.loginOn() && !authUserOf(req)) { res.status(401).json({ error: 'Sign in to use the Assistant.' }); return null; }
    if (!syntheticData(env) && !insurerData(env)) {
      res.status(403).json({ error: 'This server has an unknown data mode. Ask your administrator to set CLAIMTRACE_DATA_MODE to synthetic or insurer.', code: 'DATA_MODE_INVALID' }); return null;
    }
    // The insurer's own data always needs a person's sign-in.
    if (insurerData(env) && !authUserOf(req)) { res.status(401).json({ error: 'Sign in to use the Assistant.' }); return null; }
    // NEW-P3-02: a signed-in person's tenant comes from the verified sign-in, never the header.
    // The header fallback survives only for unsigned demo mode (login off) so a bare mount
    // cannot be steered into another organisation's ledger by a forged x-tenant-id.
    const signedIn = authUserOf(req);
    const tenant = signedIn ? String(signedIn.user.tenant_id ?? '') : String(req.headers['x-tenant-id'] ?? (deps.loginOn() ? '' : 'ten_demo'));
    if (!TENANT_RE.test(tenant)) { res.status(403).json({ error: 'No organisation on this sign-in.' }); return null; }
    return { tenant, ledger: new AssistantLedger(deps.dataDir, tenant) };
  };

  // Model answers (the AI-draft path) are OFF per workspace until that insurer's own
  // administrator turns them on. Deterministic answers from the insurer's own copy are
  // not model answers and are unaffected. Default deny: anything but an explicit
  // stored `enabled: true` counts as off. The stored settings object is the future
  // per-insurer preference record (e.g. preferred_model from the operator's allowlist);
  // API keys stay in server environment per deployment and never enter it.
  const modelAnswersOn = (ledger: AssistantLedger): boolean =>
    ledger.readMeta<{ enabled?: unknown }>('model-settings', () => ({})).enabled === true;
  const canToggleModel = (req: express.Request): boolean => {
    const accountRole = String(authUserOf(req)?.user?.role ?? '');
    return accountRole === 'insurer_admin' || deps.actor(req).role === 'head_of_forensics';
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
  // Registers paused because a person reported their page looks different. Kept in this
  // insurer's own log folder; only Forensics or Compliance switch a register back on.
  type Pause = { at: string; by: string; proposal_id: string };
  const pausesOf = (ledger: AssistantLedger) => {
    const raw = ledger.readMeta<Record<string, Pause>>('paused-registers', () => ({}));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  };
  const pausedSet = (ledger: AssistantLedger) => new Set(Object.keys(pausesOf(ledger)).filter((id) => registerLink(id)));

  router.get('/status', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const on = assistantSwitchOn(env);
    const svc = serviceFor(s.tenant, env);
    let list: BotList | null = null;
    if (on && svc) { try { list = await botList(svc, s.tenant, 3_000); } catch { list = null; } }
    const modelOn = modelAnswersOn(s.ledger);
    const ai = !svc && modelOn && aiDraftReady(env).ready && authUserOf(req)?.via === 'token';
    // The configured model (name + provider host only, never the key) so a workspace admin
    // can see what they would be switching on. Null unless a model connection is configured.
    const configuredModel = !svc && aiDraftReady(env).ready ? cloudModelStatus(env) : null;
    const aiModel = configuredModel?.configured && configuredModel.model ? { model: configuredModel.model, provider_host: configuredModel.provider_host } : null;
    res.json({
      available: on && (!!svc || ai),
      reason: !on ? 'switched_off' : !svc && !ai ? (modelOn ? 'not_set_up_for_your_organisation' : 'model_off') : null,
      model_answers: { enabled: modelOn, can_toggle: canToggleModel(req) },
      ai_model: aiModel,
      // assistant_service: this insurer's own Assistant copy. ai_model: the AI connection writes a draft for human review.
      engine: !on ? null : svc ? 'assistant_service' : ai ? 'ai_model' : null,
      setup_hint: on && !svc && !ai ? 'An administrator sets up the AI connection (Admin, AI connection) or this organisation\'s own Assistant copy. See docs/ops/GO-LIVE-MULTI-INSURER.md.' : null,
      bot: { id: CLAIMTRACE_ASSISTANT_BOT.id, name: CLAIMTRACE_ASSISTANT_BOT.name, preset: PRESETS[CLAIMTRACE_ASSISTANT_BOT.preset].label },
      awaiting_approval: s.ledger.proposals().filter((p) => p.status === 'awaiting_approval').length,
      tasks: (Object.keys(TASKS) as Array<keyof typeof TASKS>).filter((t) => t !== 'ask').map((id) => ({ id, label: TASKS[id].label })),
      room: (list?.bots ?? []).filter((b) => b.settings.in_room && b.usable).map((b) => ({ id: b.id, name: b.name, preset: b.preset_label })),
      all_stopped: list?.all_stopped ?? null,
      service_reachable: list !== null,
      label: dataLabel(),
    });
  });

  // Model answers switch: only this insurer's administrator (or head of forensics desk role).
  router.post('/model-toggle', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    if (!canToggleModel(req)) return res.status(403).json({ error: 'Only your organisation\'s administrator can turn model answers on or off.', code: 'ROLE_NOT_ALLOWED' });
    const enabled = (req.body as { enabled?: unknown } | undefined)?.enabled;
    if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'Say whether model answers should be on (true) or off (false).', code: 'BAD_TOGGLE' });
    const actor = deps.actor(req);
    s.ledger.writeMeta('model-settings', { enabled });
    const at = now().toISOString();
    s.ledger.append({ at, tenant: s.tenant, user: actor.userId, role: actor.role, type: 'model_toggle', outcome: enabled ? 'model_answers_on' : 'model_answers_off', executed: false });
    await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: enabled ? 'ASSISTANT_MODEL_ON' : 'ASSISTANT_MODEL_OFF', object_type: 'assistant_settings', object_id: s.tenant, details: { enabled, executed: false } });
    res.json({ model_answers: { enabled, can_toggle: true }, label: dataLabel() });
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
        label: dataLabel(),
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
    // No deterministic copy: only a model could answer, and model answers are off
    // per workspace until that insurer's administrator turns them on. Plain refusal,
    // never a silent fallback.
    // (A caller with no sign-in token falls through: the draft door itself refuses them 401.)
    if (!svc && !modelAnswersOn(s.ledger) && authUserOf(req)?.via === 'token') return res.status(503).json({ error: 'Model answers are switched off for your organisation. An insurer administrator can turn them on in the Assistant.', code: 'MODEL_OFF' });
    if (!svc && !aiDraftReady(env).ready) return res.status(503).json({ error: 'The Assistant is not set up for your organisation yet. An administrator sets up the AI connection in Admin, AI connection.', code: 'NOT_SET_UP' });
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
    // synthetic_only here is the store's own case-context marker (getClaimAgentContext always sets it);
    // a context not built by ClaimTrace's store is refused. The data-mode gate is in scope() above.
    if (ctx?.synthetic_only !== true) return res.status(403).json({ error: 'Case context must come from ClaimTrace.', code: 'CONTEXT_NOT_FROM_STORE' });
    ctx = { ...ctx, data_mode: insurerData(env) ? 'insurer' : 'synthetic' };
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
    if (!svc) {
      // No Assistant copy for this insurer: the AI connection writes one draft for a person to review.
      // Signed-in only, and the organisation is the one on the sign-in token. It proposes nothing and executes nothing.
      const signedIn = authUserOf(req);
      const signed = signedIn?.via === 'token' ? signedIn.user : null;
      if (!signed) return res.status(401).json({ error: 'Sign in to get an AI draft.', code: 'SIGN_IN_REQUIRED' });
      if (signed.tenant_id !== s.tenant) return res.status(403).json({ error: 'No organisation on this sign-in.', code: 'TENANT_MISMATCH' });
      const who = room ? 'the ClaimTrace team (an investigator, a claims manager and a compliance officer, one short paragraph each)' : 'the ClaimTrace Assistant';
      // Redaction before the model: person-bearing fields withheld structurally, then
      // free-text patterns (with the collected names) masked. The audit trail records
      // what was withheld and the hash of exactly what the model received — never names.
      const { context: modelCtx, redaction } = redactCaseContext(ctx);
      const redactionSummary = { fields_withheld: redaction.fields_withheld, by_category: redaction.by_category };
      const modelSaw = { ...saw, context_sha256: sha256(JSON.stringify(modelCtx)), redaction: redactionSummary };
      const rawPrompt = [`You are ${who}, helping a claims reviewer at a South African funeral insurer. ${insurerData(env) ? 'Answer only from the case record provided.' : 'Synthetic data only.'}`,
        'Write a short draft for a person to review: indicators to look at, innocent explanations, and the next human check. Do not decide the claim, accuse anyone or invent checks that were not run. Never invent a value; say plainly what is missing.',
        `Task: ${TASKS[task].label}. Question: ${question}`,
        `Case ${caseId}: ${JSON.stringify(modelCtx).slice(0, 8000)}`].join('\n');
      const prompt = redactPii(rawPrompt, { names: redaction.names }).redacted;
      try {
        const draft = await draftForSignedIn(req, prompt, deps.modelReply, env);
        s.ledger.append({ ...base, type: 'ai_draft', question, saw: modelSaw, redaction: redactionSummary, provider: draft.provider, model: draft.model, reply_sha256: sha256(draft.text), outcome: 'drafted', executed: false });
        await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: 'ASSISTANT_AI_DRAFT', object_type: 'claim', object_id: caseId, details: { task, room, model: draft.model, provider: draft.provider, redaction: redactionSummary, data_scope: modelSaw, executed: false } });
        return res.json({
          answers: [{ bot: { id: room ? 'claimtrace-team' : CLAIMTRACE_ASSISTANT_BOT.id, name: room ? 'ClaimTrace team' : CLAIMTRACE_ASSISTANT_BOT.name }, reply: draft.text, indicators: [], sources: [], stand_in: false, ai: true, label: AI_DRAFT_LABEL, provider: draft.provider, model: draft.model }],
          room, engine: 'ai_model', proposals: [], label: dataLabel(),
        });
      } catch (e) {
        s.ledger.append({ ...base, type: 'ai_draft_failed', question, saw, outcome: 'no_draft', executed: false });
        return res.status(502).json({ error: (e as Error).message, code: 'AI_DRAFT_UNAVAILABLE' });
      }
    }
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
      await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: 'ASSISTANT_ASKED', object_type: 'claim', object_id: caseId, details: { bot: base.bot, task, bots: answers.length, proposals: proposals.length, stand_in: lead.stand_in, model: lead.stand_in ? 'deterministic rules (no model)' : String(raw.backend ?? 'assistant copy'), backend: String(raw.backend ?? ''), data_scope: saw, data_mode: ctx.data_mode ?? null, executed: false } });
      res.json({ reply: lead.reply, indicators: lead.indicators, sources: lead.sources, stand_in: lead.stand_in, answers, skipped: Array.isArray(raw.skipped) ? raw.skipped : [], proposals: proposals.map((p) => present(p, pausedSet(s.ledger))), task, room, conversation_id: typeof raw.conversation_id === 'string' ? raw.conversation_id : undefined, bot: lead.bot, label: dataLabel() });
    } catch (e) {
      const code = e instanceof PolicyViolation ? e.code : 'SERVICE_UNAVAILABLE';
      s.ledger.append({ ...base, type: 'refused', question, saw, outcome: code, executed: false });
      // Fixed messages only: never the question, the case data or upstream error text.
      const STATUS: Record<string, number> = { ALL_BOTS_STOPPED: 423, ROOM_EMPTY: 423, BOT_STOPPED: 423, BOT_NOT_PUBLISHED: 423, BOT_DAY_LIMIT: 429, BOT_HOUR_LIMIT: 429, BOT_ROLE: 403, BOT_TASK: 400 };
      if (e instanceof PolicyViolation) return res.status(STATUS[code] ?? 422).json({ error: e.message, code });
      res.status(502).json({ error: 'The Assistant could not answer just now. Nothing was done.', code });
    }
  });

  router.get('/proposals', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const paused = pausedSet(s.ledger);
    // Waiting cards first, most urgent kind first (money held, then drafts, then checks), newest first.
    const urgency: Record<string, number> = { hold: 0, pay: 1, send: 2, contact: 3, verify: 4, change_claim: 5 };
    const list = s.ledger.proposals().sort((a, b) => Number(b.status === 'awaiting_approval') - Number(a.status === 'awaiting_approval')
      || (urgency[a.kind] ?? 9) - (urgency[b.kind] ?? 9) || b.created_at.localeCompare(a.created_at));
    res.json({ proposals: list.slice(0, 100).map((p) => present(p, paused)), label: dataLabel() });
  });

  router.post('/proposals/:id/decision', async (req, res) => {
    const s = scope(req, res); if (!s) return;
    const actor = deps.actor(req);
    const decision = String(req.body?.decision ?? '');
    if (!canRoleApproveAgentProposal(actor.role)) return res.status(403).json({ error: 'Your role cannot approve Assistant proposals.', code: 'ROLE_NOT_ALLOWED' });
    if (isScheduleActor(actor.userId)) return res.status(403).json({ error: 'A schedule cannot decide. A person decides.', code: 'SCHEDULE_CANNOT_DECIDE' });
    const list = s.ledger.proposals();
    const p = list.find((x) => x.proposal_id === req.params.id);
    if (!p) return res.status(404).json({ error: 'No such proposal in your organisation.' });
    // Action cards: approve or decline. Check cards: the person records what they found on the
    // register (with the page they searched and their own screenshot), reports that the page looks
    // different, or skips. Nothing here ever opens or searches a register.
    const allowed = p.kind === 'verify' ? ['found', 'not_found', 'unclear', 'page_changed', 'skip'] : ['approve', 'decline'];
    if (!allowed.includes(decision)) return res.status(400).json({ error: `Choose ${allowed.join(', ')}.` });
    if (p.status !== 'awaiting_approval') return res.status(409).json({ error: 'Already decided.' });
    if (decision === 'not_found') {
      const off = notFoundOff(p, pausedSet(s.ledger));
      if (off) return res.status(409).json({ error: off, code: 'NOT_FOUND_OFF_PAGE_CHANGED' });
    }
    let evidence: Proposal['evidence'] | undefined;
    if (p.kind === 'verify' && decision !== 'skip') {
      const register = registerLink(p.register);
      if (!register) return res.status(409).json({ error: 'This check has no approved register.', code: 'NO_REGISTER' });
      const rawUrl = typeof req.body?.page_url === 'string' ? req.body.page_url.trim().slice(0, 500) : '';
      if (rawUrl && !checkRegisterPage(rawUrl, register.id).ok) return res.status(400).json({ error: `The page must be on the ${register.label} site.`, code: 'PAGE_NOT_ON_REGISTER' });
      const needShot = decision === 'found' || decision === 'not_found';
      let shot: string | null = null;
      let shotSha: string | null = null;
      if (req.body?.screenshot !== undefined && req.body?.screenshot !== null && req.body?.screenshot !== '') {
        const img = readScreenshot(req.body.screenshot);
        if (!img.ok) return res.status(400).json({ error: img.error, code: 'BAD_SCREENSHOT' });
        shot = `${p.proposal_id}-${now().getTime()}.${img.ext}`;
        if (!s.ledger.saveShot(shot, img.bytes)) return res.status(400).json({ error: 'The screenshot could not be saved.', code: 'BAD_SCREENSHOT' });
        shotSha = crypto.createHash('sha256').update(img.bytes).digest('hex');
      } else if (needShot) return res.status(400).json({ error: 'Attach a screenshot of the register page you searched.', code: 'SCREENSHOT_REQUIRED' });
      evidence = { url: rawUrl || null, at: now().toISOString(), shot, shot_sha256: shotSha };
      s.ledger.append({ at: evidence.at, tenant: s.tenant, user: actor.userId, role: actor.role, bot: p.bot_id, case_id: p.case_id, type: 'register_check', proposal_id: p.proposal_id, register: register.id, outcome: decision, url: evidence.url, shot: evidence.shot, shot_sha256: evidence.shot_sha256, executed: false });
    }
    if (p.kind === 'verify' && decision === 'page_changed') {
      // The card stays open (Found or Can't tell can still be recorded); the register pauses for everyone.
      p.page_changed = { at: evidence!.at, by: actor.userId };
      p.evidence = evidence;
      s.ledger.saveProposals(list);
      const pauses = pausesOf(s.ledger);
      const register = registerLink(p.register)!.id;
      if (!pauses[register]) {
        pauses[register] = { at: evidence!.at, by: actor.userId, proposal_id: p.proposal_id };
        s.ledger.writeMeta('paused-registers', pauses);
        s.ledger.append({ at: evidence!.at, tenant: s.tenant, user: actor.userId, role: actor.role, type: 'register_paused', register, proposal_id: p.proposal_id, outcome: 'page_changed', executed: false });
      }
      await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: 'ASSISTANT_REGISTER_PAGE_CHANGED', object_type: 'register_check', object_id: register, details: { register } });
      return res.json({ proposal: present(p, pausedSet(s.ledger)), executed: false, note: 'Recorded: the register page looks different. Not found is off for this register until Forensics or Compliance re-checks it.' });
    }
    if (evidence) p.evidence = evidence;
    if (p.kind === 'verify') {
      p.status = decision === 'skip' ? 'declined' : 'recorded';
      if (decision !== 'skip') p.result = VERIFY_RESULTS[decision];
    } else p.status = decision === 'approve' ? 'approved' : 'declined';
    p.decided_by = actor.userId;
    p.decided_at = now().toISOString();
    s.ledger.saveProposals(list);
    s.ledger.append({ at: p.decided_at, tenant: s.tenant, user: actor.userId, role: actor.role, bot: p.bot_id, case_id: p.case_id, type: 'decision', proposal_id: p.proposal_id, kind: p.kind, decision: p.result ? `${p.status}:${p.result}` : p.status, executed: false });
    await deps.audit?.(req, { actor_role: actor.role, actor_id: actor.userId, action: p.status === 'approved' ? 'ASSISTANT_PROPOSAL_APPROVED' : p.status === 'recorded' ? 'ASSISTANT_CHECK_RECORDED' : 'ASSISTANT_PROPOSAL_DECLINED', object_type: 'claim', object_id: p.case_id, details: { proposal_id: p.proposal_id, kind: p.kind, result: p.result ?? null, executed: false } });
    res.json({ proposal: present(p, pausedSet(s.ledger)), executed: false, note: p.status === 'approved' ? 'Approved and recorded. Nothing was sent or changed automatically. A person carries out the step in ClaimTrace.' : p.status === 'recorded' ? 'Your check result is recorded.' : 'Declined and recorded.' });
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

  // ---- Register checks (Phase E) --------------------------------------------------------
  // A person checks the register in their own browser; ClaimTrace only records what they did.
  const checkDoor = (req: express.Request, res: express.Response) => {
    const s = scope(req, res); if (!s) return null;
    const actor = deps.actor(req);
    if (!canRoleApproveAgentProposal(actor.role)) { res.status(403).json({ error: 'Your role cannot see register checks.', code: 'ROLE_NOT_ALLOWED' }); return null; }
    return { ...s, actor };
  };

  // The screenshot a person attached to a check card. This organisation's own cards only.
  router.get('/proposals/:id/screenshot', (req, res) => {
    const d = checkDoor(req, res); if (!d) return;
    const p = d.ledger.proposals().find((x) => x.proposal_id === req.params.id);
    const shot = p?.kind === 'verify' ? p.evidence?.shot : null;
    const bytes = shot ? d.ledger.readShot(shot) : null;
    if (!bytes) return res.status(404).end();
    res.setHeader('Content-Type', shot!.endsWith('.png') ? 'image/png' : 'image/jpeg');
    res.send(bytes);
  });

  // Recent checks and paused registers.
  router.get('/register-checks', (req, res) => {
    const d = checkDoor(req, res); if (!d) return;
    const pauses = pausesOf(d.ledger);
    const checks = d.ledger.rows().filter((r) => r.type === 'register_check').slice(-50).reverse()
      .map((r) => ({ at: r.at, user: r.user, register: r.register, outcome: r.outcome, url: r.url ?? null, proposal_id: r.proposal_id, case_id: r.case_id, has_screenshot: !!r.shot, shot_sha256: r.shot_sha256 ?? null }));
    res.json({
      registers: APPROVED_LOOKUP_SITES.map((x) => ({ id: x.id, label: x.label, url: x.start, paused: pauses[x.id] ?? null })),
      checks,
      can_resume: BUILD_ROLES.includes(d.actor.role),
      label: dataLabel(),
    });
  });

  // Switch a paused register back on (Forensics or Compliance, after re-checking its page by hand).
  router.post('/register-checks/pauses/:register/resume', async (req, res) => {
    const d = checkDoor(req, res); if (!d) return;
    if (isScheduleActor(d.actor.userId)) return res.status(403).json({ error: 'A schedule cannot do this.', code: 'SCHEDULE_CANNOT_DECIDE' });
    if (!BUILD_ROLES.includes(d.actor.role)) return res.status(403).json({ error: 'Only Forensics or Compliance can switch a register back on.', code: 'ROLE_NOT_ALLOWED' });
    const register = registerLink(req.params.register)?.id;
    const pauses = pausesOf(d.ledger);
    if (!register || !pauses[register]) return res.status(404).json({ error: 'That register is not paused.' });
    const was = pauses[register];
    delete pauses[register];
    d.ledger.writeMeta('paused-registers', pauses);
    d.ledger.append({ at: now().toISOString(), tenant: d.tenant, user: d.actor.userId, role: d.actor.role, type: 'register_resumed', register, executed: false });
    await deps.audit?.(req, { actor_role: d.actor.role, actor_id: d.actor.userId, action: 'ASSISTANT_REGISTER_RESUMED', object_type: 'register_check', object_id: register, details: { register } });
    res.json({ ok: true, register, was });
  });

  // ---- Scheduled tasks (Phase E): drafts only --------------------------------------------
  // A schedule repeats a task button on chosen sample cases. Its cards always wait for a
  // person; it never approves, sends, pays, holds, contacts, changes a claim or opens a website.
  const readSchedules = (ledger: AssistantLedger) => ledger.readMeta<unknown[]>('schedules', () => []);
  const runSchedule = async (req: express.Request | null, tenant: string, ledger: AssistantLedger, raw: unknown): Promise<{ ok: boolean; code?: string; proposals: number }> => {
    const at = now().toISOString();
    const check = checkStoredSchedule(raw);
    const sid = String((raw as { schedule_id?: unknown })?.schedule_id ?? '').slice(0, 40);
    if (!check.ok) { ledger.append({ at, tenant, type: 'schedule_refused', schedule_id: sid, outcome: check.code, executed: false }); return { ok: false, code: check.code, proposals: 0 }; }
    const sch = raw as Schedule;
    const svc = serviceFor(tenant, env);
    if (!svc || !assistantSwitchOn(env)) { ledger.append({ at, tenant, type: 'schedule_refused', schedule_id: sid, outcome: 'ASSISTANT_OFF', executed: false }); return { ok: false, code: 'ASSISTANT_OFF', proposals: 0 }; }
    const fakeReq = (req ?? ({ headers: {} } as express.Request));
    let made = 0;
    try {
      const list = await botList(svc, tenant);
      if (list.all_stopped) throw new PolicyViolation('ALL_BOTS_STOPPED', 'All bots are stopped by an administrator.');
      const bot = list.bots.find((b) => b.id === sch.bot_id) ?? null;
      const no = refusal(bot, sch.created_role, sch.task);
      if (no || !bot) throw new PolicyViolation(no?.code ?? 'UNKNOWN_BOT', no?.error ?? 'No such bot.');
      const existing = ledger.proposals();
      const fresh: Proposal[] = [];
      for (const caseId of sch.case_ids) {
        let ctx: CaseContext;
        try { ctx = deps.caseContext(fakeReq, caseId); } catch { continue; }
        if (ctx?.synthetic_only !== true) continue;
        ctx = { ...ctx, data_mode: insurerData(env) ? 'insurer' : 'synthetic' };
        if (sch.task === 'find_connections' && deps.peers) ctx = { ...ctx, peers: deps.peers(fakeReq).slice(0, 500).map((p) => ({ claim_id: String(p.claim_id), parlour_name: p.parlour_name, certifier_cluster_id: p.certifier_cluster_id ?? null, avs_r_status: p.avs_r_status })) };
        const r = await callService(svc, tenant, '/v1/ask', { bot_id: bot.id, actor: { id: scheduleActorId(sch.schedule_id), role: sch.created_role }, task: sch.task, question: TASKS[sch.task].question, case_context: ctx });
        if (!r.ok) throw new PolicyViolation(typeof r.json.code === 'string' ? r.json.code : 'SERVICE_UNAVAILABLE', 'Refused.');
        const a = (Array.isArray(r.json.answers) ? r.json.answers[0] : r.json) as Record<string, unknown>;
        const safe = sanitizeBackendResult(a as never, { preset: bot.preset, botId: bot.id, caseId, now, newId: () => `prp_${crypto.randomBytes(8).toString('hex')}` });
        for (const p of safe.proposals) {
          // Drafts only: whatever came back, the card waits for a person and nothing is executed.
          const card: Proposal = { ...p, status: 'awaiting_approval', executed: false, source: 'schedule', schedule_id: sch.schedule_id };
          delete card.decided_by; delete card.decided_at; delete card.result;
          const same = [...existing, ...fresh].find((q) => q.status === 'awaiting_approval' && q.case_id === card.case_id && q.kind === card.kind && q.title === card.title);
          if (!same) fresh.push(card);
        }
      }
      if (fresh.length) ledger.saveProposals([...existing, ...fresh]);
      made = fresh.length;
      ledger.append({ at, tenant, type: 'scheduled_run', schedule_id: sch.schedule_id, bot: bot.id, task: sch.task, cases: sch.case_ids, proposals: fresh.map((p) => ({ id: p.proposal_id, kind: p.kind, status: p.status })), executed: false });
      return { ok: true, proposals: made };
    } catch (e) {
      const code = e instanceof PolicyViolation ? e.code : 'SERVICE_UNAVAILABLE';
      ledger.append({ at, tenant, type: 'schedule_refused', schedule_id: sid, outcome: code, executed: false });
      return { ok: false, code, proposals: 0 };
    }
  };
  /** Runs every due, unpaused schedule of every insurer that has schedules. Returns how many ran. */
  const runDueSchedules = async (): Promise<number> => {
    let ran = 0;
    let tenants: string[] = [];
    try { tenants = fs.readdirSync(path.resolve(deps.dataDir)).filter((t) => TENANT_RE.test(t) && fs.existsSync(path.join(path.resolve(deps.dataDir), t, 'schedules.json'))); } catch { return 0; }
    for (const tenant of tenants) {
      const ledger = new AssistantLedger(deps.dataDir, tenant);
      const list = readSchedules(ledger);
      let changed = false;
      for (const raw of list) {
        const s = raw as Schedule;
        if (!s || typeof s !== 'object' || !isDue(s, now())) continue;
        await runSchedule(null, tenant, ledger, raw);
        s.last_run_at = now().toISOString();
        s.next_run_at = nextRun(now(), s.cadence === 'daily' ? 'daily' : 'weekly');
        changed = true; ran += 1;
      }
      if (changed) ledger.writeMeta('schedules', list);
    }
    return ran;
  };
  if ((deps.scheduleTimerMs ?? 0) > 0 && String(env.CLAIMTRACE_ASSISTANT_SCHEDULES ?? 'on').toLowerCase() !== 'off') {
    let busy = false;
    setInterval(() => { if (busy) return; busy = true; void runDueSchedules().catch(() => 0).finally(() => { busy = false; }); }, deps.scheduleTimerMs).unref();
  }

  const scheduleDoor = (req: express.Request, res: express.Response) => {
    const s = scope(req, res); if (!s) return null;
    const actor = deps.actor(req);
    if (!canRoleApproveAgentProposal(actor.role)) { res.status(403).json({ error: 'Your role cannot manage scheduled tasks.', code: 'ROLE_NOT_ALLOWED' }); return null; }
    return { ...s, actor };
  };
  const scheduleView = (raw: unknown) => ({ ...(raw as Schedule), valid: checkStoredSchedule(raw).ok });

  router.get('/schedules', (req, res) => {
    const d = scheduleDoor(req, res); if (!d) return;
    res.json({ schedules: readSchedules(d.ledger).map(scheduleView), output: 'drafts_only', label: dataLabel() });
  });

  router.post('/schedules', (req, res) => {
    const d = scheduleDoor(req, res); if (!d) return;
    const check = checkScheduleInput(req.body);
    if (!check.ok) return res.status(400).json({ error: check.error, code: check.code });
    const list = readSchedules(d.ledger);
    if (list.length >= SCHEDULE_LIMITS.perInsurer) return res.status(409).json({ error: `Up to ${SCHEDULE_LIMITS.perInsurer} scheduled tasks per organisation.`, code: 'SCHEDULE_LIMIT' });
    const at = now();
    const sch: Schedule = {
      schedule_id: `sch_${crypto.randomBytes(6).toString('hex')}`, task: req.body.task, case_ids: [...new Set<string>(req.body.case_ids)], cadence: req.body.cadence,
      bot_id: typeof req.body.bot_id === 'string' ? req.body.bot_id : CLAIMTRACE_ASSISTANT_BOT.id, created_by: d.actor.userId, created_role: d.actor.role,
      created_at: at.toISOString(), paused: false, last_run_at: null, next_run_at: nextRun(at, req.body.cadence), output: 'drafts_only',
    };
    d.ledger.writeMeta('schedules', [...list, sch]);
    d.ledger.append({ at: sch.created_at, tenant: d.tenant, user: d.actor.userId, role: d.actor.role, type: 'schedule_created', schedule_id: sch.schedule_id, task: sch.task, cases: sch.case_ids, cadence: sch.cadence, bot: sch.bot_id, executed: false });
    res.status(201).json({ schedule: scheduleView(sch), label: dataLabel() });
  });

  router.post('/schedules/:id/:action', async (req, res) => {
    const d = scheduleDoor(req, res); if (!d) return;
    const action = req.params.action;
    if (!['pause', 'resume', 'delete', 'run'].includes(action)) return res.status(404).json({ error: 'Unknown action.' });
    const list = readSchedules(d.ledger);
    const i = list.findIndex((x) => (x as Schedule)?.schedule_id === req.params.id);
    if (i < 0) return res.status(404).json({ error: 'No such scheduled task in your organisation.' });
    const sch = list[i] as Schedule;
    d.ledger.append({ at: now().toISOString(), tenant: d.tenant, user: d.actor.userId, role: d.actor.role, type: `schedule_${action}`, schedule_id: sch.schedule_id, executed: false });
    if (action === 'run') {
      const out = await runSchedule(req, d.tenant, d.ledger, sch);
      sch.last_run_at = now().toISOString();
      d.ledger.writeMeta('schedules', list);
      if (!out.ok) return res.status(out.code === 'ALL_BOTS_STOPPED' ? 423 : 409).json({ error: 'The scheduled task did not run. Nothing was done.', code: out.code });
      return res.json({ ok: true, proposals: out.proposals, executed: false, note: `${out.proposals} new card(s) in Needs your OK. Nothing was sent or changed.` });
    }
    if (action === 'delete') list.splice(i, 1);
    else sch.paused = action === 'pause';
    d.ledger.writeMeta('schedules', list);
    res.json({ ok: true, schedules: list.map(scheduleView) });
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
        r.type === 'ask' ? `${(Array.isArray(r.answers) ? (r.answers as Array<{ bot: string; reply: string }>).map((a) => `[${a.bot}] ${a.reply}`).join(' / ') : String(r.reply ?? '')).slice(0, 1500)} | proposals: ${JSON.stringify(r.proposals ?? [])}` : r.type === 'opened_register' ? `opened ${String(r.url ?? '')}` : r.type === 'bot_admin' ? `bot ${String(r.action ?? '')}: ${String(r.outcome ?? '')}` : r.type === 'lookup_page' ? `visited ${String(r.url ?? '')} (HTTP ${String(r.http_status ?? '-')}) screenshot ${String(r.shot ?? '')} sha256 ${String(r.shot_sha256 ?? '')}${r.stop ? ` stop: ${String(r.stop)}` : ''}` : r.type === 'lookup_finished' ? `lookup ${String(r.register ?? '')}: ${String(r.outcome ?? '')}, ${String(r.pages ?? 0)} page(s), blocked: ${JSON.stringify(r.blocked ?? [])}` : r.type === 'scheduled_run' ? `schedule ${String(r.schedule_id ?? '')} drafted ${JSON.stringify(r.proposals ?? [])}` : String(r.outcome ?? r.run_id ?? r.schedule_id ?? ''),
        r.proposal_id ?? '', r.decision ?? '', 'false',
      ].map(csvCell).join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="claimtrace-assistant-audit-${s.tenant}.csv"`);
      return res.send([`# ${dataLabel()}`, head.join(','), ...lines].join('\n'));
    }
    res.json({ rows, label: dataLabel() });
  });

  return router;
}
