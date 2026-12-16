// Phase 2 F-15: audit records cannot be changed or removed with the application's own database role.
// PGlite by default (the app role creates, and so owns, the tables, as on a hosted database).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/** A change must either be refused outright or touch no row at all; the record must survive either way. */
async function refusedOrNoOp(db: { query: (q: string) => Promise<{ affectedRows?: number }> }, sql: string) {
  try {
    const r = await db.query(sql);
    assert.equal(r.affectedRows ?? 0, 0, `${sql} changed rows`);
  } catch (e) {
    assert.match(String((e as Error).message), /AUDIT_APPEND_ONLY|permission|policy/i);
  }
}

const SQL = (f: string) => fs.readFileSync(path.resolve(process.cwd(), 'db/migrations', f), 'utf8');

async function appRoleDb() {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const lite = new PGlite({ extensions: { pgcrypto } });
  await lite.waitReady;
  await lite.exec('CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE ROLE ct_app NOLOGIN; GRANT ALL ON SCHEMA public TO ct_app; SET ROLE ct_app;');
  // The same order the server uses at start-up: store (001, 002, 006, 013) and core (004, 005, 007, 013).
  for (const f of ['001_initial_schema.sql', '002_evidence_originals.sql', '006_core_tables_rls.sql', '013_audit_append_only.sql',
    '004_identity_workspaces.sql', '005_workspace_key.sql', '007_app_state.sql', '013_audit_append_only.sql']) await lite.exec(SQL(f));
  return lite;
}

test('F-15 audit_log: the app role can add and read its own rows but cannot change, delete or empty them', async () => {
  const db = await appRoleDb();
  try {
    await db.exec("SELECT set_config('app.org_id', 'org_a', false)");
    await db.query("INSERT INTO org_config (org_id, org_name) VALUES ('org_a', 'Synthetic A')");
    await db.query("INSERT INTO audit_log (audit_id, org_id, actor_role, actor_id, action, object_type, object_id, details, created_at) VALUES ('aud_syn_1','org_a','claims_manager','usr_syn','claim.updated','claim','clm_syn','{}'::jsonb, now())");
    assert.equal((await db.query("SELECT action FROM audit_log")).rows.length, 1, 'insert and read still work');
    await refusedOrNoOp(db, "UPDATE audit_log SET action = 'edited'");
    await refusedOrNoOp(db, 'DELETE FROM audit_log');
    await assert.rejects(db.query('TRUNCATE audit_log'), /AUDIT_APPEND_ONLY/);
    assert.deepEqual((await db.query<{ action: string }>('SELECT action FROM audit_log')).rows.map((r) => r.action), ['claim.updated']);
    // Another organisation still cannot write into org_a's trail.
    await db.exec("SELECT set_config('app.org_id', 'org_b', false)");
    await db.query("INSERT INTO org_config (org_id, org_name) VALUES ('org_b', 'Synthetic B')");
    await assert.rejects(db.query("INSERT INTO audit_log (audit_id, org_id, actor_role, actor_id, action, object_type, object_id, details, created_at) VALUES ('aud_syn_2','org_a','x','x','x','x','x','{}'::jsonb, now())"), /row-level security|policy/i);
  } finally { await db.close(); }
});

test('F-15 identity_audit: no change survives, even in the service scope; emptying the table fails loudly', async () => {
  const db = await appRoleDb();
  try {
    await db.exec("SELECT set_config('app.identity_scope', 'service', false)");
    await db.query("INSERT INTO identity_audit (audit_id, tenant_id, actor_id, action, at) VALUES ('aud_syn_9','ten_a','usr_a','identity.login',now())");
    await refusedOrNoOp(db, "UPDATE identity_audit SET action = 'edited'");
    await refusedOrNoOp(db, 'DELETE FROM identity_audit');
    assert.deepEqual((await db.query<{ action: string }>('SELECT action FROM identity_audit')).rows.map((r) => r.action), ['identity.login']);
    await assert.rejects(db.query('TRUNCATE identity_audit'), /AUDIT_APPEND_ONLY/);
    assert.equal((await db.query('SELECT 1 FROM identity_audit')).rows.length, 1);
  } finally { await db.close(); }
});

test('F-15 the server applies the append-only file after the policies it would otherwise undo', () => {
  const store = fs.readFileSync('server/store.ts', 'utf8');
  const core = fs.readFileSync('server/coreDb.ts', 'utf8');
  assert.ok(store.indexOf('013_audit_append_only.sql') > store.indexOf('006_core_tables_rls.sql'), 'store: after 006');
  assert.ok(core.indexOf('013_audit_append_only.sql') > core.indexOf('004_identity_workspaces.sql'), 'core: after 004');
  // Safe to re-run on every start.
  assert.match(SQL('013_audit_append_only.sql'), /DROP TRIGGER IF EXISTS/);
});
