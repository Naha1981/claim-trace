// Phase 2 F-36: connectors an insurer adds itself are that insurer's only.
// Synthetic profiles; the mock feed address is never contacted for real insurers.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { intakeRoutes, resetIntakeLog, resetCustomProfiles } from './insurerIntake';

async function harness() {
  resetIntakeLog(); resetCustomProfiles();
  const intake = intakeRoutes();
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  // Stand-in for the real sign-in: the organisation comes from the signed-in user only.
  app.use((req, _res, next) => {
    const t = req.headers['x-test-signed-in-tenant'];
    if (typeof t === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { user_id: `usr_${t}`, tenant_id: t, role: 'insurer_admin', email: `${t}@synthetic-insurer.invalid`, name: t } };
    next();
  });
  app.use('/api/intake', intake.router);
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/intake`;
  const call = async (method: string, p: string, tenant: string | null, body?: unknown, extra: Record<string, string> = {}) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', ...extra };
    if (tenant) headers['x-test-signed-in-tenant'] = tenant;
    const res = await fetch(base + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() as any };
  };
  return { call, intake, close: () => srv.close() };
}
const profile = (id: string, label: string, notes: string) => ({ id, label, insurer: label, protocol: 'rest_json', base_url: 'https://example.invalid', auth: { type: 'none' }, claims_path: '/claims', fields: {}, notes, status: 'config-only' });

test('F-36 A\'s custom connector is not listed to B, and B cannot use it', async () => {
  const h = await harness();
  try {
    const add = await h.call('POST', '/profiles', 'ten_alpha', { profile: profile('alpha-private-feed', 'ALPHA PRIVATE FEED', 'Alpha internal notes') });
    assert.equal(add.status, 201, JSON.stringify(add.body));
    const ids = async (t: string | null, extra: Record<string, string> = {}) => ((await h.call('GET', '/profiles', t, undefined, extra)).body.profiles as Array<{ id: string }>).map((p) => p.id);
    assert.ok((await ids('ten_alpha')).includes('alpha-private-feed'), 'A sees its own connector');
    const bList = await h.call('GET', '/profiles', 'ten_beta');
    assert.ok(!JSON.stringify(bList.body).includes('alpha-private-feed') && !JSON.stringify(bList.body).includes('Alpha internal notes'), 'B does not see A\'s connector');
    assert.ok(!(await ids(null)).includes('alpha-private-feed'), 'signed out: built-ins only');
    assert.ok(!(await ids('ten_beta', { 'x-tenant-id': 'ten_alpha' })).includes('alpha-private-feed'), 'a tenant header does not switch organisation');
    // B cannot pull or test through A's connector.
    for (const p of ['/fetch', '/test-connection']) {
      const r = await h.call('POST', p, 'ten_beta', { profile_id: 'alpha-private-feed', base_url: 'http://127.0.0.1:1/api/mock-insurer/generic' });
      assert.equal(r.status, 404, `${p}: ${JSON.stringify(r.body)}`);
    }
    await assert.rejects(h.intake.pullForQueue({ profile_id: 'alpha-private-feed', base_url: 'http://127.0.0.1:1/api/mock-insurer/generic' }, 'ten_beta'), /Unknown connector/);
    // B may use the same id for its own connector without colliding with A's.
    assert.equal((await h.call('POST', '/profiles', 'ten_beta', { profile: profile('alpha-private-feed', 'BETA OWN', 'Beta notes') })).status, 201);
    const aAgain = await h.call('GET', '/profiles', 'ten_alpha');
    assert.ok(!JSON.stringify(aAgain.body).includes('Beta notes'));
  } finally { h.close(); }
});

test('F-36 adding a connector needs sign-in', async () => {
  const h = await harness();
  try {
    const r = await h.call('POST', '/profiles', null, { profile: profile('anon-feed', 'ANON', 'n') });
    assert.equal(r.status, 401);
    assert.ok(!JSON.stringify((await h.call('GET', '/profiles', 'ten_alpha')).body).includes('anon-feed'));
  } finally { h.close(); }
});
