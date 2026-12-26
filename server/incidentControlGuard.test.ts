// Prompt 1 NEW-01 guard: the kill-switch factory mounted BARE must fail closed —
// demo headers alone earn 401, never a tenant. Only an explicit
// { allowDemoHeaders: true } opt-in (sample/demo mode) restores the header path,
// and a verified sign-in works in both mountings.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { incidentControlRoutes, resetIncidentStore } from './incidentControl';
import { attachSignedInScope, signToken, authSecret, type AuthUser } from './auth';

const DEMO = { 'x-nahashield-demo-role': 'insurer_admin', 'x-tenant-id': 'ten_guard' };

async function serve(guarded: boolean, withAuth: boolean) {
  resetIncidentStore();
  const a = express();
  a.use(express.json());
  if (withAuth) a.use(attachSignedInScope());
  a.use('/ops', guarded ? incidentControlRoutes({ allowDemoHeaders: true }) : incidentControlRoutes());
  const srv = a.listen(0, '127.0.0.1');
  await new Promise<void>((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  return { call, close: () => new Promise<void>((r) => srv.close(() => r())) };
}

test('bare factory: demo headers alone get 401 on read and write (fail closed)', async () => {
  const s = await serve(false, false);
  try {
    const list = await s.call('GET', '/ops/kill-switch', undefined, DEMO);
    assert.equal(list.status, 401);
    assert.equal(list.body.error.code, 'AUTH_REQUIRED');
    const off = await s.call('POST', '/ops/kill-switch/rule/collision-d/disable', { reason: 'probe' }, DEMO);
    assert.equal(off.status, 401);
    assert.equal((await s.call('GET', '/ops/kill-switch')).status, 401);
  } finally { await s.close(); }
});

test('explicit demo opt-in restores the sample-mode header path', async () => {
  const s = await serve(true, false);
  try {
    assert.equal((await s.call('GET', '/ops/kill-switch', undefined, DEMO)).status, 200);
    const off = await s.call('POST', '/ops/kill-switch/rule/collision-d/disable', { reason: 'probe' }, DEMO);
    assert.equal(off.status, 200);
    assert.equal(off.body.tenant_id, 'ten_guard');
  } finally { await s.close(); }
});

test('verified sign-in works on the bare factory (guard does not break real auth)', async () => {
  const s = await serve(false, true);
  try {
    const admin: AuthUser = { user_id: 'guard-admin', role: 'insurer_admin', tenant_id: 'ten_guard', email: 'synthetic@example.invalid' };
    const h = { authorization: 'Bearer ' + signToken(admin, authSecret()) };
    assert.equal((await s.call('GET', '/ops/kill-switch', undefined, h)).status, 200);
    const off = await s.call('POST', '/ops/kill-switch/rule/collision-d/disable', { reason: 'probe' }, h);
    assert.equal(off.status, 200);
    assert.equal(off.body.tenant_id, 'ten_guard');
  } finally { await s.close(); }
});
