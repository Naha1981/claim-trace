import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetWorkspaceStore();
  const a = express();
  a.use(express.json());
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `v9-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('P1-9b: PATCH claims, duplicate-check list+audit, appeals list+get, openapi.json', () => withServer(async () => {
  const mk = await call('POST', '/v1/claims', { policy_id: 'pol_9b', claim_type: 'funeral', deceased_person_id: 'sha256:' + 'd'.repeat(64), claimant_person_id: 'sha256:' + 'c'.repeat(64), date_of_death: '2026-11-20', amount_claimed_cents: 100000, channel: 'branch', consent_id: 'cns_9b' });
  const id = mk.body.claim_id;
  // PATCH: editable fields work, protected fields refused.
  const p1 = await call('PATCH', `/v1/claims/${id}`, { owner_id: 'usr_cm2', channel: 'branch_walkin' });
  assert.equal(p1.status, 200, JSON.stringify(p1.body));
  assert.equal(p1.body.owner_id, 'usr_cm2');
  const p2 = await call('PATCH', `/v1/claims/${id}`, { status: 'approved' });
  assert.equal(p2.status, 400);
  assert.equal(p2.body.error.code, 'FIELD_NOT_PATCHABLE');
  // Duplicate checks: run one, list it, read its audit.
  const dc = await call('POST', '/v1/duplicate-checks', { claim_id: id });
  assert.equal(dc.status, 201, JSON.stringify(dc.body));
  const list = await call('GET', '/v1/duplicate-checks');
  assert.ok(list.body.items.some((d: { duplicate_check_id: string }) => d.duplicate_check_id === dc.body.duplicate_check_id));
  const dca = await call('GET', `/v1/duplicate-checks/${dc.body.duplicate_check_id}/audit`);
  assert.equal(dca.status, 200, JSON.stringify(dca.body));
  // Appeals: propose an adverse action, approve it, appeal it, list + get.
  const aa = await call('POST', '/v1/adverse-actions', { claim_id: id, action_type: 'hold', reason_code: 'doc_review', reason_text: 'Documents under review', evidence_ids: [] });
  assert.equal(aa.status, 201, JSON.stringify(aa.body));
  const appr = await call('POST', `/v1/adverse-actions/${aa.body.adverse_action_id}/approval`, { decision: 'approve', reason: 'Reviewed' }, { 'x-nahashield-demo-user': 'usr_approver' });
  assert.equal(appr.status, 200, JSON.stringify(appr.body));
  const ap = await call('POST', '/v1/appeals', { claim_id: id, adverse_action_id: aa.body.adverse_action_id, claimant_id: 'psn_c9b', appeal_reason: 'The documents are genuine' }, { 'x-nahashield-demo-role': 'beneficiary' });
  assert.equal(ap.status, 201, JSON.stringify(ap.body));
  const aplist = await call('GET', '/v1/appeals');
  assert.ok(aplist.body.items.some((a: { appeal_id: string }) => a.appeal_id === ap.body.appeal_id));
  const apget = await call('GET', `/v1/appeals/${ap.body.appeal_id}`);
  assert.equal(apget.body.appeal_reason, 'The documents are genuine');
  // Tenant isolation.
  const other = { 'x-tenant-id': 'ten_other' };
  assert.equal((await call('GET', `/v1/appeals/${ap.body.appeal_id}`, undefined, other)).status, 404);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('PATCH', `/v1/claims/${id}`, { owner_id: 'x' }, other)).status, 404);
  // OpenAPI.
  const spec = await call('GET', '/v1/openapi.json');
  assert.equal(spec.body.openapi, '3.0.3');
  assert.ok(Object.keys(spec.body.paths).length >= 40, String(Object.keys(spec.body.paths).length));
  assert.ok(spec.body.paths['/claims/{claimId}'].patch);
  assert.ok(spec.body.paths['/voice/command']);
}));
