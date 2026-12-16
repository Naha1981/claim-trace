// Security gate, reported finding 1 (checked independently, 13 Dec 2026):
//   "server.ts around 326-340: the signed-out visitor bypass is not conditioned on
//    CLAIMTRACE_DATA_MODE, so a host in insurer mode would serve the full claim book to
//    anonymous requests."
// Status (14 Dec 2026): FIXED. Insurer mode is now a supported, unlocked mode, so the finding is
// closed in the code itself rather than by the old start-up refusal. Each point is checked here
// by a test that fails if it stops being true:
//   Fix. Both visitor lists (visitorOpen and visitorSample) are limited to sample-data hosts, so on
//      an insurer-data host every signed-out /api call needs sign-in.
//   A. An insurer-mode host starts only with its security controls in place: server.ts calls
//      assertEvaluationRelease() before any /api route exists, and that call throws for an unknown
//      mode, or for insurer mode without PostgreSQL, sign-in, a strong secret and a production build.
//   B. Even past those gates, an anonymous request never reaches an insurer's workspace or the
//      shared original store: workspaceIsolation gives every request without a signed-in user a
//      brand-new random visitor workspace, and a forged workspace cookie is refused.
// Fictional data only. Nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { rateLimit } from 'express-rate-limit';

const server = fs.readFileSync('server.ts', 'utf8');
const lineOf = (needle: string) => server.split('\n').findIndex((l) => l.includes(needle)) + 1;

test('fix: both signed-out visitor lists are limited to sample-data hosts', () => {
  const open = lineOf('const visitorOpen=');
  const sample = lineOf('const visitorSample=');
  assert.ok(open > 0 && sample > open, 'both visitor lists are where the report says');
  assert.match(server.split('\n')[open - 1], /syntheticHost&&/, 'visitorOpen is limited to synthetic hosts');
  assert.match(server.split('\n')[sample - 1], /syntheticHost&&/, 'visitorSample is limited to synthetic hosts');
  const def = lineOf('const syntheticHost=');
  assert.ok(def > 0 && def < open, 'syntheticHost is decided before either list');
  assert.match(server.split('\n')[def - 1], /syntheticData\(\)/, 'from the one data-mode helper (an unknown mode is never sample data)');
});

test('A. an insurer-mode host starts only with its security controls, checked before any /api route', async () => {
  const gate = lineOf('assertEvaluationRelease();');
  const firstApi = lineOf("app.use('/api'");
  assert.ok(gate > 0 && firstApi > 0 && gate < firstApi, `the release gate (line ${gate}) runs before the first /api route (line ${firstApi})`);
  const { assertEvaluationRelease } = await import('../../server/releasePolicy');
  assert.throws(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: 'live' }), /LIVE_DATA_RELEASE_BLOCKED/);
  assert.throws(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: 'insurer' }), /INSURER_MODE_NOT_SAFE/);
  assert.doesNotThrow(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: 'insurer', DATABASE_URL: 'postgres://ct:pw@db.example.invalid:5432/ct?sslmode=verify-full', NAHASHIELD_LOGIN: 'on', NAHASHIELD_AUTH_SECRET: 'Synthetic-Zq8xR2mL5vT9kP3wN7hJ4bF6cY1dG0sA', NODE_ENV: 'production', NAHASHIELD_DATA_DIR: '/var/data' }));
});

test('B. in insurer mode an anonymous request gets a fresh visitor workspace, never an insurer workspace or the shared store', async () => {
  const saved = { mode: process.env.CLAIMTRACE_DATA_MODE, dir: process.env.NAHASHIELD_DATA_DIR, secret: process.env.NAHASHIELD_AUTH_SECRET };
  process.env.CLAIMTRACE_DATA_MODE = 'insurer';
  process.env.NAHASHIELD_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-visitor-bypass-'));
  process.env.NAHASHIELD_AUTH_SECRET = 'synthetic-test-only-'.repeat(3);
  const { NahaShieldStore } = await import('../../server/store');
  const { workspaceIsolation } = await import('../../server/workspaceIsolation');
  const { signToken, authSecret } = await import('../../server/auth');
  const iso = workspaceIsolation(new NahaShieldStore());
  const app = express();
  app.use(rateLimit({ windowMs: 60_000, limit: 1000, standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use('/api', iso.middleware);
  app.get('/api/state', (_req, res) => res.json({ workspace: iso.current(), claims: iso.store.getSnapshot().claims_preview.map((c) => c.claim_id) }));
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const insurer = iso.workspaceIdFor('ten_insurer_alpha');
    const token = signToken({ user_id: 'usr_alpha', role: 'claims_manager', tenant_id: 'ten_insurer_alpha', email: 'alpha@example.invalid' } as never, authSecret());
    const signedIn = await (await fetch(`${base}/api/state`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.equal(signedIn.workspace, insurer, 'a signed-in insurer user lands in the insurer workspace');

    const seen = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${base}/api/state`);
      const body = await r.json();
      assert.notEqual(body.workspace, insurer, 'anonymous never lands in the insurer workspace');
      assert.notEqual(body.workspace, 'original', 'anonymous never lands in the shared original store');
      assert.match(body.workspace, /^ws_[a-f0-9]{32}$/);
      for (const id of body.claims) assert.match(id, /^SYN-/, 'a visitor workspace holds fictional sample claims only');
      seen.add(body.workspace);
    }
    assert.equal(seen.size, 5, 'every anonymous request without a cookie gets its own new workspace');

    // Forged cookies: the insurer workspace id or "original" without the server's signature.
    for (const forged of [`${insurer}.${'0'.repeat(64)}`, `original.${'f'.repeat(64)}`, insurer, 'original']) {
      const body = await (await fetch(`${base}/api/state`, { headers: { cookie: `nahashield_workspace=${forged}` } })).json();
      assert.notEqual(body.workspace, insurer, `forged cookie ${forged.slice(0, 12)}… must not open the insurer workspace`);
      assert.notEqual(body.workspace, 'original', 'a forged cookie must not open the shared store');
    }
  } finally {
    srv.close();
    process.env.CLAIMTRACE_DATA_MODE = saved.mode; process.env.NAHASHIELD_DATA_DIR = saved.dir; process.env.NAHASHIELD_AUTH_SECRET = saved.secret;
    for (const [k, v] of Object.entries({ CLAIMTRACE_DATA_MODE: saved.mode, NAHASHIELD_DATA_DIR: saved.dir, NAHASHIELD_AUTH_SECRET: saved.secret })) if (v === undefined) delete process.env[k];
  }
});
