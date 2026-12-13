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
import { CLAIMTRACE_ASSISTANT_BOT, botById, isTask, TASKS, type AgentBackend, type CaseContext, type TaskId } from './backend';

export interface ServiceOptions {
  tenant: string;
  secret: string;
  dataDir: string;
  backend: AgentBackend;
  /** Content-free status lines only. Defaults to console.log. */
  log?: (line: string) => void;
}

const TENANT_RE = /^[a-z0-9_]{2,64}$/;
const CONV_RE = /^[a-f0-9]{32}$/;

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

  app.post('/v1/ask', async (req, res) => {
    const started = Date.now();
    try {
      const body = req.body ?? {};
      const task: TaskId = isTask(body.task) ? body.task : 'ask';
      const question = String(body.question ?? '').trim() || TASKS[task].question;
      const ctx = body.case_context as CaseContext;
      if (!question || question.length > 4000) return res.status(400).json({ error: 'Ask a question of up to 4,000 characters.' });
      // One bot, or a group room of several (each must exist in this copy).
      const ids: unknown[] = Array.isArray(body.bot_ids) ? body.bot_ids.slice(0, 8) : [body.bot_id];
      const bots = ids.map(botById);
      if (!bots.length || bots.some((b) => !b)) return res.status(404).json({ error: 'No such bot in this copy.' });
      if (!ctx || ctx.synthetic_only !== true || !ctx.claim?.claim_id) return res.status(400).json({ error: 'Sample case context required.' });
      const convId = CONV_RE.test(String(body.conversation_id ?? '')) ? String(body.conversation_id) : crypto.randomBytes(16).toString('hex');
      const history = readConv(convId).slice(-20);
      const answers: Array<Record<string, unknown>> = [];
      // Specialists speak first, the Assistant wraps up last (the room's fixed speaking order).
      const order = [...bots.filter((b) => b!.id !== CLAIMTRACE_ASSISTANT_BOT.id), ...bots.filter((b) => b!.id === CLAIMTRACE_ASSISTANT_BOT.id)];
      for (const bot of order) {
        const result = await opts.backend.ask({ tenant: opts.tenant, botId: bot!.id, task, question, caseContext: ctx, history: history.map(({ role, text }) => ({ role, text })) });
        answers.push({ ...result, bot_id: bot!.id });
      }
      const now = new Date().toISOString();
      const said = answers.map((a) => String(a.reply ?? '')).join('\n\n');
      const next = [...history, { role: 'person' as const, text: question, at: now }, { role: 'assistant' as const, text: said, at: now }].slice(-40);
      fs.writeFileSync(convFile(convId), JSON.stringify(next), { mode: 0o600 });
      log(`[assistant-service] answered tenant=${opts.tenant} bots=${answers.length} ms=${Date.now() - started}`);
      // Single-bot answers keep their fields at the top level as well (older callers).
      res.json({ ...(answers.length === 1 ? answers[0] : {}), answers, conversation_id: convId, backend: opts.backend.id });
    } catch {
      // Never echo the question, the case or the error text (it could carry either).
      log(`[assistant-service] failed tenant=${opts.tenant} ms=${Date.now() - started}`);
      res.status(500).json({ error: 'The assistant could not answer. Nothing was done.' });
    }
  });

  return app;
}
