// One PostgreSQL connection for users, organisations, tenant workspaces and
// intake reconciliation. Every query runs in a transaction that first sets
// its row-level-security scope (see db/migrations/004_identity_workspaces.sql).
import fs from 'node:fs';
import path from 'node:path';
import { openReconciliationDb, type ReconDb, type Q } from './reconciliation';

export type Scope = { workspace: string } | { tenant: string } | { service: true };

const MIGRATION = () => path.resolve(process.cwd(), 'db/migrations/004_identity_workspaces.sql');

/** Run fn in one transaction with the row-level-security scope set for that transaction only. */
export function scoped<T>(db: ReconDb, scope: Scope, fn: (q: Q) => Promise<T>): Promise<T> {
  return db.tx(async (q) => {
    if ('workspace' in scope) await q.query("SELECT set_config('app.workspace_id', $1, true)", [scope.workspace]);
    else if ('tenant' in scope) await q.query("SELECT set_config('app.tenant_id', $1, true)", [scope.tenant]);
    else await q.query("SELECT set_config('app.identity_scope', 'service', true)");
    return fn(q);
  });
}

/** Create the identity and workspace tables. Safe to run on every start. */
export async function migrateCoreDb(db: ReconDb): Promise<void> {
  await db.exec(fs.readFileSync(MIGRATION(), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/migrations/005_workspace_key.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/migrations/007_app_state.sql'), 'utf8'));
  // F-15: identity_audit (and audit_log when it shares this database) are append-only.
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/migrations/013_audit_append_only.sql'), 'utf8'));
  // Optional extra roles on an account (only an organisation's creator has one). Existing rows read as none.
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/migrations/015_identity_extra_roles.sql'), 'utf8'));
  // A role waiting for a second admin's approval (separation of duties). Existing rows read as none.
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/migrations/018_identity_pending_role.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/migrations/019_profile_erasure.sql'), 'utf8'));
  // Sealed evidence originals in PostgreSQL (survive redeploys); also in CORE_STORE_MIGRATIONS for the core pool.
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), 'db/migrations/023_evidence_originals_store.sql'), 'utf8'));
  // Not here: 016 and 017 alter claims_preview, the core store's table. They run with the store's own
  // migrations (CORE_STORE_MIGRATIONS in server/store.ts), straight after 001 creates the table.
}

/**
 * Opens the core database: DATABASE_URL in production, or a PGlite directory
 * for a local preview (CLAIMTRACE_DEV_PGLITE_DIR, refused on an insurer-data
 * host). Returns null when neither is set.
 */
export async function openCoreDb(env: NodeJS.ProcessEnv = process.env): Promise<ReconDb | null> {
  const db = await openReconciliationDb(env);
  if (!db) return null;
  try { await migrateCoreDb(db); }
  catch (e) {
    await db.close().catch(() => undefined);
    throw Error('CORE_DB_MIGRATION_FAILED: identity and workspace tables could not be created', { cause: e });
  }
  return db;
}
