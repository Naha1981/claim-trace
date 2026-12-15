// Claims from a connector pull can be added to the signed-in organisation's queue (15 Dec 2026).
// Before this, "Pull claims" only showed an analysis: the 16 claims the Harbour Mutual test feed
// returns were never saved anywhere, so an organisation that pulled its claims had none after.
// These tests use the real connector code, the real test feeds and the real save path; only the
// workspace store is a stand-in (one per tenant, like workspaceIsolation in server.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { uploadStoreRoutes, type StoreLike } from './uploadStore';
import { intakeRoutes } from './insurerIntake';
import type { ClaimPreviewRecord, LedgerEntryInput } from '../src/lib/engine/types';

function stores() {
  const by = new Map<string, { claims: ClaimPreviewRecord[]; ledger: LedgerEntryInput[]; files: string[] }>();
  const of = (t: string) => { if (!by.has(t)) by.set(t, { claims: [], ledger: [], files: [] }); return by.get(t)!; };
  let current = '';
  const store: StoreLike = {
    getSnapshot: () => ({ claims_preview: of(current).claims, ledger_entries: of(current).ledger }),
    addUploadedClaims: async (p) => { of(current).claims.push(...p.claims); of(current).ledger.push(...p.ledger); of(current).files.push(p.file_name); },
  };
  return { of, store, use: (t: string) => { current = t; } };
}

async function app(opts: { loginOn?: boolean; wirePull?: boolean } = {}) {
  const s = stores();
  const intake = intakeRoutes();
  const a = express();
  a.use(express.json({ limit: '8mb' }));
  // Stand-in for the sign-in middleware: tenant and role come from the server, never from the body.
  a.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (typeof role === 'string') {
      const tenant = String(req.headers['x-test-tenant']);
      (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: tenant, user_id: 'usr_' + tenant, email: `admin@${tenant}.test` } };
      s.use(tenant);
    }
    next();
  });
  a.use('/api/intake', uploadStoreRoutes(() => s.store, () => opts.loginOn ?? true, undefined, opts.wirePull === false ? undefined : intake.pullForQueue));
  a.use('/api/intake', intake.router);
  a.use('/api/mock-insurer', intake.mockRouter);
  const server = a.listen(0);
  const origin = `http://localhost:${(server.address() as AddressInfo).port}`;
  return { s, origin, base: `${origin}/api/intake`, feed: (id: string) => `${origin}/api/mock-insurer/${id}`, close: () => server.close() };
}
const H = (tenant = 'ten_a', role = 'insurer_admin') => ({ 'x-test-role': role, 'x-test-tenant': tenant, 'content-type': 'application/json' });
const post = (url: string, body: unknown, headers: Record<string, string> = H()) => fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });

test('a connector pull can be added to the queue: the Harbour Mutual claims are saved for the signed-in organisation only', async () => {
  const t = await app();
  try {
    // "Pull claims" itself still only reads: nothing is saved by looking.
    const look = await post(`${t.base}/fetch`, { profile_id: 'harbour-mutual', base_url: t.feed('harbour-mutual') });
    assert.equal(look.status, 200);
    assert.equal((await look.json()).summary.claims_analysed, 16);
    assert.equal(t.s.of('ten_a').claims.length, 0, 'Pull claims on its own saves nothing');

    const r = await post(`${t.base}/store-pull`, { profile_id: 'harbour-mutual', base_url: t.feed('harbour-mutual') });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    // The test feed holds 16 records; LIB-SYN-013 is in it twice (a planted duplicate payment), so
    // 15 claims are saved and the repeat is listed as not added, exactly as for a file.
    assert.equal(j.file_name, 'Harbour Mutual API');
    assert.equal(j.rows.length, 16, 'one line per record the connector returned');
    assert.deepEqual(j.rows.map((x: { row: number }) => x.row), Array.from({ length: 16 }, (_, i) => i + 1), 'numbered by place in the pull');
    assert.equal(j.stored, 15);
    const skipped = j.rows.filter((x: { status: string }) => x.status === 'skipped');
    assert.deepEqual(skipped.map((x: { claim_ref: string; reason: string }) => [x.claim_ref, /Already in your queue/.test(x.reason)]), [['LIB-SYN-013', true]]);
    assert.equal(t.s.of('ten_a').claims.length, 15);
    assert.deepEqual(t.s.of('ten_a').files, ['Harbour Mutual API'], 'recorded under the connector name, through the same save as a file');
    assert.equal(t.s.of('ten_a').ledger.length, 0, 'pulled claims never count in savings figures');
    assert.equal(t.s.of('ten_b').claims.length, 0, 'another organisation gets nothing');
  } finally { t.close(); }
});

test('pressing the button twice does not add the same claims twice', async () => {
  const t = await app();
  try {
    await post(`${t.base}/store-pull`, { profile_id: 'harbour-mutual', base_url: t.feed('harbour-mutual') });
    const r = await post(`${t.base}/store-pull`, { profile_id: 'harbour-mutual', base_url: t.feed('harbour-mutual') });
    const j = await r.json();
    assert.equal(r.status, 200);
    assert.equal(j.stored, 0);
    assert.ok(j.rows.every((x: { status: string; reason: string }) => x.status === 'skipped' && /Already in your queue/.test(x.reason)));
    assert.equal(t.s.of('ten_a').claims.length, 15);
  } finally { t.close(); }
});

