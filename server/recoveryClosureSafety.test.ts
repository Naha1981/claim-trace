// Synthetic current in-memory API regressions; not production Finance/bank acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { recoveryRoutes, resetRecoveryStore } from './recoveryApi';
import { attachSignedInScope, signToken, authSecret, type AuthUser } from './auth';
const actor = (role: AuthUser['role'] = 'head_of_recoveries', user_id = 'SYN-maker', tenant_id = 'SYN-close-A'): AuthUser => ({ role, user_id, tenant_id, email: 'synthetic@example.invalid' });
const maker = actor(); const checker = actor('finance', 'SYN-checker');
async function withApi(fn: (call: (method: string, path: string, body?: unknown, user?: AuthUser | null, key?: string) => Promise<{ status: number; body: any }>) => Promise<void>) {
  resetRecoveryStore(); const app = express(); app.use(express.json(), attachSignedInScope()); app.use('/recovery', recoveryRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve)); let seq = 0;
  const call = async (method: string, path: string, body?: unknown, user: AuthUser | null = maker, key = `SYN-key-${++seq}`) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/recovery${path}`, { method, headers: { 'content-type': 'application/json', connection: 'close', 'idempotency-key': key, ...(user ? { authorization: 'Bearer ' + signToken(user, authSecret()) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  try { await fn(call); } finally { await new Promise<void>(resolve => server.close(() => resolve())); resetRecoveryStore(); }
}
type Call = Parameters<Parameters<typeof withApi>[0]>[0];
async function create(call: Call, amount = 10000) { const r = await call('POST', '/', { claim_id: 'SYN-claim', reason: 'SYN source review', amount_paid_cents: amount }); assert.equal(r.status, 201); return r.body.recovery_case_id as string; }
async function receipt(call: Call, id: string, amount: number, clear = false) {
  const p = await call('POST', `/${id}/payments`, { payment_reference: 'SYN-receipt-' + amount, amount_cents: amount, received_at: '2026-11-01T10:00:00Z' }); assert.equal(p.status, 201);
  if (clear) assert.equal((await call('POST', `/${id}/payments/${p.body.payment_id}/reconcile`, { bank_statement_id: 'SYN-statement', bank_statement_line_id: 'SYN-line-' + amount, matched_amount_cents: amount }, checker)).status, 200);
  return p.body.payment_id as string;
}

test('recovered closure cannot recognise unpaid or pending-only principal as recovered', () => withApi(async call => {
  const id = await create(call);
  assert.equal((await call('POST', `/${id}/close`, { closure_reason: 'recovered' })).status, 422);
  await receipt(call, id, 10000);
  assert.equal((await call('POST', `/${id}/close`, { closure_reason: 'recovered' })).status, 422);
  const state = await call('GET', `/${id}`); assert.equal(state.body.status, 'open'); assert.equal(state.body.amount_recovered_cents, 0);
}));

test('generic status patch cannot bypass closure, invent status or claim approval', () => withApi(async call => {
  const id = await create(call);
  for (const status of ['closed_recovered', 'closed_written_off', 'pursuing', 'nonsense', null]) {
    const r = await call('PATCH', `/${id}`, { status, owner_id: 'SYN-must-not-change' }); assert.equal(r.status, 400);
    assert.equal((await call('GET', `/${id}`)).body.owner_id, null);
  }
  assert.equal((await call('PATCH', `/${id}`, { status: 'investigating' })).status, 200);
}));

test('closure reasons are an exact enum and body money cannot fill an unallocated principal balance', () => withApi(async call => {
  const id = await create(call);
  for (const closure_reason of ['anything', {}, true, '', null]) assert.equal((await call('POST', `/${id}/close`, { closure_reason })).status, 400);
  await call('POST', `/${id}/write-off`, { amount_written_off_cents: 5000, reason: 'SYN reviewed allocation' });
  assert.equal((await call('POST', `/${id}/close`, { closure_reason: 'written_off', amount_written_off_cents: 10000 })).status, 422);
  assert.equal((await call('GET', `/${id}`)).body.amount_written_off_cents, 5000);
}));

test('full independently recorded clearing permits recovered closure once; conflicting retries do not rewrite history', () => withApi(async call => {
  const id = await create(call); await receipt(call, id, 10000, true);
  const first = await call('POST', `/${id}/close`, { closure_reason: 'recovered' }); assert.equal(first.status, 200); assert.equal(first.body.status, 'closed_recovered');
  const again = await call('POST', `/${id}/close`, { closure_reason: 'recovered' }); assert.equal(again.status, 200); assert.deepEqual(again.body, first.body);
  assert.equal((await call('POST', `/${id}/close`, { closure_reason: 'written_off' })).status, 409);
  const audit = await call('GET', `/${id}/audit`, undefined, actor('compliance')); assert.equal(audit.body.entries.filter((e: any) => e.action === 'recovery_case.closed').length, 1); assert.equal(audit.body.chain_valid, true);
}));

test('mixed cash/write-off closes only as written-off; pending or uncovered principal prevents closure', () => withApi(async call => {
  const id = await create(call); const pid = await receipt(call, id, 4000);
  assert.equal((await call('POST', `/${id}/write-off`, { amount_written_off_cents: 6000, reason: 'SYN approved sample write-off' })).status, 200);
  assert.equal((await call('POST', `/${id}/close`, { closure_reason: 'written_off' })).status, 422);
  await call('POST', `/${id}/payments/${pid}/reconcile`, { bank_statement_id: 'SYN-statement', bank_statement_line_id: 'SYN-line', matched_amount_cents: 4000 }, checker);
  assert.equal((await call('POST', `/${id}/close`, { closure_reason: 'recovered' })).status, 422);
  const result = await call('POST', `/${id}/close`, { closure_reason: 'written_off' }); assert.equal(result.status, 200); assert.equal(result.body.amount_recovered_cents, 4000); assert.equal(result.body.amount_written_off_cents, 6000);
}));

test('closed cases cannot be mutated or silently reopened by any existing case mutation', () => withApi(async call => {
  const id = await create(call); const pid = await receipt(call, id, 10000, true);
  const action = await call('POST', `/${id}/actions`, { action_type: 'SYN-held-review' });
  await call('POST', `/${id}/close`, { closure_reason: 'recovered' }); const before = (await call('GET', `/${id}`)).body;
  for (const [method, path, body] of [
    ['PATCH', `/${id}`, { status: 'open', notes: 'SYN overwrite' }],
    ['POST', `/${id}/evidence`, { evidence_type: 'SYN', source: 'SYN' }],
    ['POST', `/${id}/valuation`, { estimated_sale_proceeds_cents: 1 }],
    ['POST', `/${id}/route-recommendation`, {}], ['POST', `/${id}/route-approval`, { route: 'civil_claim', decision: 'approve' }],
    ['POST', `/${id}/actions`, { action_type: 'SYN new action' }], ['POST', `/${id}/actions/${action.body.action_id}/approval`, { decision: 'approve' }],
    ['POST', `/${id}/payments`, { payment_reference: 'SYN-other', amount_cents: 1, received_at: '2026-11-01T10:00:00Z' }],
    ['POST', `/${id}/payments/${pid}/reconcile`, { bank_statement_id: 'SYN-other', bank_statement_line_id: 'SYN-other', matched_amount_cents: 10000 }],
    ['POST', `/${id}/write-off`, { amount_written_off_cents: 0, reason: 'SYN overwrite' }],
  ] as const) assert.equal((await call(method, path, body)).status, 409, path);
  assert.deepEqual((await call('GET', `/${id}`)).body, before);
}));

test('financial position is signed, scoped, read-only, value-minimal and never independently verified bank cash', () => withApi(async call => {
  const id = await create(call); await receipt(call, id, 2000); await receipt(call, id, 3000, true); await call('POST', `/${id}/write-off`, { amount_written_off_cents: 1000, reason: 'SYN allocation' });
  const before = (await call('GET', `/${id}`)).body;
  const r = await call('GET', `/${id}/financial-position`); assert.equal(r.status, 200);
  assert.deepEqual(r.body.amounts, { paid_principal_cents: 10000, pending_receipts_cents: 2000, recorded_cleared_receipts_cents: 3000, written_off_cents: 1000, unallocated_principal_cents: 4000 });
  assert.equal(r.body.bank_cash_verified, false); assert.equal(r.body.production_ready, false); assert.equal(r.body.currency, 'unspecified'); assert.equal(r.body.evidence, undefined); assert.equal(r.body.payments, undefined);
  assert.equal((await call('GET', `/${id}/financial-position`, undefined, null)).status, 401);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('GET', `/${id}/financial-position`, undefined, actor('head_of_recoveries', 'SYN-other', 'SYN-close-B'))).status, 404);
  assert.equal((await call('GET', `/${id}/financial-position`, undefined, actor('beneficiary'))).status, 403);
  assert.deepEqual((await call('GET', `/${id}/financial-position`, undefined, actor('executive'))).body.amounts, r.body.amounts);
  assert.deepEqual((await call('GET', `/${id}`)).body, before);
}));

test('financial position and closure stay exact at maximum safe integer and preserve realm separation', () => withApi(async call => {
  const id = await create(call, Number.MAX_SAFE_INTEGER); await call('POST', `/${id}/write-off`, { amount_written_off_cents: Number.MAX_SAFE_INTEGER, reason: 'SYN full sample allocation' });
  const result = await call('POST', `/${id}/close`, { closure_reason: 'written_off' }); assert.equal(result.status, 200);
  const p = await call('GET', `/${id}/financial-position`); assert.equal(p.body.amounts.written_off_cents, Number.MAX_SAFE_INTEGER); assert.equal(p.body.amounts.unallocated_principal_cents, 0);
  const sample = await call('POST', '/', { claim_id: 'SYN-sample', reason: 'SYN sample realm', amount_paid_cents: 100 }, null);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('GET', `/${sample.body.recovery_case_id}/financial-position`)).status, 404);
  assert.equal((await call('POST', `/${id}/close`, { closure_reason: 'written_off' }, actor('finance'))).status, 403);
}));

test('pre-closure HTTP replay remains its historical response snapshot and cannot mutate a closed case', () => withApi(async call => {
  const id = await create(call);
  const body = { payment_reference: 'SYN-replay', amount_cents: 10000, received_at: '2026-11-01T10:00:00Z' };
  const original = await call('POST', `/${id}/payments`, body, maker, 'SYN-fixed-receipt');
  await call('POST', `/${id}/payments/${original.body.payment_id}/reconcile`, { bank_statement_id: 'SYN-statement', bank_statement_line_id: 'SYN-line', matched_amount_cents: 10000 }, checker);
  await call('POST', `/${id}/close`, { closure_reason: 'recovered' }); const before = (await call('GET', `/${id}`)).body;
  const replay = await call('POST', `/${id}/payments`, body, maker, 'SYN-fixed-receipt'); assert.deepEqual(replay, original);
  assert.equal(replay.body.reconciliation_status, 'pending', 'replay is historical, not current state');
  assert.equal((await call('POST', `/${id}/payments`, body)).status, 409);
  assert.deepEqual((await call('GET', `/${id}`)).body, before);
}));
