// SYNTHETIC DATA, no real people. Regression test for "relation claims_preview does not exist"
// (CI red since #106): migrateCoreDb ran 016 and 017, which alter claims_preview, on databases
// where the core store had never created that table. claims_preview belongs to the core store,
// so its columns are added by the store's own migrations, straight after 001 creates it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { migrateCoreDb } from './coreDb';
import { pgliteDb } from './reconciliation';
import { CORE_STORE_MIGRATIONS } from './store';

const DIR = path.resolve(process.cwd(), 'db/migrations');
const SQL = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');
const code = (sql: string) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');

test('migrateCoreDb works on a brand-new database that has no claims_preview, and is safe to run twice', async () => {
  const db = await pgliteDb();
  try {
    await migrateCoreDb(db);
    await migrateCoreDb(db);
  } finally { await db.close(); }
});

test('the core store migrations create claims_preview with every column the store writes, safe to run twice', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const lite = new PGlite({ extensions: { pgcrypto } });
  await lite.waitReady;
  try {
    await lite.exec('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    for (let run = 0; run < 2; run++) for (const file of CORE_STORE_MIGRATIONS) await lite.exec(SQL(file));
    const cols = await lite.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'claims_preview'",
    );
    const names = cols.rows.map((r) => r.column_name);
    for (const c of ['claim_id', 'org_id', 'routing_source', 'sample_book']) assert.ok(names.includes(c), `claims_preview.${c} missing`);
  } finally { await lite.close(); }
});

test('every migration that alters claims_preview runs with the store, after 001, and never from migrateCoreDb', () => {
  const coreDbSource = fs.readFileSync(path.resolve(process.cwd(), 'server/coreDb.ts'), 'utf8');
  const alters = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql') && /ALTER\s+TABLE\s+(IF\s+EXISTS\s+)?claims_preview\b/i.test(code(SQL(f))));
  assert.ok(alters.includes('016_claims_routing_source.sql') && alters.includes('017_claims_sample_book.sql'));
  const first = CORE_STORE_MIGRATIONS.indexOf('001_initial_schema.sql');
  assert.equal(first, 0, '001 creates claims_preview, so it runs first');
  for (const f of alters.filter((x) => x !== '001_initial_schema.sql')) {
    assert.ok(CORE_STORE_MIGRATIONS.indexOf(f) > first, `${f} alters claims_preview: add it to CORE_STORE_MIGRATIONS after 001`);
    assert.ok(!coreDbSource.includes(`'db/migrations/${f}'`), `${f} must not run from migrateCoreDb`);
  }
});
