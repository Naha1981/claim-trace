import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { dataPath } from './dataPaths';

/**
 * Permanent storage for accounts and workspaces. The app keeps its state in
 * files under the data directory. This mirrors every file in that directory
 * into Postgres (free Neon), restores them on boot, and flushes changes every
 * few seconds and on shutdown, so a redeploy or restart loses nothing.
 * Active only when CLAIMTRACE_DURABLE_DB_URL is set. No secret is logged.
 */
export interface Queryable { query(text: string, params?: unknown[]): Promise<{ rows: any[] }> }

const TABLE_SQL = 'CREATE TABLE IF NOT EXISTS ct_files (path text PRIMARY KEY, content bytea NOT NULL, sha256 text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())';
const ns = () => (process.env.CLAIMTRACE_DURABLE_NAMESPACE || 'default').replace(/[^a-z0-9_-]/gi, '') + '/';
const synced = new Map<string, string>();
let db: Queryable | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;

export function durableEnabled(env: NodeJS.ProcessEnv = process.env) { return Boolean(env.CLAIMTRACE_DURABLE_DB_URL); }

function listFiles(root: string, dir = root): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(root, full));
    else if (e.isFile() && !e.name.endsWith('.tmp')) out.push(path.relative(root, full));
  }
  return out;
}

export async function restoreDurableFiles(client?: Queryable, root = dataPath()): Promise<number> {
  db = client ?? new Pool({ connectionString: process.env.CLAIMTRACE_DURABLE_DB_URL, ssl: { rejectUnauthorized: false }, max: 3 });
  await db.query(TABLE_SQL);
  const { rows } = await db.query('SELECT path, content, sha256 FROM ct_files WHERE path LIKE $1', [ns().replace(/[_%]/g, '\\$&') + '%']);
  let n = 0;
  for (const r of rows) {
    const rel0 = String(r.path).slice(ns().length);
    const target = path.resolve(root, rel0);
    if (!target.startsWith(path.resolve(root) + path.sep)) continue;
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    fs.writeFileSync(target, r.content, { mode: 0o600 });
    synced.set(rel0, String(r.sha256));
    n++;
  }
  return n;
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
