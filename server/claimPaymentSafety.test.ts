// Signed synthetic HTTP/temp JSON; record-only instructions, NOT payment/Finance acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachSignedInScope, authSecret, signToken, type AuthUser } from './auth';
import { workspaceApiRoutes, workspaceStore, resetWorkspaceStore, disableWorkspacePersistence, initWorkspacePersistence, persistWorkspaceState, rehydrateWorkspaceState } from './workspaceApi';

type Result = { status: number; body: any };
type Call = (method: string, route: string, body?: unknown, actor?: AuthUser | null, key?: string) => Promise<Result>;
const principal = (role: AuthUser['role'] = 'claims_manager', user = 'SYN-reviewer', tenant = 'SYN-pay-A'): AuthUser => ({ user_id: user, tenant_id: tenant, role, email: 'synthetic@example.invalid' });
const finance = principal('finance', 'SYN-finance');
const claim = (amount = 10000) => ({ policy_id: 'SYN-payment-policy', claim_type: 'funeral', amount_claimed_cents: amount });
const instruction = { beneficiary_id: 'SYN-beneficiary', amount_cents: 6000, payment_method: 'eft', bank_account_token: 'SYN-bank-token' };
async function withApi(fn: (call: Call, file: string) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-claim-payment-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); let seq = 0;
  const call: Call = async (method, route, body, actor = principal(), key = `SYN-payment-${++seq}`) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method,
      headers: { connection: 'close', 'content-type': 'application/json', ...(actor ? { authorization: 'Bearer ' + signToken(actor, authSecret()) } : { 'x-tenant-id': 'SYN-pay-A', 'x-nahashield-demo-user': 'SYN-finance', 'x-nahashield-demo-role': 'finance' }), 'idempotency-key': key }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
async function approved(call: Call, amount = 10000) {
  const c = await call('POST', '/claims', claim(amount)); assert.equal(c.status, 201);
  const id = c.body.claim_id;
  assert.equal((await call('POST', `/claims/${id}/decision`, { decision: 'approve', reason_code: 'SYN-source-reviewed' })).status, 200);
  return id as string;
}
const audit = async (call: Call, id: string) => (await call('GET', `/claims/${id}/audit`)).body.items;

test('claim intake rejects fractional/unsafe/nonpositive minor-unit amounts without creating claims', () => withApi(async call => {
  for (const amount of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) assert.equal((await call('POST', '/claims', claim(amount))).status, 400);
  assert.equal(workspaceStore.claims.size, 0);
}));

test('direct approval rejects invalid/out-of-claim amounts without changing status or audit', () => withApi(async call => {
  const c = await call('POST', '/claims', claim()); const id = c.body.claim_id;
  for (const amount of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, 10001, '5000', null]) {
    assert([400, 422].includes((await call('POST', `/claims/${id}/decision`, { decision: 'approve', reason_code: 'SYN', amount_approved_cents: amount })).status));
  }
  assert.equal((await call('GET', `/claims/${id}`)).body.status, 'received');
  assert.equal((await audit(call, id)).filter((e: any) => e.action === 'claim.decision.approved').length, 0);
}));

test('reduction proposal route rejects unsafe and out-of-claim amounts before creating an adverse record', () => withApi(async call => {
  const c = await call('POST', '/claims', claim());
  for (const amount of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, 10001, '5000']) assert([400, 422].includes((await call('POST', `/claims/${c.body.claim_id}/decision`, { decision: 'reduce', reason_code: 'SYN', amount_approved_cents: amount })).status));
  assert.equal((await audit(call, c.body.claim_id)).filter((e: any) => e.action === 'claim.decision_proposed.reduce').length, 0);
}));

test('instruction requires positive safe integer cents and does not record invalid payments', () => withApi(async call => {
  const id = await approved(call);
  for (const amount of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) assert.equal((await call('POST', `/claims/${id}/payment-instruction`, { ...instruction, amount_cents: amount }, finance)).status, 400);
  assert.equal(workspaceStore.claims.get(id)!.payment_instruction, undefined);
}));

test('beneficiary, method and supplied bank token must be bounded nonblank references', () => withApi(async call => {
  const id = await approved(call);
  for (const [field, value] of [['beneficiary_id', {}], ['beneficiary_id', ' '], ['beneficiary_id', 'x'.repeat(257)], ['payment_method', []], ['payment_method', ''], ['bank_account_token', null], ['bank_account_token', 'SYN\nnot-valid']] as const) {
    assert.equal((await call('POST', `/claims/${id}/payment-instruction`, { ...instruction, [field]: value }, finance)).status, 400);
  }
  assert.equal(workspaceStore.claims.get(id)!.payment_instruction, undefined);
}));

