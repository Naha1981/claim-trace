// Shared plumbing for the local model adapters (media check, semantic retrieval).
//
// One place answers, for every pinned model: which revision and licence it is, whether its file is
// installed, whether that file matches its pinned digest, and how its recent runs went. Adapters
// use it to refuse an unverified file, cap run time, run one inference at a time and record a
// run without any claim content. Nothing here downloads anything: scripts/fetch-models.mjs
// installs files at build time, and the server only reads them from disk.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { pushBounded } from './boundedLog';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface ModelFileEntry { path: string; dest: string; bytes: number; sha256?: string; git_blob_sha1?: string }
export interface TensorSpec { name?: string; type: string; shape?: number[]; last_dim?: number }
export interface ModelEntry {
  id: string; purpose: string; repo: string; revision: string; licence: string; runtime: string;
  install_env: string; files: ModelFileEntry[]; io?: { inputs: TensorSpec[]; outputs: TensorSpec[] };
  timeout_ms: number; memory_budget_mb: number; failure: string;
}
interface Manifest { schema_version: number; models: ModelEntry[] }

let manifestCache: Manifest | null = null;
export function modelManifest(): Manifest {
  if (!manifestCache) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'server', 'modelManifest.json'), 'utf8')) as Manifest;
    if (m.schema_version !== 1 || !Array.isArray(m.models)) throw Error('unsupported model manifest');
    manifestCache = m;
  }
  return manifestCache;
}
export function modelEntry(id: string): ModelEntry {
  const m = modelManifest().models.find((x) => x.id === id);
  if (!m) throw Error(`unknown model ${id}`);
  return m;
}
export const defaultModelPath = (file: ModelFileEntry) => path.join(ROOT, file.dest);

/** A model could not run. `reason` is a short code safe to log and show (never claim content). */
export class ModelUnavailable extends Error {
  constructor(public reason: string) { super(reason); this.name = 'ModelUnavailable'; }
}

// A verified file is not re-hashed on every call: the result is cached against size and mtime,
// so replacing the file (new size or time) triggers a fresh check.
const verifyCache = new Map<string, { stamp: string; problem: string | null }>();
async function digest(full: string, size: number) {
  const sha256 = createHash('sha256');
  const sha1 = createHash('sha1').update(`blob ${size}\0`);
  await pipeline(fs.createReadStream(full), async function* (source: AsyncIterable<Buffer>) {
    for await (const chunk of source) { sha256.update(chunk); sha1.update(chunk); }
  });
  return { sha256: sha256.digest('hex'), git_blob_sha1: sha1.digest('hex') };
}
/** Null when the file on disk matches its pin; otherwise a short reason. */
export async function verifyModelFile(full: string, file: ModelFileEntry): Promise<string | null> {
  let st: fs.Stats;
  try { st = fs.statSync(full); } catch { return 'not_installed'; }
  const stamp = `${st.size}:${st.mtimeMs}`;
  const hit = verifyCache.get(full);
  if (hit && hit.stamp === stamp) return hit.problem;
  let problem: string | null = null;
  if (st.size !== file.bytes) problem = 'size_mismatch';
  else {
    const d = await digest(full, st.size);
    if (file.sha256 && d.sha256 !== file.sha256) problem = 'digest_mismatch';
    else if (file.git_blob_sha1 && d.git_blob_sha1 !== file.git_blob_sha1) problem = 'digest_mismatch';
  }
  verifyCache.set(full, { stamp, problem });
  return problem;
}
/** Status from what is already known, without hashing (cheap enough for a health check). */
export function cachedFileStatus(full: string): 'not_installed' | 'not_yet_verified' | 'verified' | 'mismatch' {
  let st: fs.Stats;
  try { st = fs.statSync(full); } catch { return 'not_installed'; }
  const hit = verifyCache.get(full);
  if (!hit || hit.stamp !== `${st.size}:${st.mtimeMs}`) return 'not_yet_verified';
  return hit.problem === null ? 'verified' : 'mismatch';
}

type SessionLike = {
  inputNames: readonly string[]; outputNames: readonly string[];
  inputMetadata?: ReadonlyArray<{ name: string; isTensor?: boolean; type?: string; shape?: ReadonlyArray<number | string> }>;
  outputMetadata?: ReadonlyArray<{ name: string; isTensor?: boolean; type?: string; shape?: ReadonlyArray<number | string> }>;
};
/**
 * Checks a loaded ONNX session against the expected inputs and outputs. Catches a wrong or
 * withdrawn export (for example a multi-class head where one logit is expected) before it can
 * produce a plausible-looking but meaningless score. Returns null when it matches.
 */
export function checkSessionIo(session: SessionLike, io: { inputs: TensorSpec[]; outputs: TensorSpec[] }): string | null {
  const sides = [['input', session.inputMetadata, io.inputs], ['output', session.outputMetadata, io.outputs]] as const;
  for (const [side, meta, specs] of sides) {
    if (!meta || meta.length !== specs.length) return `${side}_count`;
    for (let i = 0; i < specs.length; i++) {
      const m = meta[i];
      const s = specs[i];
      if (s.name && m.name !== s.name) return `${side}_name`;
      if (m.type !== s.type) return `${side}_type`;
      const shape = m.shape ?? [];
      if (s.shape) {
        if (shape.length !== s.shape.length) return `${side}_rank`;
        for (let d = 0; d < s.shape.length; d++) {
          if (s.shape[d] >= 0 && shape[d] !== s.shape[d]) return `${side}_shape`;
        }
      }
      if (s.last_dim !== undefined && shape[shape.length - 1] !== s.last_dim) return `${side}_shape`;
    }
  }
  return null;
}

/** Rejects with ModelUnavailable('timeout') after `ms`. The underlying native call is not cancelled. */
export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ModelUnavailable('timeout')), ms);
    timer.unref?.();
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/**
 * One inference at a time per model, with a short waiting line. A small CPU host cannot run two
 * model passes at once without both slowing to a crawl, so extra work beyond the line answers
 * "busy" straight away instead of queuing without limit.
 */
export function oneAtATime(maxWaiting = 2) {
  let tail: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  return function run<T>(fn: () => Promise<T>): Promise<T> {
    if (waiting >= maxWaiting + 1) return Promise.reject(new ModelUnavailable('busy'));
    waiting++;
    const next = tail.then(fn, fn);
    tail = next.then(() => undefined, () => undefined).finally(() => { waiting--; });
    return next;
  };
}

export interface ModelRunRecord {
  model: string; revision: string; status: 'ok' | 'unavailable'; reason?: string; duration_ms: number; at: string;
}
const runs: ModelRunRecord[] = [];
/** Keeps the newest 500 runs in memory. Model id, revision, outcome and time only: no claim data. */
export function recordModelRun(entry: Omit<ModelRunRecord, 'at'>): ModelRunRecord {
  const rec = { ...entry, at: new Date().toISOString() };
  pushBounded(runs, 500, rec);
  return rec;
}
export const recentModelRuns = (): readonly ModelRunRecord[] => runs;

/** Per-model status for /api/health: booleans and short codes only, never paths or content. */
export function localModelStatus(): Record<string, string> {
  const out: Record<string, string> = {};
  let models: ModelEntry[];
  try { models = modelManifest().models; } catch { return { manifest: 'unreadable' }; }
  for (const m of models) {
    const states = m.files.map((f) => cachedFileStatus(defaultModelPath(f)));
    out[m.id] = states.includes('mismatch') ? 'mismatch'
      : states.includes('not_installed') ? 'not_installed'
      : states.every((s) => s === 'verified') ? 'verified' : 'installed';
  }
  return out;
}
