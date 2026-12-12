import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { recordDurableStartupFailure, type DurableStartupStep } from './durableStartupDiagnostics';
import { verifiedPostgresConfig } from './postgresTransport';
import { dataPath } from './dataPaths';
import { isLeaseFile } from './singleInstance';
import { survivePoolErrors } from './pgPoolErrors';

/**
 * Optional legacy file mirror for synthetic evaluation. Periodic file copying
 * is NOT a consistent database backup or a guarantee against restart loss.
 * Restore verifies all selected bytes/paths before writing; digests detect
 * corruption, not a malicious writer able to replace both bytes and hashes.
 * Active only when CLAIMTRACE_DURABLE_DB_URL is set. No secret is logged.
 */
export interface Queryable { query(text: string, params?: unknown[]): Promise<{ rows: any[] }> }

const TABLE_SQL = 'CREATE TABLE IF NOT EXISTS ct_files (path text PRIMARY KEY, content bytea NOT NULL, sha256 text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())';
const ns = () => (process.env.CLAIMTRACE_DURABLE_NAMESPACE || 'default').replace(/[^a-z0-9_-]/gi, '') + '/';
const synced = new Map<string, string>();
let db: Queryable | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;
let restoring = false;

export function durableEnabled(env: NodeJS.ProcessEnv = process.env) { return Boolean(env.CLAIMTRACE_DURABLE_DB_URL); }

function listFiles(root: string, dir = root): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(root, full));
    // The single-server lease is per process and per machine: never mirror it (ADR-006).
    else if (e.isFile() && !e.name.endsWith('.tmp') && !isLeaseFile(e.name)) out.push(path.relative(root, full));
  }
  return out;
}

