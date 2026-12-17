// Limits on signed-in screens count per person, not per network address (16 Dec 2026 load test:
// 100 users, and the network screen refused 160 requests with "Too many requests", because all
// staff of an insurer reach the server through one office address and shared one allowance).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { personKey } from './userRateLimit';

// Limits that must stay per address: nobody is signed in there (the sample site's own sign-in and
// visitor routes), or the caller is another server (the intake webhook, the assistant copy).
const PER_ADDRESS = new Set(['server/sampleTenant.ts', 'server/insurerIntake.ts', 'server/assistant/service.ts']);

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = `${dir}/${e.name}`;
  if (e.isDirectory()) return e.name === 'built-chunks' ? [] : files(p);
  return /\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [p] : [];
});

test('every rate limit on a signed-in screen counts per person (named exceptions only)', () => {
  const missing: string[] = [];
  let counted = 0;
  for (const f of files('server')) {
    if (PER_ADDRESS.has(f)) continue;
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/rateLimit\(\{[^]*?\}\)/g)) {
      counted++;
      if (!/keyGenerator: personKey/.test(m[0])) missing.push(`${f}: ${m[0].slice(0, 70)}`);
    }
  }
  assert.ok(counted >= 15, `expected the app's limits to be found (found ${counted})`);
  assert.deepEqual(missing, [], 'these limits count per address; add keyGenerator: personKey or name the exception');
});

test('two colleagues at one office address each get their own allowance', async () => {
  const a = express();
  a.set('trust proxy', 1);
  a.use((req, _res, next) => { const who = req.headers['x-test-user']; if (who) (req as express.Request & { authUser?: unknown }).authUser = { user: { user_id: String(who), tenant_id: 'ten_alpha', role: 'investigator', email: '' }, via: 'token' }; next(); });
  a.use(rateLimit({ windowMs: 60_000, limit: 3, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey }));
  a.get('/x', (_req, res) => res.json({ ok: true }));
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const hit = (user?: string) => fetch(`${base}/x`, { headers: { 'x-forwarded-for': '198.51.100.7', ...(user ? { 'x-test-user': user } : {}) } }).then((r) => r.status);
  try {
    for (let i = 0; i < 3; i++) assert.equal(await hit('usr_1'), 200);
    assert.equal(await hit('usr_1'), 429, 'one person over the limit is stopped');
    assert.equal(await hit('usr_2'), 200, 'a colleague at the same office address is not');
    for (let i = 0; i < 3; i++) await hit();
    assert.equal(await hit(), 429, 'signed-out requests still count per address');
    assert.equal(await hit('usr_3'), 200, 'and do not use up a signed-in person\'s allowance');
  } finally { srv.close(); }
});
