// Signed synthetic HTTP + same-process JSON reload; NOT insurer/DB/legal acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachSignedInScope, authSecret, signToken } from './auth';
import { workspaceApiRoutes, resetWorkspaceStore, initWorkspacePersistence, disableWorkspacePersistence, persistWorkspaceState, rehydrateWorkspaceState } from './workspaceApi';

type Result = { status: number; body: any };
type Call = (method: string, route: string, body?: unknown, user?: string, tenant?: string) => Promise<Result>;
async function withApi(fn: (call: Call, file: string) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-review-safety-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); let seq = 0;
  const call: Call = async (method, route, body, user = 'SYN-maker', tenant = 'SYN-review-A') => {
    const token = signToken({ user_id: user, tenant_id: tenant, role: 'claims_manager', email: 'synthetic@example.invalid' }, authSecret());
    const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + token, 'idempotency-key': 'SYN-review-' + (++seq) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }); return { status: res.status, body: await res.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const reload = (file: string) => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };
const approvalBody = { decision: 'approve', reason: 'SYN independent source review' };
const outcomeBody = { outcome: 'overturned', outcome_reason: 'SYN independent correction reviewed' };
async function fixture(call: Call, type = 'hold', approve = true) {
  const created = await call('POST', '/claims', { policy_id: 'SYN-review-policy', claim_type: 'funeral', amount_claimed_cents: 10000 }); assert.equal(created.status, 201);
  const c = created.body.claim_id;
  const action = await call('POST', '/adverse-actions', { claim_id: c, action_type: type, reason_code: 'SYN-review', reason_text: 'SYN source review required', ...(type === 'reduce' ? { amount_cents: 7000 } : {}) }); assert.equal(action.status, 201);
  const a = action.body.adverse_action_id;
  let approved: Result | undefined;
  if (approve) { approved = await call('POST', `/adverse-actions/${a}/approval`, approvalBody, 'SYN-checker'); assert.equal(approved.status, 200); }
  return { c, a, approved };
}
async function appeal(call: Call, c: string, a: string) {
  const res = await call('POST', '/appeals', { claim_id: c, adverse_action_id: a, claimant_id: 'SYN-claimant', appeal_reason: 'SYN corrected source supplied' });
  assert.equal(res.status, 201); return res.body.appeal_id as string;
}
const audit = async (call: Call, c: string, action: string) => (await call('GET', `/claims/${c}/audit`)).body.items.filter((e: any) => e.action === action);

test('appeal cannot bind an adverse action to a different claim in the same tenant', () => withApi(async call => {
  const first = await fixture(call); const second = await fixture(call);
  const bad = await call('POST', '/appeals', { claim_id: second.c, adverse_action_id: first.a, claimant_id: 'SYN-claimant', appeal_reason: 'SYN reason' });
  assert.equal(bad.status, 422); assert.equal((await call('GET', '/appeals')).body.total_count, 0);
}));

test('appeal must reference an existing authorised claim without returning foreign details', () => withApi(async call => {
  const f = await fixture(call);
  for (const id of ['SYN-missing', (await call('POST', '/claims', { policy_id: 'SYN-foreign', claim_type: 'funeral', amount_claimed_cents: 10000 }, 'SYN-other', 'SYN-review-B')).body.claim_id]) {
    const res = await call('POST', '/appeals', { claim_id: id, adverse_action_id: f.a, claimant_id: 'SYN-claimant', appeal_reason: 'SYN reason' });
    assert([403, 404].includes(res.status)); assert.equal(res.body.claim_id, undefined);
  }
}));

test('invalid adverse approval decision is rejected without recording a rejection or audit', () => withApi(async call => {
  const f = await fixture(call, 'hold', false);
  assert.equal((await call('POST', `/adverse-actions/${f.a}/approval`, { decision: 'anything' }, 'SYN-checker')).status, 422);
  assert.equal((await audit(call, f.c, 'adverse_action.rejected')).length, 0);
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'received');
}));

test('identical review with a fresh key after reload keeps original approval time and one audit event', () => withApi(async (call, file) => {
  const f = await fixture(call); reload(file);
  const retry = await call('POST', `/adverse-actions/${f.a}/approval`, approvalBody, 'SYN-checker');
  assert.equal(retry.status, 200); assert.deepEqual(retry.body.approval, f.approved!.body.approval);
  assert.equal((await audit(call, f.c, 'adverse_action.approved')).length, 1);
}));

test('completed approval cannot be overwritten by another outcome, reason or reviewer', () => withApi(async call => {
  const f = await fixture(call);
  for (const [body, actor] of [[{ decision: 'reject' }, 'SYN-checker'], [{ ...approvalBody, reason: 'SYN changed' }, 'SYN-checker'], [approvalBody, 'SYN-new-checker']] as const) {
    assert.equal((await call('POST', `/adverse-actions/${f.a}/approval`, body, actor)).status, 409);
  }
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'on_hold');
  assert.equal((await audit(call, f.c, 'adverse_action.approved')).length, 1);
}));

