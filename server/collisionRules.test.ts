import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { requireAuth, signToken } from './auth';
import type { SpecRole } from './rbacMatrix';
import { pgDb, pgliteDb, freezeUploadIntake, ReconStore, type ReconDb } from './reconciliation';
import { scoped } from './coreDb';
import { uploadStoreRoutes, type StoreLike } from './uploadStore';
import { PartyStore, captureUploadParties } from './partyCards';
import { CollisionStore, collisionRoutes, captureUploadFacts, startCollisionRules, type ClaimLane, type RunSummary, type StoredLead } from './collisionRules';
import { buildCollisionSample, collisionSampleCsv } from '../src/lib/engine/collisionRulesSample';
import { ingestCsvText } from '../src/lib/engine/claimsFileIngest';
import { parseCsv } from '../src/lib/engine/leakageEngine';
import { incidentControlRoutes, resetIncidentStore } from './incidentControl';

// Collision rules end to end: stored book -> rules -> lead_flag -> API, run as
// an ordinary app role so forced row-level security applies. PGlite by
// default; CT_TEST_PG_URL (a superuser URL, as in the CI postgres job) runs it
// against a real PostgreSQL server.

const env = { NAHASHIELD_AUTH_SECRET: 'network-test-secret-0123456789abcdef' } as NodeJS.ProcessEnv;
const tok = (tenant_id: string, role: string) =>
  'Bearer ' + signToken({ user_id: `usr_${role}_${tenant_id}`, email: `${role}@${tenant_id}.test`, role: role as SpecRole, tenant_id }, env.NAHASHIELD_AUTH_SECRET!);
const ADMIN_A = tok('ten_na', 'insurer_admin');
const INV_A = tok('ten_na', 'investigator');
const FIN_A = tok('ten_na', 'finance');
const EXEC_A = tok('ten_na', 'executive');
const ADMIN_B = tok('ten_nb', 'insurer_admin');

const SQL = (f: string) => fs.readFileSync(path.resolve(process.cwd(), 'db/migrations', f), 'utf8');
const TABLES = ['party_token_key', 'party', 'claim_party', 'party_verification', 'party_view_log', 'claim_fact', 'collision_rule_config', 'lead_flag', 'lead_flag_event'];
const OWN = `GRANT USAGE ON SCHEMA public TO ct_app;
  ${TABLES.map((t) => `ALTER TABLE ${t} OWNER TO ct_app;`).join('\n')}
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ct_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ct_app;`;
const MIGRATIONS = ['003_reconciliation.sql', '008_party_cards.sql', '009_collision_rules.sql', '010_network_rules_k_l.sql', '014_network_rule_m.sql'];

async function appDb(): Promise<ReconDb> {
  const realUrl = process.env.CT_TEST_PG_URL;
  if (realUrl) {
    const { Pool } = await import('pg');
    const name = `ct_net_${process.pid}_${Date.now() % 100000}`;
    const admin = new Pool({ connectionString: realUrl, max: 1 });
    try {
      await admin.query(`CREATE DATABASE ${name}`);
      await admin.query("DO $$ BEGIN CREATE ROLE ct_app NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
    } finally { await admin.end(); }
    const url = new URL(realUrl); url.pathname = '/' + name;
    const setup = pgDb(new Pool({ connectionString: url.toString(), max: 1 }));
    try { for (const m of MIGRATIONS) await setup.exec(SQL(m)); await setup.exec(OWN); } finally { await setup.close(); }
    const pool = new Pool({ connectionString: url.toString(), max: 4 });
    pool.on('connect', (client) => { void client.query('SET ROLE ct_app'); });
    const db = pgDb(pool);
    const close = db.close.bind(db);
    db.close = async () => {
      await close();
      const drop = new Pool({ connectionString: realUrl, max: 1 });
      try { await drop.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); } finally { await drop.end(); }
    };
    return db;
  }
  const db = await pgliteDb();
  for (const m of MIGRATIONS) await db.exec(SQL(m));
  await db.exec(`CREATE ROLE ct_app NOLOGIN; ${OWN} SET ROLE ct_app;`);
  return db;
}

const sample = buildCollisionSample();
let db: ReconDb;
let parties: PartyStore;
let network: CollisionStore;
let base = '';
let server: import('node:http').Server;
let clock = new Date('2026-12-12T08:00:00Z');
const responses: string[] = [];

