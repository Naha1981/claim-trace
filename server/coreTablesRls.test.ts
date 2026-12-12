import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ReconDb } from './reconciliation';

// Migration 006: row-level security on the core tables from 001 now binds the
// app role that owns them. PGlite by default; with CT_TEST_PG_URL (a superuser
// URL, as in the CI postgres job) it runs on a real PostgreSQL server, as an
// ordinary owning role, because a superuser would skip row-level security.

const SQL = (f: string) => fs.readFileSync(path.resolve(process.cwd(), 'db/migrations', f), 'utf8');
const TABLES = ['org_config', 'users', 'data_sources', 'evidence_items', 'loss_register', 'decisions', 'ledger_entries', 'consent_policies', 'claims_preview', 'audit_log'];

async function ownedDb(): Promise<ReconDb> {
  const realUrl = process.env.CT_TEST_PG_URL;
  if (realUrl) {
    const { Pool } = await import('pg');
    const name = `ct_rls_${process.pid}_${Date.now()}`;
    const admin = new Pool({ connectionString: realUrl, max: 1 });
    try {
      await admin.query(`CREATE DATABASE ${name}`);
      await admin.query("DO $$ BEGIN CREATE ROLE ct_app NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
    } finally { await admin.end(); }
    const url = new URL(realUrl); url.pathname = '/' + name;
    // One dedicated connection: a pool drops a connection after a refused query and
    // the replacement would be the superuser, which skips row-level security.
    const { Client } = await import('pg');
    const client = new Client({ connectionString: url.toString() });
    await client.connect();
    await client.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto; GRANT ALL ON SCHEMA public TO ct_app; SET ROLE ct_app;`);
    const db: ReconDb = {
      kind: 'postgres',
      query: (text, params) => client.query(text, params as unknown[]) as never,
      exec: async (sql) => { await client.query(sql); },
      tx: async (fn) => { await client.query('BEGIN'); try { const out = await fn({ query: (t, p) => client.query(t, p as unknown[]) as never }); await client.query('COMMIT'); return out; } catch (e) { await client.query('ROLLBACK'); throw e; } },
      close: async () => {
      await client.end();
      const drop = new Pool({ connectionString: realUrl, max: 1 });
      try { await drop.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); } finally { await drop.end(); }
      },
    };
    return db;
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const lite = new PGlite({ extensions: { pgcrypto } });
  await lite.waitReady;
  const db: ReconDb = {
    kind: 'pglite',
    query: (text, params) => lite.query(text, params as unknown[]) as never,
    exec: async (sql) => { await lite.exec(sql); },
    tx: (fn) => lite.transaction((t) => fn({ query: (text, params) => t.query(text, params as unknown[]) as never })),
    close: async () => { await lite.close(); },
  } as ReconDb;
  // The extension is installed by an administrator; the app role then creates
  // (and so owns) the tables, as on a hosted database.
  await db.exec('CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE ROLE ct_app NOLOGIN; GRANT ALL ON SCHEMA public TO ct_app; SET ROLE ct_app;');
  return db;
}

async function migrated(): Promise<ReconDb> {
  const db = await ownedDb();
  await db.exec(SQL('001_initial_schema.sql'));
  await db.exec(SQL('002_evidence_originals.sql'));
  await db.exec(SQL('006_core_tables_rls.sql'));
  const who = await db.query<{ u: string; su: boolean }>("SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su");
  assert.equal(who.rows[0].u, 'ct_app'); assert.equal(who.rows[0].su, false);
  return db;
}

const asOrg = (org: string) => `SELECT set_config('app.org_id', '${org}', false)`;
const count = async (db: ReconDb, t: string) => Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${t}`)).rows[0].n);

test('every core table is FORCEd with an org policy, so the owning app role is bound too', async () => {
  const db = await migrated();
  try {
    const r = await db.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ANY($1)`, [TABLES]);
    assert.equal(r.rows.length, TABLES.length);
    for (const row of r.rows) {
      assert.equal(row.relrowsecurity, true, `${row.relname} has RLS on`);
      assert.equal(row.relforcerowsecurity, true, `${row.relname} binds the owner`);
    }
    const p = await db.query<{ tablename: string }>(`SELECT tablename FROM pg_policies WHERE policyname LIKE '%_org_scope'`);
    assert.deepEqual(p.rows.map((x) => x.tablename).sort(), [...TABLES].sort());
    // Safe to run on every start.
    await db.exec(SQL('006_core_tables_rls.sql'));
  } finally { await db.close(); }
});

test('no organisation set: nothing is visible and nothing can be written; one organisation never sees another', async () => {
  const db = await migrated();
  try {
    for (const org of ['org_a', 'org_b']) {
      await db.exec(asOrg(org));
      await db.query('INSERT INTO org_config (org_id, org_name) VALUES ($1, $2)', [org, org.toUpperCase()]);
      await db.query(`INSERT INTO users (user_id, org_id, display_name, role) VALUES ($1, $2, 'Synthetic reviewer', 'head_of_forensics')`, ['u_' + org, org]);
    }
    await db.exec(asOrg('org_a'));
    assert.equal(await count(db, 'org_config'), 1);
    assert.deepEqual((await db.query<{ user_id: string }>('SELECT user_id FROM users')).rows.map((r) => r.user_id), ['u_org_a']);
    // Asking for the other organisation by id returns nothing.
    assert.equal((await db.query('SELECT * FROM users WHERE org_id = $1', ['org_b'])).rows.length, 0);
    // Writing into the other organisation is refused by the database, not the app.
    await assert.rejects(db.query(`INSERT INTO users (user_id, org_id, display_name, role) VALUES ('u_x', 'org_b', 'X', 'underwriter')`), /row-level security/);
    const moved = await db.query(`UPDATE users SET org_id = 'org_b' WHERE user_id = 'u_org_a'`).catch((e: Error) => e);
    assert.ok(moved instanceof Error && /row-level security/.test(moved.message), 'cannot move a row into another organisation');

    await db.exec("SELECT set_config('app.org_id', '', false)");
    for (const t of TABLES) assert.equal(await count(db, t), 0, `${t} hidden without an organisation`);
    await assert.rejects(db.query(`INSERT INTO org_config (org_id, org_name) VALUES ('org_c', 'C')`), /row-level security/);
  } finally { await db.close(); }
});
