// SYNTHETIC DATA, no real people. Uploading claims into the PostgreSQL-backed
// core store (DATABASE_URL). This used to refuse with "Upload storage is
// local-store only in this build". The rows now go into claims_preview in one
// transaction, under the core tables' row-level security (006), before memory
// shows them; a failed write keeps nothing.
//
// The store's pool is pointed at PGlite carrying the store's real migrations, the same
// list a server runs at start-up (CORE_STORE_MIGRATIONS), as an ordinary owning role, so wrong columns, types or a missing org binding
// fail here exactly as they would on the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NahaShieldStore, CORE_STORE_MIGRATIONS } from './store';
import { EvidenceOriginals } from './evidenceOriginals';
import { DEFAULT_ORG_ID } from '../db/seeds/syntheticData';
import type { ClaimPreviewRecord } from '../src/lib/engine/types';

const SQL = (f: string) => fs.readFileSync(path.resolve(process.cwd(), 'db/migrations', f), 'utf8');

async function liteWithCoreTables() {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const lite = new PGlite({ extensions: { pgcrypto } });
  await lite.waitReady;
  await lite.exec('CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE ROLE ct_app NOLOGIN; GRANT ALL ON SCHEMA public TO ct_app; SET ROLE ct_app;');
  for (const file of CORE_STORE_MIGRATIONS) await lite.exec(SQL(file));
  // The store's pool binds every connection to its organisation at start-up.
  await lite.query("SELECT set_config('app.org_id', $1, false)", [DEFAULT_ORG_ID]);
  await lite.query('INSERT INTO org_config (org_id, org_name, residency_region) VALUES ($1, $2, $3)', [DEFAULT_ORG_ID, 'Synthetic org', 'synthetic']);
  const q = (text: string, params?: unknown[]) => lite.query(text, params as unknown[]);
  const pool = { query: q, connect: async () => ({ query: q, release: () => undefined }) };
  return { lite, pool };
}

async function storeOver(pool: unknown) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-upload-pg-'));
  const store = new NahaShieldStore(); // the shared store: the only one that runs on the DATABASE_URL pool
  (store as any).stateFile = path.join(root, 'state.json');
  (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
  await store.init();
  (store as any).pool = pool;
  return { store, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

const claim = (id: string, amount: number): ClaimPreviewRecord => ({
  claim_id: id, policy_ref: `POL-${id}`, deceased_alias: 'Synthetic Person', submitted_at: '2026-12-14T08:00:00.000Z',
  death_to_reg_days: 0, inception_to_death_days: 999, bi1663_box24_word_of_mouth: false, living_person_signal: false,
  dha_office_outlier: false, certifier_cluster_id: null, parlour_name: '', voluntary_parlour_elected: false,
  avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: amount, has_dispute_notice: false,
  dispute_opened_at: null, dispute_reason: null, status: 'UPLOADED_SAMPLE',
});

test('upload on the PostgreSQL store writes the claims to claims_preview, then shows them', async () => {
  const { lite, pool } = await liteWithCoreTables();
  const { store, cleanup } = await storeOver(pool);
  try {
    await store.addUploadedClaims({ claims: [claim('UPL-PG-1', 1500), claim('UPL-PG-2', 2500.5)], ledger: [], actor_role: 'insurer_admin', actor_id: 'usr_admin', file_name: 'synthetic.csv' });
    const rows = await lite.query<{ claim_id: string; org_id: string; claim_amount: string }>('SELECT claim_id, org_id, claim_amount::text FROM claims_preview ORDER BY claim_id');
    assert.deepEqual(rows.rows.map((r) => [r.claim_id, r.org_id]), [['UPL-PG-1', DEFAULT_ORG_ID], ['UPL-PG-2', DEFAULT_ORG_ID]]);
    assert.equal(Number(rows.rows[1].claim_amount), 2500.5);
    const ids = store.getSnapshot().claims_preview.map((c) => c.claim_id);
    assert.ok(ids.includes('UPL-PG-1') && ids.includes('UPL-PG-2'));
    const audit = await lite.query<{ action: string }>("SELECT action FROM audit_log WHERE action = 'UPLOAD_STORED_SAMPLE'");
    assert.equal(audit.rows.length, 1, 'the upload is on the audit log');
  } finally { cleanup(); await lite.close(); }
});

test('a failed database write keeps nothing: no rows, nothing new in memory', async () => {
  const { lite, pool } = await liteWithCoreTables();
  const { store, cleanup } = await storeOver(pool);
  try {
    await store.addUploadedClaims({ claims: [claim('UPL-PG-1', 100)], ledger: [], actor_role: 'insurer_admin', actor_id: 'usr_admin', file_name: 'a.csv' });
    const before = store.getSnapshot().claims_preview.length;
    // The second claim collides with the first upload: the whole file is rolled back.
    await assert.rejects(store.addUploadedClaims({ claims: [claim('UPL-PG-3', 300), claim('UPL-PG-1', 100)], ledger: [], actor_role: 'insurer_admin', actor_id: 'usr_admin', file_name: 'b.csv' }));
    const rows = await lite.query<{ claim_id: string }>('SELECT claim_id FROM claims_preview ORDER BY claim_id');
    assert.deepEqual(rows.rows.map((r) => r.claim_id), ['UPL-PG-1'], 'UPL-PG-3 was rolled back with the failed row');
    assert.equal(store.getSnapshot().claims_preview.length, before);
    assert.ok(!store.getSnapshot().claims_preview.some((c) => c.claim_id === 'UPL-PG-3'));
  } finally { cleanup(); await lite.close(); }
});

test('row-level security still binds the upload: a connection for another organisation sees none of it', async () => {
  const { lite, pool } = await liteWithCoreTables();
  const { store, cleanup } = await storeOver(pool);
  try {
    await store.addUploadedClaims({ claims: [claim('UPL-PG-9', 900)], ledger: [], actor_role: 'insurer_admin', actor_id: 'usr_admin', file_name: 'c.csv' });
    await lite.query("SELECT set_config('app.org_id', 'org_someone_else', false)");
    const other = await lite.query<{ n: string }>('SELECT count(*)::text AS n FROM claims_preview');
    assert.equal(other.rows[0].n, '0');
  } finally { cleanup(); await lite.close(); }
});
