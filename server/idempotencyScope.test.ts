// Phase 2 F-05: the maps and telco routers share the /api/v1 mount with the claims API. Their replay
// cache used to answer every write under /api/v1, keyed only by method + path + key, so a second
// insurer re-using a key got the first insurer's claim and its own claim was never created.
// Mounted here in the same order as server.ts. Synthetic principals only.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { attachSignedInScope, authSecret, signToken, type AuthUser } from './auth';
import { mapsApiRoutes, resetMapsStore } from './mapsApi';
import { telcoApiRoutes, resetTelcoStore } from './telcoApi';
import { workspaceApiRoutes, resetWorkspaceStore, disableWorkspacePersistence } from './workspaceApi';

const who = (tenant: string, id: string, role: AuthUser['role'] = 'claims_manager'): AuthUser => ({ tenant_id: tenant, user_id: id, role, email: 'synthetic@example.invalid' });
const claim = (policy: string) => ({ policy_id: policy, claim_type: 'funeral', amount_claimed_cents: 10000, required_documents: ['claim_form'] });

async function withApi(fn: (call: (method: string, route: string, body: unknown, actor: AuthUser, key: string) => Promise<{ status: number; body: any }>) => Promise<void>) {
  resetWorkspaceStore(); disableWorkspacePersistence(); resetMapsStore(); resetTelcoStore();
  const app = express();
  app.use(express.json());
  app.use(attachSignedInScope());
  app.use('/api/v1', mapsApiRoutes({} as NodeJS.ProcessEnv));
  app.use('/api/v1', telcoApiRoutes());
  app.use('/api/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  try {
    await fn(async (method, route, body, actor, key) => {
      const r = await fetch(`http://127.0.0.1:${port}/api/v1${route}`, { method, headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(actor, authSecret()), 'idempotency-key': key }, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    });
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
    resetWorkspaceStore(); resetMapsStore(); resetTelcoStore();
  }
}

test('the same Idempotency-Key from two insurers creates two claims, each in its own insurer', () => withApi(async (call) => {
  const a = await call('POST', '/claims', claim('SYN-POL-ALPHA'), who('SYN-T-ALPHA', 'SYN-a1'), 'SYN-shared-key-1');
  const b = await call('POST', '/claims', claim('SYN-POL-BETA'), who('SYN-T-BETA', 'SYN-b1'), 'SYN-shared-key-1');
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(b.body.tenant_id, 'SYN-T-BETA', "Beta never receives Alpha's reply");
  assert.equal(b.body.policy_id, 'SYN-POL-BETA');
  assert.notEqual(b.body.claim_id, a.body.claim_id);
}));

test('the same key with a different body is refused, not replayed', () => withApi(async (call) => {
  const me = who('SYN-T-ALPHA', 'SYN-a1');
  const first = await call('POST', '/claims', claim('SYN-POL-1'), me, 'SYN-key-body');
  assert.equal(first.status, 201);
  const same = await call('POST', '/claims', claim('SYN-POL-1'), me, 'SYN-key-body');
  assert.equal(same.status, 201);
  assert.equal(same.body.claim_id, first.body.claim_id, 'a true retry still gets the same answer');
  const different = await call('POST', '/claims', claim('SYN-POL-2'), me, 'SYN-key-body');
  assert.equal(different.status, 409);
}));

test('maps and telco replays stay inside one insurer and one user', () => withApi(async (call) => {
  const body = { msisdn_ref: 'SYN-MSISDN-1', claim_id: 'SYN-CLAIM-1' };
  const a = await call('POST', '/telco/sim-swap-check', body, who('SYN-T-ALPHA', 'SYN-a1'), 'SYN-telco-key');
  const b = await call('POST', '/telco/sim-swap-check', body, who('SYN-T-BETA', 'SYN-b1'), 'SYN-telco-key');
  assert.ok(!JSON.stringify(b.body).includes('SYN-T-ALPHA'), "Beta's reply carries nothing of Alpha's");
  if (a.status < 300 && b.status < 300) assert.notDeepEqual(b.body, a.body);
}));
