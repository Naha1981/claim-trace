// ClaimTrace Assistant service: ONE copy per insurer (owner rule 2).
//
// - Serves exactly one tenant, fixed at start-up. A request for any other tenant is refused.
// - Its storage folder is stamped with that tenant on first start; starting it against a
//   folder that belongs to another insurer fails.
// - Only ClaimTrace's server can call it: a per-insurer secret (kept in the hosting
//   platform's secret store) must be presented on every call.
// - It never writes chat text to stdout/stderr (what Render shows). Conversation text is
//   kept only in this insurer's own storage folder, readable by this process alone.
// - It contains no code that sends, pays, holds or contacts anyone.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { CLAIMTRACE_ASSISTANT_BOT, isTask, TASKS, type AgentBackend, type CaseContext, type TaskId } from './backend';
import { ALL_ROLES, BUILD_ROLES, applyBotAction, BotRuleError, countUsage, emptyRegistry, emptyUsage, listViews, refusal, usageCheck, viewOf, BOT_TEMPLATES, type BotAction, type RegistryState, type UsageState } from './bots';
import type { RoleId } from '../../src/lib/engine/types';
import { APPROVED_LOOKUP_SITES, type LookupSite } from './allowlist';
import { cleanSearch, LOOKUP_LIMITS, TERMINAL } from './lookupPolicy';
import type { LookupRun } from './lookupRunner';
import { readyRegisterPage, type RegisterPage } from './registerPages';

/** Starts one sandboxed register lookup (lookupRunner.runLookup with this copy's browser). */
export type LookupStarter = (args: { runId: string; site: LookupSite; search: string; dir: string; signal: AbortSignal; page: RegisterPage; checkOnly?: boolean }) => Promise<LookupRun>;

export interface ServiceOptions {
  tenant: string;
  secret: string;
  dataDir: string;
  backend: AgentBackend;
  /** Content-free status lines only. Defaults to console.log. */
  log?: (line: string) => void;
  now?: () => Date;
  /** Register lookups (Phase E). Absent = lookups are off on this copy. */
  lookups?: LookupStarter;
  /** The confirmed page for a register, or null (refused). Default: registerPages.readyRegisterPage. */
  pageFor?: (id: LookupSite['id']) => RegisterPage | null;
  /** How often to look for registers due their daily start-page check (ms). 0 or absent = no daily check. */
  dailyCheckMs?: number;
}

const TENANT_RE = /^[a-z0-9_]{2,64}$/;
const CONV_RE = /^[a-f0-9]{32}$/;
const RUN_RE = /^lk_[a-f0-9]{16}$/;
const SHOT_RE = /^\d{2}\.png$/;

function sameSecret(given: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b) && given.length === expected.length;
}

/** Stamps or checks the storage folder's owner. Throws when it belongs to another insurer. */
export function claimStorage(dataDir: string, tenant: string): string {
  const root = path.resolve(dataDir);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const marker = path.join(root, 'tenant.json');
  if (fs.existsSync(marker)) {
    const owner = JSON.parse(fs.readFileSync(marker, 'utf8'))?.tenant;
    if (owner !== tenant) throw new Error('STORAGE_BELONGS_TO_ANOTHER_INSURER');
  } else {
    fs.writeFileSync(marker, JSON.stringify({ tenant, created_at: new Date().toISOString() }), { mode: 0o600 });
  }
  fs.mkdirSync(path.join(root, 'conversations'), { recursive: true, mode: 0o700 });
  return root;
}

type Turn = { role: 'person' | 'assistant'; text: string; at: string };