/** Loads the sample book the way an upload does (store-file stops at 500 rows; the book has about 900). */
async function loadBook(tenant: string) {
  const { rows } = ingestCsvText(collisionSampleCsv(sample), 'net-sample.csv', parseCsv);
  const u = { file_name: 'net-sample.csv', rows, refs: new Set(rows.map((r) => String(r.claim_ref))) };
  await captureUploadParties(parties, { tenant, actor: 'loader@test' }, u);
  return captureUploadFacts(network, { tenant, actor: 'loader@test' }, u);
}

before(async () => {
  db = await appDb();
  parties = new PartyStore(db, { retentionDays: 30, now: () => clock });
  network = new CollisionStore(db, parties, { retentionDays: 30, now: () => clock });
  const recon = new ReconStore(db);
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 10_000, standardHeaders: 'draft-8', legacyHeaders: false }), requireAuth(env));
  const local: StoreLike = { getSnapshot: () => ({ claims_preview: [] as never, ledger_entries: [] }), addUploadedClaims: async () => undefined };
  app.use('/api/intake', uploadStoreRoutes(() => local, () => true, async (who, u) => {
    const r = await freezeUploadIntake(recon, who, u);
    await captureUploadParties(parties, who, u);
    await captureUploadFacts(network, who, u);
    return r;
  }));
  app.use('/api/network', collisionRoutes({ getStore: () => network, loginOn: () => true }));
  app.use('/api/network-off', collisionRoutes({ getStore: () => null, loginOn: () => true, unavailable: () => 'database_not_ready' }));
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const facts = await loadBook('ten_na');
  assert.equal(facts, sample.rows.length);
});

after(async () => {
  server?.close();
  await db?.close();
});

async function call(method: string, p: string, auth: string | null, body?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (auth) headers.authorization = auth;
  const res = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  responses.push(text);
  return { status: res.status, json: text ? JSON.parse(text) : null };
}
const lane = async (ref: string, auth = ADMIN_A) => (await call('GET', `/api/network/claims/${encodeURIComponent(ref)}`, auth)).json as ClaimLane;
const leads = async (auth = ADMIN_A, q = '') => (await call('GET', `/api/network/leads${q}`, auth)).json as { leads: StoredLead[]; can_review: boolean; can_run: boolean; can_configure: boolean };

test('a run over the stored book finds every planted pattern and holds only rules a and d', async () => {
  const r = await call('POST', '/api/network/run', INV_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const s = r.json as RunSummary;
  assert.equal(s.claims, sample.rows.length);
  assert.equal(s.new_leads, s.leads);
  const list = (await leads()).leads;
  const allPlanted = new Set(Object.values(sample.planted).flat());
  for (const l of list) assert.ok(l.claim_refs.every((c) => allPlanted.has(c)), `unexpected lead ${l.pattern}`);
  for (const rule of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'j', 'k', 'l', 'm']) assert.ok(list.some((l) => l.rule === rule), `rule ${rule} raised its planted lead from the stored book`);
  assert.deepEqual(list.filter((l) => l.hold).map((l) => l.rule).sort(), ['a', 'd']);
  assert.equal(s.held_claims, sample.planted.a.length + sample.planted.d.length);
  for (const l of list) {
    assert.equal(l.thresholds, 'illustrative');
    assert.equal(l.status, 'open');
    assert.ok(l.innocent.length > 20 && l.measure.baseline.length > 5);
    assert.ok(l.matched.every((m) => /^columns? /.test(m.source)), 'matched fields name their column');
  }
});

test('a held claim shows the hold and its reason; every other claim stays in the 4-hour lane', async () => {
  const held = await lane(sample.planted.d[0]);
  assert.equal(held.lane, 'hold');
  assert.match(held.hold_reasons[0], /bank account/);
  const rate = await lane(sample.planted.b[0]);
  assert.equal(rate.lane, 'in_lane', 'a rate lead never holds the payment');
  assert.ok(rate.leads.some((l) => l.rule === 'b'));
});

test('a restart after rule m leads exist keeps the network rules on (start-up migrations only widen the rule letters)', async () => {
  const m = await scoped(db, { tenant: 'ten_na' }, (q) => q.query<{ n: string }>("SELECT count(*) AS n FROM lead_flag WHERE rule = 'm'"));
  assert.ok(Number(m.rows[0].n) > 0, 'fixture holds a rule m lead');
  // What every server start runs (CollisionStore.init), as the schema owner like the production app
  // user; then back to the ordinary app role. One string, so it runs on one connection.
  const startup = () => db.exec(`RESET ROLE;\n${SQL('009_collision_rules.sql')}\n${SQL('010_network_rules_k_l.sql')}\n${SQL('014_network_rule_m.sql')}\nSET ROLE ct_app;`);
  await startup();
  await startup(); // and a second restart
  const def = await db.query<{ d: string }>("SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'lead_flag_rule_check'");
  assert.match(def.rows[0].d, /a-hj-m/, 'rule m still allowed');
  assert.ok((await lane(sample.planted.m[0], INV_A)).leads.some((l) => l.rule === 'm'));
});

