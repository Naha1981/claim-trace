// SYNTHETIC DATA, no real people. Traffic-light routing in PostgreSQL
// (migration 011): each insurer workspace's routing is its own row behind
// FORCED row-level security. Colours and review decisions survive a restart or
// redeploy; one insurer's routing can never be read or written from another's
// scope; an unscoped connection sees nothing; a failed save keeps nothing.
//
// PGlite by default, as the app's own non-superuser role (a superuser would skip
// row-level security). With CT_TEST_PG_URL (a superuser URL, as in the CI
// postgres job) it runs on a real PostgreSQL server instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { ReconDb } from './reconciliation';
import { scoped } from './coreDb';
import { claimRoutingRoutes, initClaimRoutingStore, resetClaimRouting, disableClaimRoutingPersistence, claimRoutingState, assessmentPassesIdle, type ReviewItem } from './claimRouting';
import { claimDocuments } from '../src/lib/engine/routing/claimDocuments';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../db/seeds/syntheticData';

const SQL = (f: string) => fs.readFileSync(path.resolve(process.cwd(), 'db/migrations', f), 'utf8');

/** A fresh database used as the app's ordinary owning role. `fail` makes every transaction throw. */
async function ownedDb(): Promise<ReconDb & { fail: boolean }> {
  const realUrl = process.env.CT_TEST_PG_URL;
  let inner: ReconDb;
  if (realUrl) {
    const { Pool, Client } = await import('pg');
    const name = `ct_route_${process.pid}_${Date.now()}`;
    const admin = new Pool({ connectionString: realUrl, max: 1 });
    try {
      await admin.query(`CREATE DATABASE ${name}`);
      await admin.query("DO $$ BEGIN CREATE ROLE ct_app NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
    } finally { await admin.end(); }
    const url = new URL(realUrl); url.pathname = '/' + name;
    const client = new Client({ connectionString: url.toString() });
    await client.connect();
    await client.query('GRANT ALL ON SCHEMA public TO ct_app; SET ROLE ct_app;');
    inner = {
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
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite();
    await lite.waitReady;
    inner = {
      kind: 'pglite',
      query: (text, params) => lite.query(text, params as unknown[]) as never,
      exec: async (sql) => { await lite.exec(sql); },
      tx: (fn) => lite.transaction((t) => fn({ query: (text, params) => t.query(text, params as unknown[]) as never })),
      close: async () => { await lite.close(); },
    } as ReconDb;
    await inner.exec('CREATE ROLE ct_app NOLOGIN; GRANT ALL ON SCHEMA public TO ct_app; SET ROLE ct_app;');
  }
  // app_state (migration 007) exists on every database host; the routing store imports from it once.
  await inner.exec(SQL('007_app_state.sql'));
  const db = {
    fail: false,
    kind: inner.kind,
    query: (t: string, p?: unknown[]) => inner.query(t, p),
    exec: (sql: string) => inner.exec(sql),
    tx: <T>(fn: Parameters<ReconDb['tx']>[0]) => {
      if (db.fail) return Promise.reject(Object.assign(Error('connect ECONNREFUSED 10.0.0.9:5432'), { code: 'ECONNREFUSED' }));
      return inner.tx(fn) as Promise<T>;
    },
    close: () => inner.close(),
  } as ReconDb & { fail: boolean };
  return db;
}

const noFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-route-')), 'claim-routing.json');

/** One "server": the routing routes over the given store. Tenant ten_b maps to workspace ws_b. */
async function server() {
  const app = express();
  app.use(express.json());
  let ws = 'ws_a';
  app.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    const tenant = String(req.headers['x-test-tenant'] ?? 'ten_a');
    ws = tenant === 'ten_b' ? 'ws_b' : 'ws_a';
    if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: tenant, user_id: `usr_${role}`, email: `${role}@synthetic-insurer.test` } };
    next();
  });
  app.use('/r', claimRoutingRoutes({ workspace: () => ws, claims: () => structuredClone(SYNTHETIC_CLAIMS_PREVIEW), now: () => '2026-12-14T08:00:00.000Z', env: {} }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/r`;
  let k = 0;
  const call = async (method: string, p: string, role: string, body?: unknown, tenant = 'ten_a') => {
    const headers: Record<string, string> = { 'content-type': 'application/json', 'x-test-tenant': tenant, 'x-test-role': role };
    if (method !== 'GET') headers['idempotency-key'] = `db-k${++k}-${Date.now()}`;
    const res = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() as any };
  };
  return { call, close: () => srv.close() };
}

const redFor = (o: any, ref: string) => o.reviews.find((r: any) => r.claim_ref === ref && r.kind === ('red_pre_payout' satisfies ReviewItem['kind']));
const lights = (o: any) => Object.fromEntries(o.claims.map((c: any) => [c.claim_ref, c.light]));

test('a restart or redeploy keeps every colour, review and decision (read back from PostgreSQL)', async () => {
  const db = await ownedDb();
  const file = noFile();
  try {
    resetClaimRouting();
    await initClaimRoutingStore(db, file);
    const s1 = await server();
    // Wedge fix (27 Dec): the first read kicks the pass off the request path; the durable
    // state to restart from is the SETTLED one, so wait for the pass before restarting.
    await s1.call('GET', '/overview', 'claims_manager');
    await assessmentPassesIdle();
    const o1 = (await s1.call('GET', '/overview', 'claims_manager')).body;
    const red = redFor(o1, 'SYN-TL-09');
    assert.ok(red, 'scenario 9 has a red review');
    const d = await s1.call('POST', `/reviews/${red.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Policies belong to one family; confirmed on the synthetic file.', evidence_refs: [claimDocuments('SYN-TL-09')[0]!.evidence_ref] });
    assert.equal(d.status, 200);
    s1.close();
    assert.equal(fs.existsSync(file), false, 'nothing was written to a file');

    // Restart: the process memory is gone; only the database remains.
    resetClaimRouting(); disableClaimRoutingPersistence();
    await initClaimRoutingStore(db, file);
    assert.equal(claimRoutingState('ws_a').assessments.length, 0, 'memory really was empty after the restart');
    const s2 = await server();
    const o2 = (await s2.call('GET', '/overview', 'claims_manager')).body;
    assert.deepEqual(lights(o2), lights(o1), 'every colour is the same after the restart');
    assert.deepEqual(o2.metrics.counts, o1.metrics.counts);
    const after = redFor(o2, 'SYN-TL-09');
    assert.equal(after.review_id, red.review_id);
    assert.equal(after.status, 'disposed');
    assert.equal(after.outcome, 'clear_for_normal_processing');
    assert.equal(after.actions[0].by, 'usr_claims_manager', 'who decided is kept');
    assert.equal(o2.reviews.length, o1.reviews.length, 'no duplicate review was created on restart');
    assert.equal(claimRoutingState('ws_a').assessments.length, o1.claims.length, 'reassessing unchanged claims added nothing');
    s2.close();
  } finally { resetClaimRouting(); disableClaimRoutingPersistence(); await db.close(); }
});

