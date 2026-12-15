import { Worker } from 'node:worker_threads';
import { workerFile } from './workerFile';
import { memoryBudget, workerHeapMb } from './memoryBudget';
import { analyseRows, parseCsv } from '../src/lib/engine/leakageEngine';
import { ingestCsvText, ingestClaimRows } from '../src/lib/engine/claimsFileIngest';
import { buildSixMonthReview } from '../src/lib/engine/sixMonthReview';
import { collisionRulesForRows } from '../src/lib/engine/collisionRules';
import { screenBeforePayout } from '../src/lib/engine/prePayout';
import { cleanThresholds } from '../src/lib/engine/riskTiering';
import { decodeClaimsBytes } from '../src/lib/engine/fileText';
import { safeErrorText } from '../src/lib/friendlyError';
import { rowsFromXlsx } from './claimsFileParse';

// Reading and analysing a claims file is heavy: a 120,000-row book takes about
// 20 seconds of CPU. Run on the request thread, that froze the whole server for
// every user (health checks included). Each file now runs on a worker thread
// with its own memory cap, so the server keeps answering, and a file too big for
// the host's memory fails on its own instead of crashing the server.

export type LeakageJob = {
  mode: 'analyse' | 'screen';
  fileName: string;
  /** Raw file bytes (CSV or Excel). */
  bytes?: Uint8Array;
  /** CSV text already decoded by the browser. */
  text?: string;
  sheet?: string;
  thresholds?: unknown;
  /** ISO time stamped on network leads; defaults to now. Tests pass one so worker and inline runs compare exactly. */
  now?: string;
};

export class LeakageJobError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

const isExcel = (name: string) => /\.(xlsx|xlsm)$/i.test(name);

/** The work itself. Runs inside the worker; exported for tests. */
export async function runLeakageJob(job: LeakageJob): Promise<Record<string, unknown>> {
  let ingest;
  let extra: Record<string, unknown> = {};
  if (job.bytes && isExcel(job.fileName)) {
    const sheet = await rowsFromXlsx(Buffer.from(job.bytes.buffer, job.bytes.byteOffset, job.bytes.byteLength), job.sheet);
    ingest = ingestClaimRows(sheet.headers, sheet.rows, job.fileName, sheet.source_rows);
    extra = { format: 'xlsx', sheet_name: sheet.sheet_name };
  } else {
    const decoded = job.bytes ? decodeClaimsBytes(job.bytes) : { text: job.text ?? '', encoding: 'utf-8' as const };
    ingest = ingestCsvText(decoded.text, job.fileName, parseCsv);
    extra = { format: 'csv', text_encoding: decoded.encoding };
  }
  const { rows, report } = ingest;
  if (job.mode === 'screen') {
    const thresholds = cleanThresholds(job.thresholds);
    return { ...extra, ingest_report: report, thresholds, screen: screenBeforePayout(rows, { thresholds }) };
  }
  const analysis = analyseRows(rows);
  // Where claims meet (Fraud Network Phase 2): leads for a person to check, own book only, illustrative thresholds.
  return { ...extra, ingest_report: report, ...analysis, review: buildSixMonthReview(rows, { analysis, ingest: report }), network: collisionRulesForRows(rows, job.now ? { now: new Date(job.now) } : {}) };
}

/** Memory cap per file, in MB. LOOKBACK_WORKER_MB overrides; otherwise sized from the service's real memory limit (server/memoryBudget.ts). */
export function workerMemoryMb(env: NodeJS.ProcessEnv = process.env): number {
  return workerHeapMb(env);
}

// Two files at once where there is room; one at a time on a plan under 1 GB, so two workers cannot outgrow it.
const MAX_RUNNING = Math.max(1, Number(process.env.LOOKBACK_WORKERS) || (memoryBudget().limitMb < 1024 ? 1 : 2));
const MAX_WAITING = 20;
let running = 0;
const waiting: Array<() => void> = [];

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) throw new LeakageJobError(429, 'Many files are being read right now. Try again in a minute.', 'LOOKBACK_BUSY');
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  running++;
  try { return await fn(); } finally { running--; waiting.shift()?.(); }
}

/** Runs a job on a worker thread. Rejects with LeakageJobError carrying a plain-English message. */
export function analyseInWorker(job: LeakageJob, opts: { timeoutMs?: number; memoryMb?: number } = {}): Promise<Record<string, unknown>> {
  const timeoutMs = opts.timeoutMs ?? (Number(process.env.LOOKBACK_TIMEOUT_MS) || 10 * 60_000);
  const memoryMb = opts.memoryMb ?? workerMemoryMb();
  return slot(() => new Promise((resolve, reject) => {
    // Copy into a standalone buffer so it can be moved to the worker without copying again.
    const payload = job.bytes ? { ...job, bytes: new Uint8Array(job.bytes) } : job;
    const worker = new Worker(workerFile('leakageWorker', import.meta.url), {
      workerData: payload,
      transferList: job.bytes ? [payload.bytes!.buffer as ArrayBuffer] : [],
      resourceLimits: { maxOldGenerationSizeMb: memoryMb },
    });
    let done = false;
    const finish = (fn: () => void) => { if (done) return; done = true; clearTimeout(timer); fn(); void worker.terminate(); };
    const timer = setTimeout(() => finish(() => reject(new LeakageJobError(504, 'This file took too long to read. Split it by month and upload each part.', 'LOOKBACK_TIMEOUT'))), timeoutMs);
    worker.on('message', (m: { ok: boolean; result?: Record<string, unknown>; message?: string }) => finish(() => {
      if (m.ok) resolve(m.result!);
      else reject(new LeakageJobError(400, safeErrorText(new Error(m.message ?? ''), 'This file could not be read. Check that it is a CSV or Excel export with a header row.'), 'UNREADABLE'));
    }));
    worker.on('error', (e: Error & { code?: string }) => finish(() => {
      if (e.code === 'ERR_WORKER_OUT_OF_MEMORY') reject(new LeakageJobError(413, 'This file needs more memory than this server has. Split it by month and upload each part.', 'LOOKBACK_OUT_OF_MEMORY'));
      else { console.error('[leakage-worker]', e); reject(new LeakageJobError(500, 'The file reader stopped. Nothing was saved. Try again.', 'LOOKBACK_FAILED')); }
    }));
    worker.on('exit', (code) => finish(() => { console.error('[leakage-worker] exited', code); reject(new LeakageJobError(500, 'The file reader stopped. Nothing was saved. Try again.', 'LOOKBACK_FAILED')); }));
  }));
}