// Reject symlinks/non-directory ancestors, including ancestors of root itself.
// This is a startup preflight, not protection against concurrent hostile FS swaps.
function assertRestorePath(target: string, file: boolean) {
  const parsed = path.parse(target);
  let current = parsed.root;
  const parts = target.slice(parsed.root.length).split(path.sep).filter(Boolean);
  for (const [i, part] of parts.entries()) {
    current = path.join(current, part);
    let stat: fs.Stats;
    try { stat = fs.lstatSync(current); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    const isFile = file && i === parts.length - 1;
    if (stat.isSymbolicLink() || (isFile ? !stat.isFile() : !stat.isDirectory())) throw Error('DURABLE_RESTORE_PATH: unsafe filesystem entry');
  }
}

export async function restoreDurableFiles(client?: Queryable, root = dataPath()): Promise<number> {
  if (db || timer || busy || restoring) throw Error('DURABLE_RESTORE_ALREADY_INITIALIZED');
  restoring = true;
  let ownedPool: Pool | undefined;
  let lease: PoolClient | undefined;
  let phase: Exclude<DurableStartupStep, 'tls'> = 'config';
  try {
    const candidate = client ?? (ownedPool = survivePoolErrors(new Pool(verifiedPostgresConfig(process.env.CLAIMTRACE_DURABLE_DB_URL, process.env.CLAIMTRACE_DURABLE_DB_CA_PEM)), 'evaluation mirror'));
    let reader: Queryable = candidate;
    if (ownedPool) {
      phase = 'connect';
      lease = await ownedPool.connect();
      reader = lease;
    }
    const prefix = ns();
    phase = 'query';
    await reader.query(TABLE_SQL);
    const { rows } = await reader.query('SELECT path, content, sha256 FROM ct_files WHERE path LIKE $1', [prefix.replace(/[_%]/g, '\\$&') + '%']);
    phase = 'restore_integrity';
    const resolvedRoot = path.resolve(root);
    assertRestorePath(resolvedRoot, false);
    const planned: { rel: string; target: string; content: Buffer; sha256: string }[] = [];
    const paths = new Set<string>();
    for (const r of rows) {
      if (typeof r.path !== 'string' || !r.path.startsWith(prefix)) throw Error('DURABLE_RESTORE_PATH: invalid namespace');
      const rel: string = r.path.slice(prefix.length);
      // Mirrors written by older builds may hold another server's lease. Restoring
      // it would make this server stop itself (ADR-006), so it is never restored.
      if (isLeaseFile(rel)) continue;
      const parts = rel.split('/');
      if (rel.includes('\\') || rel.includes('\0') || parts.some(p => !p || p === '.' || p === '..') || parts[0].includes(':') || rel.endsWith('.tmp') || paths.has(rel)) throw Error('DURABLE_RESTORE_PATH: invalid or duplicate relative path');
      const target = path.resolve(resolvedRoot, rel);
      if (!target.startsWith(resolvedRoot + path.sep)) throw Error('DURABLE_RESTORE_PATH: outside root');
      paths.add(rel);
      assertRestorePath(target, true);
      if (!Buffer.isBuffer(r.content) || typeof r.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(r.sha256)) throw Error('DURABLE_RESTORE_INTEGRITY: invalid byte content or SHA-256');
      const content = Buffer.from(r.content);
      if (crypto.createHash('sha256').update(content).digest('hex') !== r.sha256) throw Error('DURABLE_RESTORE_INTEGRITY: content digest mismatch');
      planned.push({ rel, target, content, sha256: r.sha256 });
    }
    for (const rel of paths) {
      const parts = rel.split('/');
      for (let i = 1; i < parts.length; i++) if (paths.has(parts.slice(0, i).join('/'))) throw Error('DURABLE_RESTORE_PATH: file/directory collision');
    }
    // No filesystem changes until the ENTIRE selected snapshot passes preflight.
    // Each replace is atomic, not the whole directory: IO failure can leave a
    // partial restore. Do not publish connected/synced state on any failure.
    phase = 'restore_io';
    for (const item of planned) {
      fs.mkdirSync(path.dirname(item.target), { recursive: true, mode: 0o700 });
      const temp = path.join(path.dirname(item.target), `.ct-restore-${crypto.randomUUID()}.tmp`);
      let staged = false;
      try {
        const fd = fs.openSync(temp, 'wx', 0o600);
        staged = true;
        try { fs.writeFileSync(fd, item.content); } finally { fs.closeSync(fd); }
        fs.renameSync(temp, item.target);
      } finally { if (staged) fs.rmSync(temp, { force: true }); }
    }
    if (lease) {
      phase = 'query'; // Release the startup query lease before publishing state.
      const acquired = lease; lease = undefined; acquired.release();
    }
    synced.clear();
    for (const item of planned) synced.set(item.rel, item.sha256);
    db = candidate;
    return planned.length;
  } catch (error) {
    const failure = recordDurableStartupFailure(error, phase);
    if (lease) { try { lease.release(); } catch { /* Preserve the primary stage. */ } }
    if (ownedPool) { try { await ownedPool.end(); } catch { /* No raw cleanup logs. */ } }
    throw failure;
  } finally { restoring = false; }
}

export async function flushDurableFiles(root = dataPath()): Promise<number> {
  if (!db || busy) return 0;
  busy = true;
  let changed = 0;
  try {
    const present = new Set<string>();
    for (const rel of listFiles(root)) {
      present.add(rel);
      const buf = fs.readFileSync(path.join(root, rel));
      const sha = crypto.createHash('sha256').update(buf).digest('hex');
      if (synced.get(rel) === sha) continue;
      await db.query('INSERT INTO ct_files (path, content, sha256, updated_at) VALUES ($1,$2,$3,now()) ON CONFLICT (path) DO UPDATE SET content=EXCLUDED.content, sha256=EXCLUDED.sha256, updated_at=now()', [ns() + rel, buf, sha]);
      synced.set(rel, sha);
      changed++;
    }
    for (const rel of [...synced.keys()]) {
      if (!present.has(rel)) { await db.query('DELETE FROM ct_files WHERE path=$1', [ns() + rel]); synced.delete(rel); changed++; }
    }
  } catch (e) {
    console.warn('[ClaimTrace] durable flush failed:', e instanceof Error ? e.message : 'error');
  } finally { busy = false; }
  return changed;
}

export function startDurableMirror(intervalMs = 3000, root = dataPath()) {
  if (timer || !db) return;
  timer = setInterval(() => { void flushDurableFiles(root); }, intervalMs);
  timer.unref();
}

export function resetDurableMirrorForTest() { if (timer) clearInterval(timer); timer = null; db = null; busy = false; synced.clear(); }
export function durableStatus() { return { enabled: durableEnabled(), connected: Boolean(db), files_synced: synced.size }; }
