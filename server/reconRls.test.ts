// SYNTHETIC DATA, no real people. The reconciliation tables (frozen intake records and the personal
// values kept beside them) refuse another insurer's rows in the database itself, not only in the
// application's queries (db/migrations/012_recon_rls.sql). Run as an ordinary app role: a superuser
// skips row-level security, so the test would prove nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pgliteDb, ReconStore, type ReconDb } from './reconciliation';
import { intakeFromRow } from '../src/lib/engine/intakeReconciliation';

const SQL = (f: string) => fs.readFileSync(path.resolve(process.cwd(), 'db/migrations', f), 'utf8');
const OWN = `GRANT USAGE ON SCHEMA public TO ct_app;
  ALTER TABLE recon_events OWNER TO ct_app; ALTER TABLE recon_personal_values OWNER TO ct_app;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ct_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ct_app;`;

async function appDb(withRls: boolean): Promise<ReconDb> {
  const db = await pgliteDb();
  await db.exec(SQL('003_reconciliation.sql'));
  if (withRls) await db.exec(SQL('012_recon_rls.sql'));
  await db.exec(`CREATE ROLE ct_app NOLOGIN; ${OWN} SET ROLE ct_app;`);
  return db;
}

const draft = (ref: string, name: string) => ({
  claim_ref: ref, kind: 'intake_captured' as const, actor_id: 'usr_syn', actor_role: 'claims_manager',
  payload: intakeFromRow({ claim_ref: ref, amount_zar: '45000', report_date: '2026-11-02', claimant_name: name, beneficiary_name: name, bank_account: '000111222333' } as never, { source_file: 'syn.csv', fallback_source: 'portal' }),
});

async function seed(db: ReconDb) {
  const store = new ReconStore(db, () => new Date('2026-12-14T08:00:00Z'));
  await store.append('ten_syn_a', 'uploaded', [draft('SYN-A-1', 'Synthetic Person A')]);
  await store.append('ten_syn_b', 'uploaded', [draft('SYN-B-1', 'Synthetic Person B')]);
  return store;
}

test('each insurer reads only its own frozen intake records and personal values, through the store', async () => {
  const db = await appDb(true);
  try {
    const store = await seed(db);
    assert.deepEqual((await store.events('ten_syn_a')).map((e) => e.case_ref), ['SYN-A-1']);
    assert.deepEqual((await store.events('ten_syn_b')).map((e) => e.case_ref), ['SYN-B-1']);
    const a = await store.personalValues('ten_syn_a');
    assert.ok(a.size > 0, 'insurer A has its personal values');
    assert.equal([...a.values()].some((v) => String(v.value).includes('Person B')), false);
  } finally { await db.close(); }
});

test('the database refuses another insurer\'s rows even when a query forgets the tenant filter', async () => {
  const db = await appDb(true);
  try {
    await seed(db);
    // No insurer set: nothing at all.
    assert.equal((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM recon_events')).rows[0].n, 0);
    assert.equal((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM recon_personal_values')).rows[0].n, 0);
    // Insurer A set, query with no WHERE clause: only A's rows.
    const seen = await db.tx(async (q) => {
      await q.query("SELECT set_config('app.tenant_id', 'ten_syn_a', true)");
      return {
        events: (await q.query<{ tenant_id: string }>('SELECT tenant_id FROM recon_events')).rows.map((r) => r.tenant_id),
        values: (await q.query<{ tenant_id: string }>('SELECT tenant_id FROM recon_personal_values')).rows.map((r) => r.tenant_id),
      };
    });
    assert.deepEqual([...new Set(seen.events)], ['ten_syn_a']);
    assert.deepEqual([...new Set(seen.values)], ['ten_syn_a']);
    // Insurer A cannot write a row in insurer B's name.
    await assert.rejects(db.tx(async (q) => {
      await q.query("SELECT set_config('app.tenant_id', 'ten_syn_a', true)");
      await q.query("INSERT INTO recon_personal_values (tenant_id, value_ref, claim_ref, field, part, value, salt, created_at, created_by, retain_until) VALUES ('ten_syn_b','ref_x','SYN-B-1','insured_name','full','x','s',now(),'usr',now())");
    }), /row-level security/);
  } finally { await db.close(); }
});

test('the retention sweep still erases expired personal values for every insurer', async () => {
  const db = await appDb(true);
  try {
    await seed(db);
    const later = new ReconStore(db, () => new Date('2040-01-01T00:00:00Z'));
    const erased = await later.purgeExpired();
    assert.ok(erased >= 2, `both insurers' expired values erased (got ${erased})`);
    for (const t of ['ten_syn_a', 'ten_syn_b']) for (const v of (await later.personalValues(t)).values()) assert.equal(v.value, null);
  } finally { await db.close(); }
});

test('without migration 012 the same forgetful query would see both insurers (what this migration fixes)', async () => {
  const db = await appDb(false);
  try {
    await seed(db);
    const tenants = (await db.query<{ tenant_id: string }>('SELECT DISTINCT tenant_id FROM recon_events ORDER BY 1')).rows.map((r) => r.tenant_id);
    assert.deepEqual(tenants, ['ten_syn_a', 'ten_syn_b']);
  } finally { await db.close(); }
});
