// Synthetic in-process state regressions, NOT authenticated insurer or Finance acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';

type Result = { status: number; body: any };
async function withApi(fn: (call: (method: string, path: string, body?: unknown, user?: string, role?: string) => Promise<Result>) => Promise<void>) {
  resetWorkspaceStore();
  const app = express(); app.use(express.json()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  let id = 0;
  const call = async (method: string, path: string, body?: unknown, user = 'SYNTHETIC-maker', role = 'claims_manager'): Promise<Result> => {
    const res = await fetch(base + path, { method, headers: {
      connection: 'close', 'content-type': 'application/json', 'idempotency-key': `SYN-P5-${++id}`,
      'x-tenant-id': 'SYNTHETIC-p5-tenant', 'x-nahashield-demo-user': user, 'x-nahashield-demo-role': role,
    }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call); } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}
const claimBody = { policy_id: 'SYNTHETIC-P5-POLICY', claim_type: 'funeral', amount_claimed_cents: 10000, required_documents: ['claim_form'] };

test('P5 received claim without required documents is not approved, paid or clock-complete', () => withApi(async call => {
  const r = await call('POST', '/claims', claimBody);
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'received');
  assert.equal(r.body.amount_approved_cents, 0);
  assert.equal(r.body.amount_paid_cents, 0);
  assert.equal(r.body.clock_status, 'waiting_documents');
}));

test('P5 reduction is proposed, self-approval denied, independent review applied and audited', () => withApi(async call => {
  const c = await call('POST', '/claims', claimBody);
  const ref = c.body.claim_id;
  const proposal = await call('POST', `/claims/${ref}/decision`, { decision: 'reduce', amount_approved_cents: 7000, reason_code: 'SYNTHETIC-reviewed-source', approver_id: 'SYNTHETIC-forged' });
  assert.equal(proposal.status, 202);
  assert.equal(proposal.body.claim.status, 'received');
  assert.equal(proposal.body.adverse_action.automatic, false);
  const approval = `/adverse-actions/${proposal.body.adverse_action.adverse_action_id}/approval`;
  assert.equal((await call('POST', approval, { decision: 'approve' })).status, 403);
  const reviewed = await call('POST', approval, { decision: 'approve', reason: 'SYNTHETIC independent review' }, 'SYNTHETIC-checker');
  assert.equal(reviewed.status, 200);
  assert.equal(reviewed.body.approval.approver_id, 'SYNTHETIC-checker');
  const after = await call('GET', `/claims/${ref}`);
  assert.equal(after.body.status, 'approved');
  assert.equal(after.body.amount_approved_cents, 7000);
  assert.equal(after.body.amount_paid_cents, 0);
  const audit = await call('GET', `/claims/${ref}/audit`);
  assert(audit.body.items.some((x: any) => x.action === 'claim.decision_applied.reduce'));
}));

test('P5 overturning a held claim returns it to review and never automatically pays it', () => withApi(async call => {
  const c = await call('POST', '/claims', claimBody);
  const ref = c.body.claim_id;
  const a = await call('POST', '/adverse-actions', { claim_id: ref, action_type: 'hold', reason_code: 'SYNTHETIC-missing-evidence', reason_text: 'SYNTHETIC further source review' });
  assert.equal(a.status, 201);
  await call('POST', `/adverse-actions/${a.body.adverse_action_id}/approval`, { decision: 'approve' }, 'SYNTHETIC-original-checker');
  assert.equal((await call('GET', `/claims/${ref}`)).body.status, 'on_hold');
  const appeal = await call('POST', '/appeals', { claim_id: ref, adverse_action_id: a.body.adverse_action_id, claimant_id: 'SYNTHETIC-claimant', appeal_reason: 'SYNTHETIC corrected document' }, 'SYNTHETIC-claimant', 'beneficiary');
  assert.equal(appeal.status, 201);
  const decision = `/appeals/${appeal.body.appeal_id}/decision`;
  assert.equal((await call('POST', decision, { outcome: 'overturned' }, 'SYNTHETIC-original-checker')).status, 422);
  assert.equal((await call('POST', decision, { outcome: 'overturned', outcome_reason: 'SYNTHETIC correction reviewed' }, 'SYNTHETIC-appeal-reviewer')).status, 200);
  const after = await call('GET', `/claims/${ref}`);
  assert.equal(after.body.status, 'under_review');
  assert.equal(after.body.amount_paid_cents, 0);
}));

test('P5 payment instruction requires approval, respects approved ceiling and remains undispatched', () => withApi(async call => {
  const c = await call('POST', '/claims', claimBody);
  const path = `/claims/${c.body.claim_id}`;
  const instruction = { beneficiary_id: 'SYNTHETIC-beneficiary', amount_cents: 5000, approved_by: 'SYNTHETIC-forged' };
  assert.equal((await call('POST', path + '/payment-instruction', instruction, 'SYNTHETIC-finance', 'finance')).status, 422);
  assert.equal((await call('POST', path + '/decision', { decision: 'approve', reason_code: 'SYNTHETIC-completed-review' })).status, 200);
  assert.equal((await call('POST', path + '/payment-instruction', { ...instruction, amount_cents: 10001 }, 'SYNTHETIC-finance', 'finance')).status, 422);
  const recorded = await call('POST', path + '/payment-instruction', instruction, 'SYNTHETIC-finance', 'finance');
  assert.equal(recorded.status, 201);
  assert.equal(recorded.body.status, 'instructed_not_dispatched');
  assert.equal(recorded.body.approved_by, 'SYNTHETIC-finance');
  const after = await call('GET', path);
  assert.equal(after.body.status, 'approved');
  assert.equal(after.body.amount_paid_cents, 0);
}));
