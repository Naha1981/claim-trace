// Signed synthetic/local HTTP and JSON reload checks, NOT DB/insurer acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { attachSignedInScope, authSecret, signToken, type AuthUser } from './auth';
import { workspaceApiRoutes, resetWorkspaceStore, initWorkspacePersistence, disableWorkspacePersistence, persistWorkspaceState, rehydrateWorkspaceState } from './workspaceApi';
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const principal = (tenant = 'SYN-WS-A', id = 'SYN-maker', role: AuthUser['role'] = 'claims_manager'): AuthUser => ({ tenant_id: tenant, user_id: id, role, email: 'synthetic@example.invalid' });
const claim = (policy = 'SYN-POLICY') => ({ policy_id: policy, claim_type: 'funeral', amount_claimed_cents: 10000, required_documents: ['claim_form'] });
type Call = (method: string, route: string, body?: unknown, actor?: AuthUser, key?: string, headers?: Record<string, string>) => Promise<{ status: number; body: any }>;
async function withApi(fn: (call: Call, file: string) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-workspace-replay-')); const file = path.join(dir, 'workspace.json');
  resetWorkspaceStore(); disableWorkspacePersistence(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  let sequence = 0;
  const call: Call = async (method, route, body, actor = principal(), key = 'SYN-key:' + (++sequence), headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(actor, authSecret()), 'idempotency-key': key, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const reload = (file: string) => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };

test('workspace retry key is scoped to signed tenant even with identical request and forged headers', () => withApi(async call => {
  const a = await call('POST', '/claims', claim(), principal(), 'SYN-shared');
  const b = await call('POST', '/claims', claim(), principal('SYN-WS-B'), 'SYN-shared', { 'x-tenant-id': 'SYN-WS-A', 'x-nahashield-demo-role': 'insurer_admin' });
  assert.equal(a.status, 201); assert.equal(b.status, 201); assert.equal(b.body.tenant_id, 'SYN-WS-B'); assert.notEqual(b.body.claim_id, a.body.claim_id);
}));

test('workspace retry binds actor/role/payload and bounds key length', () => withApi(async call => {
  const a = await call('POST', '/claims', claim(), principal(), 'SYN-fixed');
  const retry = await call('POST', '/claims', claim(), principal(), 'SYN-fixed');
  assert.equal(retry.body.claim_id, a.body.claim_id);
  assert.equal((await call('POST', '/claims', claim('SYN-changed'), principal(), 'SYN-fixed')).status, 409);
  const b = await call('POST', '/claims', claim(), principal('SYN-WS-A', 'SYN-other'), 'SYN-fixed');
  assert.equal(b.status, 201); assert.notEqual(b.body.claim_id, a.body.claim_id);
  assert.equal((await call('POST', '/claims', claim(), principal('SYN-WS-A', 'SYN-maker', 'executive'), 'SYN-fixed')).status, 403);
  assert.equal((await call('POST', '/claims', claim(), principal(), 'x'.repeat(1025))).status, 400);
}));

test('unsigned walkthrough cannot replay a signed cache entry with matching labels', () => withApi(async call => {
  const a = await call('POST', '/claims', claim(), principal(), 'SYN-realm');
  const sample = await call('POST', '/claims', claim(), principal(), 'SYN-realm', { authorization: '', 'x-tenant-id': 'SYN-WS-A', 'x-nahashield-demo-user': 'SYN-maker', 'x-nahashield-demo-role': 'claims_manager' });
  assert.equal(sample.status, 201); assert.notEqual(sample.body.claim_id, a.body.claim_id);
  // This tests cache realms only, not all legacy object's sample/account access controls.
}));

test('scoped JSON receipts replay original response after reload without duplicate claim/audit', () => withApi(async (call, file) => {
  const a = await call('POST', '/claims', claim(), principal(), 'SYN-reload');
  reload(file);
  const retry = await call('POST', '/claims', claim(), principal(), 'SYN-reload');
  assert.deepEqual(retry, a);
  assert.equal((await call('GET', '/claims')).body.total_count, 1);
  const audit = (await call('GET', `/claims/${a.body.claim_id}/audit`)).body.items;
  assert.equal(audit.filter((e: any) => e.action === 'claim.created').length, 1);
  assert.equal((await call('POST', '/claims', claim('SYN-altered'), principal(), 'SYN-reload')).status, 409);
}));

test('scoped response receipt is immutable when later claim state changes', () => withApi(async (call, file) => {
  const a = await call('POST', '/claims', claim(), principal(), 'SYN-original');
  await call('PATCH', `/claims/${a.body.claim_id}`, { owner_id: 'SYN-owner' });
  reload(file);
  const retry = await call('POST', '/claims', claim(), principal(), 'SYN-original');
  assert.deepEqual(retry, a);
  assert.equal((await call('GET', `/claims/${a.body.claim_id}`)).body.owner_id, 'SYN-owner');
}));

test('legacy unscoped replay records are retained but never served or blindly executed', () => withApi(async (call, file) => {
  const a = await call('POST', '/claims', claim(), principal(), 'SYN-new');
  persistWorkspaceState(file); const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete snapshot.scoped_idem; delete snapshot.scoped_idem_version;
  const legacy = ['POST /claims SYN-legacy', { status: 201, body: { claim_id: a.body.claim_id, secret_fixture: 'SYN-private-old-response' } }];
  snapshot.idem = [legacy]; fs.writeFileSync(file, JSON.stringify(snapshot));
  const originalBytes = fs.readFileSync(file);
  resetWorkspaceStore(); rehydrateWorkspaceState(file); assert.deepEqual(fs.readFileSync(file), originalBytes, 'Read does not migrate or rewrite');
  const retry = await call('POST', '/claims', claim(), principal('SYN-WS-B'), 'SYN-legacy');
  assert.equal(retry.status, 409); assert.equal(retry.body.error.code, 'LEGACY_REPLAY_REVIEW_REQUIRED');
  assert.equal(retry.body.secret_fixture, undefined); assert.equal(retry.body.claim_id, undefined);
  assert.equal((await call('GET', '/claims')).body.total_count, 1);
  persistWorkspaceState(file); const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(saved.idem, [legacy]); assert.equal(saved.claims[0].claim_id, a.body.claim_id);
}));

test('invalid scoped replay metadata refuses reload without clearing live claims or overwriting file', () => withApi(async (call, file) => {
  const a = await call('POST', '/claims', claim(), principal(), 'SYN-good');
  persistWorkspaceState(file); const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
  snapshot.scoped_idem_version = 999; snapshot.scoped_idem = [];
  fs.writeFileSync(file, JSON.stringify(snapshot)); const bytes = fs.readFileSync(file);
  assert.throws(() => rehydrateWorkspaceState(file), /replay/i);
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.equal((await call('GET', `/claims/${a.body.claim_id}`)).status, 200);
}));

test('tampered response body/digest or malformed scoped key refuses reload', () => withApi(async (call, file) => {
  await call('POST', '/claims', claim(), principal(), 'SYN-good'); persistWorkspaceState(file);
  const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert(Array.isArray(original.scoped_idem), 'New snapshots must write scoped replay metadata');
  for (const tamper of [
    (s: any) => { s.scoped_idem[0][1].body = { forged: true }; },
    (s: any) => { s.scoped_idem[0][1].payload_sha256 = 'bad'; },
    (s: any) => { s.scoped_idem[0][0] = 'not-a-scoped-key'; },
    (s: any) => { s.scoped_idem[0][0] = JSON.stringify(JSON.parse(s.scoped_idem[0][0]), null, 2); },
    (s: any) => { s.scoped_idem.push(structuredClone(s.scoped_idem[0])); },
    (s: any) => { s.scoped_idem[0][1].status = 500; },
  ]) {
    const changed = structuredClone(original); tamper(changed); fs.writeFileSync(file, JSON.stringify(changed));
    assert.throws(() => rehydrateWorkspaceState(file), /replay/i);
  }
}));

test('replay capacity exhaustion fails closed, without evicting old successful receipt', () => withApi(async (call, file) => {
  const a = await call('POST', '/claims', claim(), principal(), 'SYN-retained'); persistWorkspaceState(file);
  const snapshot = JSON.parse(fs.readFileSync(file, 'utf8')); assert(Array.isArray(snapshot.scoped_idem));
  const [key, record] = snapshot.scoped_idem[0]; const scope = JSON.parse(key);
  snapshot.scoped_idem = Array.from({ length: 10000 }, (_, i) => {
    const copy = [...scope]; copy[copy.length - 1] = i ? 'SYN-capacity:' + i : 'SYN-retained'; return [JSON.stringify(copy), structuredClone(record)];
  });
  fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const fresh = await call('POST', '/claims', claim('SYN-fresh'));
  assert.equal(fresh.status, 503); assert.equal(fresh.body.error.code, 'REPLAY_CAPACITY_REVIEW_REQUIRED');
  assert.equal((await call('POST', '/claims', claim(), principal(), 'SYN-retained')).body.claim_id, a.body.claim_id);
  assert.equal((await call('GET', '/claims')).body.total_count, 1);
}));

test('failed validation does not poison corrected retry under same key', () => withApi(async call => {
  assert.equal((await call('POST', '/claims', {}, principal(), 'SYN-correct')).status, 400);
  assert.equal((await call('POST', '/claims', claim(), principal(), 'SYN-correct')).status, 201);
}));

test('persisted scoped entries have payload and response hashes rather than unscoped cached success', () => withApi(async (call, file) => {
  const made = await call('POST', '/claims', claim(), principal(), 'SYN-persist'); persistWorkspaceState(file);
  const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(snapshot.version, 1); assert.equal(snapshot.scoped_idem_version, 1); assert.deepEqual(snapshot.idem, []);
  const [key, record] = snapshot.scoped_idem[0]; const scope = JSON.parse(key);
  assert.equal(scope.length, 7); assert.equal(scope[0], 'account'); assert.equal(scope[1], 'SYN-WS-A');
  assert.equal(record.payload_sha256, hash(claim())); assert.equal(record.response_sha256, hash(made.body));
}));

test('failed initialization of malformed replay file leaves active persistence target unchanged', () => withApi(async (call, file) => {
  await call('POST', '/claims', claim(), principal(), 'SYN-existing'); persistWorkspaceState(file);
  const snapshot = JSON.parse(fs.readFileSync(file, 'utf8')); snapshot.scoped_idem_version = 999;
  const broken = path.join(path.dirname(file), 'broken.json'); fs.writeFileSync(broken, JSON.stringify(snapshot)); const originalBytes = fs.readFileSync(broken);
  assert.throws(() => initWorkspacePersistence(broken), /replay/i);
  assert.equal((await call('POST', '/claims', claim('SYN-next'), principal(), 'SYN-next')).status, 201);
  assert.deepEqual(fs.readFileSync(broken), originalBytes);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).claims.length, 2);
}));

test('simultaneous identical retries share one claim and keep scoped identity after reload', () => withApi(async (call, file) => {
  const results = await Promise.all([call('POST', '/claims', claim(), principal(), 'SYN-concurrent'), call('POST', '/claims', claim(), principal(), 'SYN-concurrent')]);
  assert.equal(results[0].status, 201); assert.deepEqual(results[0], results[1]);
  reload(file);
  const other = await call('POST', '/claims', claim(), principal('SYN-WS-B'), 'SYN-concurrent');
  assert.equal(other.status, 201); assert.notEqual(other.body.claim_id, results[0].body.claim_id); assert.equal(other.body.tenant_id, 'SYN-WS-B');
  assert.equal((await call('GET', '/claims')).body.total_count, 1);
  // One process + JSON reload, not independent-process or PostgreSQL concurrency.
}));