test('rejected adverse proposal cannot later be approved under a fresh key', () => withApi(async call => {
  const f = await fixture(call, 'hold', false);
  const rejection = await call('POST', `/adverse-actions/${f.a}/approval`, { decision: 'reject' }, 'SYN-checker'); assert.equal(rejection.status, 200);
  assert.equal((await call('POST', `/adverse-actions/${f.a}/approval`, approvalBody, 'SYN-checker')).status, 409);
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'received');
}));

test('approval retry cannot reactivate an action reversed by a successful appeal', () => withApi(async call => {
  const f = await fixture(call); const ap = await appeal(call, f.c, f.a);
  assert.equal((await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer')).status, 200);
  assert.equal((await call('POST', `/adverse-actions/${f.a}/approval`, approvalBody, 'SYN-checker')).status, 409);
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'under_review');
}));

test('identical completed appeal review after reload preserves original decision and one audit', () => withApi(async (call, file) => {
  const f = await fixture(call); const ap = await appeal(call, f.c, f.a);
  const first = await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer'); assert.equal(first.status, 200); reload(file);
  const retry = await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer');
  assert.equal(retry.status, 200); assert.deepEqual(retry.body.decision, first.body.decision);
  assert.equal((await audit(call, f.c, 'appeal.overturned')).length, 1);
}));

test('completed appeal cannot change outcome, reason or reviewer under a fresh key', () => withApi(async call => {
  const f = await fixture(call); const ap = await appeal(call, f.c, f.a);
  const first = await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer'); assert.equal(first.status, 200);
  for (const [body, actor] of [[{ outcome: 'upheld' }, 'SYN-reviewer'], [{ ...outcomeBody, outcome_reason: 'SYN changed' }, 'SYN-reviewer'], [outcomeBody, 'SYN-reviewer2']] as const) {
    assert.equal((await call('POST', `/appeals/${ap}/decision`, body, actor)).status, 409);
  }
  assert.deepEqual((await call('GET', `/appeals/${ap}`)).body.decision, first.body.decision);
}));

test('appeal can be lodged before approval but cannot manufacture a completed adverse review', () => withApi(async call => {
  const f = await fixture(call, 'hold', false); const ap = await appeal(call, f.c, f.a);
  assert.equal((await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer')).status, 409);
  assert.equal((await call('GET', `/appeals/${ap}`)).body.status, 'received');
}));

test('legacy mismatched appeal/action links are retained but cannot be decided', () => withApi(async (call, file) => {
  const f = await fixture(call); const second = await fixture(call); const ap = await appeal(call, f.c, f.a);
  persistWorkspaceState(file); const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
  snapshot.appeals.find((x: any) => x.appeal_id === ap).claim_id = second.c; fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer')).status, 409);
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'on_hold');
  assert.equal((await call('GET', `/appeals/${ap}`)).body.claim_id, second.c);
}));

test('overturning one hold does not release a different active hold on the same claim', () => withApi(async call => {
  const f = await fixture(call);
  const second = await call('POST', '/adverse-actions', { claim_id: f.c, action_type: 'hold', reason_code: 'SYN-other', reason_text: 'SYN distinct source review' });
  await call('POST', `/adverse-actions/${second.body.adverse_action_id}/approval`, approvalBody, 'SYN-checker');
  const firstAp = await appeal(call, f.c, f.a); assert.equal((await call('POST', `/appeals/${firstAp}/decision`, outcomeBody, 'SYN-reviewer')).status, 200);
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'on_hold');
  const secondAp = await appeal(call, f.c, second.body.adverse_action_id); assert.equal((await call('POST', `/appeals/${secondAp}/decision`, outcomeBody, 'SYN-reviewer')).status, 200);
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'under_review');
}));

