// Synthetic signed-token/local HTTP regressions, NOT insurer/bank/Finance acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { recoveryRoutes, resetRecoveryStore } from './recoveryApi';
import { attachSignedInScope, authSecret, signToken, type AuthUser } from './auth';

type Result = { status: number; body: any };
const user = (role: AuthUser['role'] = 'head_of_recoveries', tenant = 'SYN-REC-A', id = 'SYN-maker'): AuthUser => ({ role, tenant_id: tenant, user_id: id, email: 'synthetic@example.invalid' });
const maker = user(); const finance = user('finance', 'SYN-REC-A', 'SYN-checker');
const caseBody = (claim = 'SYN-CLAIM', amount = 10000) => ({ claim_id: claim, reason: 'SYNTHETIC source review only', amount_paid_cents: amount });
const payment = (reference = 'SYN-BANK:receipt-001', amount = 2000) => ({ payment_reference: reference, amount_cents: amount, received_at: '2026-11-01T08:00:00Z', bank_statement_id: 'SYN-STATEMENT:001' });
const match = (line = 'SYN-LINE:001', amount = 2000) => ({ bank_statement_line_id: line, matched_amount_cents: amount });
async function withApi(fn: (call: (method: string, route: string, body?: unknown, actor?: AuthUser | string, key?: string, headers?: Record<string, string>) => Promise<Result>) => Promise<void>) {
  resetRecoveryStore();
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/recovery', recoveryRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  let sequence = 0;
  const call = async (method: string, route: string, body?: unknown, actor: AuthUser | string = maker, key = 'SYN-KEY:' + (++sequence), headers: Record<string, string> = {}) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/recovery${route}`, {
      method, headers: { 'content-type': 'application/json', connection: 'close', authorization: 'Bearer ' + (typeof actor === 'string' ? actor : signToken(actor, authSecret())), 'idempotency-key': key, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  try { await fn(call); } finally { await new Promise<void>(r => server.close(() => r())); resetRecoveryStore(); }
}

test('recovery replay is tenant-scoped even with identical keys/body and forged demo headers', () => withApi(async call => {
  const a = await call('POST', '/', caseBody(), maker, 'SYN-fixed');
  const b = await call('POST', '/', caseBody(), user('head_of_recoveries', 'SYN-REC-B'), 'SYN-fixed', { 'x-tenant-id': 'SYN-REC-A', 'x-nahashield-demo-role': 'insurer_admin' });
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  assert.equal(b.body.tenant_id, 'SYN-REC-B'); assert.notEqual(a.body.recovery_case_id, b.body.recovery_case_id);
}));

test('recovery replay binds actor/role/body; low role cannot replay another actor success', () => withApi(async call => {
  const a = await call('POST', '/', caseBody(), maker, 'SYN-fixed');
  const retry = await call('POST', '/', caseBody(), maker, 'SYN-fixed');
  assert.equal(retry.body.recovery_case_id, a.body.recovery_case_id);
  assert.equal((await call('POST', '/', caseBody('SYN-ALTERED'), maker, 'SYN-fixed')).status, 409);
  const b = await call('POST', '/', caseBody(), user('head_of_recoveries', 'SYN-REC-A', 'SYN-other'), 'SYN-fixed');
  assert.equal(b.status, 201); assert.notEqual(b.body.recovery_case_id, a.body.recovery_case_id);
  assert.equal((await call('POST', '/', caseBody(), user('finance'), 'SYN-fixed')).status, 403);
  assert.equal((await call('POST', '/', caseBody(), maker, 'x'.repeat(1025))).status, 400);
  assert.equal((await call('POST', '/', caseBody(), 'invalid.synthetic.token')).status, 401);
}));

test('recovery case principal must be positive safe integer minor units', () => withApi(async call => {
  for (const amount of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await call('POST', '/', caseBody('SYN-invalid', amount))).status, 400, String(amount));
  }
  assert.equal((await call('GET', '/')).body.total_count, 0);
}));

test('recovery rejects invalid receipt money/reference/date without changing payments or recovered cash', () => withApi(async call => {
  const id = (await call('POST', '/', caseBody())).body.recovery_case_id;
  const bad = [
    ...[0, -1, 0.25, Number.MAX_SAFE_INTEGER + 1].map(amount => payment('SYN:invalid', amount)),
    { ...payment(), payment_reference: { receipt: 'not-a-string' } },
    { ...payment(), payment_reference: ' ' }, { ...payment(), payment_reference: 'SYN\nreceipt' },
    { ...payment(), received_at: 'not-a-date' }, { ...payment(), received_at: '2026-02-30T08:00:00Z' },
    { ...payment(), received_at: '2026-11-01T08:00:00' },
  ];
  for (const b of bad) assert.equal((await call('POST', `/${id}/payments`, b)).status, 400, JSON.stringify(b));
  const state = (await call('GET', `/${id}`)).body;
  assert.equal(state.payments.length, 0); assert.equal(state.amount_recovered_cents, 0);
}));

test('same-case receipt retry with new request keys is counted once, conflicting amount refused', () => withApi(async call => {
  const id = (await call('POST', '/', caseBody())).body.recovery_case_id;
  const a = await call('POST', `/${id}/payments`, payment());
  const b = await call('POST', `/${id}/payments`, payment());
  assert.equal(a.status, 201); assert.equal(b.status, 200); assert.equal(b.body.payment_id, a.body.payment_id);
  assert.equal((await call('POST', `/${id}/payments`, payment('SYN-BANK:receipt-001', 4000))).status, 409);
  const state = (await call('GET', `/${id}`)).body;
  assert.equal(state.payments.length, 1); assert.equal(state.amount_recovered_cents, 0);
  assert.equal(state.payments[0].recorded_by, maker.user_id);
}));

test('receipt identity cannot be reused across same-tenant cases; other tenant gets no conflict detail', () => withApi(async call => {
  const a = (await call('POST', '/', caseBody('SYN-A'))).body.recovery_case_id;
  const b = (await call('POST', '/', caseBody('SYN-B'))).body.recovery_case_id;
  assert.equal((await call('POST', `/${a}/payments`, payment())).status, 201);
  const duplicate = await call('POST', `/${b}/payments`, payment());
  assert.equal(duplicate.status, 409); assert.equal(duplicate.body.payment_id, undefined); assert.equal(duplicate.body.recovery_case_id, undefined);
  const other = user('head_of_recoveries', 'SYN-REC-B');
  const c = (await call('POST', '/', caseBody('SYN-A'), other)).body.recovery_case_id;
  assert.equal((await call('POST', `/${c}/payments`, payment(), other)).status, 201);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('POST', `/${a}/payments`, payment('SYN-BANK:other'), other)).status, 404);
}));

test('synchronous concurrent retries and receipt caps never append duplicated or excess principal', () => withApi(async call => {
  const id = (await call('POST', '/', caseBody())).body.recovery_case_id;
  const same = await Promise.all([call('POST', `/${id}/payments`, payment()), call('POST', `/${id}/payments`, payment())]);
  assert.deepEqual(same.map(r => r.status).sort(), [200, 201]);
  const over = await Promise.all([call('POST', `/${id}/payments`, payment('SYN:second', 6000)), call('POST', `/${id}/payments`, payment('SYN:third', 6000))]);
  assert.deepEqual(over.map(r => r.status).sort(), [201, 422]);
  const state = (await call('GET', `/${id}`)).body;
  assert.equal(state.payments.length, 2); assert.equal(state.payments.reduce((n: number, p: any) => n + p.amount_cents, 0), 8000);
  // Only synchronous one-process handlers are exercised, not database concurrency.
}));

test('write-off must be safe integer and cannot overlap reserved receipts or principal', () => withApi(async call => {
  const id = (await call('POST', '/', caseBody())).body.recovery_case_id;
  await call('POST', `/${id}/payments`, payment());
  for (const n of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) assert.equal((await call('POST', `/${id}/write-off`, { amount_written_off_cents: n, reason: 'SYNTHETIC' })).status, 400);
  assert.equal((await call('POST', `/${id}/write-off`, { amount_written_off_cents: 8001, reason: 'SYNTHETIC' })).status, 422);
  assert.equal((await call('POST', `/${id}/write-off`, { amount_written_off_cents: 8000, reason: 'SYNTHETIC' })).status, 200);
  assert.equal((await call('POST', `/${id}/payments`, payment('SYN:extra', 1))).status, 422);
}));

test('reconciliation requires independent actor and exact amount plus bank-line references', () => withApi(async call => {
  const id = (await call('POST', '/', caseBody())).body.recovery_case_id;
  const p = (await call('POST', `/${id}/payments`, payment())).body.payment_id;
  const path = `/${id}/payments/${p}/reconcile`;
  assert.equal((await call('POST', path, match(), maker)).status, 403);
  assert.equal((await call('POST', path, {}, finance)).status, 400);
  assert.equal((await call('POST', path, match('SYN:wrong', 1999), finance)).status, 422);
  assert.equal((await call('POST', path, { ...match(), matched_by: 'SYN-forged' }, finance)).status, 403);
  assert.equal((await call('GET', `/${id}`)).body.amount_recovered_cents, 0);
  const done = await call('POST', path, match(), finance);
  assert.equal(done.status, 200); assert.equal(done.body.matched_by, finance.user_id);
  assert.equal((await call('GET', `/${id}`)).body.amount_recovered_cents, 2000);
}));

test('reconciliation retry cannot change matcher/timestamp/proof or add a second clearing event', () => withApi(async call => {
  const id = (await call('POST', '/', caseBody())).body.recovery_case_id;
  const p = (await call('POST', `/${id}/payments`, payment())).body.payment_id;
  const path = `/${id}/payments/${p}/reconcile`;
  const first = await call('POST', path, match(), finance);
  const retry = await call('POST', path, match(), user('finance', 'SYN-REC-A', 'SYN-another-checker'));
  assert.equal(retry.status, 200); assert.equal(retry.body.cleared_at, first.body.cleared_at); assert.equal(retry.body.matched_by, finance.user_id);
  assert.equal((await call('POST', path, match('SYN:different-line'), finance)).status, 409);
  const trail = (await call('GET', `/${id}/audit`, undefined, user('compliance'))).body;
  assert.equal(trail.chain_valid, true); assert.equal(trail.entries.filter((e: any) => e.action === 'recovery_case.payment_cleared').length, 1);
}));

test('one bank statement line cannot clear multiple receipts within a tenant', () => withApi(async call => {
  const a = (await call('POST', '/', caseBody('SYN-A'))).body.recovery_case_id;
  const b = (await call('POST', '/', caseBody('SYN-B'))).body.recovery_case_id;
  const p1 = (await call('POST', `/${a}/payments`, payment('SYN:receipt-A'))).body.payment_id;
  const p2 = (await call('POST', `/${b}/payments`, payment('SYN:receipt-B'))).body.payment_id;
  assert.equal((await call('POST', `/${a}/payments/${p1}/reconcile`, match(), finance)).status, 200);
  assert.equal((await call('POST', `/${b}/payments/${p2}/reconcile`, match(), finance)).status, 409);
  assert.equal((await call('GET', `/${b}`)).body.amount_recovered_cents, 0);
}));


test('receipt retry remains stable when a separate reconciliation statement was supplied later', () => withApi(async call => {
  const id = (await call('POST', '/', caseBody())).body.recovery_case_id;
  const original = { ...payment(), bank_statement_id: undefined, reconciliation_status: 'cleared' };
  const first = await call('POST', `/${id}/payments`, original);
  assert.equal(first.status, 201); assert.equal(first.body.reconciliation_status, 'pending');
  const proof = { ...match(), bank_statement_id: 'SYN-LATER-STATEMENT:001' };
  assert.equal((await call('POST', `/${id}/payments/${first.body.payment_id}/reconcile`, proof, finance)).status, 200);
  const retry = await call('POST', `/${id}/payments`, original);
  assert.equal(retry.status, 200); assert.equal(retry.body.payment_id, first.body.payment_id);
  const changed = await call('POST', `/${id}/payments/${first.body.payment_id}/reconcile`, { ...proof, bank_statement_id: 'SYN-DIFFERENT:001' }, finance);
  assert.equal(changed.status, 409);
  assert.equal((await call('GET', `/${id}`)).body.payments.length, 1);
}));

test('principal cap arithmetic remains exact at maximum safe integer minor units', () => withApi(async call => {
  const limit = Number.MAX_SAFE_INTEGER;
  const id = (await call('POST', '/', caseBody('SYN-LARGE', limit))).body.recovery_case_id;
  assert.equal((await call('POST', `/${id}/payments`, payment('SYN:LARGE', limit - 1))).status, 201);
  assert.equal((await call('POST', `/${id}/payments`, payment('SYN:OVER', 2))).status, 422);
  assert.equal((await call('POST', `/${id}/payments`, payment('SYN:LAST', 1))).status, 201);
  assert.equal((await call('GET', `/${id}`)).body.payments.reduce((sum: number, p: any) => sum + p.amount_cents, 0), limit);
}));


test('unsigned walkthrough headers cannot select an account case or its replay receipt', () => withApi(async call => {
  const a = await call('POST', '/', caseBody(), maker, 'SYN-realm-key');
  const headers = { authorization: '', 'x-tenant-id': maker.tenant_id, 'x-nahashield-demo-role': 'head_of_recoveries', 'x-nahashield-demo-user': maker.user_id };
  const sample = await call('POST', '/', caseBody(), maker, 'SYN-realm-key', headers);
  assert.equal(sample.status, 201); assert.notEqual(sample.body.recovery_case_id, a.body.recovery_case_id);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('GET', `/${a.body.recovery_case_id}`, undefined, maker, undefined, headers)).status, 404);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('POST', `/${a.body.recovery_case_id}/payments`, payment(), maker, undefined, headers)).status, 404);
  const listed = await call('GET', '/', undefined, maker, undefined, headers);
  assert.equal(listed.body.items.length, 1); assert.equal(listed.body.items[0].recovery_case_id, sample.body.recovery_case_id);
  assert.equal(sample.body.scope_key, undefined, 'Internal realm key is not public claim metadata');
}));
