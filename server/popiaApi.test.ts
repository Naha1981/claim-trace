import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { popiaRoutes, resetPopiaStore, maskingForRole } from './popiaApi';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetWorkspaceStore(); resetPopiaStore();
  const a = express();
  a.use(express.json());
  a.use('/v1', popiaRoutes());
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `pp-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('P2 POPIA view: consent coverage, retention, masking by role, DSR lifecycle, breach alert draft', () => withServer(async () => {
  await call('POST', '/v1/claims', { policy_id: 'pol_pp', claim_type: 'funeral', deceased_person_id: 'sha256:' + 'a'.repeat(64), claimant_person_id: 'sha256:' + 'b'.repeat(64), date_of_death: '2026-11-21', amount_claimed_cents: 50000, channel: 'agent_app', agent_id: 'agt_pp', consent_id: 'cns_pp' });
  const v = await call('GET', '/v1/popia/view');
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal(v.body.consent.claims_total, 1);
  assert.equal(v.body.consent.claims_with_consent, 1);
  assert.equal(v.body.retention_by_category.length, 6);
  // Claim without consent flags as a gap, never a pass.
  await call('POST', '/v1/claims', { policy_id: 'pol_pp2', claim_type: 'funeral', deceased_person_id: 'sha256:' + 'c'.repeat(64), claimant_person_id: 'sha256:' + 'd'.repeat(64), date_of_death: '2026-11-21', amount_claimed_cents: 50000, channel: 'branch', consent_id: '' });
  const v2 = await call('GET', '/v1/popia/view');
  assert.equal(v2.body.consent.claims_total, 2);
  assert.equal(v2.body.consent.claims_with_consent, 1);
  // Masking: sensitive fields never clear, role-dependent clear list.
  assert.deepEqual(maskingForRole('agent').visible_in_clear, ['claim_id', 'status']);
  assert.ok(maskingForRole('compliance').always_masked.includes('sa_id_number'));
  // DSR lifecycle with validation.
  assert.equal((await call('POST', '/v1/popia/requests', { subject_ref: 'pol_pp', request_type: 'nonsense' })).status, 400);
  const d = await call('POST', '/v1/popia/requests', { subject_ref: 'pol_pp', request_type: 'access', detail: 'Subject asks what data the scheme holds.' });
  assert.equal(d.status, 201, JSON.stringify(d.body));
  assert.equal(d.body.status, 'received');
  assert.ok(d.body.next_human_step.includes('person'));
  const rr = await call('POST', `/v1/popia/requests/${d.body.request_id}/resolution`, { status: 'completed', outcome: 'Verified the requester; report prepared for hand delivery.' });
  assert.equal(rr.body.status, 'completed');
  assert.equal(rr.body.resolution.by, 'usr_demo');
  // Breach alert is a draft; sending stays disabled.
  const b = await call('POST', '/v1/popia/breach-alerts', { summary: 'Sample: a laptop with exports was reported missing.', severity: 'priority_review' });
  assert.equal(b.status, 201);
  assert.equal(b.body.send_disabled, true);
  // Tenant isolation: other tenant sees none of it.
  const other = await call('GET', '/v1/popia/requests', undefined, { 'x-tenant-id': 'ten_other' });
  assert.equal(other.body.items.length, 0);
  // Beneficiary cannot raise a breach alert.
  const denied = await call('POST', '/v1/popia/breach-alerts', { summary: 'x' }, { 'x-nahashield-demo-role': 'beneficiary' });
  assert.equal(denied.status, 403);
}));