test('foreign tenant cannot decide another tenant appeal and original approver cannot review it', () => withApi(async call => {
  const f = await fixture(call); const ap = await appeal(call, f.c, f.a);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-other', 'SYN-review-B')).status, 404);
  assert.equal((await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-checker')).status, 422);
  assert.equal((await call('GET', `/appeals/${ap}`)).body.status, 'received');
}));

for (const type of ['decline', 'reduce']) test(`${type} overturn requiring monetary/state restoration is held rather than returning a false success`, () => withApi(async call => {
  const f = await fixture(call, type); const ap = await appeal(call, f.c, f.a);
  assert.equal((await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer')).status, 409);
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, type === 'decline' ? 'declined' : 'approved');
  assert.equal((await call('GET', `/appeals/${ap}`)).body.status, 'received');
}));

test('identical rejection remains final after reload and its appeal stays lodged pending review', () => withApi(async (call, file) => {
  const f = await fixture(call, 'hold', false); const body = { decision: 'reject', reason: 'SYN insufficient source' };
  const first = await call('POST', `/adverse-actions/${f.a}/approval`, body, 'SYN-checker'); assert.equal(first.status, 200); reload(file);
  const retry = await call('POST', `/adverse-actions/${f.a}/approval`, body, 'SYN-checker');
  assert.deepEqual(retry.body.approval, first.body.approval); assert.equal((await audit(call, f.c, 'adverse_action.rejected')).length, 1);
  const ap = await appeal(call, f.c, f.a);
  assert.equal((await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer')).status, 409);
  assert.equal((await call('GET', `/appeals/${ap}`)).body.status, 'received');
}));

test('missing or foreign linked review records in a legacy snapshot cannot change an appeal', () => withApi(async (call, file) => {
  const f = await fixture(call); const ap = await appeal(call, f.c, f.a); persistWorkspaceState(file);
  const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const change of [
    (s: any) => { s.adverseActions = []; },
    (s: any) => { s.claims = []; },
    (s: any) => { s.adverseActions[0].tenant_id = 'SYN-review-B'; },
    (s: any) => { s.claims[0].tenant_id = 'SYN-review-B'; },
    (s: any) => { delete s.adverseActions[0].approval; },
  ]) {
    const snapshot = structuredClone(original); change(snapshot); fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
    const result = await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer');
    assert.equal(result.status, 409); assert.equal(result.body.claim_id, undefined);
    assert.equal((await call('GET', `/appeals/${ap}`)).body.status, 'received');
  }
}));

test('hold blocks ordinary supersession and its appeal cannot erase inconsistent newer legacy state', () => withApi(async (call, file) => {
  const f = await fixture(call); const ap = await appeal(call, f.c, f.a);
  assert.equal((await call('POST', `/claims/${f.c}/decision`, { decision: 'approve', reason_code: 'SYN-newer', amount_approved_cents: 8000 }, 'SYN-new-checker')).status, 409);
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'on_hold');
  // Preserve the earlier legacy/superseding-state appeal regression without
  // using the unsafe runtime overwrite path that is now deliberately blocked.
  persistWorkspaceState(file); const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'));
  const legacy = snapshot.claims.find((c: any) => c.claim_id === f.c); legacy.status = 'approved'; legacy.amount_approved_cents = 8000;
  fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('POST', `/appeals/${ap}/decision`, outcomeBody, 'SYN-reviewer')).status, 409);
  const c = (await call('GET', `/claims/${f.c}`)).body; assert.equal(c.status, 'approved'); assert.equal(c.amount_approved_cents, 8000);
  assert.equal((await call('GET', `/appeals/${ap}`)).body.status, 'received');
}));

test('unknown action and unsafe/out-of-claim legacy reductions cannot be applied', () => withApi(async call => {
  const f = await fixture(call, 'hold', false);
  for (const [type, amount] of [['SYN-unknown', undefined], ['reduce', -1], ['reduce', 1.5], ['reduce', 10001], ['reduce', Number.MAX_SAFE_INTEGER + 1]] as const) {
    const proposed = await call('POST', '/adverse-actions', { claim_id: f.c, action_type: type, amount_cents: amount, reason_code: 'SYN', reason_text: 'SYN review' });
    assert.equal(proposed.status, 201);
    assert.equal((await call('POST', `/adverse-actions/${proposed.body.adverse_action_id}/approval`, approvalBody, 'SYN-checker')).status, 409);
  }
  assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'received');
}));

test('simultaneous conflicting review decisions have one winner in this synchronous Node process', () => withApi(async call => {
  const f = await fixture(call, 'hold', false);
  const results = await Promise.all([
    call('POST', `/adverse-actions/${f.a}/approval`, approvalBody, 'SYN-checker'),
    call('POST', `/adverse-actions/${f.a}/approval`, { decision: 'reject', reason: 'SYN rejected' }, 'SYN-checker2'),
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal((await audit(call, f.c, 'adverse_action.approved')).length + (await audit(call, f.c, 'adverse_action.rejected')).length, 1);
}));

test('upheld appeal retry preserves decision and keeps the adverse action active', () => withApi(async (call, file) => {
  const f = await fixture(call); const ap = await appeal(call, f.c, f.a); const body = { outcome: 'upheld', outcome_reason: 'SYN original review sustained' };
  const first = await call('POST', `/appeals/${ap}/decision`, body, 'SYN-reviewer'); assert.equal(first.status, 200); reload(file);
  const retry = await call('POST', `/appeals/${ap}/decision`, body, 'SYN-reviewer'); assert.equal(retry.status, 200); assert.deepEqual(retry.body.decision, first.body.decision);
  assert.equal((await audit(call, f.c, 'appeal.upheld')).length, 1); assert.equal((await call('GET', `/claims/${f.c}`)).body.status, 'on_hold');
}));
