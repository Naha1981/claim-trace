import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renewIfDue, needsRenewal, RENEW_AHEAD_MS } from './sessionKeeper';
import { saveAuth, storedAuth, storedAuthEvenIfExpired, sessionIdentity, type AuthSession, type StorageLike } from './clientAuth';
import { saveRefreshToken, storedRefreshToken } from './tenantAuth';
import { identityRoutes, resetIdentityStore, initIdentityPersistence, disableIdentityPersistence } from '../../../server/identity';

// No more sign-out every hour: the refresh token is used before the access token runs out.
const mem = (): StorageLike => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const T0 = 1_800_000_000_000;
const session = (expiresAt: number, userId = 'usr_a'): AuthSession => ({ token: 'old-access', userId, email: 'a@x.example', name: 'A', role: 'assessor', expiresAt });
const bundle = (userId = 'usr_a') => ({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600, user: { user_id: userId, email: 'a@x.example', role: 'assessor' } });
const fakeFetch = (status: number, body: unknown, calls: unknown[] = []) => (async (url: string, init?: RequestInit) => { calls.push([url, init?.body]); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;

test('renews 5 minutes before expiry and keeps the new token pair; the person does not change', async () => {
  const s = mem(); saveAuth(session(T0 + RENEW_AHEAD_MS - 1), s); saveRefreshToken('old-refresh', s);
  const before = sessionIdentity(s);
  const calls: unknown[] = [];
  const out = await renewIfDue({ storage: s, now: () => T0, fetch: fakeFetch(200, bundle(), calls) });
  assert.equal(out?.token, 'new-access');
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(String((calls[0] as unknown[])[1])), { refresh_token: 'old-refresh' });
  assert.equal(storedRefreshToken(s), 'new-refresh', 'one-use refresh token rotated');
  assert.equal(storedAuthEvenIfExpired(s)?.expiresAt, T0 + 3600_000);
  assert.equal(sessionIdentity(s), before, 'screens that watch for a change of person are not wiped');
});

test('does nothing when the token is far from expiry, or when there is no refresh token (sample accounts)', async () => {
  const s = mem(); saveAuth(session(T0 + 30 * 60_000), s); saveRefreshToken('rt', s);
  const calls: unknown[] = [];
  assert.equal(await renewIfDue({ storage: s, now: () => T0, fetch: fakeFetch(200, bundle(), calls) }), null);
  const s2 = mem(); saveAuth(session(T0 - 1), s2);
  assert.equal(await renewIfDue({ storage: s2, now: () => T0, fetch: fakeFetch(200, bundle(), calls) }), null);
  assert.equal(calls.length, 0);
  assert.equal(needsRenewal(null, true, T0), false);
});

test('an already expired access token is renewed while the refresh token is valid (laptop asleep, next morning)', async () => {
  const s = mem(); saveAuth(session(T0 - 2 * 3600_000), s); saveRefreshToken('rt', s);
  const out = await renewIfDue({ storage: s, now: () => T0, fetch: fakeFetch(200, bundle()) });
  assert.equal(out?.token, 'new-access');
});

test('one renewal at a time: refresh tokens are one-use, so a second call shares the first', async () => {
  const s = mem(); saveAuth(session(T0), s); saveRefreshToken('rt', s);
  const calls: unknown[] = [];
  const [a, b] = await Promise.all([renewIfDue({ storage: s, now: () => T0, fetch: fakeFetch(200, bundle(), calls) }), renewIfDue({ storage: s, now: () => T0, fetch: fakeFetch(200, bundle(), calls) })]);
  assert.equal(calls.length, 1);
  assert.equal(a?.token, b?.token);
});

test('a refused refresh (expired or used) removes the refresh token and keeps nothing; offline keeps it for later', async () => {
  const s = mem(); saveAuth(session(T0), s); saveRefreshToken('rt', s);
  assert.equal(await renewIfDue({ storage: s, now: () => T0, fetch: fakeFetch(401, { error: { code: 'REFRESH_INVALID' } }) }), null);
  assert.equal(storedRefreshToken(s), null);
  assert.equal(storedAuthEvenIfExpired(s)?.token, 'old-access');
  const s2 = mem(); saveAuth(session(T0), s2); saveRefreshToken('rt', s2);
  assert.equal(await renewIfDue({ storage: s2, now: () => T0, fetch: (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch }), null);
  assert.equal(storedRefreshToken(s2), 'rt', 'kept for the next try');
});

test('never switches into another account: a renewal for a different person is thrown away', async () => {
  const s = mem(); saveAuth(session(T0, 'usr_a'), s); saveRefreshToken('rt', s);
  assert.equal(await renewIfDue({ storage: s, now: () => T0, fetch: fakeFetch(200, bundle('usr_b')) }), null);
  assert.equal(storedAuthEvenIfExpired(s)?.userId, 'usr_a');
  assert.equal(storedAuthEvenIfExpired(s)?.token, 'old-access');
  assert.equal(storedRefreshToken(s), null);
});

test('against the real sign-in server: an hour later the person is still signed in, and the old refresh token is dead', async () => {
  resetIdentityStore();
  initIdentityPersistence(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'keeper-')), 'identity.json'));
  const a = express(); a.use(express.json()); a.use('/api/v1/auth', identityRoutes());
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const toServer = ((u: string, init?: RequestInit) => fetch(base + u, init)) as unknown as typeof fetch;
  try {
    const su = await (await fetch(base + '/api/v1/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'keeper@p2-synthetic.example', password: 'synthetic pass 9', tenant_name: 'Keeper Synthetic' }) })).json();
    const s = mem();
    saveAuth({ token: su.access_token, userId: su.user.user_id, email: su.user.email, name: su.user.email, role: su.user.role, expiresAt: Date.now() + su.expires_in * 1000 }, s);
    saveRefreshToken(su.refresh_token, s);
    const later = () => Date.now() + 3600_000; // an hour has passed
    assert.equal(storedAuth(s) !== null, true);
    const out = await renewIfDue({ storage: s, now: later, fetch: toServer });
    assert.ok(out?.token && out.token !== su.access_token, 'new access token');
    const me = await fetch(base + '/api/v1/auth/me', { headers: { authorization: `Bearer ${out!.token}` } });
    assert.equal(me.status, 200, 'the new token works');
    const reuse = await fetch(base + '/api/v1/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refresh_token: su.refresh_token }) });
    assert.equal(reuse.status, 401, 'the used refresh token cannot be replayed');
  } finally { srv.close(); disableIdentityPersistence(); resetIdentityStore(); }
});
