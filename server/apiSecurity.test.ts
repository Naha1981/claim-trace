import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';
import { recoveryRoutes, resetRecoveryStore } from './recoveryApi';
import { requireAuth, signToken } from './auth';
import { apiIdentity } from './apiIdentity';
import { googleUser } from './googleAuth';
import { insuranceTeamRoutes } from './insuranceTeam';

const secret = 'synthetic-regression-secret';
const principal = (tenant: string, role = 'agent', id = tenant) => ({ authorization: 'Bearer ' + signToken({ user_id: id, email: id + '@example.invalid', role: role as any, tenant_id: tenant }, secret) });
const claim = { policy_id: 'SYN-POL-01', claim_type: 'funeral', deceased_person_id: 'synthetic_person_001', amount_claimed_cents: 7500000 };
const recovery = { claim_id: 'SYN-CLM', amount_paid_cents: 100000, reason: 'synthetic review' };

async function run(fn: (request: (path: string, body?: any, headers?: Record<string, string>, method?: string) => Promise<{ status: number; body: any }>) => Promise<void>) {
  resetWorkspaceStore(); resetRecoveryStore();
  const app = express(); app.use(express.json());
  app.use('/auth', requireAuth({ NAHASHIELD_AUTH_SECRET: secret }), workspaceApiRoutes());
  app.use('/auth-recovery', requireAuth({ NAHASHIELD_AUTH_SECRET: secret }), recoveryRoutes());
  app.use('/demo', workspaceApiRoutes()); app.use('/recovery', recoveryRoutes());
  // This represents the actual application bridge: a server-issued workspace,
  // not caller tenant headers. Route factories alone remain explicit test harnesses.
  app.use('/visitor', apiIdentity(() => 'ws_synthetic_session', () => null, { NAHASHIELD_AUTH_SECRET: secret }), workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  const request = async (path: string, body?: any, headers: Record<string, string> = {}, method = 'POST') => {
    const response = await fetch(base + path, { method, headers: { origin: base, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  try { await fn(request); } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
}

test('idempotency is isolated by authenticated tenant/user and rejects changed payload reuse', () => run(async request => {
  for (const path of ['/auth/claims', '/auth-recovery/']) {
    const data = path.includes('recovery') ? recovery : claim;
    const role = path.includes('recovery') ? 'head_of_recoveries' : 'agent';
    const a = await request(path, data, { ...principal('tenant_A', role), 'idempotency-key': 'same-key' });
    const b = await request(path, data, { ...principal('tenant_B', role), 'idempotency-key': 'same-key' });
    assert.equal(a.status, 201); assert.equal(b.status, 201);
    assert.equal(a.body.tenant_id, 'tenant_A'); assert.equal(b.body.tenant_id, 'tenant_B');
    const repeat = await request(path, data, { ...principal('tenant_A', role), 'idempotency-key': 'same-key' });
    assert.deepEqual(repeat, a);
    assert.equal((await request(path, { ...data, notes: 'changed' }, { ...principal('tenant_A', role), 'idempotency-key': 'same-key' })).status, 409);
  }
}));

test('agents see only their own claims and cannot spoof decision identities', () => run(async request => {
  const created = await request('/auth/claims', claim, principal('tenant_A', 'agent', 'agent_one'));
  const path = '/auth/claims/' + created.body.claim_id;
  assert.equal((await request(path, undefined, principal('tenant_A', 'agent', 'agent_two'), 'GET')).status, 403);
  const list = await request('/auth/claims', undefined, principal('tenant_A', 'agent', 'agent_two'), 'GET');
  assert.equal(list.body.total_count, 0);
  assert.equal((await request(path + '/decision', { decision: 'decline', reason_code: 'SYN', approver_id: 'someone_else' }, principal('tenant_A', 'claims_manager', 'manager'))).status, 403);
}));

test('child evidence and duplicate records enforce claim ownership; limited evidence hides raw fields', () => run(async request => {
  const owner = principal('tenant_A', 'agent', 'agent_one');
  const other = principal('tenant_A', 'agent', 'agent_two');
  const created = await request('/auth/claims', claim, owner);
  const data = { claim_id: created.body.claim_id, evidence_type: 'document', source: 'synthetic', description: 'Private synthetic description', hash: 'sha256:' + 'b'.repeat(64), evidence_class: 'unknown' };
  const added = await request('/auth/evidence', data, owner);
  assert.equal(added.status, 201);
  const evidencePath = '/auth/evidence/' + added.body.evidence_id;
  assert.equal((await request(evidencePath, undefined, other, 'GET')).status, 403);
  assert.equal((await request('/auth/evidence', data, other)).status, 403);
  const limited = await request(evidencePath, undefined, owner, 'GET');
  assert.equal(limited.status, 200);
  assert.equal(limited.body.limited, true);
  assert.equal(limited.body.description, undefined);
  assert.equal(limited.body.hash, undefined);
  assert.equal((await request(evidencePath + '/strength', {}, owner)).status, 403);
  const duplicate = await request('/auth/duplicate-checks', { claim_id: created.body.claim_id, consent_id: 'SYN-CONSENT' }, principal('tenant_A', 'claims_manager', 'manager'));
  assert.equal(duplicate.status, 201);
  assert.equal((await request('/auth/duplicate-checks/' + duplicate.body.duplicate_check_id, undefined, principal('tenant_A', 'investigator', 'investigator_two'), 'GET')).status, 403);
}));

test('visitor tenant headers cannot select another workspace; bearer tokens are checked with login off', () => run(async request => {
  const created = await request('/visitor/claims', claim, { 'x-tenant-id': 'foreign' });
  assert.equal(created.body.tenant_id, 'ws_synthetic_session');
  assert.equal((await request('/visitor/claims', claim, { authorization: 'Bearer invalid' })).status, 401);
}));

test('unknown checks fail, unavailable checks are data gaps, integer cents and sealed evidence are mandatory', () => run(async request => {
  assert.equal((await request('/demo/claims', { ...claim, amount_claimed_cents: 10.5 })).status, 400);
  const created = await request('/demo/claims', claim);
  const path = '/demo/claims/' + created.body.claim_id;
  const invented = await request(path + '/checks', { checks: ['invented'] });
  assert.equal(invented.status, 200);
  assert(invented.body.checks.every((c: any) => c.status === 'data_gap' && c.result === 'unknown_check'), 'an unknown check is a labelled data gap, never a pass');
  const checked = await request(path + '/checks', { checks: ['death', 'identity'] });
  assert(checked.body.checks.every((c: any) => ['data_gap', 'simulated'].includes(c.status) && c.result === 'not_run' && c.reason), 'stand-in checks are labelled data_gap or simulated with a reason');
  const body = { claim_id: created.body.claim_id, evidence_type: 'document', source: 'synthetic' };
  assert.equal((await request('/demo/evidence', body)).status, 400);
  assert.equal((await request('/demo/evidence', { ...body, evidence_class: 'invalid', hash: 'sha256:' + 'a'.repeat(64) })).status, 400);
  assert.equal((await request('/demo/evidence', { ...body, evidence_class: 'unknown', hash: 'sha256:' + 'a'.repeat(64) })).status, 201);
}));

test('duplicate checks rescan when the comparison population changes', () => run(async request => {
  const a = await request('/demo/claims', claim);
  const body = { claim_id: a.body.claim_id, consent_id: 'SYN-CONSENT-01' };
  const before = await request('/demo/duplicate-checks', body);
  assert.equal(before.status, 201); assert.equal(before.body.risk_level, 'low');
  await request('/demo/claims', { ...claim, policy_id: 'SYN-POL-02' });
  const after = await request('/demo/duplicate-checks', body);
  assert.equal(after.status, 201); assert.equal(after.body.risk_level, 'high');
  assert.notEqual(before.body.duplicate_check_id, after.body.duplicate_check_id);
  assert.equal((await request('/demo/duplicate-checks', body)).status, 202);
}));

test('negative NRV is blocked at approval and PATCH; probabilities are bounded', () => run(async request => {
  const c = await request('/recovery/', recovery); const path = '/recovery/' + c.body.recovery_case_id;
  assert.equal((await request(path + '/valuation', { estimated_sale_proceeds_cents: 10000, legal_costs_cents: 20000, probability_of_recovery: 2 })).status, 400);
  const v = await request(path + '/valuation', { estimated_sale_proceeds_cents: 10000, legal_costs_cents: 20000, probability_of_recovery: 0.2 });
  assert.equal(v.body.expected_value_cents, -18000);
  assert.equal((await request(path + '/route-approval', { route: 'civil_claim', decision: 'approve', approver_id: 'sample-reviewer' })).status, 422);
  assert.equal((await request(path, { status: 'pursuing', route: 'civil_claim' }, {}, 'PATCH')).status, 422);
}));

test('reconciliation requires an exact bank match; duplicate receipts and bank lines cannot double count', () => run(async request => {
  const c = await request('/recovery/', recovery); const path = '/recovery/' + c.body.recovery_case_id;
  const receipt = { payment_reference: 'SYN-RECEIPT-1', amount_cents: 1000, received_at: '2026-11-29T00:00:00Z', bank_statement_id: 'SYN-STATEMENT' };
  const payment = await request(path + '/payments', receipt);
  assert.equal(payment.status, 201);
  assert.equal((await request(path + '/payments', receipt)).status, 409);
  const reconcile = path + '/payments/' + payment.body.payment_id + '/reconcile';
  assert.equal((await request(reconcile, {})).status, 422);
  assert.equal((await request(reconcile, { bank_statement_line_id: 'SYN-LINE', matched_amount_cents: 999 })).status, 422);
  assert.equal((await request(reconcile, { bank_statement_line_id: 'SYN-LINE', matched_amount_cents: 1000 })).status, 200);
  const next = await request(path + '/payments', { ...receipt, payment_reference: 'SYN-RECEIPT-2' });
  assert.equal((await request(path + '/payments/' + next.body.payment_id + '/reconcile', { bank_statement_line_id: 'SYN-LINE', matched_amount_cents: 1000 })).status, 409);
  assert.equal((await request(path + '/close', { closure_reason: 'recovered', approver_id: 'sample-reviewer' })).status, 422);
}));

test('Google accounts sharing any email domain are not insurer co-tenants', () => {
  const a = googleUser({ sub: 'synthetic-a', email: 'a@gmail.com', name: 'A' }, {});
  const b = googleUser({ sub: 'synthetic-b', email: 'b@gmail.com', name: 'B' }, {});
  assert.notEqual(a.tenant_id, b.tenant_id);
  assert.equal(a.tenant_id, googleUser({ sub: 'synthetic-a', email: 'changed@gmail.com', name: 'A' }, {}).tenant_id);
});

test('team chat blocks PII in history before inference and validates model output independently of the prompt', async () => {
  let calls = 0;
  const events: any[] = [];
  const app = express(); app.use(express.json());
  app.use('/team', insuranceTeamRoutes(async () => { calls++; return { text: 'This claimant is a fraudster.', provider: 'mock', model: 'mock', attempts: [] }; }, async e => { events.push(e); }));
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as any).port;
  try {
    const roster = await (await fetch(base + '/team')).json();
    const body = { agent_id: roster.agents[0].id, text: 'Review SYN-CASE', synthetic_only: true };
    const send = (b: any) => fetch(base + '/team/chat', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify(b) });
    assert.equal((await send({ ...body, history: [{ role: 'user', text: 'Synthetic ID 9001015800085' }] })).status, 400);
    assert.equal(calls, 0);
    const result = await send(body); assert.equal(result.status, 422);
    assert(!(JSON.stringify(await result.json()).includes('fraudster')));
    assert.equal(events[0].action, 'AGENT_INPUT_BLOCKED'); assert.equal(events[1].action, 'AGENT_OUTPUT_BLOCKED');
  } finally { await new Promise<void>(r => server.close(() => r())); }
});


test('claim amount sorting is numeric and invalid pagination is rejected', () => run(async request => {
  for (const amount of [100, 2000, 300]) await request('/demo/claims', { ...claim, amount_claimed_cents: amount });
  const sorted = await request('/demo/claims?sort=amount_claimed_cents&order=desc', undefined, {}, 'GET');
  assert.deepEqual(sorted.body.items.map((item: any) => item.amount_claimed_cents), [2000, 300, 100]);
  assert.equal((await request('/demo/claims?page=not-a-number', undefined, {}, 'GET')).status, 400);
}));
