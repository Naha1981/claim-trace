// Ship prep (16 Dec 2026): on a server holding insurer data, creating an organisation needs the
// operator's setup code. Before this, anyone on the internet could sign up and get an insurer_admin
// account on the insurer's own server. Sample servers keep open sign-up.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { randomBytes } from 'node:crypto';
import { identityRoutes, resetIdentityStore, disableIdentityPersistence } from './identity';

async function withEnv(env: Record<string, string | undefined>, fn: (post: (b: unknown) => Promise<{ status: number; body: any }>) => Promise<void>) {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetIdentityStore(); disableIdentityPersistence();
  const a = express(); a.use(express.json()); a.use('/api/v1/auth', identityRoutes());
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    await fn(async (b) => { const r = await fetch(`${base}/api/v1/auth/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; });
  } finally {
    srv.close(); resetIdentityStore();
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}
const org = (n: number, extra: Record<string, unknown> = {}) => ({ email: `admin${n}@insurer.example`, password: 'long password 1', tenant_name: `Insurer ${n}`, ...extra });

test('insurer data, no setup code configured: sign-up is closed and creates nothing', () => withEnv({ CLAIMTRACE_DATA_MODE: 'insurer', CLAIMTRACE_SIGNUP_CODE: undefined }, async (post) => {
  const r = await post(org(1, { setup_code: 'anything-at-all-123' }));
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'SIGNUP_CLOSED');
  assert.equal(r.body.access_token, undefined);
}));

test('insurer data, a short configured code does not open sign-up', () => withEnv({ CLAIMTRACE_DATA_MODE: 'insurer', CLAIMTRACE_SIGNUP_CODE: 'short' }, async (post) => {
  assert.equal((await post(org(2, { setup_code: 'short' }))).status, 403);
}));

test('insurer data, with the setup code: wrong or missing code refused; the right code creates the organisation', () => {
  const code = randomBytes(24).toString('base64url');
  return withEnv({ CLAIMTRACE_DATA_MODE: 'insurer', CLAIMTRACE_SIGNUP_CODE: code }, async (post) => {
    const none = await post(org(3));
    assert.equal(none.status, 403); assert.equal(none.body.error.code, 'SETUP_CODE_WRONG');
    const wrong = await post(org(3, { setup_code: code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A') }));
    assert.equal(wrong.status, 403); assert.equal(wrong.body.error.code, 'SETUP_CODE_WRONG');
    const ok = await post(org(3, { setup_code: ` ${code} ` }));
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.user?.role ?? 'insurer_admin', 'insurer_admin');
    assert.ok(ok.body.access_token);
  });
});

test('sample server: sign-up stays open, no code needed', () => withEnv({ CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_SIGNUP_CODE: undefined }, async (post) => {
  assert.equal((await post(org(4))).status, 201);
}));

test('the insurer blueprint generates the setup code; the sign-up screen asks for it on insurer servers', async () => {
  const fs = await import('node:fs');
  assert.match(fs.readFileSync('render.insurer.yaml', 'utf8'), /^      - key: CLAIMTRACE_SIGNUP_CODE\r?\n        generateValue: true$/m);
  const ui = fs.readFileSync('src/components/OrgAccountAuth.tsx', 'utf8');
  assert.match(ui, /mode === 'signup' && props\.insurer &&/);
  assert.match(ui, /Setup code from NahaLabs/);
});