export function createAssistantService(opts: ServiceOptions): express.Express {
  if (!TENANT_RE.test(opts.tenant)) throw new Error('ASSISTANT_TENANT must be a tenant id such as ten_demo');
  if (!opts.secret || opts.secret.length < 24) throw new Error('ASSISTANT_SERVICE_SECRET must be set (24+ characters)');
  const root = claimStorage(opts.dataDir, opts.tenant);
  const log = opts.log ?? ((l: string) => console.log(l));
  const app = express();
  // Every door is rate-limited before any sign-in, secret or storage check.
  app.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' } }));
  app.disable('x-powered-by');

  app.get('/v1/health', (_req, res) => res.json({ ok: true, service: 'claimtrace-assistant', tenant: opts.tenant, backend: opts.backend.id, stand_in: opts.backend.standIn }));

  app.use('/v1', (req, res, next) => {
    const auth = String(req.headers.authorization ?? '');
    if (!auth.startsWith('Bearer ') || !sameSecret(auth.slice(7), opts.secret)) return res.status(401).json({ error: 'Not ClaimTrace.' });
    if (String(req.headers['x-ct-tenant'] ?? '') !== opts.tenant) return res.status(403).json({ error: 'This assistant copy belongs to another insurer.' });
    next();
  });
  app.use(express.json({ limit: '512kb' }));

  const convFile = (id: string) => path.join(root, 'conversations', `${id}.json`);
  const readConv = (id: string): Turn[] => {
    try { return JSON.parse(fs.readFileSync(convFile(id), 'utf8')); } catch { return []; }
  };

  // This insurer's bots, settings and usage: on this copy's own disk only (owner rule 2).
  const nowOf = opts.now ?? (() => new Date());
  const readJson = <T,>(name: string, empty: () => T): T => { try { return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')) as T; } catch { return empty(); } };
  const writeJson = (name: string, v: unknown) => {
    const tmp = path.join(root, `${name}.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(v), { mode: 0o600 });
    fs.renameSync(tmp, path.join(root, name));
  };
  const registry = () => readJson<RegistryState>('bots.json', emptyRegistry);
  const usage = () => readJson<UsageState>('usage.json', emptyUsage);
  const actorOf = (v: unknown): { id: string; role: RoleId } | null => {
    const a = (v ?? {}) as { id?: unknown; role?: unknown };
    return typeof a.id === 'string' && a.id.length > 0 && a.id.length <= 120 && ALL_ROLES.includes(a.role as RoleId) ? { id: a.id, role: a.role as RoleId } : null;
  };

  app.get('/v1/bots', (_req, res) => {
    const state = registry();
    const u = usage();
    const day = nowOf().toISOString().slice(0, 10);
    const today = u.day === day ? u.per_day : {};
    res.json({ bots: listViews(state).map((v) => ({ ...v, used_today: today[v.id] ?? 0 })), all_stopped: state.all_stopped, templates: BOT_TEMPLATES });
  });

  app.post('/v1/bots/action', (req, res) => {
    const actor = actorOf(req.body?.actor);
    if (!actor) return res.status(400).json({ error: 'Who is acting is missing.', code: 'NO_ACTOR' });
    try {
      const out = applyBotAction(registry(), req.body as BotAction, actor, nowOf().toISOString(), () => crypto.randomBytes(5).toString('hex'));
      writeJson('bots.json', out.state);
      log(`[assistant-service] bot-admin tenant=${opts.tenant} action=${String(req.body?.action).replace(/[^a-z_]/g, '')}`);
      res.json({ ok: true, bot_id: out.bot_id, summary: out.summary, bot: out.bot_id ? viewOf(out.state, out.bot_id) : null, all_stopped: out.state.all_stopped });
    } catch (e) {
      if (e instanceof BotRuleError) return res.status(e.status).json({ error: e.message, code: e.code });
      res.status(500).json({ error: 'The bot change failed. Nothing was changed.', code: 'BOT_ADMIN_FAILED' });
    }
  });

  app.post('/v1/ask', async (req, res) => {
    const started = Date.now();
    try {
      const body = req.body ?? {};
      const task: TaskId = isTask(body.task) ? body.task : 'ask';
      const question = String(body.question ?? '').trim() || TASKS[task].question;
      const ctx = body.case_context as CaseContext;
      const actor = actorOf(body.actor) ?? { id: 'unknown', role: 'finance_cfo' as RoleId };
      if (!question || question.length > 4000) return res.status(400).json({ error: 'Ask a question of up to 4,000 characters.' });
      if (!ctx || ctx.synthetic_only !== true || !ctx.claim?.claim_id) return res.status(400).json({ error: 'Sample case context required.' });
      // One bot, or a group room of several. Each must exist in this copy, be published, not stopped,
      // allowed for this person and this task, and within its hourly and daily limits.
      const ids: unknown[] = Array.isArray(body.bot_ids) ? body.bot_ids.slice(0, 8) : [body.bot_id ?? CLAIMTRACE_ASSISTANT_BOT.id];
      const state = registry();
      let u = usage();
      const nowMs = nowOf().getTime();
      const views = ids.map((id) => viewOf(state, String(id)));
      if (!views.length || views.some((v) => !v)) return res.status(404).json({ error: 'No such bot in this copy.', code: 'UNKNOWN_BOT' });
      if (state.all_stopped) return res.status(423).json({ error: 'All bots are stopped by an administrator.', code: 'ALL_BOTS_STOPPED' });
      const room = views.length > 1;
      const skipped: Array<{ bot_id: string; code: string; error: string }> = [];
      const ready = views.filter((v) => {
        const no = refusal(v, actor.role, task) ?? usageCheck(u, v!, nowMs);
        if (no) skipped.push({ bot_id: v!.id, code: no.code, error: no.error });
        return !no;
      });
      if (!room && skipped.length) { const no = refusal(views[0], actor.role, task) ?? usageCheck(u, views[0]!, nowMs)!; return res.status(no.status).json({ error: no.error, code: no.code }); }
      if (!ready.length) return res.status(423).json({ error: 'No bot in the room can answer right now.', code: 'ROOM_EMPTY', skipped });
      const convId = CONV_RE.test(String(body.conversation_id ?? '')) ? String(body.conversation_id) : crypto.randomBytes(16).toString('hex');
      const history = readConv(convId).slice(-20);
      const answers: Array<Record<string, unknown>> = [];
      // Specialists speak first, the Assistant wraps up last (the room's fixed speaking order).
      const order = [...ready.filter((b) => b!.id !== CLAIMTRACE_ASSISTANT_BOT.id), ...ready.filter((b) => b!.id === CLAIMTRACE_ASSISTANT_BOT.id)];
      for (const v of order) {
        const result = await opts.backend.ask({ tenant: opts.tenant, botId: v!.id, bot: v!, brief: room && v!.id !== CLAIMTRACE_ASSISTANT_BOT.id, task, question, caseContext: ctx, history: history.map(({ role, text }) => ({ role, text })) });
        answers.push({ ...result, bot_id: v!.id });
        u = countUsage(u, v!.id, nowMs);
      }
      writeJson('usage.json', u);
      const now = new Date().toISOString();
      const said = answers.map((a) => String(a.reply ?? '')).join('\n\n');
      const next = [...history, { role: 'person' as const, text: question, at: now }, { role: 'assistant' as const, text: said, at: now }].slice(-40);
      fs.writeFileSync(convFile(convId), JSON.stringify(next), { mode: 0o600 });
      log(`[assistant-service] answered tenant=${opts.tenant} bots=${answers.length} ms=${Date.now() - started}`);
      // Single-bot answers keep their fields at the top level as well (older callers).
      res.json({ ...(answers.length === 1 && !room ? answers[0] : {}), answers, skipped, conversation_id: convId, backend: opts.backend.id });
    } catch {
      // Never echo the question, the case or the error text (it could carry either).
      log(`[assistant-service] failed tenant=${opts.tenant} ms=${Date.now() - started}`);
      res.status(500).json({ error: 'The assistant could not answer. Nothing was done.' });
    }
  });

  // ---- Register lookups (Phase E) -------------------------------------------------------
  // A PERSON starts a lookup; a schedule never can. One run at a time per insurer copy, capped
  // per day. The browser only opens the six approved registers and stops at sign-in, captcha
  // and payment pages (lookupRunner.ts). Pages and screenshots stay on this copy's own disk.
  // Only a register whose exact page the owner has confirmed can be looked up (registerPages.ts).
  // "Page looks different" pauses that register at once (owner, 13 Dec: pause after one).
  // A daily check opens each confirmed register's start page (no search) and pauses it if the
  // page looks different.
  const pageFor = opts.pageFor ?? readyRegisterPage;
  const lookupDir = path.resolve(root, 'lookups');
  fs.mkdirSync(lookupDir, { recursive: true, mode: 0o700 });
  /** A file inside this copy's lookups folder, or null. Names are checked, then the resolved path must stay inside. */
  const insideLookups = (...parts: string[]): string | null => {
    const f = path.resolve(lookupDir, ...parts);
    return f.startsWith(lookupDir + path.sep) ? f : null;
  };
  const running = new Map<string, AbortController>();
  type LookupIndex = { day: string; count: number; runs: Array<{ run_id: string; register: string; by: string; at: string }> };
  type Pause = { at: string; run_id: string; reason: string; sign: string | null; found_by: 'lookup' | 'daily_check' };
  type Check = { at: string; run_id: string; status: string; reason: string | null };
  const readRun = (id: string): (LookupRun & { started_by?: string }) | null => {
    const f = RUN_RE.test(id) ? insideLookups(id, 'run.json') : null;
    if (!f) return null;
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
  };
  const pauses = () => readJson<Record<string, Pause>>('lookup-pauses.json', () => ({}));
  const checks = () => readJson<Record<string, Check>>('lookup-checks.json', () => ({}));
  /** The daily start page check counts a new sign-in, captcha, payment or redirect as "looks different" too:
   *  a confirmed start page should never need any of those. */
  const CHECK_BAD = new Set(['page_changed', 'stopped_login', 'stopped_captcha', 'stopped_payment', 'refused_not_on_list']);
  const pauseIfChanged = (r: LookupRun, foundBy: Pause['found_by']) => {
    const bad = foundBy === 'daily_check' ? CHECK_BAD.has(r.status) : r.status === 'page_changed';
    if (!bad) return;
    const p = pauses();
    if (p[r.register]) return;
    p[r.register] = { at: nowOf().toISOString(), run_id: r.run_id, reason: r.changed ?? r.status, sign: r.changed_sign ?? null, found_by: foundBy };
    writeJson('lookup-pauses.json', p);
    log(`[assistant-service] register-paused tenant=${opts.tenant} register=${r.register} reason=${String(r.changed ?? r.status).replace(/[^a-z_]/g, '')}`);
  };

  /** Starts one run (person or daily check). Returns null when it could not start (and why). */
  const startRun = (site: LookupSite, page: RegisterPage, search: string, by: string, checkOnly: boolean): { runId: string } | { code: string; status: number; error: string } => {
    if (running.size > 0) return { status: 409, code: 'LOOKUP_BUSY', error: 'A lookup is already running. Wait for it to finish or stop it.' };
    const day = nowOf().toISOString().slice(0, 10);
    const idx = readJson<LookupIndex>('lookups.json', () => ({ day, count: 0, runs: [] }));
    if (idx.day !== day) { idx.day = day; idx.count = 0; }
    if (idx.count >= LOOKUP_LIMITS.perDay) return { status: 429, code: 'LOOKUP_DAY_LIMIT', error: `Daily limit of ${LOOKUP_LIMITS.perDay} lookups reached.` };
    const runId = `lk_${crypto.randomBytes(8).toString('hex')}`;
    idx.count += 1;
    idx.runs = [...idx.runs, { run_id: runId, register: site.id, by, at: nowOf().toISOString() }].slice(-200);
    writeJson('lookups.json', idx);
    const ctl = new AbortController();
    running.set(runId, ctl);
    void opts.lookups!({ runId, site, search, dir: path.join(lookupDir, runId), signal: ctl.signal, page, ...(checkOnly ? { checkOnly: true } : {}) })
      .then((r) => {
        if (checkOnly) {
          const c = checks();
          c[site.id] = { at: nowOf().toISOString(), run_id: runId, status: r.status, reason: r.changed ?? null };
          writeJson('lookup-checks.json', c);
        }
        pauseIfChanged(r, checkOnly ? 'daily_check' : 'lookup');
        log(`[assistant-service] lookup tenant=${opts.tenant} register=${site.id} kind=${checkOnly ? 'daily-check' : 'person'} status=${r.status} pages=${r.steps.length} blocked=${r.blocked.length}`);
      })
      .catch(() => log(`[assistant-service] lookup tenant=${opts.tenant} register=${site.id} status=failed`))
      .finally(() => running.delete(runId));
    return { runId };
  };

  app.get('/v1/lookups', (_req, res) => {
    const idx = readJson<LookupIndex>('lookups.json', () => ({ day: '', count: 0, runs: [] }));
    const p = pauses();
    res.json({
      enabled: !!opts.lookups,
      registers: APPROVED_LOOKUP_SITES.map((s) => ({ id: s.id, ready: !!pageFor(s.id), paused: p[s.id] ?? null })),
      checks: checks(),
      daily_check: (opts.dailyCheckMs ?? 0) > 0 && !!opts.lookups,
      runs: idx.runs.slice(-20).reverse().map((r) => ({ ...r, status: readRun(r.run_id)?.status ?? 'failed' })),
      limits: LOOKUP_LIMITS,
    });
  });

  app.post('/v1/lookups', (req, res) => {
    if (!opts.lookups) return res.status(503).json({ error: 'Register lookups are switched off on this copy.', code: 'LOOKUPS_OFF' });
    const actor = actorOf(req.body?.actor);
    if (!actor) return res.status(400).json({ error: 'Who is acting is missing.', code: 'NO_ACTOR' });
    // Schedules make drafts only: a scheduled task can never open a website.
    if (actor.id.startsWith('schedule:') || req.body?.source === 'schedule') return res.status(403).json({ error: 'A schedule cannot start a lookup. A person starts lookups.', code: 'SCHEDULE_CANNOT_LOOK_UP' });
    if (registry().all_stopped) return res.status(423).json({ error: 'All bots are stopped by an administrator.', code: 'ALL_BOTS_STOPPED' });
    const site = APPROVED_LOOKUP_SITES.find((x) => x.id === req.body?.register);
    if (!site) return res.status(400).json({ error: 'That site is not on the approved register list.', code: 'NOT_ON_LIST' });
    const page = pageFor(site.id);
    if (!page) return res.status(409).json({ error: "This register's exact search page has not been checked by hand yet. Lookups on it are off.", code: 'REGISTER_NOT_CONFIRMED' });
    if (pauses()[site.id]) return res.status(423).json({ error: "Lookups on this register are paused: its page looked different. Forensics or Compliance must re-check it and switch it back on.", code: 'REGISTER_PAUSED' });
    const search = cleanSearch(req.body?.search);
    if (!search.ok) return res.status(400).json({ error: search.error, code: 'BAD_SEARCH' });
    const out = startRun(site, page, search.value, actor.id, false);
    if ('code' in out) return res.status(out.status).json({ error: out.error, code: out.code });
    res.status(202).json({ run_id: out.runId, register: site.id, status: 'queued' });
  });

  // Switch a paused register back on: Forensics or Compliance only, after re-checking the page.
  app.post('/v1/lookups/pauses/:register/resume', (req, res) => {
    const actor = actorOf(req.body?.actor);
    if (!actor) return res.status(400).json({ error: 'Who is acting is missing.', code: 'NO_ACTOR' });
    if (!BUILD_ROLES.includes(actor.role)) return res.status(403).json({ error: 'Only Forensics or Compliance can switch a register back on.', code: 'ROLE_NOT_ALLOWED' });
    const site = APPROVED_LOOKUP_SITES.find((x) => x.id === req.params.register);
    const p = pauses();
    if (!site || !p[site.id]) return res.status(404).json({ error: 'That register is not paused.' });
    const was = p[site.id];
    delete p[site.id];
    writeJson('lookup-pauses.json', p);
    log(`[assistant-service] register-resumed tenant=${opts.tenant} register=${site.id}`);
    res.json({ ok: true, register: site.id, was });
  });

  app.get('/v1/lookups/:id', (req, res) => {
    const run = readRun(req.params.id);
    if (!run) return res.status(404).json({ error: 'No such lookup on this copy.' });
    // A run that is not running here any more but never finished (for example after a restart) is reported as failed.
    if (!TERMINAL.includes(run.status) && !running.has(run.run_id)) return res.json({ ...run, status: 'failed' });
    res.json(run);
  });

  app.get('/v1/lookups/:id/shot/:file', (req, res) => {
    if (!RUN_RE.test(req.params.id) || !SHOT_RE.test(req.params.file)) return res.status(404).end();
    const f = insideLookups(req.params.id, req.params.file);
    if (!f || !fs.existsSync(f)) return res.status(404).end();
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(fs.readFileSync(f));
  });

  app.post('/v1/lookups/:id/stop', (req, res) => {
    const ctl = RUN_RE.test(req.params.id) ? running.get(req.params.id) : undefined;
    if (!ctl) return res.status(404).json({ error: 'That lookup is not running.' });
    ctl.abort();
    res.json({ ok: true });
  });

  // Daily start-page check: each confirmed, unpaused register once a day, start page only, no search.
  if (opts.lookups && (opts.dailyCheckMs ?? 0) > 0) {
    const DAY = 24 * 60 * 60_000;
    const tick = () => {
      if (running.size > 0 || registry().all_stopped) return;
      const c = checks();
      const p = pauses();
      const due = APPROVED_LOOKUP_SITES.find((s) => !p[s.id] && pageFor(s.id) && (!c[s.id] || nowOf().getTime() - Date.parse(c[s.id].at) >= DAY));
      if (due) startRun(due, pageFor(due.id)!, '', 'daily-check', true);
    };
    setInterval(tick, opts.dailyCheckMs).unref();
  }

  return app;
}
