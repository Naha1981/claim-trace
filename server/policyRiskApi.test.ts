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
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `pi-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const post = (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, b, h);

test('P1-4 endpoint: derived + supplied facts raise indicators, audited, no auto action, tenant-safe', () => withServer(async () => {
  const mk = await post('/v1/claims', { policy_id: 'pol_pi', claim_type: 'funeral', deceased_person_id: 'psn_dec9', claimant_person_id: 'psn_cl9', date_of_death: '2026-11-20', amount_claimed_cents: 2500000, channel: 'agent_app', agent_id: 'agt_pi', consent_id: 'cns_pi' });
  const id = mk.body.claim_id;
  const r = await post(`/v1/claims/${id}/policy-risk-indicators`, { policy_issue_date: '2026-11-19', beneficiary_relationship: 'unrelated', proposer_is_third_party: true });
  assert.equal(r.status, 200);
  const ids = r.body.indicators.map((i: { rule_id: string }) => i.rule_id);
  assert.ok(ids.includes('PI-01') && ids.includes('PI-05') && ids.includes('PI-06'), JSON.stringify(ids));
  assert.equal(r.body.automatic_adverse_action, false);
  assert.ok(r.body.indicators.every((i: { innocent_explanations: string[]; next_human_step: string }) => i.innocent_explanations.length >= 1 && i.next_human_step.startsWith('A person')));
  const claim = (await call('GET', `/v1/claims/${id}`)).body;
  assert.ok(claim.indicators.some((i: { rule_id: string }) => i.rule_id === 'PI-01'));
  const audit = await call('GET', `/v1/claims/${id}/audit`);
  assert.ok(audit.body.items.some((e: { action: string }) => e.action === 'claim.policy_indicators_run'));
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await post(`/v1/claims/${id}/policy-risk-indicators`, {}, { 'x-tenant-id': 'ten_other' })).status, 404);
}));