test('Phase 2 F-22: a claim number that is not in the book is "not checked yet", never "in the 4-hour lane"', async () => {
  const unknown = await lane('CLM-NOT-IN-BOOK-0001', INV_A);
  assert.equal(unknown.lane, 'not_assessed');
  assert.deepEqual(unknown.leads, []);
  // A stored claim with no leads is still reported as in the lane: the rules did look at it.
  const stored = await scoped(db, { tenant: 'ten_na' }, (q) => q.query<{ claim_ref: string }>('SELECT claim_ref FROM claim_fact WHERE tenant_id = $1 AND NOT (claim_ref = ANY(SELECT unnest(claim_refs) FROM lead_flag WHERE tenant_id = $1)) LIMIT 1', ['ten_na']));
  assert.ok(stored.rows.length, 'fixture has a stored claim with no lead');
  assert.equal((await lane(stored.rows[0].claim_ref, INV_A)).lane, 'in_lane');
});

test('false positive: innocent controls are not held and raise no lead for their rule', async () => {
  for (const [rule, refs] of Object.entries(sample.controls)) {
    for (const ref of refs.slice(0, 3)) {
      const v = await lane(ref);
      assert.equal(v.lane, 'in_lane', `${rule} control ${ref}`);
      assert.ok(!v.leads.some((l) => l.rule === rule), `${rule} control ${ref} raised no ${rule} lead`);
    }
  }
});

test('readers see masks and labels only: no ID numbers, account digits or names', async () => {
  const fin = await leads(FIN_A);
  assert.equal(fin.can_review, false);
  assert.equal(fin.can_run, false);
  const text = JSON.stringify(fin) + JSON.stringify(await leads(ADMIN_A));
  assert.ok(!text.includes('6200999991'), 'no full bank account');
  for (const row of sample.rows.slice(-200)) {
    assert.ok(!text.includes(String(row.insured_id)), 'no ID numbers');
    if (row.claimant_name) assert.ok(!text.includes(String(row.claimant_name)), 'no claimant names');
  }
  assert.equal((await call('GET', '/api/network/leads', EXEC_A)).status, 403, 'executive has no access');
});

test('marking a lead explained releases the hold, keeps the history and needs a note', async () => {
  const d = (await leads()).leads.find((l) => l.rule === 'd')!;
  assert.equal((await call('POST', `/api/network/leads/${d.lead_id}/status`, FIN_A, { status: 'explained', note: 'checked' })).status, 403);
  assert.equal((await call('POST', `/api/network/leads/${d.lead_id}/status`, INV_A, { status: 'explained', note: '' })).status, 400);
  assert.equal((await call('POST', `/api/network/leads/${d.lead_id}/status`, INV_A, { status: 'closed', note: 'no such status' })).status, 400);
  const look = await call('POST', `/api/network/leads/${d.lead_id}/status`, INV_A, { status: 'looking', note: 'Calling the account holder' });
  assert.equal(look.status, 200);
  assert.equal((await lane(sample.planted.d[0])).lane, 'hold', 'still held while someone looks');
  const ok = await call('POST', `/api/network/leads/${d.lead_id}/status`, INV_A, { status: 'explained', note: 'Account belongs to a burial society that pays for members; letter on file' });
  assert.equal(ok.status, 200);
  assert.equal((ok.json as StoredLead).holding, false);
  assert.equal((await lane(sample.planted.d[0])).lane, 'in_lane');
  const h = (await call('GET', `/api/network/leads/${d.lead_id}/history`, FIN_A)).json as { events: { to_status: string; actor_id: string }[] };
  assert.deepEqual(h.events.map((e) => e.to_status), ['looking', 'explained']);
  assert.equal(h.events[0].actor_id, 'usr_investigator_ten_na');
  assert.ok(h.events.every(e => !e.actor_id.includes('@')), 'new history uses user IDs, not profile emails');
  assert.equal((await call('POST', `/api/network/leads/${d.lead_id}/status`, INV_A, { status: 'explained', note: 'again' })).status, 409);
});

