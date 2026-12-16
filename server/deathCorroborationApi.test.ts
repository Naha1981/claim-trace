import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';

// P1-3 endpoint: corroboration from the claim's own documents and evidence,
// cross-claim correlation inside the tenant, conflicts open indicators,
// audited; cross-tenant denial.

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
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `dc-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const post = (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, b, h);

async function makeClaim(docs: Array<Record<string, unknown>>, deceased = 'psn_dec1'): Promise<string> {
  const r = await post('/v1/claims', { policy_id: 'pol_dc', claim_type: 'funeral', deceased_person_id: deceased, claimant_person_id: 'psn_cl1', date_of_death: '2026-11-20', amount_claimed_cents: 2500000, channel: 'agent_app', agent_id: 'agt_dc', consent_id: 'cns_dc', documents: docs });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.claim_id;
}

test('P1-3: two groups corroborate; one is partial; same deceased on another claim flags review + indicator + audit', () => withServer(async () => {
  const id = await makeClaim([{ document_type: 'death_certificate', sha256_hash: 'sha256:' + 'a'.repeat(64) }, { document_type: 'mortuary_register' }]);
  const r = await post(`/v1/claims/${id}/death-corroboration`, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'corroborated');
  assert.equal(r.body.independent_group_count, 2);
  assert.equal(r.body.never_a_verdict, true);

  const partial = await makeClaim([{ document_type: 'death_certificate' }], 'psn_dec2');
  const rp = await post(`/v1/claims/${partial}/death-corroboration`, {});
  assert.equal(rp.body.status, 'partially_corroborated');
  assert.equal(rp.body.human_review_required, true);

  const dup = await makeClaim([{ document_type: 'death_certificate', sha256_hash: 'sha256:' + 'a'.repeat(64) }], 'psn_dec1');
  const rd = await post(`/v1/claims/${dup}/death-corroboration`, {});
  assert.equal(rd.body.status, 'conflicts_for_human_review');
  const kinds = rd.body.conflicts.map((c: { kind: string }) => c.kind);
  assert.ok(kinds.includes('duplicate_death_claim') && kinds.includes('shared_death_certificate'));
  assert.ok(rd.body.innocent_explanations.length >= 2);
  assert.ok(!JSON.stringify(rd.body).match(/fake death|fraudster/i));

  const claim = (await call('GET', `/v1/claims/${dup}`)).body;
  assert.ok(claim.indicators.some((i: { rule_id: string }) => i.rule_id.startsWith('DC-')), 'conflict opened an indicator');
  const audit = await call('GET', `/v1/claims/${dup}/audit`);
  assert.ok(audit.body.items.some((e: { action: string }) => e.action === 'claim.death_corroboration_run'));

  const other = await post(`/v1/claims/${dup}/death-corroboration`, {}, { 'x-tenant-id': 'ten_other' });
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal(other.status, 404);
}));
