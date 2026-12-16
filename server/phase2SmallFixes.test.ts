// Phase 2 small findings F-21, F-23, F-24, F-25, F-26, F-28 (P3/P4). Each test fails on the code
// before its fix. Synthetic data only; nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { mapsApiRoutes, resetMapsStore } from './mapsApi';
import { intakeRoutes, resetIntakeLog, resetWebhookReplayGuard, checkWebhookFreshness } from './insurerIntake';
import { requireAuth, signToken } from './auth';
import { userRateLimit } from './userRateLimit';
import { BAD_BASE64, strictBase64 } from './strictBase64';
import { csvCell } from '../src/lib/csvCell';
import { leadsCsv } from '../src/lib/lookbackReport';

async function serve(app: express.Express) {
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  return { base: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, close: () => srv.close() };
}

test('F-21: proof of residence is only drafted for a claim in the organisation\'s own book; others answer 404 like a made-up id', async () => {
  resetMapsStore();
  const book: Record<string, string> = { 'CLM-A-1': 'ten_alpha', 'CLM-B-1': 'ten_beta' };
  const a = express(); a.use(express.json());
  a.use('/v1', mapsApiRoutes({ GOOGLE_MAPS_API_KEY: '' } as NodeJS.ProcessEnv, { claimExists: (t, id) => book[id] === t }));
  const s = await serve(a);
  let k = 0;
  const post = async (claim: string) => {
    const r = await fetch(`${s.base}/v1/claims/${claim}/request-proof-of-residence`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `f21-${++k}`, 'x-tenant-id': 'ten_alpha', 'x-nahashield-demo-role': 'claims_manager' }, body: '{}' });
    return { status: r.status, body: await r.json() as Record<string, unknown> };
  };
  try {
    assert.equal((await post('CLM-A-1')).status, 201, 'own claim: draft created');
    const other = await post('CLM-B-1');
    const madeUp = await post('CLM-NOPE-9');
    assert.equal(other.status, 404, 'another insurer\'s claim');
    assert.equal(madeUp.status, 404, 'a made-up number');
    const strip = (b: Record<string, unknown>) => JSON.parse(JSON.stringify(b), (k, v) => (k === 'request_id' ? undefined : v));
    assert.deepEqual(strip(other.body), strip(madeUp.body), 'same answer, so the reply does not tell whether the claim exists elsewhere');
  } finally { s.close(); resetMapsStore(); }
  // The insurer server passes the check; the sample site keeps its walkthrough claim.
  const srv = fs.readFileSync('server.ts', 'utf8');
  assert.match(srv, /mapsApiRoutes\(process\.env, insurerData\(\) \? \{ claimExists:/);
});

test('F-23: spreadsheet formulas in exported cells are made plain text; numbers stay numbers', () => {
  assert.equal(csvCell('=2+2 CLM-1'), "'=2+2 CLM-1");
  assert.equal(csvCell('=HYPERLINK("http://example.invalid","x")'), `"'=HYPERLINK(""http://example.invalid"",""x"")"`);
  for (const bad of ['+1', '-1+1', '@SUM(A1)', '\t=1', '\r=1', ' =1', '＝1']) assert.ok(csvCell(bad).replace(/^"/, '').startsWith("'"), JSON.stringify(bad));
  assert.equal(csvCell(-120.5), '-120.5', 'a real negative amount is not changed');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('CLM-0001'), 'CLM-0001');
  // The board-pack export that QA used: the planted =2+2 claim number no longer passes through.
  const lead = { rule: 'd', pattern: '=1+1', strength: 'moderate', claim_refs: ['=2+2 CLM-1'], matched: [], measure: {}, match_confidence: 1, match_basis: 'same', innocent: 'i', next_check: 'n', hold: false } as never;
  const csv = leadsCsv({ network: { leads: [lead] } as never, synthetic: false });
  assert.ok(!/(^|,)=/m.test(csv), 'no cell begins with = :\n' + csv);
});

test('F-24: webhook secret is compared in constant time, and a captured push cannot be replayed', async () => {
  const before = { ...process.env };
  const hookKey = randomBytes(24).toString('hex');
  process.env.INSURER_GENERIC_WEBHOOK_SECRET = hookKey;
  resetIntakeLog(); resetWebhookReplayGuard();
  const intake = intakeRoutes();
  const a = express(); a.use(express.json()); a.use('/api/intake', intake.router);
  const s = await serve(a);
  const push = (headers: Record<string, string>) => fetch(`${s.base}/api/intake/webhook/generic`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ claims: [] }) }).then(async (r) => ({ status: r.status, body: await r.json() as Record<string, string> }));
  const now = String(Math.floor(Date.now() / 1000));
  const secret = { 'x-webhook-secret': hookKey };
  try {
    assert.equal((await push({ 'x-webhook-secret': 'wrong' })).status, 401);
    assert.equal((await push(secret)).status, 400, 'right secret but no id/time: refused (a bare replay of an old push)');
    const first = await push({ ...secret, 'x-webhook-id': 'push-000001', 'x-webhook-timestamp': now });
    assert.notEqual(first.status, 401); assert.notEqual(first.status, 409);
    const replay = await push({ ...secret, 'x-webhook-id': 'push-000001', 'x-webhook-timestamp': now });
    assert.equal(replay.status, 409, 'the same push again is refused');
    assert.equal(replay.body.code, 'WEBHOOK_REPLAYED');
    const old = await push({ ...secret, 'x-webhook-id': 'push-000002', 'x-webhook-timestamp': String(Math.floor(Date.now() / 1000) - 3600) });
    assert.equal(old.status, 401, 'an hour-old push is refused');
  } finally { s.close(); process.env = before; resetWebhookReplayGuard(); }
  const src = fs.readFileSync('server/insurerIntake.ts', 'utf8');
  assert.ok(!src.includes('got !== expectedSecret'), 'no plain string compare of the secret');
  assert.equal(checkWebhookFreshness('p', 'short', '1')?.code, 'WEBHOOK_REPLAY_HEADERS', 'an id under 8 characters and a bad time are refused');
});

