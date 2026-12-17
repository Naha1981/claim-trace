// Six-month look-back screen: upload, column mapping, scan, and the synthetic
// demonstrations (hidden-pattern test, plant a pattern, story case).
//
// Real insurer data is blocked here: every route refuses unless the host runs
// in synthetic mode, until the data-sharing agreement and POPIA sign-off are in
// place and the release checklist is complete. Files are held in memory for 30
// minutes at most and never written to disk; saved column mappings hold column
// headings only, never claim data.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, randomInt } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { workerFile } from './workerFile';
import { workerHeapMb } from './memoryBudget';
import { rateLimit } from 'express-rate-limit';
import { authUserOf } from './auth';
import { safeErrorText } from '../src/lib/friendlyError';
import { cleanMapping, isInsurerProfile, mappingProblems, type ColumnMapping } from '../src/lib/engine/columnMapping';
import { PATTERN_KINDS, type PatternKind } from '../src/lib/engine/patternLab';
import type { LabJob } from './lookbackLabJob';
import { insurerData, syntheticData } from './dataMode';
import { personKey } from './userRateLimit';

export const REAL_DATA_BLOCKED = 'This server has an unknown data mode. Ask your administrator to set CLAIMTRACE_DATA_MODE to synthetic or insurer.';
const ROLES = new Set(['assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'insurer_admin']);
const TTL_MS = 30 * 60_000;
const MAX_JOBS_PER_OWNER = 8;
const MAX_HELD_BYTES = 400 * 1024 * 1024;

export function lookbackLimitBytes(env: NodeJS.ProcessEnv = process.env): number {
  const mb = Number(env.LOOKBACK_MAX_UPLOAD_MB);
  return Math.round((Number.isFinite(mb) && mb > 0 ? Math.min(mb, 250) : 50) * 1024 * 1024);
}

const mb = (n: number) => `${(n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0)} MB`;
/** What to do when a file is too big, in plain English. */
export function tooBigMessage(size: number, limit: number): string {
  return `This file is ${mb(size)}. The most one upload can take is ${mb(limit)} (about ${Math.round((limit / 1048576) * 4000).toLocaleString('en-ZA')} claims as CSV). `
    + 'Split it into two files by date (for example January to March, then April to June) and check each one. '
    + 'Saving an Excel workbook as CSV, or removing columns we do not use, also makes it smaller.';
}

type Job = {
  id: string; owner: string; kind: LabJob['kind']; state: 'queued' | 'running' | 'done' | 'failed';
  phase: string; pct: number; created: number; started: number | null; finished: number | null;
  file_name?: string; text?: string; result?: unknown; bytes?: Uint8Array; error?: string; code?: string;
  waiters: Array<() => void>;
};

/** Memory cap for the file reader, in MB: LOOKBACK_WORKER_MB, or sized from the real memory limit (server/memoryBudget.ts). */
export function workerMb(env: NodeJS.ProcessEnv = process.env): number {
  return workerHeapMb(env);
}

export function lookbackLabRoutes(deps: { loginOn: () => boolean; mappingFile: string; env?: NodeJS.ProcessEnv; inline?: boolean }): express.Router {
  const env = deps.env ?? process.env;
  const r = express.Router();
  const jobs = new Map<string, Job>();
  const queue: Job[] = [];
  const payloads = new Map<string, LabJob>();
  let running = 0;
  const MAX_RUNNING = 1;

  r.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' } }));
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  // Sample data or the insurer's own data (insurer mode). Only a mode nobody chose is refused.
  r.use((_q, res, next) => {
    if (!syntheticData(env) && !insurerData(env)) return res.status(503).json({ error: REAL_DATA_BLOCKED, code: 'REAL_DATA_BLOCKED' });
    next();
  });
  r.use((req, res, next) => {
    if (!deps.loginOn()) { (req as express.Request & { labOwner?: string }).labOwner = 'local:synthetic'; return next(); }
    const au = authUserOf(req);
    if (!au || au.via !== 'token') return res.status(401).json({ error: 'Sign in to use the six-month check.', code: 'SIGN_IN_REQUIRED' });
    if (!ROLES.has(au.user.role)) return res.status(403).json({ error: 'Your role cannot run the six-month check.', code: 'FORBIDDEN' });
    (req as express.Request & { labOwner?: string; labTenant?: string }).labOwner = `${au.user.tenant_id}:${au.user.user_id}`;
    (req as express.Request & { labTenant?: string }).labTenant = String(au.user.tenant_id);
    next();
  });
  const ownerOf = (req: express.Request) => (req as express.Request & { labOwner?: string }).labOwner!;
  const tenantOf = (req: express.Request) => (req as express.Request & { labTenant?: string }).labTenant ?? 'local';

  const sweep = () => {
    const now = Date.now();
    for (const [id, j] of jobs) if (j.state !== 'running' && j.state !== 'queued' && now - j.created > TTL_MS) jobs.delete(id);
    let held = [...jobs.values()].reduce((t, j) => t + (j.text?.length ?? 0) * 2 + (j.bytes?.byteLength ?? 0), 0);
    for (const j of [...jobs.values()].sort((a, b) => a.created - b.created)) {
      if (held <= MAX_HELD_BYTES) break;
      if (j.state === 'running' || j.state === 'queued') continue;
      held -= (j.text?.length ?? 0) * 2 + (j.bytes?.byteLength ?? 0);
      jobs.delete(j.id);
    }
  };

  function finish(job: Job, out: { ok: boolean; result?: unknown; text?: string; bytes?: Uint8Array; message?: string; code?: string }) {
    if (job.state === 'done' || job.state === 'failed') return;
    job.finished = Date.now();
    if (out.ok) {
      job.state = 'done'; job.pct = 100; job.phase = 'Finished';
      job.result = out.result; if (out.text !== undefined) job.text = out.text; if (out.bytes) job.bytes = out.bytes;
    } else {
      job.state = 'failed'; job.error = out.message; job.code = out.code ?? 'FAILED';
    }
    payloads.delete(job.id);
    running = Math.max(0, running - 1);
    job.waiters.splice(0).forEach((w) => w());
    pump();
  }

  function start(job: Job) {
    const payload = payloads.get(job.id)!;
    running++;
    job.state = 'running'; job.started = Date.now(); job.phase = 'Starting'; job.pct = 2;
    if (deps.inline) {
      import('./lookbackLabJob').then(({ runLabJob }) => runLabJob(payload, (phase, pct) => { job.phase = phase; job.pct = pct; }))
        .then((o) => finish(job, { ok: true, ...o }), (e: unknown) => finish(job, { ok: false, message: safeErrorText(e, 'This file could not be read. Check that it is a CSV or Excel file with a header row.'), code: 'UNREADABLE' }));
      return;
    }
    const transfer = payload.kind === 'inspect' ? [payload.bytes.buffer as ArrayBuffer] : [];
    let worker: Worker;
    try {
      worker = new Worker(workerFile('lookbackLabWorker', import.meta.url), { workerData: payload, transferList: transfer, resourceLimits: { maxOldGenerationSizeMb: workerMb(env) } });
    } catch {
      return finish(job, { ok: false, message: 'The file reader could not start. Nothing was saved. Try again.', code: 'WORKER_FAILED' });
    }
    const timer = setTimeout(() => { finish(job, { ok: false, message: 'This took too long. Split the file into two by date and check each one.', code: 'TIMEOUT' }); void worker.terminate(); }, Number(env.LOOKBACK_TIMEOUT_MS) || 10 * 60_000);
    worker.on('message', (m: { progress?: { phase: string; pct: number }; ok?: boolean; result?: unknown; text?: string; bytes?: Uint8Array; message?: string }) => {
      if (m.progress) { job.phase = m.progress.phase; job.pct = Math.max(job.pct, Math.min(99, m.progress.pct)); return; }
      clearTimeout(timer);
      finish(job, m.ok ? { ok: true, result: m.result, text: m.text, bytes: m.bytes } : { ok: false, message: safeErrorText(new Error(m.message ?? ''), 'This file could not be read. Check that it is a CSV or Excel file with a header row.'), code: 'UNREADABLE' });
      void worker.terminate();
    });
    worker.on('error', (e: Error & { code?: string }) => {
      clearTimeout(timer);
      if (e.code === 'ERR_WORKER_OUT_OF_MEMORY') finish(job, { ok: false, message: 'This file needs more memory than this server has. Split it into two files by date, or save the workbook as CSV, and check each part.', code: 'OUT_OF_MEMORY' });
      else { console.error('[lookback-lab] worker stopped'); finish(job, { ok: false, message: 'The file reader stopped. Nothing was saved. Try again.', code: 'WORKER_FAILED' }); }
    });
    worker.on('exit', () => { clearTimeout(timer); finish(job, { ok: false, message: 'The file reader stopped. Nothing was saved. Try again.', code: 'WORKER_FAILED' }); });
  }

  function pump() {
    while (running < MAX_RUNNING && queue.length) start(queue.shift()!);
  }

  function enqueue(owner: string, payload: LabJob, extra: Partial<Job> = {}): Job | null {
    sweep();
    if (queue.length >= 6) return null;
    const mine = [...jobs.values()].filter((j) => j.owner === owner).sort((a, b) => a.created - b.created);
    while (mine.length >= MAX_JOBS_PER_OWNER) { const old = mine.shift()!; if (old.state !== 'running' && old.state !== 'queued') jobs.delete(old.id); else break; }
    const job: Job = { id: randomUUID(), owner, kind: payload.kind, state: 'queued', phase: 'Waiting for a free reader', pct: 0, created: Date.now(), started: null, finished: null, waiters: [], ...extra };
    jobs.set(job.id, job);
    payloads.set(job.id, payload);
    queue.push(job);
    pump();
    return job;
  }

  const busy = (res: express.Response) => res.status(429).json({ error: 'Several checks are running right now. Try again in a minute.', code: 'BUSY' });
  const jobOf = (req: express.Request, res: express.Response) => {
    const j = jobs.get(String(req.params.id));
    if (!j || j.owner !== ownerOf(req)) { res.status(404).json({ error: 'That check has expired or was not found. Upload the file again.', code: 'NOT_FOUND' }); return null; }
    return j;
  };
  const view = (j: Job) => ({
    id: j.id, kind: j.kind, state: j.state, phase: j.phase, pct: j.pct, file_name: j.file_name ?? null,
    elapsed_ms: (j.finished ?? Date.now()) - (j.started ?? j.created),
    ...(j.state === 'done' && j.kind !== 'sample' ? { result: j.result } : {}),
    ...(j.state === 'failed' ? { error: j.error, code: j.code } : {}),
  });

  // ---- upload and inspect ----
  const limit = lookbackLimitBytes(env);
  r.post('/files', (req, res, next) => {
    const declared = Number(req.headers['content-length'] ?? 0);
    if (declared > limit) return res.status(413).json({ error: tooBigMessage(declared, limit), code: 'FILE_TOO_LARGE' });
    next();
  }, (req, res, next) => {
    express.raw({ type: () => true, limit })(req, res, (e?: unknown) => {
      if (e) {
        const tooBig = (e as { type?: string }).type === 'entity.too.large';
        return res.status(tooBig ? 413 : 400).json({ error: tooBig ? tooBigMessage(limit + 1, limit) : 'Could not receive this file. Try again.', code: tooBig ? 'FILE_TOO_LARGE' : 'UPLOAD_FAILED' });
      }
      next();
    });
  }, (req, res) => {
    let fileName = 'uploaded.csv';
    try { fileName = path.basename(decodeURIComponent(String(req.headers['x-file-name'] ?? 'uploaded.csv'))).slice(0, 200).replace(/[\u0000-\u001f]/g, '_') || 'uploaded.csv'; } catch { /* keep default */ }
    if (!/\.(csv|txt|xlsx|xlsm)$/i.test(fileName)) return res.status(400).json({ error: 'Upload a CSV file (.csv) or an Excel workbook (.xlsx). Older .xls files: open in Excel and save as .xlsx or CSV.', code: 'WRONG_TYPE' });
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ error: 'The file is empty.', code: 'EMPTY' });
    const bytes = new Uint8Array(body.byteLength); bytes.set(body);
    const job = enqueue(ownerOf(req), { kind: 'inspect', fileName, bytes }, { file_name: fileName });
    if (!job) return busy(res);
    res.status(202).json(view(job));
  });

  r.get('/jobs/:id', (req, res) => {
    const j = jobOf(req, res); if (!j) return;
    res.json(view(j));
  });

  r.post('/jobs/:id/scan', express.json({ limit: '64kb' }), (req, res) => {
    const file = jobOf(req, res); if (!file) return;
    if (file.kind !== 'inspect' || file.state !== 'done' || typeof file.text !== 'string') return res.status(409).json({ error: 'The file is still being read. Wait for the column list, then run the check.', code: 'NOT_READY' });
    const mapping = cleanMapping(req.body?.mapping);
    const headers = (file.result as { headers: string[] }).headers;
    const problems = mappingProblems(headers, mapping);
    if (problems.length) return res.status(400).json({ error: problems.join(' '), code: 'MAPPING_PROBLEM', problems });
    const job = enqueue(ownerOf(req), { kind: 'scan', fileName: file.file_name ?? 'uploaded.csv', text: file.text, mapping }, { file_name: file.file_name });
    if (!job) return busy(res);
    res.status(202).json(view(job));
  });

  // ---- synthetic demonstrations ----
  const seedOf = (v: unknown) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 && n < 2 ** 31 ? n : randomInt(1, 2 ** 31 - 1); };
  r.post('/blind', express.json({ limit: '4kb' }), (req, res) => {
    const job = enqueue(ownerOf(req), { kind: 'blind', seed: seedOf(req.body?.seed), withHold: req.body?.with_hold === true });
    if (!job) return busy(res);
    res.status(202).json(view(job));
  });
  r.post('/plant', express.json({ limit: '4kb' }), (req, res) => {
    const pattern = String(req.body?.pattern ?? '') as PatternKind;
    if (!PATTERN_KINDS.includes(pattern)) return res.status(400).json({ error: 'Choose a pattern from the list.', code: 'BAD_PATTERN' });
    const job = enqueue(ownerOf(req), { kind: 'plant', seed: seedOf(req.body?.seed), pattern });
    if (!job) return busy(res);
    res.status(202).json(view(job));
  });
  r.post('/story', (req, res) => {
    const job = enqueue(ownerOf(req), { kind: 'story' });
    if (!job) return busy(res);
    res.status(202).json(view(job));
  });

  // A synthetic six-month file to download and upload again (CSV, or Excel up to 50,000 claims).
  r.get('/sample-file', (req, res) => {
    const claims = Number(req.query.claims);
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
    if (![5000, 20000, 50000, 100000].includes(claims)) return res.status(400).json({ error: 'Choose 5,000, 20,000, 50,000 or 100,000 claims.', code: 'BAD_SIZE' });
    if (format === 'xlsx' && claims > 50000) return res.status(400).json({ error: 'Excel samples go up to 50,000 claims. Use CSV for 100,000.', code: 'BAD_SIZE' });
    const job = enqueue(ownerOf(req), { kind: 'sample', claims, seed: seedOf(req.query.seed ?? 20261213), format });
    if (!job) return busy(res);
    const send = () => {
      if (job.state === 'failed') return res.status(500).json({ error: job.error, code: job.code });
      const name = `synthetic-six-month-${claims}.${format}`;
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      if (format === 'csv') { res.type('text/csv; charset=utf-8').send(job.text ?? ''); }
      else res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(Buffer.from(job.bytes ?? new Uint8Array()));
      jobs.delete(job.id);
    };
    if (job.state === 'done' || job.state === 'failed') send(); else job.waiters.push(send);
  });

  // ---- saved column mappings, per insurer (headings only) ----
  const readAll = (): Record<string, Record<string, ColumnMapping>> => {
    try { return JSON.parse(fs.readFileSync(deps.mappingFile, 'utf8')); } catch { return {}; }
  };
  r.get('/mappings/:insurer', (req, res) => {
    if (!isInsurerProfile(req.params.insurer)) return res.status(400).json({ error: 'Unknown insurer profile.', code: 'BAD_INSURER' });
    const saved = readAll()[tenantOf(req)]?.[req.params.insurer] ?? null;
    res.json({ insurer: req.params.insurer, mapping: saved });
  });
  r.put('/mappings/:insurer', express.json({ limit: '32kb' }), (req, res) => {
    if (!isInsurerProfile(req.params.insurer)) return res.status(400).json({ error: 'Unknown insurer profile.', code: 'BAD_INSURER' });
    const mapping = cleanMapping(req.body?.mapping);
    if (!mapping.claim_ref) return res.status(400).json({ error: 'A saved mapping needs the claim number column.', code: 'MAPPING_PROBLEM' });
    const all = readAll();
    all[tenantOf(req)] = { ...(all[tenantOf(req)] ?? {}), [req.params.insurer]: mapping };
    try {
      fs.mkdirSync(path.dirname(deps.mappingFile), { recursive: true, mode: 0o700 });
      fs.writeFileSync(deps.mappingFile + '.tmp', JSON.stringify(all, null, 1), { mode: 0o600 });
      fs.renameSync(deps.mappingFile + '.tmp', deps.mappingFile);
    } catch { return res.status(500).json({ error: 'The mapping could not be saved. Try again.', code: 'SAVE_FAILED' }); }
    res.json({ insurer: req.params.insurer, mapping, saved: true });
  });

  return r;
}