test('row-level security: one insurer cannot read or write another insurer\'s routing; no scope sees nothing', async () => {
  const db = await ownedDb();
  try {
    resetClaimRouting();
    await initClaimRoutingStore(db, noFile());
    const s = await server();
    assert.equal((await s.call('GET', '/overview', 'claims_manager', undefined, 'ten_a')).status, 200);
    assert.equal((await s.call('GET', '/overview', 'claims_manager', undefined, 'ten_b')).status, 200);
    s.close();

    const forced = await db.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'claim_routing_state'");
    assert.deepEqual(forced.rows[0], { relrowsecurity: true, relforcerowsecurity: true }, 'row security is on and binds the owner too');

    const seen = (ws: string) => scoped(db, { workspace: ws }, async (q) => (await q.query<{ workspace_id: string }>('SELECT workspace_id FROM claim_routing_state ORDER BY 1')).rows.map((r) => r.workspace_id));
    assert.deepEqual(await seen('ws_a'), ['ws_a'], 'insurer A sees only its own row');
    assert.deepEqual(await seen('ws_b'), ['ws_b'], 'insurer B sees only its own row');

    const unscoped = await db.tx((q) => q.query<{ n: string }>('SELECT count(*)::text AS n FROM claim_routing_state'));
    assert.equal(unscoped.rows[0].n, '0', 'a connection that sets no workspace sees nothing');
    const service = await scoped(db, { service: true }, (q) => q.query<{ n: string }>('SELECT count(*)::text AS n FROM claim_routing_state'));
    assert.equal(service.rows[0].n, '0', 'there is no cross-insurer service view of routing');

    // Writes across the boundary: changed nothing, or refused outright.
    const upd = await scoped(db, { workspace: 'ws_a' }, (q) => q.query("UPDATE claim_routing_state SET state = '{}' WHERE workspace_id = 'ws_b' RETURNING 1"));
    assert.equal(upd.rows.length, 0, 'insurer A cannot change B\'s routing');
    const del = await scoped(db, { workspace: 'ws_a' }, (q) => q.query("DELETE FROM claim_routing_state WHERE workspace_id = 'ws_b' RETURNING 1"));
    assert.equal(del.rows.length, 0, 'insurer A cannot delete B\'s routing');
    await assert.rejects(scoped(db, { workspace: 'ws_a' }, (q) => q.query("INSERT INTO claim_routing_state (workspace_id, state, version) VALUES ('ws_c', '{}', 1)")), /row-level security|policy/i, 'insurer A cannot plant a row for someone else');
    await assert.rejects(db.tx((q) => q.query("INSERT INTO claim_routing_state (workspace_id, state, version) VALUES ('ws_c', '{}', 1)")), /row-level security|policy/i, 'an unscoped connection cannot write');
    assert.deepEqual(await seen('ws_b'), ['ws_b']);
    const b = await scoped(db, { workspace: 'ws_b' }, (q) => q.query<{ state: string }>('SELECT state FROM claim_routing_state'));
    assert.notEqual(b.rows[0].state, '{}', 'B\'s routing is intact');

    // Over HTTP too: A's review id is a plain 404 from B's workspace.
    const s2 = await server();
    const a = (await s2.call('GET', '/overview', 'claims_manager', undefined, 'ten_a')).body;
    const red = redFor(a, 'SYN-TL-04');
    const x = await s2.call('POST', `/reviews/${red.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Trying from the other insurer.' }, 'ten_b');
    assert.equal(x.status, 404);
    s2.close();
  } finally { resetClaimRouting(); disableClaimRoutingPersistence(); await db.close(); }
});

test('a change made by another server is read on the next request', async () => {
  const db = await ownedDb();
  try {
    resetClaimRouting();
    await initClaimRoutingStore(db, noFile());
    const s = await server();
    const c1 = (await s.call('GET', '/catalogue', 'claims_manager')).body;
    assert.equal(c1.catalogue.version, 2, 'step 3: catalogue v2 (H-03 living-person hold)');
    // "Another server" saves a newer catalogue version for this workspace.
    await scoped(db, { workspace: 'ws_a' }, async (q) => {
      const r = await q.query<{ state: string }>('SELECT state FROM claim_routing_state');
      const snap = r.rows.length ? JSON.parse(r.rows[0].state) : null;
      if (!snap) {
        const fresh = { version: 1, seq: 0, space: { ...claimRoutingState('ws_a'), catalogue: { ...claimRoutingState('ws_a').catalogue, version: 7 } } };
        await q.query('INSERT INTO claim_routing_state (workspace_id, state, version) VALUES ($1, $2, 1)', ['ws_a', JSON.stringify(fresh)]);
      } else {
        snap.space.catalogue.version = 7;
        await q.query('UPDATE claim_routing_state SET state = $1, version = version + 1', [JSON.stringify(snap)]);
      }
    });
    const c2 = (await s.call('GET', '/catalogue', 'claims_manager')).body;
    assert.equal(c2.catalogue.version, 7);
    s.close();
  } finally { resetClaimRouting(); disableClaimRoutingPersistence(); await db.close(); }
});

test('when the database cannot save, the request fails with 503 and nothing is kept', async () => {
  const db = await ownedDb();
  try {
    resetClaimRouting();
    await initClaimRoutingStore(db, noFile());
    const s = await server();
    await s.call('GET', '/overview', 'claims_manager');
    await assessmentPassesIdle();
    const o = (await s.call('GET', '/overview', 'claims_manager')).body;
    const red = redFor(o, 'SYN-TL-04');
    db.fail = true;
    const errs: string[] = []; const orig = console.error; console.error = (m: string) => { errs.push(String(m)); };
    let r;
    try { r = await s.call('POST', `/reviews/${red.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Cleared while the database is down.', evidence_refs: [claimDocuments('SYN-TL-09')[0]!.evidence_ref] }); }
    finally { console.error = orig; }
    assert.equal(r.status, 503);
    assert.equal(r.body.error.code, 'ROUTING_STORE_UNAVAILABLE');
    assert.doesNotMatch(JSON.stringify(r.body) + errs.join(' '), /10\.0\.0\.9|5432/, 'no connection details in the response or the log');
    db.fail = false;
    const after = (await s.call('GET', '/overview', 'claims_manager')).body;
    assert.equal(redFor(after, 'SYN-TL-04').status, 'awaiting_review', 'the unsaved clearance was not kept');
    s.close();
  } finally { resetClaimRouting(); disableClaimRoutingPersistence(); await db.close(); }
});

test('routing saved earlier in one shared blob is split into one row per insurer, once', async () => {
  for (const from of ['file', 'app_state'] as const) {
    const db = await ownedDb();
    const file = noFile();
    try {
      const blob = JSON.stringify({ version: 1, seq: 40, spaces: [
        ['ws_a', { ...claimRoutingState('none'), catalogue: { ...claimRoutingState('none').catalogue, version: 3 } }],
        ['ws_b', { ...claimRoutingState('none'), catalogue: { ...claimRoutingState('none').catalogue, version: 5 } }],
      ] });
      if (from === 'file') fs.writeFileSync(file, blob);
      else await scoped(db, { service: true }, (q) => q.query("INSERT INTO app_state (name, state, version) VALUES ('claim-routing', $1, 1)", [blob]));
      resetClaimRouting();
      const out = await initClaimRoutingStore(db, file);
      assert.equal(out.imported, 2, from);
      const versionIn = (ws: string) => scoped(db, { workspace: ws }, async (q) => (await q.query<{ workspace_id: string; state: string }>('SELECT workspace_id, state FROM claim_routing_state')).rows.map((r) => [r.workspace_id, JSON.parse(r.state).space.catalogue.version]));
      assert.deepEqual(await versionIn('ws_a'), [['ws_a', 3]]);
      assert.deepEqual(await versionIn('ws_b'), [['ws_b', 5]]);
      if (from === 'file') {
        assert.equal(fs.existsSync(file), false); assert.equal(fs.existsSync(`${file}.imported`), true, 'the old file is kept as a backup and never read again');
      } else {
        const names = await scoped(db, { service: true }, (q) => q.query<{ name: string }>('SELECT name FROM app_state ORDER BY 1'));
        assert.deepEqual(names.rows.map((r) => r.name), ['claim-routing-imported'], 'the shared row is retired, not read again');
      }
      // A second start imports nothing and changes nothing.
      resetClaimRouting();
      assert.equal((await initClaimRoutingStore(db, file)).imported, 0);
      const s = await server();
      assert.equal((await s.call('GET', '/catalogue', 'claims_manager', undefined, 'ten_b')).body.catalogue.version, 5);
      s.close();
    } finally { resetClaimRouting(); disableClaimRoutingPersistence(); await db.close(); }
  }
});
