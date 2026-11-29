import assert from 'node:assert/strict';
import {test} from 'node:test';
import {saveAuth, storedAuth, clearAuth, authHeader, googleClientId, type StorageLike} from './clientAuth';

function memStore(): StorageLike {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

const SESSION = { token: 'tok', userId: 'g_1', email: 'a@b.c', name: 'A', role: 'agent', expiresAt: Date.now() + 3600_000 };

test('session round-trips through storage and clears', () => {
  const s = memStore();
  assert.equal(storedAuth(s), null);
  saveAuth(SESSION, s);
  assert.deepEqual(storedAuth(s), SESSION);
  clearAuth(s);
  assert.equal(storedAuth(s), null);
});

test('expired or malformed sessions read as signed out', () => {
  const s = memStore();
  saveAuth({ ...SESSION, expiresAt: Date.now() - 1000 }, s);
  assert.equal(storedAuth(s), null);
  s.setItem('nahashield-auth-session', '{broken');
  assert.equal(storedAuth(s), null);
});

test('authHeader carries the bearer token only when signed in', () => {
  const s = memStore();
  assert.deepEqual(authHeader(s), {});
  saveAuth(SESSION, s);
  assert.deepEqual(authHeader(s), { authorization: 'Bearer tok' });
});

test('googleClientId is empty when the host has no client id configured', () => {
  assert.equal(googleClientId(), '');
});
