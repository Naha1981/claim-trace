// Prompt 6: synthetic in-process regression evidence, not live identity/privacy acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { popiaRoutes, resetPopiaStore } from './popiaApi';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';

async function withApi(fn: (call: (method: string, path: string, body?: unknown, options?: { tenant?: string; user?: string; role?: string; omitKey?: boolean }) => Promise<{ status: number; body: any }>) => Promise<void>) {
  resetPopiaStore(); resetWorkspaceStore();
  const app = express(); app.use(express.json()); app.use('/v1', popiaRoutes()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  let n = 0;
  const call = async (method: string, path: string, body?: unknown, options: { tenant?: string; user?: string; role?: string; omitKey?: boolean } = {}) => {
    const res = await fetch(base + path, { method, headers: {
      connection: 'close', 'content-type': 'application/json',
      ...(!options.omitKey ? { 'idempotency-key': `SYN-P6-${++n}` } : {}),
      'x-tenant-id': options.tenant ?? 'SYN-P6-tenant', 'x-nahashield-demo-user': options.user ?? 'SYN-P6-reviewer',
      'x-nahashield-demo-role': options.role ?? 'claims_manager',
    }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call); } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
const request = { subject_ref: 'SYN-P6-subject-a', request_type: 'deletion', detail: 'SYNTHETIC request for review; not authority to erase evidence' };

test('P6 rights request needs key/type/subject but remains human work, not deletion or export', () => withApi(async call => {
  assert.equal((await call('POST', '/popia/requests', request, { omitKey: true })).status, 400);
  assert.equal((await call('POST', '/popia/requests', { ...request, request_type: 'unsupported' })).status, 400);
  assert.equal((await call('POST', '/popia/requests', { ...request, subject_ref: '' })).status, 400);
  const c = await call('POST', '/claims', { policy_id: 'SYN-P6-policy', claim_type: 'funeral', amount_claimed_cents: 1000 });
  const r = await call('POST', '/popia/requests', { ...request, subject_ref: c.body.claim_id });
  assert.equal(r.status, 201); assert.equal(r.body.status, 'received');
  assert.match(r.body.next_human_step, /Nothing is exported or deleted automatically/);
  assert.equal((await call('GET', `/claims/${c.body.claim_id}`)).status, 200);
}));

test('P6 rights resolution requires reason and rejects a different tenant; record completion is not erasure', () => withApi(async call => {
  const r = await call('POST', '/popia/requests', request);
  const path = `/popia/requests/${r.body.request_id}/resolution`;
  assert.equal((await call('POST', path, { status: 'completed', outcome: '' })).status, 400);
  assert.equal((await call('POST', path, { status: 'completed', outcome: 'SYNTHETIC review' }, { tenant: 'SYN-P6-other' })).status, 404);
  const done = await call('POST', path, { status: 'completed', outcome: 'SYNTHETIC human work recorded, not proof of deletion' });
  assert.equal(done.status, 200); assert.equal(done.body.resolution.by, 'SYN-P6-reviewer');
  const other = await call('GET', '/popia/requests', undefined, { tenant: 'SYN-P6-other' });
  assert.deepEqual(other.body.items, []);
}));

test('P6 breach alert stays an unsent draft and beneficiary cannot raise one', () => withApi(async call => {
  const b = { summary: 'SYNTHETIC test alert only', severity: 'priority_review' };
  assert.equal((await call('POST', '/popia/breach-alerts', b, { role: 'beneficiary' })).status, 403);
  const r = await call('POST', '/popia/breach-alerts', b);
  assert.equal(r.status, 201); assert.equal(r.body.status, 'draft'); assert.equal(r.body.send_disabled, true);
  assert.match(r.body.next_human_step, /nothing is sent/);
}));

test('P6-G03 required subject-level privacy: beneficiary must not read another subject request via tenant POPIA view', {
  todo: 'OPEN P6-G03: sample POPIA view checks tenant/role but returns tenant-wide rights requests even for a beneficiary. No runtime fix or live-data authority in this documentation outcome.',
}, () => withApi(async call => {
  const r = await call('POST', '/popia/requests', request);
  assert.equal(r.status, 201);
  const v = await call('GET', '/popia/view', undefined, { user: 'SYN-P6-unrelated-beneficiary', role: 'beneficiary' });
  assert.equal(v.status, 200);
  assert.equal(v.body.data_subject_requests.some((d: any) => d.subject_ref === request.subject_ref), false, 'Unrelated subject request is currently visible in same-tenant sample view');
}));