test('running again keeps each lead, its id and its review status', async () => {
  const before1 = (await leads()).leads;
  clock = new Date('2026-12-12T09:00:00Z');
  const s = (await call('POST', '/api/network/run', ADMIN_A)).json as RunSummary;
  assert.equal(s.new_leads, 0);
  assert.equal(s.no_longer_seen, 0);
  const after1 = (await leads()).leads;
  assert.deepEqual(after1.map((l) => l.lead_id).sort(), before1.map((l) => l.lead_id).sort());
  const d = after1.find((l) => l.rule === 'd')!;
  assert.equal(d.status, 'explained');
  assert.equal(d.last_seen_at, '2026-12-12T09:00:00.000Z');
  assert.equal(d.first_raised_at, '2026-12-12T08:00:00.000Z');
});

test('settings: only head of recoveries or admin may change them, with a reason; a rule turned off stops raising leads', async () => {
  const cfg = (await call('GET', '/api/network/config', INV_A)).json as { version: number; config: Record<string, { enabled: boolean }>; can_configure: boolean; thresholds: string };
  assert.equal(cfg.version, 0);
  assert.equal(cfg.can_configure, false);
  assert.equal(cfg.thresholds, 'illustrative');
  assert.equal((await call('PUT', '/api/network/config', INV_A, { config: cfg.config, note: 'try' })).status, 403);
  assert.equal((await call('PUT', '/api/network/config', ADMIN_A, { config: cfg.config })).status, 400, 'a reason is required');
  const next = { ...cfg.config, b: { ...cfg.config.b, enabled: false } };
  const put = await call('PUT', '/api/network/config', ADMIN_A, { config: next, note: 'Doctor rule off until calibrated on our own claims' });
  assert.equal(put.status, 200);
  assert.equal(put.json.version, 1);
  clock = new Date('2026-12-12T10:00:00Z');
  const s = (await call('POST', '/api/network/run', ADMIN_A)).json as RunSummary;
  assert.equal(s.config_version, 1);
  assert.equal(s.rules.find((r) => r.rule === 'b')?.state, 'off');
  assert.equal(s.no_longer_seen, 1);
  const b = (await leads(ADMIN_A, '?rule=b')).leads[0];
  assert.equal(b.not_seen_since, '2026-12-12T10:00:00.000Z', 'kept, marked as no longer seen');
});

test('tenants never see each other\'s leads, claims or settings', async () => {
  assert.equal((await leads(ADMIN_B)).leads.length, 0);
  const other = await lane(sample.planted.a[0], ADMIN_B);
  assert.equal(other.leads.length, 0);
  assert.equal(other.lane, 'not_assessed', 'Phase 2 F-22: another insurer\'s claim is not in this book, so it was never checked');
  const s = (await call('POST', '/api/network/run', ADMIN_B)).json as RunSummary;
  assert.equal(s.claims, 0);
  assert.equal(((await call('GET', '/api/network/config', ADMIN_B)).json as { version: number }).version, 0);
  const seen = await scoped(db, { tenant: 'ten_nb' }, (q) => q.query<{ n: string }>('SELECT count(*) AS n FROM lead_flag'));
  assert.equal(Number(seen.rows[0].n), 0, 'row-level security hides other tenants even without a WHERE');
});

test('without sign-in, or without the database, the routes refuse plainly', async () => {
  assert.equal((await call('GET', '/api/network/leads', null)).status, 401);
  const off = await call('GET', '/api/network-off/leads', ADMIN_A);
  assert.equal(off.status, 503);
  assert.equal(off.json.code, 'DATABASE_NOT_READY');
  assert.equal((await call('GET', '/api/network/claims/%01bad', ADMIN_A)).status, 400);
  assert.equal((await call('POST', '/api/network/leads/not-a-lead/status', INV_A, { status: 'looking', note: 'x y z' })).status, 400);
});

test('database guards: leads are never deleted or re-attributed; settings and history are append-only; retention only moves later', async () => {
  const id = (await leads()).leads[0].lead_id;
  const tryQ = (sql: string, args: unknown[] = []) => scoped(db, { tenant: 'ten_na' }, (q) => q.query(sql, args)).then(() => 'ok', (e: Error) => e.message);
  assert.match(await tryQ('DELETE FROM lead_flag WHERE lead_id = $1', [id]), /never deleted/);
  assert.match(await tryQ("UPDATE lead_flag SET rule = 'b' WHERE lead_id = $1", [id]), /never changes/);
  assert.match(await tryQ('UPDATE collision_rule_config SET note = $1', ['changed']), /append-only/);
  assert.match(await tryQ("UPDATE lead_flag_event SET note = 'changed'"), /append-only/);
  const ref = sample.planted.a[0];
  assert.match(await tryQ("UPDATE claim_fact SET retain_until = retain_until - interval '1 day' WHERE claim_ref = $1", [ref]), /only move later/);
  assert.match(await tryQ("UPDATE claim_fact SET province = 'x' WHERE claim_ref = $1", [ref]), /only the retention date/);
  assert.match(await tryQ('DELETE FROM claim_fact WHERE claim_ref = $1', [ref]), /after their retention date/);
  assert.match(await tryQ("INSERT INTO lead_flag (tenant_id, lead_id, fingerprint, rule, rule_label, pattern, subject_kind, subject_label, claim_refs, matched, measure, match_confidence, match_basis, strength, innocent, next_check, hold, first_raised_at, last_seen_at) VALUES ('ten_na', 'lfl_x', repeat('a', 64), 'a', 'x', 'x', 'x', 'x', ARRAY['X'], '[]', '{}', 1, 'x', 'strong', 'an innocent reason', 'x', true, now(), now())"), /check/i, 'a hold needs a reason');
});

