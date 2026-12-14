// Saved state for the subsystems that used to keep a JSON file in the data
// folder: the v1 workspace API (claims, decisions, appeals, audit), agents,
// address checks, telco reports and observability. With a database configured
// each one is one row in app_state (migration 007) instead of a file, so a
// restart or deploy on a host without a disk loses nothing.
//
// The subsystems keep their own load/validate/save logic. They call readState
// and writeState instead of fs. Paths that are not registered here (tests that
// simulate a restart with their own temp files, hosts with no database) keep
// using the file exactly as before.
//
// Writes go to the database in order, right after the change, coalesced per row.
// A row only changes if nobody else wrote it since it was loaded (version check);
// a conflict means another server is writing the same data, so this server stops
// writing and health reports unavailable. A failing write is retried and also
// makes health report unavailable until it succeeds.
import fs from 'node:fs';
import path from 'node:path';
import type { ReconDb } from './reconciliation';
import { scoped } from './coreDb';

type Row = { name: string; json: string; version: number; written: string; pending: boolean };

let db: ReconDb | null = null;
const byPath = new Map<string, Row>();
let flushing: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let failingSince: number | null = null;
let lastError = '';
let conflict = false;

const key = (file: string) => path.resolve(file);
const nameOf = (file: string) => path.basename(file).replace(/\.json$/i, '').replace(/[^a-z0-9_-]/gi, '_').slice(0, 64) || 'state';
/** The app_state row name a state file is kept under. */
export const stateNameOf = nameOf;

/**
 * Attach the database and load every registered row. A file that exists while its
 * row does not is imported once, then renamed with an .imported suffix (kept as a
 * backup, never read again). Call before the subsystems' init functions.
 */
export async function attachStateDb(database: ReconDb, files: string[]): Promise<{ imported: string[] }> {
  const imported: string[] = [];
  const rows = await scoped(database, { service: true }, (q) => q.query<{ name: string; state: string; version: string }>('SELECT name, state, version FROM app_state'));
  const stored = new Map(rows.rows.map((r) => [r.name, r]));
  byPath.clear();
  for (const file of files) {
    const name = nameOf(file);
    let row = stored.get(name);
    if (!row && fs.existsSync(file)) {
      const text = fs.readFileSync(file, 'utf8');
      JSON.parse(text); // an unreadable file stops the import: nothing is lost silently
      await scoped(database, { service: true }, (q) => q.query('INSERT INTO app_state (name, state, version) VALUES ($1, $2, 1) ON CONFLICT (name) DO NOTHING', [name, text]));
      const again = await scoped(database, { service: true }, (q) => q.query<{ name: string; state: string; version: string }>('SELECT name, state, version FROM app_state WHERE name = $1', [name]));
      row = again.rows[0];
      fs.renameSync(file, `${file}.imported`);
      imported.push(name);
    }
    byPath.set(key(file), row
      ? { name, json: row.state, version: Number(row.version), written: row.state, pending: false }
      : { name, json: '', version: 0, written: '', pending: false });
  }
  db = database;
  return { imported };
}

/** Test helper: back to plain files. */
export function detachStateDbForTest() { db = null; byPath.clear(); flushing = null; failingSince = null; lastError = ''; conflict = false; if (retryTimer) clearTimeout(retryTimer); retryTimer = null; }

function rowFor(file: string): Row | null { return db ? byPath.get(key(file)) ?? null : null; }

/** True if this saved state exists (database row or file). */
export function stateExists(file: string): boolean {
  const row = rowFor(file);
  return row ? row.json !== '' : fs.existsSync(file);
}

/** The saved text, or null if there is none. */
export function readState(file: string): string | null {
  const row = rowFor(file);
  if (row) return row.json === '' ? null : row.json;
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

/** Save the text: a database row when registered, else the file (atomic rename). */
export function writeState(file: string, json: string): void {
  const row = rowFor(file);
  if (!row) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, file);
    return;
  }
  if (conflict) return; // another server owns this data now; never overwrite it
  row.json = json;
  if (json === row.written) return;
  row.pending = true;
  void flushState();
}

/**
 * Move an unreadable saved state aside so the subsystem starts empty, loudly.
 * A database row is kept as it is (never deleted): the subsystem simply does not use it.
 */
export function quarantineState(file: string): void {
  const row = rowFor(file);
  if (row) { console.error(`[ClaimTrace] saved state "${row.name}" could not be read; it was left untouched in the database`); return; }
  if (fs.existsSync(file)) fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
}

async function writePending(): Promise<void> {
  if (!db) return;
  for (const row of byPath.values()) {
    if (!row.pending || conflict) continue;
    const json = row.json;
    row.pending = false;
    try {
      const r = await scoped(db, { service: true }, (q) => q.query<{ version: string }>(
        `INSERT INTO app_state (name, state, version) VALUES ($1, $2, 1)
         ON CONFLICT (name) DO UPDATE SET state = EXCLUDED.state, version = app_state.version + 1, updated_at = now()
         WHERE app_state.version = $3
         RETURNING version`, [row.name, json, row.version]));
      if (!r.rows[0]) {
        conflict = true;
        console.error(`[ClaimTrace] saved state "${row.name}" was changed by another server; this server stops writing it (ADR-006).`);
        return;
      }
      row.version = Number(r.rows[0].version);
      row.written = json;
      if (row.json !== json) row.pending = true;
    } catch (e) {
      row.pending = true;
      failingSince ??= Date.now();
      lastError = (e as { code?: string }).code ?? 'error';
      console.warn(`[ClaimTrace] saving "${row.name}" to the database failed (${lastError}); retrying.`);
      if (!retryTimer) { retryTimer = setTimeout(() => { retryTimer = null; void flushState(); }, 2000); retryTimer.unref(); }
      return;
    }
  }
  if (![...byPath.values()].some((r) => r.pending)) { failingSince = null; lastError = ''; }
}

/** Write every pending change now, in order. Resolves when nothing is pending or a write failed. */
export function flushState(): Promise<void> {
  if (!db) return Promise.resolve();
  const run = async () => {
    do { await writePending(); } while (!conflict && failingSince === null && [...byPath.values()].some((r) => r.pending));
  };
  const next = (flushing ?? Promise.resolve()).then(run, run);
  flushing = next.finally(() => { if (flushing === next) flushing = null; });
  return next;
}

/** For /api/health: is saved state healthy? */
export function stateDbStatus(): { attached: boolean; healthy: boolean; pending: number; failing_for_ms: number; conflict: boolean } {
  const pending = [...byPath.values()].filter((r) => r.pending).length;
  const failingFor = failingSince ? Date.now() - failingSince : 0;
  return { attached: Boolean(db), healthy: !conflict && failingSince === null, pending, failing_for_ms: failingFor, conflict };
}
