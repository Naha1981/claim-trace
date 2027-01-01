// PR #93 review, 15 Dec 2026: insurer mode now confirms at start-up that row-level security is forced on
// every tenant table. Runs the real catalogue query on PGlite (PostgreSQL) with all migrations applied.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertRowLevelSecurity, rlsGaps, type RlsRow } from './rlsStartupCheck';

async function migratedDb() {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.waitReady;
  await db.exec('CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE ROLE ct_app NOLOGIN; CREATE ROLE ct_service NOLOGIN; GRANT ALL ON SCHEMA public TO ct_app; SET ROLE ct_app;');
  const dir = path.resolve(process.cwd(), 'db/migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  return db;
}
const run = (db: { query: (s: string) => Promise<unknown> }) => (sql: string) => db.query(sql) as Promise<{ rows: RlsRow[] }>;

test('all migrations applied: every tenant table passes and the count is reported', async () => {
  const db = await migratedDb();
  try {
    const n = await assertRowLevelSecurity(run(db));
    assert.ok(n >= 20, `checked ${n} tenant tables`);
  } finally { await db.close(); }
});

test('a tenant table without forced row-level security stops the start-up, named', async () => {
  const db = await migratedDb();
  try {
    await db.exec('CREATE TABLE leak_a (id int, tenant_id text)');
    await db.exec('CREATE TABLE leak_b (id int, org_id text); ALTER TABLE leak_b ENABLE ROW LEVEL SECURITY; CREATE POLICY leak_b_scope ON leak_b USING (true)');
    await db.exec('CREATE TABLE leak_c (id int, tenant_id text); ALTER TABLE leak_c ENABLE ROW LEVEL SECURITY; ALTER TABLE leak_c FORCE ROW LEVEL SECURITY');
    await assert.rejects(assertRowLevelSecurity(run(db)), (e: Error) => {
      assert.match(e.message, /^INSURER_MODE_NOT_SAFE: per-insurer separation is not enforced on 3 tables/);
      assert.match(e.message, /leak_a \(row-level security is off, it has no tenant policy\)/);
      assert.match(e.message, /leak_b \(row-level security is not forced\)/);
      assert.match(e.message, /leak_c \(it has no tenant policy\)/);
      return true;
    });
  } finally { await db.close(); }
});

test('unclassified tables fail closed unless explicitly approved as non-tenant; an empty database is refused', async () => {
  const unclassified = { table_name: 'lookup', rls_on: false, rls_forced: false, has_policy: false, has_tenant_column: false };
  // Default: fail closed — a new table with no tenant policy/column is named, not skipped.
  assert.deepEqual(rlsGaps([unclassified]), [
    'lookup (unclassified: it has no tenant policy and no tenant column, and is not on the approved non-tenant table list)',
  ]);
  // Explicitly approved non-tenant tables (with a reason) are accepted.
  assert.deepEqual(rlsGaps([unclassified], { lookup: 'global reference data, reviewed 2026-12-24' }), []);
  await assert.rejects(assertRowLevelSecurity(async () => ({ rows: [] })), /no tenant tables were found/);
  // And through the full assertion: an unclassified table stops insurer start-up.
  const good = { table_name: 'claims_preview', rls_on: true, rls_forced: true, has_policy: true, has_tenant_column: true };
  await assert.rejects(
    assertRowLevelSecurity(async () => ({ rows: [good, unclassified] })),
    /per-insurer separation is not enforced on 1 table: lookup \(unclassified:/,
  );
});
