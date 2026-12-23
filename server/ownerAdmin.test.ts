import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { identityRoutes, resetIdentityStore, initIdentityPersistence, disableIdentityPersistence } from './identity';
import { ownerAdminRoutes } from './ownerAdmin';

test('owner page: 401 signed out, 403 normal user, 200 owner with counts only', async () => {
  resetIdentityStore();
  initIdentityPersistence(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'own-')), 'identity.json'));
  let failCounts = false;
  const a = express();
  a.use(express.json());
  a.use('/api/v1/auth', identityRoutes());
  a.use('/api/admin/owner', ownerAdminRoutes(async () => {
    if (failCounts) throw Error('synthetic storage failure');
    return 7;
  }, { CLAIMTRACE_OWNER_EMAIL: 'boss@sample.test' } as NodeJS.ProcessEnv));
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const j = async (m: string, p: string, body?: unknown, t?: string) => {
    const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() };
  };
  try {
    const u = await j('POST', '/api/v1/auth/signup', { email: 'user@sample.test', password: 'long password 1', tenant_name: 'Org U (sample)' });
    const o = await j('POST', '/api/v1/auth/signup', { email: 'boss@sample.test', password: 'long password 2', tenant_name: 'Org O (sample)' });
    assert.equal((await j('GET', '/api/admin/owner/overview')).status, 401);
    assert.equal((await j('GET', '/api/admin/owner/overview', undefined, u.body.access_token)).status, 403);
    const ok = await j('GET', '/api/admin/owner/overview', undefined, o.body.access_token);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.totals.organisations, 2);
    assert.equal(ok.body.totals.claims_loaded, 14);
    assert.ok(!JSON.stringify(ok.body).includes('password'));
    // 21 Dec owner portal: each user shows whether two-step sign-in is on and whether a money role waits for a
    // second admin, as yes/no only. No secret, hash or claim content leaves the server.
    const boss = ok.body.organisations.flatMap((org: { users: Array<Record<string, unknown>> }) => org.users).find((x: Record<string, unknown>) => x.email === 'boss@sample.test');
    assert.equal(boss.mfa_enabled, false);
    assert.equal(boss.awaiting_second_admin, false);
    assert.ok(!/secret|hash|totp/i.test(JSON.stringify(ok.body)));
    // Torture test, 14 Dec 2026: Settings asked for the overview just to learn "am I the owner?", so every
    // insurer's console showed a refused (403) request. The quiet check answers 200 with yes or no.
    assert.equal((await j('GET', '/api/admin/owner/me')).status, 401);
    assert.deepEqual(await j('GET', '/api/admin/owner/me', undefined, u.body.access_token), { status: 200, body: { owner: false } });
    assert.deepEqual(await j('GET', '/api/admin/owner/me', undefined, o.body.access_token), { status: 200, body: { owner: true } });

    failCounts = true;
    const unavailable = await j('GET', '/api/admin/owner/overview', undefined, o.body.access_token);
    assert.equal(unavailable.status, 503);
    assert.deepEqual(unavailable.body, { error: 'Claim counts are temporarily unavailable. Try again shortly.' });
  } finally { srv.close(); disableIdentityPersistence(); resetIdentityStore(); }
});
