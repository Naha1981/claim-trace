// Tenant and visitor workspaces in PostgreSQL: one row per workspace holding
// the same snapshot the JSON file held. Every query is scoped to one
// workspace by row-level security.
import fs from 'node:fs';
import path from 'node:path';
import type { ReconDb } from './reconciliation';
import { scoped } from './coreDb';

export type WorkspaceKind = 'tenant' | 'visitor';
export interface StoredWorkspace { state: unknown; version: number }

export class WorkspaceRepo {
  constructor(private db: ReconDb) {}

  async load(id: string): Promise<StoredWorkspace | null> {
    return scoped(this.db, { workspace: id }, async (q) => {
      const r = await q.query<{ state: unknown; version: string }>('SELECT state, version FROM workspace_state WHERE workspace_id = $1', [id]);
      return r.rows[0] ? { state: r.rows[0].state, version: Number(r.rows[0].version) } : null;
    });
  }

  /** First save of a new workspace. Refuses if the row already exists. */
  async create(id: string, kind: WorkspaceKind, snapshot: string): Promise<void> {
    await scoped(this.db, { workspace: id }, (q) => q.query(
      'INSERT INTO workspace_state (workspace_id, kind, state, version) VALUES ($1, $2, $3::jsonb, 1)', [id, kind, snapshot]));
  }

  /**
   * Replace the snapshot if nobody else wrote since `version`. Returns the new
   * version, or throws WORKSPACE_VERSION_CONFLICT so the caller stops writing.
   */
  async save(id: string, snapshot: string, version: number): Promise<number> {
    return scoped(this.db, { workspace: id }, async (q) => {
      const r = await q.query<{ version: string }>(
        'UPDATE workspace_state SET state = $2::jsonb, version = version + 1, updated_at = now() WHERE workspace_id = $1 AND version = $3 RETURNING version',
        [id, snapshot, version]);
      if (!r.rows[0]) throw Error('WORKSPACE_VERSION_CONFLICT: another writer changed this workspace; reload required');
      return Number(r.rows[0].version);
    });
  }

  /**
   * The workspace signing key, stored once in the database (migration 005).
   * `candidate` is written only if no key exists yet: pass the key from an
   * existing .data/workspace-signing-key so tenants keep their workspaces,
   * otherwise fresh random bytes. Every later start gets the stored key back.
   */
  async signingKey(candidate: Buffer): Promise<Buffer> {
    if (candidate.length !== 32) throw Error('WORKSPACE_KEY_INVALID: a workspace signing key is 32 bytes');
    return scoped(this.db, { service: true }, async (q) => {
      await q.query('INSERT INTO workspace_signing_key (id, key) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [candidate]);
      const r = await q.query<{ key: Buffer | Uint8Array }>('SELECT key FROM workspace_signing_key WHERE id = 1');
      const key = r.rows[0]?.key ? Buffer.from(r.rows[0].key) : null;
      if (!key || key.length !== 32) throw Error('WORKSPACE_KEY_INVALID: stored workspace signing key is missing or damaged');
      return key;
    });
  }

  /** Store one sealed original's bytes for this workspace (content-addressed; first write wins). */
  async putOriginal(id: string, contentHash: string, bytes: Buffer): Promise<void> {
    await scoped(this.db, { workspace: id }, (q) => q.query(
      'INSERT INTO evidence_original_store (store_key, content_hash, bytes, byte_size) VALUES ($1, $2, $3, $4) ON CONFLICT (store_key, content_hash) DO NOTHING',
      [id, contentHash, bytes, bytes.length]));
  }

  /** Read one sealed original's bytes for this workspace, or null when absent. RLS scope is this workspace only. */
  async readOriginal(id: string, contentHash: string): Promise<Buffer | null> {
    return scoped(this.db, { workspace: id }, async (q) => {
      const r = await q.query<{ bytes: Buffer }>('SELECT bytes FROM evidence_original_store WHERE store_key = $1 AND content_hash = $2', [id, contentHash]);
      return r.rows[0] ? Buffer.from(r.rows[0].bytes) : null;
    });
  }

  /** Round trip to the database for health checks; reads no workspace rows. */
  async ping(): Promise<void> {
    await this.db.query('SELECT 1');
  }

  /** Claim count only, without reading any claim content into the app. */
  async claimsCount(id: string): Promise<number> {
    return scoped(this.db, { workspace: id }, async (q) => {
      const r = await q.query<{ n: number | null }>(
        "SELECT CASE WHEN jsonb_typeof(state->'claims_preview') = 'array' THEN jsonb_array_length(state->'claims_preview') ELSE 0 END AS n FROM workspace_state WHERE workspace_id = $1", [id]);
      return Number(r.rows[0]?.n ?? 0);
    });
  }

  /**
   * One-time import of .data/workspaces/<id>.json. Files whose workspace is
   * already in the database are left alone. Each imported file is renamed with
   * an .imported suffix (kept as a backup, never read again). Unreadable files
   * stop the import so nothing is lost silently.
   *
   * Visitor workspaces are reached only through a cookie that lasts 24 hours,
   * so a visitor file untouched for longer can never be opened again: it is
   * left where it is and counted as expired, not copied into the database.
   */
  async importLegacyDir(dir: string, kindOf: (id: string) => WorkspaceKind, opts: { visitorMaxAgeMs?: number; now?: number } = {}): Promise<{ imported: number; skipped: number; expired: number }> {
    if (!fs.existsSync(dir)) return { imported: 0, skipped: 0, expired: 0 };
    const maxAge = opts.visitorMaxAgeMs ?? 24 * 3600 * 1000;
    const nowMs = opts.now ?? Date.now();
    let imported = 0, skipped = 0, expired = 0;
    const stamp = new Date().toISOString().slice(0, 10);
    for (const name of fs.readdirSync(dir).sort()) {
      const m = /^(ws_[a-f0-9]{32})\.json$/.exec(name);
      if (!m) continue;
      const id = m[1];
      const file = path.join(dir, name);
      const kind = kindOf(id);
      if (kind === 'visitor' && nowMs - fs.statSync(file).mtimeMs > maxAge) { expired++; continue; }
      if (await this.load(id)) { skipped++; continue; }
      let state: { org_id?: unknown };
      try { state = JSON.parse(fs.readFileSync(file, 'utf8')); }
      catch { throw Error(`WORKSPACE_IMPORT_UNREADABLE: ${name} could not be read; import stopped, nothing removed`); }
      if (state?.org_id !== id) throw Error(`WORKSPACE_IMPORT_MISMATCH: ${name} belongs to another workspace; import stopped`);
      await this.create(id, kind, JSON.stringify(state));
      fs.renameSync(file, `${file}.imported-${stamp}`);
      imported++;
    }
    return { imported, skipped, expired };
  }
}
