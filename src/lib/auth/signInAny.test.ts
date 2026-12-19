import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signInAnyAccount, type AnySignInResult } from './signInAny';

const S = { token: 't', userId: 'u', email: 'a@b.c', name: 'A', role: 'insurer_admin', expiresAt: Date.now() + 3600_000 };
const refuse = (status: number, msg = 'Email or password is wrong.') => async () => { throw Object.assign(Error(msg), { status }); };

test('an organisation account typed into the main form signs in instead of being called a wrong password', async () => {
  const calls: string[] = [];
  const r = await signInAnyAccount('admin@org.test', 'right', {
    named: async () => { calls.push('named'); throw Object.assign(Error('Email or password is wrong.'), { status: 401 }); },
    organisation: async () => { calls.push('org'); return { kind: 'session', session: S }; },
  });
  assert.deepEqual(r, { kind: 'session', session: S });
  assert.deepEqual(calls, ['named', 'org']);
});

test('an organisation account with an authenticator goes to the code step', async () => {
  const r = await signInAnyAccount('admin@org.test', 'right', { named: refuse(401), organisation: async (): Promise<AnySignInResult> => ({ kind: 'mfa', mfaToken: 'm' }) });
  assert.deepEqual(r, { kind: 'mfa', mfaToken: 'm' });
});

test('a named user signs in without touching the organisation sign-in', async () => {
  let org = 0;
  const r = await signInAnyAccount('a@b.c', 'right', { named: async () => S, organisation: async () => { org += 1; return { kind: 'session', session: S }; } });
  assert.equal(r.kind, 'session');
  assert.equal(org, 0);
});

test('wrong in both stores keeps the plain wrong-password message', async () => {
  await assert.rejects(signInAnyAccount('a@b.c', 'bad', { named: refuse(401), organisation: refuse(401, 'Email or password is incorrect.') }), /Email or password is wrong\./);
});

test('a named-user cooldown still lets an organisation account in', async () => {
  const r = await signInAnyAccount('admin@org.test', 'right', { named: refuse(429, 'Too many sign-in attempts.'), organisation: async () => ({ kind: 'session', session: S }) });
  assert.equal(r.kind, 'session');
});

test('a server outage is reported as it is, not retried as a wrong password', async () => {
  let org = 0;
  await assert.rejects(signInAnyAccount('a@b.c', 'x', { named: refuse(503, 'Sign-in is not available on this host.'), organisation: async () => { org += 1; return { kind: 'session', session: S }; } }), /not available/);
  assert.equal(org, 0);
});
