import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';
import { schedulerRoutes, resetSchedulerStore, runScheduledJob } from './scheduler';

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetWorkspaceStore();
  resetSchedulerStore();
  const a = express();
  a.use(express.json());
  a.use('/v1', schedulerRoutes());
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `sc-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('P2 scheduler: 9 jobs registered, manual run produces drafts only, ops screen lists runs', () => withServer(async () => {
  const ops = await call('GET', '/v1/ops/scheduler');
  assert.equal(ops.status, 200, JSON.stringify(ops.body));
  assert.equal(ops.body.jobs.length, 9);
  assert.ok(ops.body.jobs.every((j: { external_effects: string }) => j.external_effects === 'drafts_only'));
  assert.equal(ops.body.external_effects, 'approval_gated');
  // Seed a claim with an agent and missing docs, then run jobs.
  await call('POST', '/v1/claims', { policy_id: 'pol_sc', claim_type: 'funeral', deceased_person_id: 'sha256:' + 'e'.repeat(64), claimant_person_id: 'sha256:' + 'f'.repeat(64), date_of_death: '2026-11-20', amount_claimed_cents: 100000, channel: 'agent_app', agent_id: 'agt_sc', consent_id: 'cns_sc' });
  const r1 = await call('POST', '/v1/ops/scheduler/daily_scoring/run');
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  assert.ok(r1.body.outputs.some((o: { kind: string }) => o.kind === 'score_draft'));
  assert.ok(r1.body.outputs.every((o: { status: string }) => o.status === 'draft'));
  const r2 = await call('POST', '/v1/ops/scheduler/daily_missing_docs/run');
  assert.ok(r2.body.outputs.some((o: { kind: string }) => o.kind === 'document_request_draft'));
  for (const j of ['hourly_ppr_sweep', 'weekly_duplicate_audit', 'weekly_graph_audit', 'monthly_retrospective', 'monthly_finance_pack', 'monthly_popia_review', 'monthly_security_review']) {
    const r = runScheduledJob(j as never, 'ten_demo');
    assert.equal(r.status, 'completed', j);
    assert.ok(r.outputs.every((o) => o.status === 'draft'), j);
  }
  const ops2 = await call('GET', '/v1/ops/scheduler');
  assert.ok(ops2.body.recent_runs.length >= 9);
  // Unknown job 404; tenant isolation.
  assert.equal((await call('POST', '/v1/ops/scheduler/nope/run')).status, 404);
  const other = await call('GET', '/v1/ops/scheduler', undefined, { 'x-tenant-id': 'ten_other' });
  assert.equal(other.body.recent_runs.length, 0);
}));