test('fresh-key exact instruction retry after JSON reload preserves payment ID/actor/time and one audit', () => withApi(async (call, file) => {
  const id = await approved(call); const route = `/claims/${id}/payment-instruction`;
  const first = await call('POST', route, instruction, finance); assert.equal(first.status, 201);
  persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const retry = await call('POST', route, instruction, finance); assert.equal(retry.status, 200); assert.deepEqual(retry.body, first.body);
  assert.equal((await audit(call, id)).filter((e: any) => e.action === 'claim.payment_instructed').length, 1);
  assert.equal((await call('GET', `/claims/${id}`)).body.amount_paid_cents, 0);
  assert.equal(first.body.status, 'instructed_not_dispatched');
  for (const field of ['version', 'replay_scope_key', 'intent_sha256', 'approval_sha256', 'receipt_sha256']) assert.equal(first.body[field], undefined);
}));

test('changed beneficiary/amount/method/bank token or signed actor cannot overwrite an instruction', () => withApi(async call => {
  const id = await approved(call); const route = `/claims/${id}/payment-instruction`;
  await call('POST', route, instruction, finance); const original = structuredClone(workspaceStore.claims.get(id)!.payment_instruction);
  for (const patch of [{ beneficiary_id: 'SYN-other' }, { amount_cents: 5000 }, { payment_method: 'SYN-other' }, { bank_account_token: 'SYN-other' }]) assert.equal((await call('POST', route, { ...instruction, ...patch }, finance)).status, 409);
  assert.equal((await call('POST', route, instruction, principal('finance', 'SYN-finance2'))).status, 409);
  assert.deepEqual(workspaceStore.claims.get(id)!.payment_instruction, original);
}));

test('normal omitted/default method is the same payment intent under a fresh key', () => withApi(async call => {
  const id = await approved(call); const route = `/claims/${id}/payment-instruction`;
  const body = { beneficiary_id: instruction.beneficiary_id, amount_cents: instruction.amount_cents, bank_account_token: instruction.bank_account_token };
  const first = await call('POST', route, body, finance); assert.equal(first.status, 201);
  const retry = await call('POST', route, instruction, finance); assert.equal(retry.status, 200); assert.deepEqual(retry.body, first.body);
}));

test('an existing legacy instruction is held, never silently replaced or promoted', () => withApi(async call => {
  const id = await approved(call); const legacy = { payment_id: 'SYN-old', beneficiary_id: instruction.beneficiary_id, amount_cents: instruction.amount_cents, status: 'instructed_not_dispatched' };
  workspaceStore.claims.get(id)!.payment_instruction = legacy;
  assert.equal((await call('POST', `/claims/${id}/payment-instruction`, instruction, finance)).status, 409);
  assert.deepEqual(workspaceStore.claims.get(id)!.payment_instruction, legacy);
}));

test('recorded instruction prevents silently replacing the direct claim decision', () => withApi(async call => {
  const id = await approved(call); await call('POST', `/claims/${id}/payment-instruction`, instruction, finance);
  for (const decision of ['approve', 'decline', 'reduce']) assert.equal((await call('POST', `/claims/${id}/decision`, { decision, reason_code: 'SYN-changed', amount_approved_cents: 4000 })).status, 409);
  assert.equal((await call('GET', `/claims/${id}`)).body.amount_approved_cents, 10000);
}));

test('pending adverse reduction cannot change money once an instruction exists', () => withApi(async call => {
  const id = await approved(call);
  const proposed = await call('POST', `/claims/${id}/decision`, { decision: 'reduce', reason_code: 'SYN-new', amount_approved_cents: 4000 }); assert.equal(proposed.status, 202);
  await call('POST', `/claims/${id}/payment-instruction`, instruction, finance);
  assert.equal((await call('POST', `/adverse-actions/${proposed.body.adverse_action.adverse_action_id}/approval`, { decision: 'approve' }, principal('claims_manager', 'SYN-checker'))).status, 409);
  assert.equal((await call('GET', `/claims/${id}`)).body.amount_approved_cents, 10000);
}));

test('inconsistent legacy money or already-paid state blocks instruction before any mutation', () => withApi(async call => {
  const id = await approved(call); const c = workspaceStore.claims.get(id)!;
  for (const values of [ { amount_approved_cents: 10001, amount_paid_cents: 0 }, { amount_approved_cents: 9000.5, amount_paid_cents: 0 }, { amount_approved_cents: 10000, amount_paid_cents: 1 } ]) {
    Object.assign(c, values);
    assert.equal((await call('POST', `/claims/${id}/payment-instruction`, instruction, finance)).status, 409);
    assert.equal(c.payment_instruction, undefined);
  }
}));

