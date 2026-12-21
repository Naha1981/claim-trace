import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pgDb, pgliteDb, type ReconDb } from './reconciliation';
import { migrateCoreDb, scoped } from './coreDb';
import { assertCoreStorageAllowed } from './coreStorage';
import { WorkspaceRepo } from './workspaceDb';
import { IdentityRepo, AUDIT_IN_MEMORY } from './identityDb';
import { NahaShieldStore, attachWorkspaceDb } from './store';
import { EvidenceOriginals } from './evidenceOriginals';
import {
  identityRoutes, resetIdentityStore, initIdentityPersistence, disableIdentityPersistence,
  initIdentityDb, disableIdentityDb, identityWritesSettled,
} from './identity';

// Users, organisations and tenant workspaces in PostgreSQL. PGlite by default;
// set CT_TEST_PG_URL (a superuser URL, as in the CI postgres job) to run every
// test against a real PostgreSQL server, one fresh database per test.
// The app runs as an ordinary role that owns the tables, like the app user on
// a hosted database: a superuser would skip row-level security entirely.

const TABLES = ['identity_tenants', 'identity_users', 'identity_sessions', 'identity_audit', 'identity_meta', 'workspace_state', 'workspace_signing_key', 'app_state'];
const OWN_TABLES = `GRANT USAGE ON SCHEMA public TO ct_app;
    ${TABLES.map((t) => `ALTER TABLE ${t} OWNER TO ct_app;`).join('\n')}
    ALTER SEQUENCE identity_audit_seq_seq OWNER TO ct_app;`;

async function assertAppRole(db: ReconDb) {
  const who = await db.query<{ u: string; su: boolean }>("SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su");
  assert.equal(who.rows[0].u, 'ct_app'); assert.equal(who.rows[0].su, false);
}

let pgDbCount = 0;
async function realPgDb(adminUrl: string): Promise<ReconDb> {
  const { Pool } = await import('pg');
  const name = `ct_core_${process.pid}_${++pgDbCount}`;
  const admin = new Pool({ connectionString: adminUrl, max: 1 });
  try {
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.query("DO $$ BEGIN CREATE ROLE ct_app NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
  } finally { await admin.end(); }
  const url = new URL(adminUrl); url.pathname = '/' + name;
  const setup = pgDb(new Pool({ connectionString: url.toString(), max: 1 }));
  try { await migrateCoreDb(setup); await setup.exec(OWN_TABLES); } finally { await setup.close(); }
  // Every pooled connection acts as the ordinary app role.
  const pool = new Pool({ connectionString: url.toString(), max: 4 });
  pool.on('connect', (client) => { void client.query('SET ROLE ct_app'); });
  const db = pgDb(pool);
  const close = db.close.bind(db);
  db.close = async () => {
    await close();
    const drop = new Pool({ connectionString: adminUrl, max: 1 });
    try { await drop.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); } finally { await drop.end(); }
  };
  return db;
}

async function appDb(): Promise<ReconDb> {
  const realUrl = process.env.CT_TEST_PG_URL;
  if (realUrl) {
    const db = await realPgDb(realUrl);
    assert.equal(db.kind, 'postgres');
    await assertAppRole(db);
    return db;
  }
  const db = await pgliteDb();
  await migrateCoreDb(db);
  await db.exec(`CREATE ROLE ct_app NOLOGIN;
    ${OWN_TABLES}
    SET ROLE ct_app;`);
  await assertAppRole(db);
  return db;
}

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ct-core-'));
const WS_A = 'ws_' + 'a1'.repeat(16);
const WS_B = 'ws_' + 'b2'.repeat(16);

// ---------- row-level security ----------

