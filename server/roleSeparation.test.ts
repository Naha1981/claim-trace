// SYNTHETIC DATA, no real people. Regression test for the 21 Dec 2026 acceptance test P0:
// "The creator changed their own role to finance (POST /api/v1/auth/users/:id/role -> 200). After
// signing in again the server reports record_payment: true. One person can give themselves payout
// recording, with no second approver."
// Rules now: nobody changes their own role; a role that can move money (FOUR_EYES_ROLES) is granted
// only when a DIFFERENT admin approves; an account created with such a role stays switched off until then.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { identityRoutes, resetIdentityStore, initIdentityPersistence, disableIdentityPersistence, rehydrateIdentity } from './identity';
import { FOUR_EYES_ROLES, can } from './rbacMatrix';

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'role-sep-')), 'identity.json');
let base = '';
async function withServer(fn: () => Promise<void>, file?: string, keep = false) {
  if (!keep) resetIdentityStore();
  initIdentityPersistence(file ?? tmpFile());
  const a = express(); a.use(express.json()); a.use('/api/v1/auth', identityRoutes());
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/api/v1/auth`;
  try { await fn(); } finally { srv.close(); disableIdentityPersistence(); resetIdentityStore(); }
}
async function call(method: string, p: string, body?: unknown, token?: string) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const post = (p: string, b?: unknown, t?: string) => call('POST', p, b, t);
const get = (p: string, t?: string) => call('GET', p, undefined, t);
const login = async (email: string, password: string) => { const r = await post('/login', { email, password }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.access_token as string; };
const code = (r: { body: { error?: { code?: string } } }) => r.body.error?.code;

test('the money roles are derived from the matrix: finance and claims manager need a second admin, an assessor does not', () => {
  assert.ok(FOUR_EYES_ROLES.includes('finance'));
  assert.ok(FOUR_EYES_ROLES.includes('claims_manager'));
  assert.ok(!FOUR_EYES_ROLES.includes('assessor'));
  assert.ok(!FOUR_EYES_ROLES.includes('investigator'));
  for (const r of FOUR_EYES_ROLES) assert.ok(['record_payment_status', 'record_recovery_payment', 'reconcile_recovery_payment', 'confirm_saving', 'write_off_recovery', 'decline_claim', 'reduce_claim', 'red_review_clear'].some((c) => can(r, c as never)), r);
});

test('P0: an admin cannot change their own role (the 21 Dec escalation is refused and audited)', () => withServer(async () => {
  const s = await post('/signup', { email: 'creator@fictional-sod.test', password: 'Fictional-pass-1', tenant_name: 'Fictional SoD Mutual' });
  const me = s.body.user.user_id as string;
  for (const role of ['finance', 'claims_manager', 'assessor', 'compliance']) {
    const r = await post(`/users/${me}/role`, { role }, s.body.access_token);
    assert.equal(r.status, 409, role); assert.equal(code(r), 'SELF_ROLE_BLOCKED');
  }
  const after = await get('/me', s.body.access_token);
  assert.equal(after.status, 200, 'refusal does not end the session');
  assert.equal(after.body.user.role, 'insurer_admin');
  assert.equal(after.body.user.pending_role, undefined, 'no request was created either');
  const trail = JSON.stringify((await get('/audit', s.body.access_token)).body);
  assert.match(trail, /identity\.role_change_refused/); assert.match(trail, /"reason":"self"/);
}));

test('one admin alone cannot grant finance: a different admin approves; requester and target cannot', () => withServer(async () => {
  const s = await post('/signup', { email: 'creator@fictional-sod2.test', password: 'Fictional-pass-2', tenant_name: 'Fictional SoD Two' });
  const a1 = s.body.access_token as string;
  const staff = await post('/users', { email: 'staff@fictional-sod2.test', password: 'Fictional-pass-3', role: 'assessor' }, a1);
  assert.equal(staff.status, 201); assert.equal(staff.body.user.status, 'active', 'non-money role: immediate');
  const sid = staff.body.user.user_id as string;
  const staffToken = await login('staff@fictional-sod2.test', 'Fictional-pass-3');

  const asked = await post(`/users/${sid}/role`, { role: 'finance' }, a1);
  assert.equal(asked.status, 202); assert.equal(asked.body.awaiting_second_admin, true);
  assert.equal(asked.body.user.role, 'assessor');
  assert.equal(asked.body.user.pending_role.role, 'finance'); assert.equal(asked.body.user.pending_role.state, 'pending');
  assert.equal((await get('/me', staffToken)).body.user.role, 'assessor', 'a request alone changes nothing');
  const rid = asked.body.user.pending_role.request_id as string;

  const self = await post(`/users/${sid}/role/approve`, { request_id: rid }, a1);
  assert.equal(self.status, 409); assert.equal(code(self), 'SECOND_ADMIN_REQUIRED');
  assert.equal((await post(`/users/${sid}/role/approve`, { request_id: rid }, staffToken)).status, 403, 'the target is not an admin');
  assert.equal((await post(`/users/${sid}/role/approve`, { request_id: 'rrq_wrong' }, a1)).status, 409, 'wrong request id');

  // Another organisation's admin cannot see or approve it.
  const other = await post('/signup', { email: 'admin@fictional-other.test', password: 'Fictional-pass-4', tenant_name: 'Fictional Other' });
  assert.equal((await post(`/users/${sid}/role/approve`, { request_id: rid }, other.body.access_token)).status, 404);

  const co = await post('/users', { email: 'co@fictional-sod2.test', password: 'Fictional-pass-5', role: 'insurer_admin' }, a1);
  assert.equal(co.status, 201); assert.equal(co.body.user.status, 'active', 'the first co-admin is how an organisation gets a second approver');
  const a2 = await login('co@fictional-sod2.test', 'Fictional-pass-5');
  const ok = await post(`/users/${sid}/role/approve`, { request_id: rid }, a2);
  assert.equal(ok.status, 200); assert.equal(ok.body.user.role, 'finance'); assert.equal(ok.body.user.pending_role, undefined);
  assert.equal((await get('/me', staffToken)).status, 401, 'old session ends when the role changes');
  assert.equal((await post(`/users/${sid}/role/approve`, { request_id: rid }, a2)).status, 409, 'approving twice is refused');
  const trail = JSON.stringify((await get('/audit', a2)).body);
  for (const a of ['identity.role_requested', 'identity.role_approval_refused', 'identity.role_approved']) assert.ok(trail.includes(a), a);

  // The co-admin cannot use the creator to change the co-admin's own role either.
  assert.equal(code(await post(`/users/${co.body.user.user_id}/role`, { role: 'finance' }, a2)), 'SELF_ROLE_BLOCKED');
}));

test('a new account with a money role stays switched off until a second admin approves; refusing keeps it off', () => withServer(async () => {
  const s = await post('/signup', { email: 'creator@fictional-sod3.test', password: 'Fictional-pass-6', tenant_name: 'Fictional SoD Three' });
  const a1 = s.body.access_token as string;
  const fin = await post('/users', { email: 'fin@fictional-sod3.test', password: 'Fictional-pass-7', role: 'finance' }, a1);
  assert.equal(fin.status, 201); assert.equal(fin.body.awaiting_second_admin, true);
  assert.equal(fin.body.user.status, 'disabled'); assert.equal(fin.body.user.pending_role.activate, true);
  const fid = fin.body.user.user_id as string;
  const blocked = await post('/login', { email: 'fin@fictional-sod3.test', password: 'Fictional-pass-7' });
  assert.equal(blocked.status, 403); assert.equal(code(blocked), 'AWAITING_SECOND_ADMIN');
  assert.equal((await post('/login', { email: 'fin@fictional-sod3.test', password: 'wrong password 1' })).status, 401, 'a wrong password learns nothing');
  // The status switch is not a way round the approval.
  const sw = await post(`/users/${fid}/status`, { status: 'active' }, a1);
  assert.equal(sw.status, 409); assert.equal(code(sw), 'ROLE_APPROVAL_PENDING');

  // Refused: still off, and still cannot be switched on or approved with that role.
  const refused = await post(`/users/${fid}/role/refuse`, { request_id: fin.body.user.pending_role.request_id }, a1);
  assert.equal(refused.status, 200); assert.equal(refused.body.user.pending_role.state, 'refused'); assert.equal(refused.body.user.status, 'disabled');
  assert.equal((await post(`/users/${fid}/status`, { status: 'active' }, a1)).status, 409);
  assert.equal((await post('/login', { email: 'fin@fictional-sod3.test', password: 'Fictional-pass-7' })).status, 401);
  const co = await post('/users', { email: 'co@fictional-sod3.test', password: 'Fictional-pass-8', role: 'insurer_admin' }, a1);
  const a2 = await login('co@fictional-sod3.test', 'Fictional-pass-8');
  const late = await post(`/users/${fid}/role/approve`, { request_id: fin.body.user.pending_role.request_id }, a2);
  assert.equal(late.status, 409); assert.equal(code(late), 'ROLE_REQUEST_REFUSED');
  assert.ok(co.status === 201);

  // Given an ordinary role instead, the account can be switched on normally.
  const plain = await post(`/users/${fid}/role`, { role: 'assessor' }, a1);
  assert.equal(plain.status, 200); assert.equal(plain.body.user.pending_role, undefined);
  assert.equal((await post(`/users/${fid}/status`, { status: 'active' }, a1)).status, 200);
  assert.equal((await post('/login', { email: 'fin@fictional-sod3.test', password: 'Fictional-pass-7' })).status, 200);
}));

test('a further admin needs approval once there are two; a pending request survives a restart', async () => {
  const file = tmpFile();
  let rid = ''; let uid = '';
  await withServer(async () => {
    const s = await post('/signup', { email: 'creator@fictional-sod4.test', password: 'Fictional-pass-9', tenant_name: 'Fictional SoD Four' });
    await post('/users', { email: 'co@fictional-sod4.test', password: 'Fictional-pass-10', role: 'insurer_admin' }, s.body.access_token);
    const third = await post('/users', { email: 'third@fictional-sod4.test', password: 'Fictional-pass-11', role: 'insurer_admin' }, s.body.access_token);
    assert.equal(third.status, 201); assert.equal(third.body.user.status, 'disabled');
    rid = third.body.user.pending_role.request_id; uid = third.body.user.user_id;
  }, file);
  resetIdentityStore(); rehydrateIdentity(file);
  await withServer(async () => {
    const a2 = await login('co@fictional-sod4.test', 'Fictional-pass-10');
    const list = await get('/users', a2);
    const third = list.body.users.find((u: { user_id: string }) => u.user_id === uid);
    assert.equal(third.pending_role.request_id, rid, 'request survived the restart');
    assert.equal((await post(`/users/${uid}/role/approve`, { request_id: rid }, a2)).status, 200);
    assert.equal((await post('/login', { email: 'third@fictional-sod4.test', password: 'Fictional-pass-11' })).status, 200);
  }, file, true);
});

test('the Settings screen labels the same roles the server holds for a second admin', async () => {
  const { SECOND_ADMIN_ROLES } = await import('../src/lib/auth/tenantAuth');
  assert.deepEqual([...SECOND_ADMIN_ROLES].sort(), [...FOUR_EYES_ROLES].sort());
});
