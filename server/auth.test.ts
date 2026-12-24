import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { hashPassword, verifyPassword, signToken, verifyToken, loadSeedUsers, authRoutes, requireAuth, authSecret, SAMPLE_ROLE_PASSWORD, type AuthUser } from './auth';

const user: AuthUser = { user_id: 'usr_t1', email: 'a@b.c', role: 'compliance', tenant_id: 'ten_x' };
const secret = 'test-secret';

test('scrypt hash round-trips and rejects wrong passwords', () => {
  const h = hashPassword('correct horse');
  assert.ok(h.startsWith('scrypt:'));
  assert.equal(verifyPassword('correct horse', h), true);
  assert.equal(verifyPassword('wrong', h), false);
  assert.notEqual(hashPassword('correct horse'), h); // salted
});

test('token sign/verify round-trip; tampering and expiry rejected', () => {
  const t = signToken(user, secret, 60);
  assert.deepEqual(verifyToken(t, secret), user);
  assert.equal(verifyToken(t, 'other-secret'), null);
  assert.equal(verifyToken(t.slice(0, -2) + 'xx', secret), null);
  const expired = signToken(user, secret, -10);
  assert.equal(verifyToken(expired, secret), null);
});

test('seed users load from env JSON; bad JSON yields none', () => {
  const env = { NAHASHIELD_USERS_JSON: JSON.stringify([{ user_id: 'u1', email: 'a@b.c', password: 'pw', role: 'legal', tenant_id: 'ten_x' }, { broken: true }]) } as NodeJS.ProcessEnv;
  const users = loadSeedUsers(env);
  assert.equal(users.length, 1);
  assert.equal(users[0].role, 'legal');
  assert.equal(loadSeedUsers({ NAHASHIELD_USERS_JSON: 'not json' } as NodeJS.ProcessEnv).length, 0);
  assert.equal(loadSeedUsers({} as NodeJS.ProcessEnv).length, 0);
});

async function withApp(env: NodeJS.ProcessEnv, fn: (base: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes(env));
  app.get('/protected', requireAuth(env), (req, res) => res.json({ ok: true }));
  const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    await fn(base);
  } finally {
    srv.close();
  }
}

test('login issues a token that opens protected routes; wrong password 401', async () => {
  const env = {
    NAHASHIELD_USERS_JSON: JSON.stringify([{ user_id: 'u1', email: 'tester@example.com', password: 'demo-pass', role: 'claims_manager', tenant_id: 'ten_pride' }]),
    NAHASHIELD_AUTH_SECRET: secret,
  } as unknown as NodeJS.ProcessEnv;
  await withApp(env, async (base) => {
    const bad = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'tester@example.com', password: 'nope' }) });
    assert.equal(bad.status, 401);
    const good = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'tester@example.com', password: 'demo-pass' }) });
    assert.equal(good.status, 200);
    const body = await good.json() as { access_token: string; user: { role: string; tenant_id: string } };
    assert.equal(body.user.role, 'claims_manager');
    assert.equal(body.user.tenant_id, 'ten_pride');
    const open = await fetch(`${base}/protected`, { headers: { authorization: `Bearer ${body.access_token}` } });
    assert.equal(open.status, 200);
    const closed = await fetch(`${base}/protected`);
    assert.equal(closed.status, 401);
  });
});

test('bootstrap access code still works as a fallback', async () => {
  const env = { NAHASHIELD_ACCESS_CODE: 'code-1', NAHASHIELD_AUTH_SECRET: secret } as unknown as NodeJS.ProcessEnv;
  await withApp(env, async (base) => {
    const open = await fetch(`${base}/protected`, { headers: { 'x-nahashield-access-code': 'code-1' } });
    assert.equal(open.status, 200);
  });
});

test('authSecret is stable within a boot and honours the env', () => {
  assert.equal(authSecret({ NAHASHIELD_AUTH_SECRET: 'fixed' } as NodeJS.ProcessEnv), 'fixed');
  delete process.env.__NAHASHIELD_BOOT_SECRET;
  const a = authSecret({} as NodeJS.ProcessEnv);
  const b = authSecret({} as NodeJS.ProcessEnv);
  assert.equal(a, b);
});