test('an upload through the normal route saves claim facts for the rules', async () => {
  const small = collisionSampleCsv({ ...sample, rows: sample.rows.slice(0, 20).map((r) => ({ ...r, claim_ref: 'UP-' + r.claim_ref })) });
  const up = await call('POST', '/api/intake/store-file', tok('ten_nc', 'insurer_admin'), { file_name: 'small.csv', content_base64: Buffer.from(small).toString('base64') });
  assert.equal(up.status, 200, JSON.stringify(up.json));
  const n = await scoped(db, { tenant: 'ten_nc' }, (q) => q.query<{ n: string; d: string }>('SELECT count(*) AS n, count(death_date) AS d FROM claim_fact'));
  assert.equal(Number(n.rows[0].n), 20);
  assert.equal(Number(n.rows[0].d), 20);
  const book = await network.book('ten_nc');
  assert.equal(book.length, 20);
  assert.ok(book.every((c) => c.policy === '' || /^[0-9a-f]{64}$/.test(c.policy)), 'policy numbers kept only as tokens');
});

test('startup without the database or party cards leaves the routes on 503, never crashes', async () => {
  const none = await startCollisionRules(null, null, env, { log: () => undefined });
  assert.equal(none.store, null);
  const noParties = await startCollisionRules(db, null, env, { log: () => undefined });
  assert.equal(noParties.store, null);
  assert.equal(noParties.unavailable, 'party_cards_unavailable');
});

// Phase 2 F-04: the emergency stop must actually stop a collision rule, and only for the insurer
// that pulled it. Before the fix no engine consulted the kill switch.
test('a collision rule switched off with the kill switch does not run, and only for that insurer', async () => {
  resetIncidentStore();
  const ops = express();
  ops.use(express.json());
  ops.use('/ops', incidentControlRoutes({ allowDemoHeaders: true }));
  const srv = ops.listen(0);
  const opsBase = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const opsCall = (p: string, tenant: string, body?: unknown) => fetch(opsBase + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-nahashield-demo-role': 'compliance', 'x-tenant-id': tenant }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, json: await r.json() }));
  try {
    await loadBook('ten_ks_a');
    await loadBook('ten_ks_b');
    const off = await opsCall('/ops/kill-switch/rule/collision-d/disable', 'ten_ks_a', { reason: 'Rule d misfiring on our book.' });
    assert.equal(off.status, 200);
    assert.equal(off.json.enforced, true, 'the reply says the switch is enforced for this id');
    const a = await network.run('ten_ks_a');
    const ruleD = a.rules.find((r) => r.rule === 'd');
    assert.equal(ruleD?.state, 'off', 'rule d did not run for the insurer that switched it off');
    assert.match(String(ruleD?.reason), /kill switch/);
    assert.equal(ruleD?.leads, 0);
    const b = await network.run('ten_ks_b');
    assert.equal(b.rules.find((r) => r.rule === 'd')?.state, 'ran', 'another insurer is not affected');
    assert.ok((b.rules.find((r) => r.rule === 'd')?.leads ?? 0) > 0);
    const all = await opsCall('/ops/kill-switch/rule/collision-rules/disable', 'ten_ks_b', { reason: 'Stop everything.' });
    assert.equal(all.status, 200);
    const b2 = await network.run('ten_ks_b');
    assert.ok(b2.rules.every((r) => r.state === 'off'), 'collision-rules stops every rule');
    const unknown = await opsCall('/ops/kill-switch/rule/DUP-01/disable', 'ten_ks_b', { reason: 'x' });
    assert.equal(unknown.json.enforced, false);
    assert.match(unknown.json.message, /no ClaimTrace engine checks this id/, 'never promises a stop that does not happen');
  } finally {
    srv.close();
    resetIncidentStore();
  }
});
