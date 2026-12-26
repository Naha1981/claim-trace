// F-14 (Prompt 2): optimistic locking on claim PATCH. A caller that read version N
// sends If-Match "vN" (or expected_version: N); a stale write is rejected 409 and
// changes nothing — two simultaneous users can never silently overwrite each other.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { attachSignedInScope, signToken, authSecret, type AuthUser } from './auth';
import { workspaceApiRoutes, resetWorkspaceStore, disableWorkspacePersistence } from './workspaceApi';
import { resetSavingsStore } from './savingsLedger';

const maker: AuthUser = { user_id: 'f14-maker', role: 'claims_manager', tenant_id: 'ten_f14', email: 'synthetic@example.invalid' };

async function withApi(fn: (call: (method: string, route: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: any; etag: string | null }>) => Promise<void>) {
  disableWorkspacePersistence(); resetWorkspaceStore(); resetSavingsStore();
  const app = express(); app.use(express.json(), attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const srv = app.listen(0, '127.0.0.1'); await new Promise<void>((r) => srv.once('listening', r));
  const port = (srv.address() as { port: number }).port;
  const call = async (method: string, route: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}/v1${route}`, {
      method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(maker, authSecret()), 'idempotency-key': `f14-${method}-${route}-${Math.random()}`, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => ({})), etag: res.headers.get('etag') };
  };
  try { await fn(call); } finally { await new Promise<void>((r) => srv.close(() => r())); }
}

test('F-14: stale If-Match write gets 409 VERSION_CONFLICT with the plain-English message and changes nothing', () => withApi(async (call) => {
  const created = await call('POST', '/claims', { policy_id: 'POL-F14', claim_type: 'funeral', amount_claimed_cents: 50000 });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.claim_id as string;
  assert.equal(created.body.version, 1);

  // First writer at v1 succeeds and moves the claim to v2.
  const first = await call('PATCH', `/claims/${id}`, { owner_id: 'usr_first_writer' }, { 'if-match': '"v1"' });
  assert.equal(first.status, 200);
  assert.equal(first.body.version, 2);
  assert.equal(first.etag, '"v2"');

  // Second writer still holding v1 is refused — and the first writer's value survives.
  const stale = await call('PATCH', `/claims/${id}`, { owner_id: 'usr_second_writer' }, { 'if-match': '"v1"' });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, 'VERSION_CONFLICT');
  assert.equal(stale.body.error.message, 'Someone else updated this claim — refresh to see their changes. Nothing was saved.');
  assert.equal(stale.body.error.current_version, 2);
  const after = await call('GET', `/claims/${id}`);
  assert.equal(after.body.owner_id, 'usr_first_writer');
  assert.equal(after.body.version, 2);

  // expected_version in the body works the same way, both directions.
  assert.equal((await call('PATCH', `/claims/${id}`, { owner_id: 'usr_third', expected_version: 1 })).status, 409);
  const fresh = await call('PATCH', `/claims/${id}`, { owner_id: 'usr_third', expected_version: 2 });
  assert.equal(fresh.status, 200);
  assert.equal(fresh.body.owner_id, 'usr_third');
  assert.equal(fresh.body.version, 3);

  // Back-compat: a PATCH with no version precondition still applies (older clients).
  const legacy = await call('PATCH', `/claims/${id}`, { owner_id: 'usr_legacy_client' });
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.version, 4);
}));
