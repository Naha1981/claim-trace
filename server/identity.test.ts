import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  identityRoutes, resetIdentityStore, initIdentityPersistence, disableIdentityPersistence,
  rehydrateIdentity, hotp, totp,
} from './identity';

// P0-7 (test 19): sign up, log in, create tenant, create user, assign role,
// MFA. Plus tenant isolation, RBAC and restart persistence.

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'identity-')), 'identity.json');

let base = '';
async function withServer(fn: () => Promise<void>, file?: string) {
  resetIdentityStore();
  initIdentityPersistence(file ?? tmpFile());
  const a = express();
  a.use(express.json());
  a.use('/api/v1/auth', identityRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); disableIdentityPersistence(); resetIdentityStore(); }
}

async function call(method: string, p: string, body?: unknown, token?: string) {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const post = (p: string, b?: unknown, t?: string) => call('POST', p, b, t);
const get = (p: string, t?: string) => call('GET', p, undefined, t);

const ADMIN = { email: 'Admin@PrideLife.example', password: 'correct horse 9', tenant_name: 'Pride Life (synthetic pilot)' };

async function signup(email = ADMIN.email) {
  const r = await post('/api/v1/auth/signup', { ...ADMIN, email });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

test('RFC 4226 HOTP known-answer vectors (the TOTP core)', () => {
  const secret = Buffer.from('12345678901234567890', 'ascii');
  const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
  expected.forEach((code, i) => assert.equal(hotp(secret, i), code));
});

test('signup creates tenant + admin user and returns tokens; duplicate email 409', () => withServer(async () => {
  const r = await post('/api/v1/auth/signup', ADMIN);
  assert.equal(r.status, 201);
  assert.ok(r.body.tenant.tenant_id.startsWith('ten_'));
  assert.equal(r.body.user.role, 'insurer_admin');
  assert.ok(r.body.access_token && r.body.refresh_token);
  const dup = await post('/api/v1/auth/signup', ADMIN);
  assert.equal(dup.status, 409);
  const weak = await post('/api/v1/auth/signup', { ...ADMIN, email: 'x@y.za', password: 'short' });
  assert.equal(weak.status, 400);
}));

test('login, me, refresh rotation, logout', () => withServer(async () => {
  const s = await signup();
  const login = await post('/api/v1/auth/login', { email: ADMIN.email, password: ADMIN.password });
  assert.equal(login.status, 200);
  assert.ok(login.body.access_token);

  const me = await get('/api/v1/auth/me', login.body.access_token);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, ADMIN.email.toLowerCase());
  assert.equal(me.body.tenant.name, ADMIN.tenant_name);

  const refreshed = await post('/api/v1/auth/refresh', { refresh_token: login.body.refresh_token });
  assert.equal(refreshed.status, 200);
  const reuse = await post('/api/v1/auth/refresh', { refresh_token: login.body.refresh_token });
  assert.equal(reuse.status, 401, 'refresh tokens rotate: one use only');

  const out = await post('/api/v1/auth/logout', { refresh_token: refreshed.body.refresh_token }, refreshed.body.access_token);
  assert.equal(out.status, 200);
  const afterLogout = await post('/api/v1/auth/refresh', { refresh_token: refreshed.body.refresh_token });
  assert.equal(afterLogout.status, 401);

  const bad = await post('/api/v1/auth/login', { email: ADMIN.email, password: 'wrong password' });
  assert.equal(bad.status, 401);
}));

test('signed-out refresh with no token answers 401 JSON, never 500', () => withServer(async () => {
  const noToken = await post('/api/v1/auth/refresh', {});
  assert.equal(noToken.status, 401, 'an ordinary signed-out refresh call is refused cleanly');
  assert.equal(noToken.body.error.code, 'REFRESH_INVALID');
  const bogus = await post('/api/v1/auth/refresh', { refresh_token: 'not-a-real-token' });
  assert.equal(bogus.status, 401);
  assert.equal(bogus.body.error.code, 'REFRESH_INVALID');
}));

test('TOTP MFA: setup, enable with code, login requires second step', () => withServer(async () => {
  const s = await signup();
  const setup = await post('/api/v1/auth/mfa/setup', {}, s.access_token);
  assert.equal(setup.status, 200);
  const secret = setup.body.secret_base32 as string;
  assert.ok(setup.body.otpauth_url.startsWith('otpauth://totp/'));

  const badEnable = await post('/api/v1/auth/mfa/enable', { code: '000000' }, s.access_token);
  assert.equal(badEnable.status, 401);
  const enable = await post('/api/v1/auth/mfa/enable', { code: totp(secret) }, s.access_token);
  assert.equal(enable.status, 200);

  // Login now stops at the MFA challenge; password alone is not enough.
  const step1 = await post('/api/v1/auth/login', { email: ADMIN.email, password: ADMIN.password });
  assert.equal(step1.status, 200);
  assert.equal(step1.body.mfa_required, true);
  assert.equal(step1.body.access_token, undefined);

  const badCode = await post('/api/v1/auth/login/mfa', { mfa_token: step1.body.mfa_token, code: '000000' });
  assert.equal(badCode.status, 401);
  const step2 = await post('/api/v1/auth/login/mfa', { mfa_token: step1.body.mfa_token, code: totp(secret) });
  assert.equal(step2.status, 200);
  assert.ok(step2.body.access_token);
  const me = await get('/api/v1/auth/me', step2.body.access_token);
  assert.equal(me.body.user.mfa_enabled, true);
}));

test('admin creates users and assigns roles; non-admin is 403; cross-tenant is 404', () => withServer(async () => {
  const a = await signup('admin-a@tenant-a.example');
  const made = await post('/api/v1/auth/users', { email: 'assessor@tenant-a.example', password: 'long password 1', role: 'assessor' }, a.access_token);
  assert.equal(made.status, 201);
  assert.equal(made.body.user.tenant_id, a.user.tenant_id);

  const list = await get('/api/v1/auth/users', a.access_token);
  assert.equal(list.body.users.length, 2);

  // claims_manager can record payments: one admin asks, a different admin approves.
  const asked = await post(`/api/v1/auth/users/${made.body.user.user_id}/role`, { role: 'claims_manager' }, a.access_token);
  assert.equal(asked.status, 202);
  assert.equal(asked.body.user.role, 'assessor', 'not granted by one admin alone');
  const co = await post('/api/v1/auth/users', { email: 'co-admin@tenant-a.example', password: 'long password 9', role: 'insurer_admin' }, a.access_token);
  assert.equal(co.status, 201);
  const coLogin = await post('/api/v1/auth/login', { email: 'co-admin@tenant-a.example', password: 'long password 9' });
  const changed = await post(`/api/v1/auth/users/${made.body.user.user_id}/role/approve`, { request_id: asked.body.user.pending_role.request_id }, coLogin.body.access_token);
  assert.equal(changed.status, 200);
  assert.equal(changed.body.user.role, 'claims_manager');

  // The new user is not an admin: user management is denied.
  const login = await post('/api/v1/auth/login', { email: 'assessor@tenant-a.example', password: 'long password 1' });
  const forbidden = await post('/api/v1/auth/users', { email: 'sneaky@tenant-a.example', password: 'long password 2', role: 'finance' }, login.body.access_token);
  assert.equal(forbidden.status, 403);
  const forbiddenRole = await post(`/api/v1/auth/users/${made.body.user.user_id}/role`, { role: 'finance' }, login.body.access_token);
  assert.equal(forbiddenRole.status, 403);

  // A second tenant's admin cannot see or touch tenant A's users.
  const b = await signup('admin-b@tenant-b.example');
  const crossList = await get('/api/v1/auth/users', b.access_token);
  assert.equal(crossList.body.users.length, 1, 'tenant B sees only its own users');
  const crossRole = await post(`/api/v1/auth/users/${made.body.user.user_id}/role`, { role: 'finance' }, b.access_token);
  assert.equal(crossRole.status, 404, 'cross-tenant role assignment is denied');
  const crossAudit = await get('/api/v1/auth/audit', b.access_token);
  assert.ok(crossAudit.body.items.every((e: { tenant_id: string }) => e.tenant_id === b.user.tenant_id));

  // Unauthenticated calls are 401.
  const anon = await get('/api/v1/auth/users');
  assert.equal(anon.status, 401);
}));

test('restart persistence (real file)', async () => {
  const file = tmpFile();
  let claimToken = '';
  await withServer(async () => {
    const s = await signup();
    claimToken = s.refresh_token;
    const made = await post('/api/v1/auth/users', { email: 'second@tenant.example', password: 'long password 3', role: 'compliance' }, s.access_token);
    assert.equal(made.status, 201);
  }, file);

  // Simulate restart: wipe memory, reload from disk, serve again.
  resetIdentityStore();
  rehydrateIdentity(file);
  await withServer(async () => {
    const login = await post('/api/v1/auth/login', { email: 'second@tenant.example', password: 'long password 3' });
    assert.equal(login.status, 200, 'user created before the restart can still log in');
    const refreshed = await post('/api/v1/auth/refresh', { refresh_token: claimToken });
    assert.equal(refreshed.status, 200, 'refresh session survived the restart');
  }, file);
});

test('sessions persist after issuance and revocation, role changes and disablement take effect immediately', () => withServer(async () => {
  const admin = await signup();
  const made = await post('/api/v1/auth/users', { email: 'worker@synthetic.invalid', password: 'synthetic pass 23', role: 'investigator' }, admin.access_token);
  const worker = await post('/api/v1/auth/login', { email: 'worker@synthetic.invalid', password: 'synthetic pass 23' });
  assert.equal((await get('/api/v1/auth/me', worker.body.access_token)).status, 200);
  // finance needs a second admin; the change (and the session revocation) happens on approval.
  const asked = await post(`/api/v1/auth/users/${made.body.user.user_id}/role`, { role: 'finance' }, admin.access_token);
  assert.equal(asked.status, 202);
  assert.equal((await get('/api/v1/auth/me', worker.body.access_token)).status, 200, 'a request alone changes nothing');
  await post('/api/v1/auth/users', { email: 'co-admin@synthetic.invalid', password: 'synthetic pass 24', role: 'insurer_admin' }, admin.access_token);
  const co = await post('/api/v1/auth/login', { email: 'co-admin@synthetic.invalid', password: 'synthetic pass 24' });
  assert.equal((await post(`/api/v1/auth/users/${made.body.user.user_id}/role/approve`, { request_id: asked.body.user.pending_role.request_id }, co.body.access_token)).status, 200);
  assert.equal((await get('/api/v1/auth/me', worker.body.access_token)).status, 401);
  assert.equal((await post('/api/v1/auth/refresh', { refresh_token: worker.body.refresh_token })).status, 401);
  const fresh = await post('/api/v1/auth/login', { email: 'worker@synthetic.invalid', password: 'synthetic pass 23' });
  assert.equal((await post(`/api/v1/auth/users/${made.body.user.user_id}/status`, { status: 'disabled' }, admin.access_token)).status, 200);
  assert.equal((await get('/api/v1/auth/me', fresh.body.access_token)).status, 401);
  assert.equal((await post('/api/v1/auth/login', { email: 'worker@synthetic.invalid', password: 'synthetic pass 23' })).status, 401);
  await post('/api/v1/auth/logout', { refresh_token: admin.refresh_token }, admin.access_token);
  assert.equal((await get('/api/v1/auth/me', admin.access_token)).status, 401);
}));

test('malformed MFA signatures return neutral 401, never a timingSafeEqual exception', () => withServer(async () => {
  const admin = await signup();
  for (const mfa_token of ['a.b', 'a.' + 'x'.repeat(50), 'a.b.c', '', 'null']) {
    const result = await post('/api/v1/auth/login/mfa', { mfa_token, code: '000000' });
    assert.equal(result.status, 401);
    assert.equal(result.body.error.code, 'MFA_TOKEN_INVALID');
  }
  assert.equal((await get('/api/v1/auth/me', admin.access_token)).status, 200);
}));

test('password reset: admin link works once, expires with use, stays inside the organisation', () => withServer(async () => {
  const a = await signup('admin-r@tenant-a.example');
  const mem = await post('/api/v1/auth/users', { email: 'member@tenant-a.example', password: 'old password 11', role: 'assessor' }, a.access_token);
  assert.equal(mem.status, 201);
  const other = await post('/api/v1/auth/signup', { email: 'admin@tenant-b.example', password: 'other password 1', tenant_name: 'Tenant B' });
  const cross = await post(`/api/v1/auth/users/${mem.body.user.user_id}/reset-link`, {}, other.body.access_token);
  assert.equal(cross.status, 404);
  const memLogin = await post('/api/v1/auth/login', { email: 'member@tenant-a.example', password: 'old password 11' });
  const notAdmin = await post(`/api/v1/auth/users/${mem.body.user.user_id}/reset-link`, {}, memLogin.body.access_token);
  assert.equal(notAdmin.status, 403);
  const link = await post(`/api/v1/auth/users/${mem.body.user.user_id}/reset-link`, {}, a.access_token);
  assert.equal(link.status, 200);
  assert.equal((await post('/api/v1/auth/reset', { token: link.body.reset_token, password: 'short' })).status, 400);
  assert.equal((await post('/api/v1/auth/reset', { token: 'garbage.token', password: 'new password 22' })).status, 400);
  assert.equal((await post('/api/v1/auth/reset', { token: link.body.reset_token, password: 'new password 22' })).status, 200);
  assert.equal((await post('/api/v1/auth/reset', { token: link.body.reset_token, password: 'third password 33' })).status, 400, 'one use only');
  assert.equal((await post('/api/v1/auth/login', { email: 'member@tenant-a.example', password: 'old password 11' })).status, 401);
  assert.equal((await post('/api/v1/auth/login', { email: 'member@tenant-a.example', password: 'new password 22' })).status, 200);
}));

// Pre-ship torture test (14 Dec 2026): 25 wrong passwords in a row were all answered 401, and the
// 6-digit authenticator step had no limit at all.
test('sign-in limits: 8 wrong passwords block that account (even with the right password); others are unaffected', () => withServer(async () => {
  await signup();
  await signup('other@pridelife.example');
  for (let i = 0; i < 8; i++) assert.equal((await post('/api/v1/auth/login', { email: ADMIN.email, password: `wrong-${i}` })).status, 401);
  const blocked = await post('/api/v1/auth/login', { email: ADMIN.email, password: ADMIN.password });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'TOO_MANY_ATTEMPTS');
  assert.doesNotMatch(JSON.stringify(blocked.body), /correct horse/);
  const other = await post('/api/v1/auth/login', { email: 'other@pridelife.example', password: ADMIN.password });
  assert.equal(other.status, 200, 'a different account still signs in');
}));

