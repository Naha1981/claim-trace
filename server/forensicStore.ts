import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
export const forensicHash = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
export class DeskError extends Error { constructor(public status: number, message: string) { super(message); } }
export interface DeskState { version: 1; investigations: Record<string, any>; captures: Record<string, any>; events: any[] }
/** Encrypted, transactional adjunct to existing claims, not a replacement claim
 * database. No plaintext personal payload is stored in SQLite/WAL. Key backup
 * and production KMS/volume/TLS acceptance remain deployment responsibilities. */
export class ForensicStore {
  private db: DatabaseSync;
  private key: Buffer;
  constructor(filename: string) {
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    const keyfile = filename + '.key';
    if (!fs.existsSync(keyfile)) {
      if (fs.existsSync(filename)) throw Error('FORENSIC_KEY_REQUIRED_RESTORE_BACKUP');
      const fd = fs.openSync(keyfile, 'wx', 0o600);
      try { fs.writeFileSync(fd, randomBytes(32)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    }
    if (!fs.lstatSync(keyfile).isFile() || (fs.statSync(keyfile).mode & 0o077)) throw Error('FORENSIC_KEY_PERMISSIONS');
    this.key = fs.readFileSync(keyfile); if (this.key.length !== 32) throw Error('FORENSIC_KEY_INVALID');
    this.db = new DatabaseSync(filename); fs.chmodSync(filename, 0o600);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS forensic_state(scope TEXT PRIMARY KEY, payload TEXT NOT NULL)');
  }
  private seal(scope: string, state: DeskState): string {
    const text = JSON.stringify(state);
    if (Buffer.byteLength(text) > 12 * 1024 * 1024 || state.events.length > 10000) throw new DeskError(413, 'Investigation storage limit reached; request reviewed archival.');
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv); cipher.setAAD(Buffer.from(scope));
    return Buffer.concat([iv, cipher.update(text), cipher.final(), cipher.getAuthTag()]).toString('base64');
  }
  private open(scope: string, payload: string): DeskState {
    const bytes = Buffer.from(payload, 'base64'), d = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
    d.setAAD(Buffer.from(scope)); d.setAuthTag(bytes.subarray(-16));
    const state = JSON.parse(Buffer.concat([d.update(bytes.subarray(12, -16)), d.final()]).toString());
    if (state.version !== 1 || !state.investigations || !state.captures || !Array.isArray(state.events)) throw Error('FORENSIC_STATE_INVALID');
    let prev = '0'.repeat(64);
    for (const event of state.events) { const { hash, ...record } = event; if (event.prev !== prev || forensicHash(JSON.stringify(record)) !== hash) throw Error('FORENSIC_AUDIT_CORRUPT'); prev = hash; }
    return state;
  }
  transaction<T>(scope: string, run: (state: DeskState) => T): T {
    const key = forensicHash(scope); this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT payload FROM forensic_state WHERE scope=?').get(key) as { payload: string } | undefined;
      const state = row ? this.open(key, row.payload) : { version: 1 as const, investigations: {}, captures: {}, events: [] };
      const out = run(state);
      if (out && typeof (out as any).then === 'function') throw Error('ASYNC_TRANSACTION_FORBIDDEN');
      this.db.prepare('INSERT INTO forensic_state VALUES (?,?) ON CONFLICT(scope) DO UPDATE SET payload=excluded.payload').run(key, this.seal(key, state));
      this.db.exec('COMMIT'); return structuredClone(out);
    } catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* outcome uncertain: never automatic replay */ } throw e; }
  }
  /** Read-only view for projections (Agent Operations Hub). Never writes or re-seals. */
  read<T>(scope: string, run: (state: DeskState) => T): T {
    const key = forensicHash(scope);
    const row = this.db.prepare('SELECT payload FROM forensic_state WHERE scope=?').get(key) as { payload: string } | undefined;
    return structuredClone(run(row ? this.open(key, row.payload) : { version: 1 as const, investigations: {}, captures: {}, events: [] }));
  }
  close() { this.db.close(); this.key.fill(0); }
}
export function deskEvent(state: DeskState, actor: string, action: string, object: string, detail: Record<string, unknown> = {}) {
  const record = { seq: state.events.length, at: new Date().toISOString(), actor, action, object, detail, prev: state.events.at(-1)?.hash ?? '0'.repeat(64) };
  state.events.push({ ...record, hash: forensicHash(JSON.stringify(record)) });
}