test('RLS binds the owning app role: no scope sees nothing and writes nothing', async () => {
  const db = await appDb();
  try {
    await scoped(db, { service: true }, (q) => q.query("INSERT INTO identity_tenants VALUES ('ten_a','A',now()),('ten_b','B',now())"));
    await scoped(db, { workspace: WS_A }, (q) => q.query(`INSERT INTO workspace_state (workspace_id, kind, state, version) VALUES ($1,'tenant',$2::jsonb,1)`, [WS_A, JSON.stringify({ org_id: WS_A })]));
    for (const t of ['identity_tenants', 'workspace_state']) {
      assert.equal(Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${t}`)).rows[0].n), 0, `${t} hidden without a scope`);
    }
    await assert.rejects(db.query("INSERT INTO identity_tenants VALUES ('ten_x','X',now())"), /row-level security/);
    await assert.rejects(db.query(`INSERT INTO workspace_state (workspace_id, kind, state, version) VALUES ($1,'visitor',$2::jsonb,1)`, [WS_B, JSON.stringify({ org_id: WS_B })]), /row-level security/);
  } finally { await db.close(); }
});

test('RLS: one workspace cannot read or overwrite another; one organisation sees only its own identity rows', async () => {
  const db = await appDb();
  try {
    for (const ws of [WS_A, WS_B]) await scoped(db, { workspace: ws }, (q) => q.query(`INSERT INTO workspace_state (workspace_id, kind, state, version) VALUES ($1,'tenant',$2::jsonb,1)`, [ws, JSON.stringify({ org_id: ws, secret: ws })]));
    const seen = await scoped(db, { workspace: WS_A }, (q) => q.query<{ workspace_id: string }>('SELECT workspace_id FROM workspace_state'));
    assert.deepEqual(seen.rows.map((r) => r.workspace_id), [WS_A]);
    const hijack = await scoped(db, { workspace: WS_A }, (q) => q.query(`UPDATE workspace_state SET state = '{}'::jsonb WHERE workspace_id = $1 RETURNING 1`, [WS_B]));
    assert.equal(hijack.rows.length, 0, 'update of another workspace touches nothing');
    await assert.rejects(scoped(db, { workspace: WS_A }, (q) => q.query(`INSERT INTO workspace_state (workspace_id, kind, state, version) VALUES ($1,'visitor',$2::jsonb,1)`, ['ws_' + 'c3'.repeat(16), JSON.stringify({ org_id: 'ws_' + 'c3'.repeat(16) })])), /row-level security/);

    await scoped(db, { service: true }, async (q) => {
      await q.query("INSERT INTO identity_tenants VALUES ('ten_a','A',now()),('ten_b','B',now())");
      await q.query(`INSERT INTO identity_users VALUES ('usr_a','ten_a','a@syn.test','h','insurer_admin','{"enabled":false}','active',now()),('usr_b','ten_b','b@syn.test','h','insurer_admin','{"enabled":false}','active',now())`);
      await q.query("INSERT INTO identity_audit (audit_id, tenant_id, actor_id, action, at) VALUES ('aud_1','ten_a','usr_a','identity.signup',now())");
    });
    const users = await scoped(db, { tenant: 'ten_a' }, (q) => q.query<{ user_id: string }>('SELECT user_id FROM identity_users'));
    assert.deepEqual(users.rows.map((r) => r.user_id), ['usr_a']);
    await assert.rejects(scoped(db, { tenant: 'ten_a' }, (q) => q.query("INSERT INTO identity_users VALUES ('usr_x','ten_b','x@syn.test','h','investigator','{}','active',now())")), /row-level security/);
  } finally { await db.close(); }
});

test('the identity audit trail is append-only, even for the service scope', async () => {
  const db = await appDb();
  try {
    await scoped(db, { service: true }, (q) => q.query("INSERT INTO identity_audit (audit_id, tenant_id, actor_id, action, at) VALUES ('aud_1','ten_a','usr_a','identity.login',now())"));
    const upd = await scoped(db, { service: true }, (q) => q.query("UPDATE identity_audit SET action = 'edited' RETURNING 1"));
    const del = await scoped(db, { service: true }, (q) => q.query('DELETE FROM identity_audit RETURNING 1'));
    assert.equal(upd.rows.length + del.rows.length, 0);
    const left = await scoped(db, { service: true }, (q) => q.query<{ action: string }>('SELECT action FROM identity_audit'));
    assert.deepEqual(left.rows.map((r) => r.action), ['identity.login']);
  } finally { await db.close(); }
});

test('the full audit history stays in the database; startup holds only the latest entries in memory', async () => {
  const db = await appDb();
  try {
    await scoped(db, { service: true }, (q) => q.query(`INSERT INTO identity_audit (audit_id, tenant_id, actor_id, action, at)
      SELECT 'aud_' || g, 'ten_a', 'usr_a', 'identity.login', now() + g * interval '1 second' FROM generate_series(1, ${AUDIT_IN_MEMORY + 3}) g`));
    const snap = await new IdentityRepo(db).load();
    assert.equal(snap.audit.length, AUDIT_IN_MEMORY);
    assert.equal(snap.audit[0].audit_id, 'aud_4');
    assert.equal(snap.audit.at(-1)?.audit_id, `aud_${AUDIT_IN_MEMORY + 3}`);
    const all = await scoped(db, { service: true }, (q) => q.query<{ n: number }>('SELECT count(*) AS n FROM identity_audit'));
    assert.equal(Number(all.rows[0].n), AUDIT_IN_MEMORY + 3);
  } finally { await db.close(); }
});

// ---------- identity ----------

let base = '';
async function serve(fn: () => Promise<void>) {
  const a = express(); a.use(express.json()); a.use('/api/v1/auth', identityRoutes());
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
async function call(method: string, p: string, body?: unknown, token?: string) {
  const res = await fetch(`${base}/api/v1/auth${p}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const ADMIN = { email: 'admin@syn-core.test', password: 'Synthetic-pass-1', tenant_name: 'Synthetic Mutual' };

test('users, roles, sessions and audit survive a restart from PostgreSQL, with no identity file', async () => {
  const db = await appDb(); const dir = tmpDir(); const file = path.join(dir, 'identity.json');
  try {
    resetIdentityStore(); await initIdentityDb(db, file);
    let userId = ''; let requestId = '';
    await serve(async () => {
      const s = await call('POST', '/signup', ADMIN); assert.equal(s.status, 201, JSON.stringify(s.body));
      const made = await call('POST', '/users', { email: 'inv@syn-core.test', password: 'Synthetic-pass-2', role: 'investigator' }, s.body.access_token);
      assert.equal(made.status, 201); userId = made.body.user.user_id;
      // senior_investigator can clear a red claim: a second admin must approve it (separation of duties).
      const co = await call('POST', '/users', { email: 'co-admin@syn-core.test', password: 'Synthetic-pass-3', role: 'insurer_admin' }, s.body.access_token);
      assert.equal(co.status, 201); assert.equal(co.body.user.status, 'active', 'the first co-admin is the second approver');
      const asked = await call('POST', `/users/${userId}/role`, { role: 'senior_investigator' }, s.body.access_token);
      assert.equal(asked.status, 202); assert.equal(asked.body.user.role, 'investigator', 'asked, not granted');
      requestId = asked.body.user.pending_role.request_id;
      assert.equal((await call('POST', '/login', { email: 'inv@syn-core.test', password: 'Synthetic-pass-2' })).status, 200);
    });
    await identityWritesSettled();

    // Restart with the request still open: it comes back from the database and the second admin approves it.
    resetIdentityStore(); await initIdentityDb(db, file);
    await serve(async () => {
      const co = await call('POST', '/login', { email: 'co-admin@syn-core.test', password: 'Synthetic-pass-3' });
      const list = await call('GET', '/users', undefined, co.body.access_token);
      const inv = list.body.users.find((u: { user_id: string }) => u.user_id === userId);
      assert.equal(inv.role, 'investigator'); assert.equal(inv.pending_role.request_id, requestId);
      assert.equal(inv.pending_role.state, 'pending');
      assert.equal((await call('POST', `/users/${userId}/role/approve`, { request_id: requestId }, co.body.access_token)).status, 200);
    });
    await identityWritesSettled();
    assert.equal(fs.existsSync(file), false, 'no identity file written');

    // Restart: a fresh process memory loads everything back from the database.
    resetIdentityStore(); await initIdentityDb(db, file);
    await serve(async () => {
      const login = await call('POST', '/login', { email: ADMIN.email, password: ADMIN.password });
      assert.equal(login.status, 200);
      const list = await call('GET', '/users', undefined, login.body.access_token);
      const inv = list.body.users.find((u: { user_id: string }) => u.user_id === userId);
      assert.equal(inv.role, 'senior_investigator');
      const trail = await call('GET', '/audit', undefined, login.body.access_token);
      const actions = JSON.stringify(trail.body);
      for (const a of ['identity.signup', 'identity.user_created', 'identity.role_requested', 'identity.role_approved', 'identity.role_assigned']) assert.ok(actions.includes(a), a);
      assert.equal(inv.pending_role, undefined, 'approved: no request left');
      assert.equal((await call('POST', '/signup', { ...ADMIN, tenant_name: 'Again' })).status, 409, 'unique e-mail still enforced');
    });
  } finally { disableIdentityDb(); resetIdentityStore(); await db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('an existing identity file is imported once into an empty database, then renamed and never read again', async () => {
  const db = await appDb(); const dir = tmpDir(); const file = path.join(dir, 'identity.json');
  try {
    resetIdentityStore(); initIdentityPersistence(file);
    await serve(async () => { assert.equal((await call('POST', '/signup', ADMIN)).status, 201); });
    disableIdentityPersistence(); resetIdentityStore();
    assert.ok(fs.existsSync(file));

    assert.deepEqual(await initIdentityDb(db, file), { imported: true });
    assert.equal(fs.existsSync(file), false);
    assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith('identity.json.imported-')).length, 1, 'kept as a backup');

    fs.writeFileSync(file, '{"version":1,"seq":0,"tenants":[],"users":[],"sessions":[],"audit":[]}');
    resetIdentityStore();
    assert.deepEqual(await initIdentityDb(db, file), { imported: false }, 'a non-empty database never re-imports');
    await serve(async () => { assert.equal((await call('POST', '/login', { email: ADMIN.email, password: ADMIN.password })).status, 200); });
  } finally { disableIdentityDb(); resetIdentityStore(); await db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a failed identity write answers 503 and pauses sign-in changes; nothing reaches the caller as success', async () => {
  const db = await appDb();
  try {
    resetIdentityStore(); await initIdentityDb(db);
    await db.exec('RESET ROLE; ALTER TABLE identity_users ADD CONSTRAINT synthetic_block CHECK (false) NOT VALID; SET ROLE ct_app;');
    await serve(async () => {
      const s = await call('POST', '/signup', ADMIN);
      assert.equal(s.status, 503);
      assert.equal(s.body.access_token, undefined, 'no token handed out for an unsaved account');
      assert.doesNotMatch(JSON.stringify(s.body), /constraint|synthetic_block|violates/i);
      assert.equal((await call('POST', '/login', { email: ADMIN.email, password: ADMIN.password })).status, 503);
    });
    resetIdentityStore(); disableIdentityDb(); await initIdentityDb(db);
    await serve(async () => { assert.equal((await call('POST', '/login', { email: ADMIN.email, password: ADMIN.password })).status, 401, 'the unsaved account does not exist after a restart'); });
  } finally { disableIdentityDb(); resetIdentityStore(); await db.close(); }
});

// ---------- workspaces ----------

async function wsStore(id: string, root: string, opts?: ConstructorParameters<typeof NahaShieldStore>[1]) {
  const store = new NahaShieldStore(id, opts);
  (store as any).stateFile = path.join(root, 'workspaces', id + '.json');
  (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
  await store.init();
  return store;
}
const note = (s: NahaShieldStore, content: string) => s.addKpiAuditNote({ actor_role: 'head_of_forensics', actor_id: 'syn', actor_name: 'Synthetic', content });

test('a tenant workspace is created, changed and reloaded from PostgreSQL; no workspace file is written', async () => {
  const db = await appDb(); const root = tmpDir();
  try {
    const repo = new WorkspaceRepo(db); attachWorkspaceDb(repo);
    const first = await wsStore(WS_A, root, { empty: true, orgName: 'Synthetic Mutual', kind: 'tenant' });
    assert.equal(first.dbMode, 'postgres');
    await note(first, 'Synthetic note kept across restarts');
    const again = await wsStore(WS_A, root);
    assert.ok(again.getSnapshot().kpi_audit_notes.some((n) => n.content === 'Synthetic note kept across restarts'));
    assert.equal(again.getSnapshot().org_name, 'Synthetic Mutual');
    assert.equal(fs.existsSync(path.join(root, 'workspaces')), false);
    const row = await scoped(db, { workspace: WS_A }, (q) => q.query<{ kind: string; version: string }>('SELECT kind, version FROM workspace_state'));
    assert.equal(row.rows[0].kind, 'tenant'); assert.ok(Number(row.rows[0].version) >= 2);
    assert.equal(await repo.claimsCount(WS_A), 0);
    const health = await again.pingStore();
    assert.equal(health.mode, 'postgres'); assert.equal(health.fileBytes, undefined);
  } finally { attachWorkspaceDb(null); await db.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('two writers on one workspace: the stale one stops instead of overwriting', async () => {
  const db = await appDb(); const root = tmpDir();
  try {
    attachWorkspaceDb(new WorkspaceRepo(db));
    const a = await wsStore(WS_B, root); const b = await wsStore(WS_B, root);
    await note(a, 'Writer A synthetic note');
    await assert.rejects(note(b, 'Writer B synthetic note'), /LOCAL_STATE_WRITE_FAILED/);
    assert.throws(() => b.assertAvailable());
    const fresh = await wsStore(WS_B, root);
    const notes = fresh.getSnapshot().kpi_audit_notes.map((n) => n.content);
    assert.ok(notes.includes('Writer A synthetic note')); assert.ok(!notes.includes('Writer B synthetic note'));
  } finally { attachWorkspaceDb(null); await db.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('old workspace files are imported once, renamed, and the stored copy is what loads', async () => {
  const db = await appDb(); const root = tmpDir();
  try {
    const legacy = await wsStore(WS_A, root, { empty: true, orgName: 'Legacy Synthetic' });
    await note(legacy, 'Written to the old file');
    const dir = path.join(root, 'workspaces');
    assert.ok(fs.existsSync(path.join(dir, WS_A + '.json')));
    const repo = new WorkspaceRepo(db);
    assert.deepEqual(await repo.importLegacyDir(dir, () => 'tenant'), { imported: 1, skipped: 0, expired: 0 });
    assert.equal(fs.existsSync(path.join(dir, WS_A + '.json')), false);
    assert.deepEqual(await repo.importLegacyDir(dir, () => 'tenant'), { imported: 0, skipped: 0, expired: 0 });
    // A visitor file older than the 24-hour cookie can never be opened again: left in place, not imported.
    const oldVisitor = path.join(dir, 'ws_' + 'd4'.repeat(16) + '.json');
    fs.writeFileSync(oldVisitor, JSON.stringify({ org_id: 'ws_' + 'd4'.repeat(16) }));
    const twoDaysAgo = (Date.now() - 48 * 3600 * 1000) / 1000; fs.utimesSync(oldVisitor, twoDaysAgo, twoDaysAgo);
    assert.deepEqual(await repo.importLegacyDir(dir, () => 'visitor'), { imported: 0, skipped: 0, expired: 1 });
    assert.ok(fs.existsSync(oldVisitor)); fs.rmSync(oldVisitor);
    attachWorkspaceDb(repo);
    const loaded = await wsStore(WS_A, root);
    assert.ok(loaded.getSnapshot().kpi_audit_notes.some((n) => n.content === 'Written to the old file'));
    fs.writeFileSync(path.join(dir, WS_B + '.json'), '{not json');
    await assert.rejects(repo.importLegacyDir(dir, () => 'visitor'), /WORKSPACE_IMPORT_UNREADABLE/);
    assert.ok(fs.existsSync(path.join(dir, WS_B + '.json')), 'an unreadable file is left in place');
  } finally { attachWorkspaceDb(null); await db.close(); fs.rmSync(root, { recursive: true, force: true }); }
});

test('without a database, only a fictional-data host may start', () => {
  assert.doesNotThrow(() => assertCoreStorageAllowed(false, {}));
  assert.doesNotThrow(() => assertCoreStorageAllowed(false, { CLAIMTRACE_DATA_MODE: 'synthetic' }));
  assert.throws(() => assertCoreStorageAllowed(false, { CLAIMTRACE_DATA_MODE: 'insurer' }), /DATABASE_REQUIRED/);
  assert.doesNotThrow(() => assertCoreStorageAllowed(true, { CLAIMTRACE_DATA_MODE: 'insurer' }));
});


// ---------- workspace signing key (migration 005) ----------

test('the workspace signing key is stored once and survives a restart, so a tenant keeps its workspace', async () => {
  const db = await appDb();
  try {
    const { randomBytes, createHmac } = await import('node:crypto');
    const fromOldDisk = randomBytes(32);
    const first = await new WorkspaceRepo(db).signingKey(fromOldDisk);
    assert.deepEqual(first, fromOldDisk, 'an existing key from the data folder is carried into the database');
    // "Restart" on a fresh host with no disk: a different candidate, the same stored key.
    const second = await new WorkspaceRepo(db).signingKey(randomBytes(32));
    assert.deepEqual(second, first);
    const wsId = (k: Buffer) => 'ws_' + createHmac('sha256', k).update('tenant:ten_a').digest('hex').slice(0, 32);
    assert.equal(wsId(second), wsId(fromOldDisk), 'same tenant, same workspace id after restart');
    // Hidden from every scope except the service scope, and it cannot be changed.
    assert.equal(Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM workspace_signing_key')).rows[0].n), 0);
    assert.equal(Number((await scoped(db, { workspace: WS_A }, (q) => q.query<{ n: string }>('SELECT count(*) AS n FROM workspace_signing_key'))).rows[0].n), 0);
    const changed = await scoped(db, { service: true }, (q) => q.query('UPDATE workspace_signing_key SET key = $1 WHERE id = 1', [randomBytes(32)]));
    assert.equal((changed as { rowCount?: number | null }).rowCount ?? 0, 0, 'no policy allows an update');
    assert.deepEqual(await new WorkspaceRepo(db).signingKey(randomBytes(32)), first);
    await assert.rejects(new WorkspaceRepo(db).signingKey(Buffer.alloc(8)), /WORKSPACE_KEY_INVALID/);
  } finally { await db.close(); }
});


// ---------- saved state for file-backed subsystems (migration 007) ----------

test('saved state lives in PostgreSQL: an old file is imported once, changes survive a restart with no files', async () => {
  const db = await appDb();
  const st = await import('./stateDb');
  try {
    const dir = tmpDir();
    const file = path.join(dir, 'workspace-api.json');
    fs.writeFileSync(file, JSON.stringify({ version: 1, claims: ['from-file'] }));
    const { imported } = await st.attachStateDb(db, [file]);
    assert.deepEqual(imported, ['workspace-api']);
    assert.equal(fs.existsSync(file), false, 'the file is renamed after import');
    assert.equal(fs.existsSync(file + '.imported'), true);
    assert.deepEqual(JSON.parse(st.readState(file)!).claims, ['from-file']);

    st.writeState(file, JSON.stringify({ version: 1, claims: ['from-file', 'new-claim'] }));
    await st.flushState();
    assert.equal(fs.existsSync(file), false, 'no file is written while the database is attached');
    assert.equal(st.stateDbStatus().healthy, true);

    // Restart on an empty folder: the database has the latest state.
    st.detachStateDbForTest();
    const fresh = path.join(tmpDir(), 'workspace-api.json');
    await st.attachStateDb(db, [fresh]);
    assert.deepEqual(JSON.parse(st.readState(fresh)!).claims, ['from-file', 'new-claim']);
    // Byte for byte: key order and spacing survive, so digests over the text still match.
    const exact = '{"z":1,"a":{"y":2.50,"b":[3]}}';
    st.writeState(fresh, exact); await st.flushState();
    st.detachStateDbForTest(); await st.attachStateDb(db, [fresh]);
    assert.equal(st.readState(fresh), exact);
    // Hidden from every scope except the service scope.
    assert.equal(Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM app_state')).rows[0].n), 0);
  } finally { st.detachStateDbForTest(); await db.close(); }
});

test('saved state: a second server writing the same row is detected, and this server stops writing instead of overwriting', async () => {
  const db = await appDb();
  const st = await import('./stateDb');
  try {
    const file = path.join(tmpDir(), 'telco-api.json');
    await st.attachStateDb(db, [file]);
    st.writeState(file, JSON.stringify({ v: 'mine-1' }));
    await st.flushState();
    // Someone else writes the row behind this server's back.
    await scoped(db, { service: true }, (q) => q.query("UPDATE app_state SET state = '{\"v\":\"theirs\"}', version = version + 1 WHERE name = 'telco-api'"));
    st.writeState(file, JSON.stringify({ v: 'mine-2' }));
    await st.flushState();
    const status = st.stateDbStatus();
    assert.equal(status.conflict, true);
    assert.equal(status.healthy, false, 'health reports unavailable');
    const row = await scoped(db, { service: true }, (q) => q.query<{ s: string }>("SELECT (state::jsonb)->>'v' AS s FROM app_state WHERE name = 'telco-api'"));
    assert.equal(row.rows[0].s, 'theirs', 'the other server\'s data was not overwritten');
  } finally { st.detachStateDbForTest(); await db.close(); }
});

test('saved state: without a database, the file is used exactly as before', async () => {
  const st = await import('./stateDb');
  st.detachStateDbForTest();
  const file = path.join(tmpDir(), 'maps-api.json');
  assert.equal(st.stateExists(file), false);
  st.writeState(file, '{"a":1}');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"a":1}');
  assert.equal(st.readState(file), '{"a":1}');
});
