import assert from 'node:assert/strict';
import {test} from 'node:test';
import express from 'express';
import {signToken, authSecret} from './auth';
import {googleAuthRoutes, verifyGoogleIdToken, googleUser, bearerPrincipal} from './googleAuth';

const CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
const TOKEN = 'aaa.bbb.ccc';

function googleFetch(payload: unknown, ok = true) {
  return async () => ({ ok, json: async () => payload });
}

const VALID = {
  aud: CLIENT_ID,
  iss: 'https://accounts.google.com',
  sub: '123456789',
  email: 'Lawrence@Example.com',
  email_verified: 'true',
  name: 'Lawrence',
  exp: Math.floor(Date.now() / 1000) + 3600,
};

test('verifyGoogleIdToken accepts a valid tokeninfo response', async () => {
  const id = await verifyGoogleIdToken(TOKEN, CLIENT_ID, googleFetch(VALID) as any);
  assert.deepEqual(id, { sub: '123456789', email: 'lawrence@example.com', name: 'Lawrence' });
});

test('verifyGoogleIdToken rejects wrong audience, issuer, unverified email, expiry, malformed', async () => {
  assert.equal(await verifyGoogleIdToken(TOKEN, CLIENT_ID, googleFetch({ ...VALID, aud: 'other' }) as any), null);
  assert.equal(await verifyGoogleIdToken(TOKEN, CLIENT_ID, googleFetch({ ...VALID, iss: 'https://evil.example' }) as any), null);
  assert.equal(await verifyGoogleIdToken(TOKEN, CLIENT_ID, googleFetch({ ...VALID, email_verified: 'false' }) as any), null);
  assert.equal(await verifyGoogleIdToken(TOKEN, CLIENT_ID, googleFetch({ ...VALID, exp: 1000 }) as any), null);
  assert.equal(await verifyGoogleIdToken(TOKEN, CLIENT_ID, googleFetch({}, false) as any), null);
  assert.equal(await verifyGoogleIdToken('not-a-jwt', CLIENT_ID, googleFetch(VALID) as any), null);
});

test('googleUser derives a stable per-user id and tenant, role defaults conservatively', () => {
  const u = googleUser({ sub: '123456789', email: 'lawrence@example.com', name: 'L' }, {} as NodeJS.ProcessEnv);
  assert.equal(u.user_id, 'g_123456789');
  assert.match(u.tenant_id, /^ten_google_[a-f0-9]{32}$/);
  assert.notEqual(u.tenant_id, googleUser({ sub: 'different', email: 'other@example.com', name: 'Other' }, {}).tenant_id);
  assert.equal(u.role, 'agent');
  const custom = googleUser({ sub: '1', email: 'a@b.c', name: 'A' }, { NAHASHIELD_GOOGLE_ROLE: 'claims_manager' } as NodeJS.ProcessEnv);
  assert.equal(custom.role, 'claims_manager');
});

function withApp(env: NodeJS.ProcessEnv, fetchImpl?: unknown) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', googleAuthRoutes(env, fetchImpl as any));
  return new Promise<{ base: string; close: () => void }>((resolve) => {
    const srv = app.listen(0, () => resolve({ base: `http://127.0.0.1:${(srv.address() as any).port}`, close: () => srv.close() }));
  });
}

test('POST /api/auth/google issues an app bearer token for a verified identity', async () => {
  const env = { GOOGLE_CLIENT_ID: CLIENT_ID, NAHASHIELD_AUTH_SECRET: 'test-secret' } as NodeJS.ProcessEnv;
  const { base, close } = await withApp(env, googleFetch(VALID));
  try {
    const r = await fetch(base + '/api/auth/google', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: TOKEN }),
    });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.token_type, 'Bearer');
    assert.equal(j.user.user_id, 'g_123456789');
    assert.equal(j.user.email, 'lawrence@example.com');
    assert.equal(j.user.name, 'Lawrence');
    // the issued token resolves back through bearerPrincipal
    const req: any = { headers: { authorization: 'Bearer ' + j.access_token } };
    const p = bearerPrincipal(req, env);
    assert.deepEqual(p, { id: 'g_123456789', role: 'agent' });
  } finally { close(); }
});

test('POST /api/auth/google fails closed: no client id, bad token, Google down', async () => {
  const noCfg = await withApp({} as NodeJS.ProcessEnv, googleFetch(VALID));
  try {
    const r = await fetch(noCfg.base + '/api/auth/google', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: TOKEN }),
    });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'GOOGLE_AUTH_NOT_CONFIGURED');
  } finally { noCfg.close(); }

  const env = { GOOGLE_CLIENT_ID: CLIENT_ID } as NodeJS.ProcessEnv;
  const bad = await withApp(env, googleFetch({ ...VALID, aud: 'other' }));
  try {
    const r = await fetch(bad.base + '/api/auth/google', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: TOKEN }),
    });
    assert.equal(r.status, 401);
  } finally { bad.close(); }

  const down = await withApp(env, async () => { throw Error('network'); });
  try {
    const r = await fetch(down.base + '/api/auth/google', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: TOKEN }),
    });
    assert.equal(r.status, 502);
  } finally { down.close(); }
});

test('bearerPrincipal accepts a real token and rejects garbage or absence', () => {
  const env = { NAHASHIELD_AUTH_SECRET: 'test-secret' } as NodeJS.ProcessEnv;
  const token = signToken({ user_id: 'u1', email: 'a@b.c', role: 'agent', tenant_id: 't1' }, authSecret(env));
  assert.deepEqual(bearerPrincipal({ headers: { authorization: 'Bearer ' + token } } as any, env), { id: 'u1', role: 'agent' });
  assert.equal(bearerPrincipal({ headers: { authorization: 'Bearer garbage' } } as any, env), null);
  assert.equal(bearerPrincipal({ headers: {} } as any, env), null);
});

test('protected Google login refuses unprovisioned identities and preserves roster tenant and role', async () => {
  const roster = { user_id: 'usr_provisioned', email: 'lawrence@example.com', role: 'finance', tenant_id: 'ten_provisioned', password_hash: 'unused-by-google' };
  for (const mode of ['staging', 'production']) {
    for (const allowed of [false, true]) {
      const env = { GOOGLE_CLIENT_ID: CLIENT_ID, NAHASHIELD_DEPLOYMENT: mode, NAHASHIELD_AUTH_SECRET: 'synthetic-secret', NAHASHIELD_USERS_JSON: JSON.stringify(allowed ? [roster] : []) };
      const { base, close } = await withApp(env, googleFetch(VALID));
      try {
        const response = await fetch(base + '/api/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ credential: TOKEN }) });
        assert.equal(response.status, allowed ? 200 : 403);
        const result = await response.json();
        if (allowed) {
          assert.equal(result.user.user_id, roster.user_id);
          assert.equal(result.user.tenant_id, roster.tenant_id);
          assert.equal(result.user.role, roster.role);
          assert.deepEqual(bearerPrincipal({ headers: { authorization: 'Bearer ' + result.access_token } } as any, env), { id: roster.user_id, role: roster.role });
        } else assert.equal(result.access_token, undefined);
      } finally { close(); }
    }
  }
});
