import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import { authUserOf } from './auth';
import { sampleTenant } from './apiSafety';

type Collections = Record<string, Map<string, any>>;
const digest = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * Transactional snapshots for the synchronous versioned API handlers. A single
 * SQLite database on the persistent volume holds state, replays and receipts.
 * BEGIN IMMEDIATE serializes writers across processes. Not for async handlers.
 */
export class DurableApiState {
  private db: DatabaseSync;
  constructor(filename: string, private namespace: string, private collections: Collections) {
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(filename);
    fs.chmodSync(filename, 0o600);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS api_state (namespace TEXT PRIMARY KEY, payload TEXT NOT NULL, sha256 TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS api_receipts (seq INTEGER PRIMARY KEY AUTOINCREMENT, namespace TEXT NOT NULL,
        tenant_id TEXT NOT NULL, actor_id TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL,
        status INTEGER NOT NULL, at TEXT NOT NULL);`);
    try { this.load(); } catch (error) { this.db.close(); throw error; }
  }

  private snapshot(): string {
    return JSON.stringify(Object.fromEntries(Object.entries(this.collections).map(([key, map]) => [key, [...map.entries()]])));
  }
  private restore(payload: string): void {
    const state = JSON.parse(payload);
    // Validate everything before changing any live collection.
    for (const key of Object.keys(this.collections)) {
      if (!Array.isArray(state[key]) || state[key].some((entry: unknown) => !Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string')) throw Error('Invalid persisted API state');
    }
    for (const [key, map] of Object.entries(this.collections)) {
      map.clear();
      for (const [id, item] of state[key]) map.set(id, item);
    }
  }
  private load(): void {
    const row = this.db.prepare('SELECT payload, sha256 FROM api_state WHERE namespace=?').get(this.namespace) as { payload: string; sha256: string } | undefined;
    if (!row) return;
    if (digest(row.payload) !== row.sha256) throw Error('Persisted API state checksum mismatch');
    this.restore(row.payload);
  }

  middleware: express.RequestHandler = (req, res, next) => {
    let active = false;
    let previous = '';
    const json = res.json.bind(res);
    const rollback = () => {
      if (active) { this.db.exec('ROLLBACK'); active = false; }
      if (previous) this.restore(previous);
    };
    try {
      this.db.exec('BEGIN IMMEDIATE'); active = true;
      this.load(); previous = this.snapshot();
      res.json = ((body: unknown) => {
        try {
          const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
          if (res.statusCode < 200 || res.statusCode >= 300) this.restore(previous);
          else if (mutation) {
            const payload = this.snapshot();
            this.db.prepare('INSERT INTO api_state VALUES (?, ?, ?) ON CONFLICT(namespace) DO UPDATE SET payload=excluded.payload, sha256=excluded.sha256').run(this.namespace, payload, digest(payload));
          }
          const user = authUserOf(req)?.user;
          this.db.prepare('INSERT INTO api_receipts(namespace,tenant_id,actor_id,method,path,status,at) VALUES(?,?,?,?,?,?,?)').run(
            this.namespace, user?.tenant_id ?? sampleTenant(req) ?? 'synthetic', user?.user_id ?? 'synthetic-visitor',
            req.method, req.path, res.statusCode, new Date().toISOString(),
          );
          this.db.exec('COMMIT'); active = false;
          return json(body);
        } catch {
          rollback();
          return jsonWithFailure();
        }
      }) as typeof res.json;
      next();
    } catch { rollback(); jsonWithFailure(); }
    finally {
      // Routers here are intentionally synchronous. A fallthrough must not keep
      // a lock open or checkpoint a different router's response.
      if (active) rollback();
      res.json = json;
    }
    function jsonWithFailure() {
      return json.call(res.status(503), { error: { code: 'DURABLE_STORE_UNAVAILABLE', message: 'No success is claimed. Retry with the same idempotency key after storage is restored.' } });
    }
  };

  close(): void { this.db.close(); }
}