test('simultaneous fresh-key instruction requests create one record in this synchronous process', () => withApi(async call => {
  const id = await approved(call); const route = `/claims/${id}/payment-instruction`;
  const results = await Promise.all([call('POST', route, instruction, finance), call('POST', route, instruction, finance)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 201]); assert.deepEqual(results[0].body, results[1].body);
  assert.equal((await audit(call, id)).filter((e: any) => e.action === 'claim.payment_instructed').length, 1);
}));

test('foreign tenant/role cannot record an instruction and failed validation permits corrected same-key retry', () => withApi(async call => {
  const id = await approved(call); const route = `/claims/${id}/payment-instruction`;
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('POST', route, instruction, principal('finance', 'SYN-other', 'SYN-pay-B'))).status, 404);
  assert.equal((await call('POST', route, instruction, principal('beneficiary'))).status, 403);
  assert.equal((await call('POST', route, { ...instruction, amount_cents: -1 }, finance, 'SYN-corrected')).status, 400);
  assert.equal((await call('POST', route, instruction, finance, 'SYN-corrected')).status, 201);
}));

test('MAX_SAFE_INTEGER boundary is exact and instruction never increases paid cash', () => withApi(async call => {
  const id = await approved(call, Number.MAX_SAFE_INTEGER);
  const res = await call('POST', `/claims/${id}/payment-instruction`, { ...instruction, amount_cents: Number.MAX_SAFE_INTEGER }, finance);
  assert.equal(res.status, 201); assert.equal(res.body.amount_cents, Number.MAX_SAFE_INTEGER);
  assert.equal((await call('GET', `/claims/${id}`)).body.amount_paid_cents, 0);
}));

test('zero approval/reduction can be represented but cannot create a zero or positive payment', () => withApi(async call => {
  const created = await call('POST', '/claims', claim()); const id = created.body.claim_id;
  assert.equal((await call('POST', `/claims/${id}/decision`, { decision: 'approve', amount_approved_cents: 0, reason_code: 'SYN-zero' })).status, 200);
  assert.equal((await call('POST', `/claims/${id}/payment-instruction`, { ...instruction, amount_cents: 0 }, finance)).status, 400);
  assert.equal((await call('POST', `/claims/${id}/payment-instruction`, { ...instruction, amount_cents: 1 }, finance)).status, 422);
  assert.equal(workspaceStore.claims.get(id)!.payment_instruction, undefined);
}));

test('changed legacy approval context or damaged instruction receipt holds on retry after reload', () => withApi(async (call, file) => {
  const id = await approved(call); const route = `/claims/${id}/payment-instruction`; await call('POST', route, instruction, finance);
  persistWorkspaceState(file); const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const change of [
    (c: any) => { c.amount_approved_cents = 9000; },
    (c: any) => { c.decided_at = 'SYN-changed-time'; },
    (c: any) => { c.payment_instruction.beneficiary_id = 'SYN-altered'; },
    (c: any) => { delete c.payment_instruction.receipt_sha256; },
  ]) {
    const snapshot = structuredClone(original); change(snapshot.claims[0]); fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
    const retained = structuredClone(workspaceStore.claims.get(id)!.payment_instruction);
    assert.equal((await call('POST', route, instruction, finance)).status, 409); assert.deepEqual(workspaceStore.claims.get(id)!.payment_instruction, retained);
  }
}));

test('unsigned matching labels cannot replay or overwrite a signed instruction record', () => withApi(async call => {
  const id = await approved(call); const route = `/claims/${id}/payment-instruction`; const first = await call('POST', route, instruction, finance); assert.equal(first.status, 201);
  const retained = structuredClone(workspaceStore.claims.get(id)!.payment_instruction);
  const res = await call('POST', route, instruction, null); assert.equal(res.status, 409); assert.equal(res.body.payment_id, undefined); assert.deepEqual(workspaceStore.claims.get(id)!.payment_instruction, retained);
  // Protects an existing instruction receipt only, not first-instruction authority or all claim object reads.
}));

test('pending reduction cannot apply to a claim with an already-paid amount', () => withApi(async call => {
  const id = await approved(call);
  const proposal = await call('POST', `/claims/${id}/decision`, { decision: 'reduce', amount_approved_cents: 5000, reason_code: 'SYN' }); assert.equal(proposal.status, 202);
  workspaceStore.claims.get(id)!.amount_paid_cents = 100;
  const result = await call('POST', `/adverse-actions/${proposal.body.adverse_action.adverse_action_id}/approval`, { decision: 'approve' }, principal('claims_manager', 'SYN-checker'));
  assert.equal(result.status, 409); assert.equal((await call('GET', `/claims/${id}`)).body.amount_approved_cents, 10000);
}));