test('F-25: one signed-in person looping reads is throttled; another person is not affected; visitors are not counted here', async () => {
  const secret = randomBytes(24).toString('hex'); // made per run; never a literal
  const env = { NAHASHIELD_AUTH_SECRET: secret, CLAIMTRACE_USER_RATE_PER_MIN: '60' } as NodeJS.ProcessEnv;
  const a = express();
  a.use((req, res, next) => (req.headers.authorization ? requireAuth(env)(req, res, next) : next()));
  a.use('/api/v1', userRateLimit(env));
  a.get('/api/v1/claims', (_req, res) => res.json({ ok: true }));
  const s = await serve(a);
  const tok = (u: string) => 'Bearer ' + signToken({ user_id: u, email: `${u}@synthetic.test`, role: 'claims_handler' as never, tenant_id: 'ten_alpha' }, secret);
  const get = (auth?: string) => fetch(`${s.base}/api/v1/claims`, { headers: auth ? { authorization: auth } : {} }).then((r) => r.status);
  try {
    const one = tok('usr_loop');
    const codes: number[] = [];
    for (let i = 0; i < 70; i++) codes.push(await get(one));
    assert.equal(codes.filter((c) => c === 200).length, 60);
    assert.equal(codes.at(-1), 429, 'over the limit');
    assert.equal(await get(tok('usr_other')), 200, 'a colleague is not affected');
    assert.equal(await get(), 200, 'requests without a sign-in are not counted by this limiter');
  } finally { s.close(); }
  const srv = fs.readFileSync('server.ts', 'utf8');
  assert.match(srv, /app\.use\(\['\/api\/state','\/api\/v1','\/api\/claims'\],userRateLimit\(\)\)/);
  assert.ok(srv.indexOf("app.use('/api',attachSignedInScope());") < srv.indexOf('userRateLimit()'), 'counted after sign-in is attached');
});

test('F-26: the shared access code is refused on an insurer-data server; still works on a sample host', async () => {
  for (const [mode, expected] of [['insurer', 401], ['synthetic', 200]] as const) {
    const env = { NAHASHIELD_AUTH_SECRET: randomBytes(24).toString('hex'), NAHASHIELD_ACCESS_CODE: 'p2-synthetic-code', CLAIMTRACE_DATA_MODE: mode } as NodeJS.ProcessEnv;
    const a = express(); a.get('/x', requireAuth(env), (_req, res) => res.json({ ok: true }));
    const s = await serve(a);
    try {
      const r = await fetch(`${s.base}/x`, { headers: { 'x-nahashield-access-code': 'p2-synthetic-code' } });
      assert.equal(r.status, expected, mode);
    } finally { s.close(); }
  }
});

test('F-28: damaged base64 is refused as "could not be read" instead of being half-read', () => {
  const good = Buffer.from('claim_ref,amount\nCLM-1,100\n').toString('base64');
  assert.equal(strictBase64(good)?.toString(), 'claim_ref,amount\nCLM-1,100\n');
  assert.equal(strictBase64(good.replace(/(.{20})/g, '$1\n'))?.toString(), 'claim_ref,amount\nCLM-1,100\n', 'wrapped lines are fine');
  assert.ok(strictBase64(Buffer.from([0xfb, 0xff]).toString('base64url')), 'URL-safe alphabet is fine');
  assert.match(BAD_BASE64.error, /could not be read/, 'the words the QA plan (INP-UP-05) expects');
  assert.equal(BAD_BASE64.code, 'FILE_NOT_DECODED');
  for (const bad of ['not base64!!', 'Y2xh*W1f', 'Y2xhaW1fcmVm====', 'Q', '%%%%']) assert.equal(strictBase64(bad), null, bad);
  for (const f of ['server/uploadStore.ts', 'server/insurerIntake.ts', 'server/retrospectiveLeakage.ts']) {
    assert.ok(!/Buffer\.from\(b64, 'base64'\)/.test(fs.readFileSync(f, 'utf8')), `${f} decodes uploads strictly`);
  }
});
