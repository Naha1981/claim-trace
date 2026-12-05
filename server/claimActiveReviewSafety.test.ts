// Synthetic current workspace controls, not production policy/Finance/bank acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachSignedInScope, signToken, authSecret, type AuthUser } from './auth';
import { workspaceApiRoutes, workspaceStore, resetWorkspaceStore, disableWorkspacePersistence, initWorkspacePersistence, persistWorkspaceState, rehydrateWorkspaceState } from './workspaceApi';
const user = (id = 'SYN-maker', role: AuthUser['role'] = 'claims_manager', tenant = 'SYN-active-A'): AuthUser => ({ user_id: id, role, tenant_id: tenant, email: 'synthetic@example.invalid' });
const maker = user(); const checker = user('SYN-checker'); const finance = user('SYN-finance', 'finance');
type Call = (method: string, route: string, body?: unknown, actor?: AuthUser, key?: string) => Promise<{ status: number; body: any }>;
async function withApi(fn: (call: Call, reload: () => void, file: string) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-active-review-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json(), attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve)); let n = 0;
  const call: Call = async (method, route, body, actor = maker, key = `SYN-active-${++n}`) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method, headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(actor, authSecret()), 'idempotency-key': key }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const reload = () => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };
  try { await fn(call, reload, file); } finally { await new Promise<void>(resolve => server.close(() => resolve())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
async function claim(call: Call, actor = maker) { const r = await call('POST', '/claims', { policy_id: 'SYN-policy', claim_type: 'funeral', amount_claimed_cents: 10000 }, actor); assert.equal(r.status, 201); return r.body.claim_id as string; }
async function propose(call: Call, id: string, type = 'hold', actor = maker) {
  const r = await call('POST', '/adverse-actions', { claim_id: id, action_type: type, reason_code: 'SYN-source-review', reason_text: 'SYN objective review only', ...(type === 'reduce' ? { amount_cents: 6000 } : {}) }, actor); assert.equal(r.status, 201); return r.body.adverse_action_id as string;
}
async function apply(call: Call, id: string, type = 'hold') { const a = await propose(call, id, type); const r = await call('POST', `/adverse-actions/${a}/approval`, { decision: 'approve', reason: 'SYN independent review' }, checker); assert.equal(r.status, 200); return a; }
const approve = { decision: 'approve', reason_code: 'SYN-review-complete', amount_approved_cents: 10000 };
const instruction = { beneficiary_id: 'SYN-beneficiary', amount_cents: 6000, payment_method: 'eft' };
const audit = async (call: Call, id: string) => (await call('GET', `/claims/${id}/audit`)).body.items;

test('ordinary approval cannot erase an active hold, decline or independent reduction, including after reload', () => withApi(async (call, reload) => {
  for (const type of ['hold', 'decline', 'reduce']) {
    const id = await claim(call); await apply(call, id, type); reload();
    const before = (await call('GET', `/claims/${id}`)).body; const trail = await audit(call, id);
    assert.equal((await call('POST', `/claims/${id}/decision`, approve)).status, 409, type);
    assert.deepEqual((await call('GET', `/claims/${id}`)).body, before); assert.deepEqual(await audit(call, id), trail);
  }
}));

test('active reviews cannot be replaced with a fresh direct decline/reduce proposal path', () => withApi(async call => {
  const id = await claim(call); await apply(call, id);
  for (const decision of ['decline', 'reduce']) assert.equal((await call('POST', `/claims/${id}/decision`, { ...approve, decision, amount_approved_cents: 4000 })).status, 409);
  assert.equal((await call('GET', `/claims/${id}`)).body.status, 'on_hold');
}));

test('competing monetary adverse approvals cannot overwrite an active hold or other monetary decision', () => withApi(async call => {
  for (const [first, next] of [['hold', 'reduce'], ['hold', 'decline'], ['reduce', 'decline'], ['decline', 'hold'], ['reduce', 'reduce']]) {
    const id = await claim(call); await apply(call, id, first); const a = await propose(call, id, next);
    const before = (await call('GET', `/claims/${id}`)).body; const trail = await audit(call, id);
    assert.equal((await call('POST', `/adverse-actions/${a}/approval`, { decision: 'approve' }, checker)).status, 409, first + '/' + next);
    assert.deepEqual((await call('GET', `/claims/${id}`)).body, before); assert.deepEqual(await audit(call, id), trail);
    assert.equal((await call('POST', `/adverse-actions/${a}/approval`, { decision: 'reject' }, checker)).status, 200, 'independent rejection must remain possible');
  }
}));

test('legacy approved status cannot bypass active hold or decline at payment instruction', () => withApi(async call => {
  for (const type of ['hold', 'decline']) {
    const id = await claim(call); await apply(call, id, type);
    Object.assign(workspaceStore.claims.get(id)!, { status: 'approved', amount_approved_cents: 10000 }); // Explicit inconsistent legacy fixture, never a runtime repair.
    const trail = await audit(call, id);
    assert.equal((await call('POST', `/claims/${id}/payment-instruction`, instruction, finance)).status, 409);
    assert.equal(workspaceStore.claims.get(id)!.payment_instruction, undefined); assert.deepEqual(await audit(call, id), trail);
  }
}));

test('approved reduction permits only its retained coherent amount, not a legacy increased approval', () => withApi(async call => {
  const id = await claim(call); await apply(call, id, 'reduce');
  workspaceStore.claims.get(id)!.amount_approved_cents = 10000;
  assert.equal((await call('POST', `/claims/${id}/payment-instruction`, { ...instruction, amount_cents: 9000 }, finance)).status, 409);
  workspaceStore.claims.get(id)!.amount_approved_cents = 6000;
  const r = await call('POST', `/claims/${id}/payment-instruction`, instruction, finance); assert.equal(r.status, 201); assert.equal(r.body.status, 'instructed_not_dispatched');
}));

test('pending and rejected proposals do not become automatic holds or payment denials', () => withApi(async call => {
  for (const reject of [false, true]) {
    const id = await claim(call); const a = await propose(call, id);
    if (reject) assert.equal((await call('POST', `/adverse-actions/${a}/approval`, { decision: 'reject' }, checker)).status, 200);
    assert.equal((await call('POST', `/claims/${id}/decision`, approve)).status, 200);
    assert.equal((await call('POST', `/claims/${id}/payment-instruction`, instruction, finance)).status, 201);
  }
}));

test('multiple independently approved holds retain independent appeals and do not auto-release each other', () => withApi(async call => {
  const id = await claim(call); const actions = [await apply(call, id), await apply(call, id)];
  for (const [index, a] of actions.entries()) {
    const ap = await call('POST', '/appeals', { claim_id: id, adverse_action_id: a, claimant_id: 'SYN-claimant', appeal_reason: 'SYN independent source correction' }); assert.equal(ap.status, 201);
    assert.equal((await call('POST', `/appeals/${ap.body.appeal_id}/decision`, { outcome: 'overturned', outcome_reason: 'SYN correction reviewed' }, user('SYN-appeal-reviewer'))).status, 200);
    assert.equal((await call('GET', `/claims/${id}`)).body.status, index === 0 ? 'on_hold' : 'under_review');
  }
  assert.equal((await call('POST', `/claims/${id}/decision`, approve)).status, 200);
}));

test('missing independent approval metadata in legacy active reduction cannot authorise an instruction', () => withApi(async (call, reload, file) => {
  const id = await claim(call); await apply(call, id, 'reduce'); reload(); const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const patch of [(a: any) => { delete a.approval; }, (a: any) => { a.approval.approver_id = a.proposed_by; }, (a: any) => { a.approval.decision = 'reject'; }, (a: any) => { a.proposed_by = { id: 'SYN-maker' }; }, (a: any) => { a.approval.approver_id = { id: 'SYN-checker' }; }, (a: any) => { a.approval.approver_id = ' '; }]) {
    const snapshot = structuredClone(original); patch(snapshot.adverseActions[0]); fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
    assert.equal((await call('POST', `/claims/${id}/payment-instruction`, instruction, finance)).status, 409);
    assert.equal(workspaceStore.claims.get(id)!.payment_instruction, undefined);
  }
}));

test('historical ordinary-approval replay cannot release a later hold or create a payment instruction', () => withApi(async call => {
  const id = await claim(call); const first = await call('POST', `/claims/${id}/decision`, approve, maker, 'SYN-fixed-approval'); assert.equal(first.status, 200);
  await apply(call, id); const before = (await call('GET', `/claims/${id}`)).body;
  assert.deepEqual(await call('POST', `/claims/${id}/decision`, approve, maker, 'SYN-fixed-approval'), first);
  assert.equal((await call('POST', `/claims/${id}/decision`, approve)).status, 409);
  assert.equal((await call('POST', `/claims/${id}/payment-instruction`, instruction, finance)).status, 409);
  assert.deepEqual((await call('GET', `/claims/${id}`)).body, before);
}));

test('concurrent competing monetary approvals have one winner in this synchronous Node process', () => withApi(async call => {
  const id = await claim(call); const actions = [await propose(call, id, 'reduce'), await propose(call, id, 'decline')];
  const results = await Promise.all(actions.map(a => call('POST', `/adverse-actions/${a}/approval`, { decision: 'approve', reason: 'SYN independent review' }, checker)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal((await audit(call, id)).filter((e: any) => e.action === 'adverse_action.approved').length, 1);
  const state = (await call('GET', `/claims/${id}`)).body; assert(['approved', 'declined'].includes(state.status)); if (state.status === 'approved') assert.equal(state.amount_approved_cents, 6000);
}));
