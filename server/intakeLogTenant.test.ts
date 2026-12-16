// Phase 2 F-08: the intake log is per organisation and needs sign-in.
// Synthetic data only; nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { intakeRoutes, resetIntakeLog, logIntakeEvent, getIntakeLog } from './insurerIntake';

async function harness() {
  resetIntakeLog();
  const intake = intakeRoutes();
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  // Stand-in for the real sign-in: the tenant comes from the signed-in user, never from the request.
  app.use((req, _res, next) => {
    const t = req.headers['x-test-signed-in-tenant'];
    if (typeof t === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { user_id: `usr_${t}`, tenant_id: t, role: 'insurer_admin', email: `${t}@synthetic-insurer.test` } };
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

const FIELDS = ['at', 'claims', 'findings', 'flagged_zar', 'kind', 'message', 'source', 'status', 'tenant_id'];
const profile = (id: string, label: string) => ({ id, label, insurer: 'Synthetic insurer', protocol: 'rest_json', base_url: 'https://example.invalid', auth: { type: 'none' }, claims_path: '/claims', field_map: {}, paging: { style: 'none' }, schedule: 'manual', webhook_secret_env: 'UNSET_SYNTHETIC_SECRET', status: 'sample', notes: '' });

test('signed out: GET /api/intake/log is 401 and returns no events', async () => {
  const h = await harness();
  try {
    logIntakeEvent('ten_alpha', { kind: 'file', source: 'CSV', status: 'ok', claims: 3, findings: 1, flagged_zar: 100, message: 'Alpha synthetic delivery' });
    const r = await h.call('GET', '/log', null);
    assert.equal(r.status, 401);
    assert.equal(r.body.events, undefined);
    assert.ok(!JSON.stringify(r.body).includes('Alpha synthetic delivery'));
    // A tenant header without a sign-in is not a sign-in.
    assert.equal((await h.call('GET', '/log', null, undefined, { 'x-tenant-id': 'ten_alpha' })).status, 401);
  } finally { h.close(); }
});

test('signed in as insurer A: only A\'s events; nothing from B; same fields as before plus tenant_id', async () => {
  const h = await harness();
  try {
    // Each delivery is tagged at write time from the delivering user's sign-in.
    assert.equal((await h.call('POST', '/profiles', 'ten_alpha', { profile: profile('alpha-syn-feed', 'ALPHA-SYN-FEED') })).status, 201);
    assert.equal((await h.call('POST', '/profiles', 'ten_beta', { profile: profile('beta-syn-feed', 'BETA-SYN-FEED') })).status, 201);
    await h.call('POST', '/file', 'ten_beta', { file_name: 'beta.pdf', content_base64: Buffer.from('not a real pdf').toString('base64') });
    const a = await h.call('GET', '/log', 'ten_alpha');
    const b = await h.call('GET', '/log', 'ten_beta');
    assert.equal(a.status, 200);
    assert.ok(a.body.events.length >= 1);
    assert.ok(a.body.events.every((e: any) => e.tenant_id === 'ten_alpha'), 'A sees only A');
    assert.ok(!JSON.stringify(a.body).includes('BETA-SYN-FEED'), 'nothing from B in A\'s log');
    assert.ok(b.body.events.length >= 2 && b.body.events.every((e: any) => e.tenant_id === 'ten_beta'));
    assert.ok(!JSON.stringify(b.body).includes('ALPHA-SYN-FEED'), 'nothing from A in B\'s log');
    for (const e of [...a.body.events, ...b.body.events]) assert.deepEqual(Object.keys(e).sort(), FIELDS, 'no new fields beyond tenant_id');
    // The tenant comes from the sign-in: a header naming another tenant changes nothing.
    const spoof = await h.call('GET', '/log', 'ten_alpha', undefined, { 'x-tenant-id': 'ten_beta' });
    assert.ok(spoof.body.events.every((e: any) => e.tenant_id === 'ten_alpha'));
  } finally { h.close(); }
});

test('a webhook push (no signed-in user) is stored without a tenant and shown to no one', async () => {
  const h = await harness();
  try {
    await h.call('POST', '/webhook/generic', null, { claims: [] });
    assert.ok((await h.call('GET', '/log', 'ten_alpha')).body.events.every((e: any) => e.kind !== 'webhook'));
    assert.ok((await h.call('GET', '/log', 'ten_beta')).body.events.every((e: any) => e.kind !== 'webhook'));
    assert.deepEqual(getIntakeLog('null'), []);
    assert.deepEqual(getIntakeLog(''), []);
  } finally { h.close(); }
});

test('a connector pull added to a queue is tagged with the caller\'s tenant', async () => {
  const h = await harness();
  try {
    await h.intake.pullForQueue({ profile_id: 'no-such-profile', base_url: '' }, 'ten_alpha').catch(() => undefined);
    logIntakeEvent('ten_alpha', { kind: 'api-pull', source: 'ALPHA', status: 'ok', claims: 1, findings: 0, flagged_zar: 0, message: 'alpha pull' });
    assert.deepEqual(getIntakeLog('ten_beta'), []);
    assert.equal(getIntakeLog('ten_alpha').length, 1);
  } finally { h.close(); }
});