test('signed malformed JWT claims, missing expiry and wrong header are rejected', async () => {
  const { createHmac } = await import('node:crypto');
  const now = Math.floor(Date.now() / 1000);
  const valid = { sub: user.user_id, tenant: user.tenant_id, role: user.role, iat: now, exp: now + 60 };
  const signed = (body: object, head: object = { alg: 'HS256', typ: 'JWT' }) => {
    const data = [head, body].map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.');
    return data + '.' + createHmac('sha256', secret).update(data).digest('base64url');
  };
  for (const change of [{ exp: undefined }, { exp: '9999999999' }, { exp: now }, { iat: now + 300 }, { tenant: { id: 'ten_x' } }, { sub: [] }, { sid: 123 }]) assert.equal(verifyToken(signed({ ...valid, ...change }), secret), null);
  assert.equal(verifyToken(signed(valid, { alg: 'none', typ: 'JWT' }), secret), null);
});

test('the sample-roles address is locked on every host: no account listing, no password anywhere; seeded demo sign-in stays synthetic-only', async () => {
  const env = { NAHASHIELD_AUTH_SECRET: secret } as unknown as NodeJS.ProcessEnv;
  await withApp(env, async (base) => {
    // Step 1 (corrections plan): GET /api/auth/sample-roles is locked outright.
    const locked = await fetch(`${base}/api/auth/sample-roles`);
    assert.equal(locked.status, 404, 'the listing address itself is gone');
    const body = await locked.text();
    assert.equal(body.includes(SAMPLE_ROLE_PASSWORD), false, 'no working password leaves any address');
    assert.equal(body.includes('@sample.claimtrace.test'), false, 'no sample account is enumerated');
    assert.equal(body.includes('ten_sample_roles'), false, 'no sample tenant leaks');
    // The seeded demo accounts still sign in on a synthetic host (the walkthrough's
    // sign-in path is separate from this locked listing).
    const good = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'legal@sample.claimtrace.test', password: SAMPLE_ROLE_PASSWORD }) });
    assert.equal(good.status, 200);
    const session = await good.json();
    assert.equal(session.user.role, 'legal');
    assert.equal(session.user.tenant_id, 'ten_sample_roles');
  });
  for (const off of [{ CLAIMTRACE_DATA_MODE: 'insurer' }, { NAHASHIELD_SAMPLE_ROLES: 'off' }]) {
    await withApp({ ...env, ...off } as NodeJS.ProcessEnv, async (base) => {
      const locked = await fetch(`${base}/api/auth/sample-roles`);
      assert.equal(locked.status, 404, 'locked on insurer hosts and opt-out too');
      const bad = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'legal@sample.claimtrace.test', password: 'Sample#2026' }) });
      assert.equal(bad.status, 401);
    });
  }
});

// Torture test, 14 Dec 2026: the older named-user sign-in (/api/auth/login) had no wrong-password limit.
test('older sign-in: 8 wrong passwords lock that email, other emails and correct sign-ins are unaffected', async () => {
  const env = {
    NAHASHIELD_USERS_JSON: JSON.stringify([
      { user_id: 'u1', email: 'one@example.com', password: 'right-pass-1', role: 'claims_manager', tenant_id: 'ten_a' },
      { user_id: 'u2', email: 'two@example.com', password: 'right-pass-2', role: 'claims_manager', tenant_id: 'ten_a' },
    ]),
    NAHASHIELD_AUTH_SECRET: secret, NAHASHIELD_SAMPLE_ROLES: 'off',
  } as unknown as NodeJS.ProcessEnv;
  await withApp(env, async (base) => {
    const login = (email: string, password: string) => fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    for (let i = 0; i < 3; i++) assert.equal((await login('one@example.com', 'right-pass-1')).status, 200, 'successes never count');
    for (let i = 0; i < 8; i++) assert.equal((await login('one@example.com', 'guess-' + i)).status, 401);
    const locked = await login('one@example.com', 'right-pass-1');
    assert.equal(locked.status, 429, 'even the right password waits once the email is locked');
    assert.equal(locked.headers.get('retry-after'), '900');
    assert.equal((await login('two@example.com', 'right-pass-2')).status, 200, 'another person is not locked out');
  });
});

test('older sign-in: 50 failures from one address, across any emails, are refused with 429', async () => {
  const env = { NAHASHIELD_USERS_JSON: '[]', NAHASHIELD_AUTH_SECRET: secret, NAHASHIELD_SAMPLE_ROLES: 'off' } as unknown as NodeJS.ProcessEnv;
  await withApp(env, async (base) => {
    const login = (email: string) => fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'x' }) });
    for (let i = 0; i < 50; i++) assert.equal((await login(`spray${i}@example.com`)).status, 401);
    assert.equal((await login('fresh@example.com')).status, 429);
  });
});