test('sign-in limits: a right password clears earlier mistakes', () => withServer(async () => {
  await signup();
  for (let i = 0; i < 7; i++) await post('/api/v1/auth/login', { email: ADMIN.email, password: `wrong-${i}` });
  assert.equal((await post('/api/v1/auth/login', { email: ADMIN.email, password: ADMIN.password })).status, 200);
  for (let i = 0; i < 7; i++) assert.equal((await post('/api/v1/auth/login', { email: ADMIN.email, password: `again-${i}` })).status, 401);
}));

test('sign-in limits: 5 wrong authenticator codes block the code step, even for the right code', () => withServer(async () => {
  const s = await signup();
  const secret = (await post('/api/v1/auth/mfa/setup', {}, s.access_token)).body.secret_base32 as string;
  assert.equal((await post('/api/v1/auth/mfa/enable', { code: totp(secret) }, s.access_token)).status, 200);
  const step1 = await post('/api/v1/auth/login', { email: ADMIN.email, password: ADMIN.password });
  const wrong = String((Number(totp(secret)) + 500_000) % 1_000_000).padStart(6, '0');
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/v1/auth/login/mfa', { mfa_token: step1.body.mfa_token, code: wrong })).status, 401);
  assert.equal((await post('/api/v1/auth/login/mfa', { mfa_token: step1.body.mfa_token, code: totp(secret) })).status, 429);
}));

test('sign-in limits: one network address is capped on failures across accounts, but a busy office signs in freely', () => withServer(async () => {
  await signup();
  for (let i = 0; i < 70; i++) assert.equal((await post('/api/v1/auth/login', { email: ADMIN.email, password: ADMIN.password })).status, 200, `success ${i}`);
  const codes: number[] = [];
  for (let i = 0; i < 52; i++) codes.push((await post('/api/v1/auth/login', { email: `nobody${i}@x.example`, password: 'x' })).status);
  assert.deepEqual(codes.slice(0, 50).filter((c) => c !== 401), []);
  assert.ok(codes.slice(50).every((c) => c === 429), codes.slice(48).join(','));
  assert.equal((await post('/api/v1/auth/login', { email: ADMIN.email, password: ADMIN.password })).status, 429, 'the address is paused for everyone until the window passes');
}));
