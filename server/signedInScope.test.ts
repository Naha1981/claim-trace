import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { attachSignedInScope, signToken, authSecret } from './auth';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';

const sha = (c: string) => 'sha256:' + c.repeat(64);
const tokenFor = (id: string, tenant: string) =>
  signToken({ user_id: id, email: `${id}@example.invalid`, role: 'claims_manager', tenant_id: tenant }, authSecret());
const claim = (policy: string) => ({
  policy_id: policy, claim_type: 'funeral', deceased_person_id: sha('b'), claimant_person_id: sha('c'),
  date_of_death: '2026-11-20', amount_claimed_cents: 100000, channel: 'agent_app', agent_id: 'agt_x', consent_id: 'cns_x',
});

async function withApp(fn: (base: string) => Promise<void>) {
  resetWorkspaceStore();
  const app = express();
  app.use(express.json());
  app.use('/api', attachSignedInScope()); // login NOT enforced, as on the live sample host
  app.use('/api/v1', workspaceApiRoutes());
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  try { await fn(`http://127.0.0.1:${(srv.address() as { port: number }).port}`); } finally { srv.close(); }
}
let k = 0;
const call = (base: string, m: string, p: string, body?: unknown, h: Record<string, string> = {}) =>
  fetch(base + p, { method: m, headers: { 'content-type': 'application/json', 'idempotency-key': `sis-${++k}`, ...h }, body: body === undefined ? undefined : JSON.stringify(body) })
    .then(async (r) => ({ status: r.status, body: await r.json() as any }));

test('signed-in claims land in the user tenant, not the shared sample tenant, even with login off', () => withApp(async (base) => {
  const a = { authorization: 'Bearer ' + tokenFor('usr_a', 'ten_a') };
  const b = { authorization: 'Bearer ' + tokenFor('usr_b', 'ten_b') };
  const made = await call(base, 'POST', '/api/v1/claims', claim('pol_A_ONLY'), a);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.tenant_id, 'ten_a');

  const own = await call(base, 'GET', '/api/v1/claims', undefined, a);
  assert.deepEqual(own.body.items.map((c: any) => c.policy_id), ['pol_A_ONLY']);

  const other = await call(base, 'GET', '/api/v1/claims', undefined, b);
  assert.deepEqual(other.body.items, [], 'another signed-in tenant sees nothing');
  assert.ok([403, 404].includes((await call(base, 'GET', `/api/v1/claims/${made.body.claim_id}`, undefined, b)).status), 'cross-tenant read is denied');

  const visitor = await call(base, 'GET', '/api/v1/claims');
  assert.equal(visitor.body.items.some((c: any) => c.policy_id === 'pol_A_ONLY'), false, 'visitor sample tenant never sees a signed-in tenant claim');
}));

test('a signed-in user cannot choose another tenant with the x-tenant-id header', () => withApp(async (base) => {
  const a = { authorization: 'Bearer ' + tokenFor('usr_a', 'ten_a') };
  const b = { authorization: 'Bearer ' + tokenFor('usr_b', 'ten_b') };
  await call(base, 'POST', '/api/v1/claims', claim('pol_A2'), a);
  const spoof = await call(base, 'GET', '/api/v1/claims', undefined, { ...b, 'x-tenant-id': 'ten_a' });
  assert.deepEqual(spoof.body.items, [], 'header cannot override the token tenant');
}));

test('an invalid token is denied, never silently downgraded to visitor mode', () => withApp(async (base) => {
  const bad = await call(base, 'POST', '/api/v1/claims', claim('pol_BAD'), { authorization: 'Bearer not-a-real-token' });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.tenant_id, undefined);
}));