test('claim rows sent by the browser are ignored: only what the connector returns is saved', async () => {
  const t = await app();
  try {
    const injected = [{ claim_ref: 'INJECTED-1', amount_zar: '999999' }];
    const r = await post(`${t.base}/store-pull`, { profile_id: 'summit-life', base_url: t.feed('summit-life'), rows: injected, claims: injected });
    assert.equal(r.status, 200);
    const ids = t.s.of('ten_a').claims.map((c) => c.claim_id);
    assert.ok(ids.length > 0);
    assert.ok(!ids.includes('INJECTED-1'), 'a row the browser made up is never stored');
  } finally { t.close(); }
});

test('on insurer data, made-up claims from a built-in test feed are refused and nothing is added', async () => {
  const before = process.env.CLAIMTRACE_DATA_MODE;
  process.env.CLAIMTRACE_DATA_MODE = 'insurer';
  const t = await app();
  try {
    const r = await post(`${t.base}/store-pull`, { profile_id: 'harbour-mutual', base_url: t.feed('harbour-mutual') });
    const j = await r.json();
    assert.equal(r.status, 403);
    assert.equal(j.code, 'TEST_FEED_ON_INSURER_DATA');
    assert.match(j.error, /made-up claims from the built-in test feed.*Nothing was added/);
    assert.equal(t.s.of('ten_a').claims.length, 0);
  } finally {
    t.close();
    if (before === undefined) delete process.env.CLAIMTRACE_DATA_MODE; else process.env.CLAIMTRACE_DATA_MODE = before;
  }
});

test('the same sign-in and role rules as a file upload', async () => {
  const t = await app();
  const off = await app({ loginOn: false });
  try {
    const body = { profile_id: 'harbour-mutual', base_url: t.feed('harbour-mutual') };
    assert.equal((await post(`${t.base}/store-pull`, body, { 'content-type': 'application/json' })).status, 401, 'signed out');
    const finance = await post(`${t.base}/store-pull`, body, H('ten_a', 'finance'));
    assert.equal(finance.status, 403);
    assert.equal((await finance.json()).code, 'ROLE_NOT_ALLOWED');
    const noLogin = await post(`${off.base}/store-pull`, { profile_id: 'harbour-mutual', base_url: off.feed('harbour-mutual') });
    assert.equal(noLogin.status, 403);
    assert.equal((await noLogin.json()).code, 'LOGIN_OFF');
    assert.equal(t.s.of('ten_a').claims.length + off.s.of('ten_a').claims.length, 0);
  } finally { t.close(); off.close(); }
});

test('an unknown connector or an unreachable address answers with the reason and adds nothing', async () => {
  const t = await app();
  try {
    const unknown = await post(`${t.base}/store-pull`, { profile_id: 'no-such-connector', base_url: t.feed('harbour-mutual') });
    const ju = await unknown.json();
    assert.equal(unknown.status, 400);
    assert.equal(ju.code, 'PULL_FAILED');
    assert.match(ju.error, /Unknown connector profile\. Nothing was added\./);
    const missing = await post(`${t.base}/store-pull`, { base_url: t.feed('harbour-mutual') });
    assert.equal(missing.status, 400);
    assert.equal((await missing.json()).code, 'PROFILE_REQUIRED');
    const down = await post(`${t.base}/store-pull`, { profile_id: 'harbour-mutual', base_url: 'http://localhost:1/api/mock-insurer/harbour-mutual' });
    const jd = await down.json();
    assert.equal(down.status, 400);
    assert.match(jd.error, /Nothing was added\.$/);
    assert.equal(t.s.of('ten_a').claims.length, 0);
  } finally { t.close(); }
});

test('a server without the connector reader wired says so instead of pretending', async () => {
  const t = await app({ wirePull: false });
  try {
    const r = await post(`${t.base}/store-pull`, { profile_id: 'harbour-mutual', base_url: t.feed('harbour-mutual') });
    assert.equal(r.status, 503);
    assert.equal((await r.json()).code, 'PULL_SAVE_UNAVAILABLE');
  } finally { t.close(); }
});

test('claims from a connector read "Added from connector"; claims from a file still read "Added from your file"', async () => {
  const { plainStatus } = await import('../src/lib/plainLabels');
  const t = await app();
  try {
    const csv = 'Claim No,Amount,Deceased Name\nFILE-CLM-001,45000,Fictional Person One\n';
    const file = await post(`${t.base}/store-file`, { file_name: 'claims.csv', content_base64: Buffer.from(csv).toString('base64') });
    assert.equal(file.status, 200, JSON.stringify(await file.clone().json()));
    const pull = await post(`${t.base}/store-pull`, { profile_id: 'harbour-mutual', base_url: t.feed('harbour-mutual') });
    assert.equal(pull.status, 200);
    const claims = t.s.of('ten_a').claims;
    const fromFile = claims.filter((c) => c.claim_id === 'FILE-CLM-001');
    const fromPull = claims.filter((c) => c.claim_id !== 'FILE-CLM-001');
    assert.equal(fromFile.length, 1);
    assert.equal(fromPull.length, 15);
    assert.deepEqual([...new Set(fromFile.map((c) => plainStatus(c.status)))], ['Added from your file']);
    assert.deepEqual([...new Set(fromPull.map((c) => plainStatus(c.status)))], ['Added from connector']);
    assert.deepEqual([...new Set(fromPull.map((c) => c.status))], ['ADDED_FROM_CONNECTOR'], 'stored code for a connector claim');
  } finally { t.close(); }
});
