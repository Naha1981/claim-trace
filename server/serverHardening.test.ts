import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { guardAsyncRoutes, storeFaultResponses, isStoreFault, STORE_FAULT_MESSAGE } from './asyncGuard';
import { slidingLimiter } from './slidingLimiter';
import { assertLoginForRealData } from './loginPolicy';
import { proposeEntry, confirmEntry, buildStatement, freezeStatement, resetSavingsStore, disableSavingsPersistence } from './savingsLedger';
import { NahaShieldStore } from './store';
import { EvidenceOriginals } from './evidenceOriginals';
import { verifyEvidenceChain } from '../src/lib/engine/vault';

async function serve(app: express.Express, run: (base: string) => Promise<void>) {
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  try { await run(`http://127.0.0.1:${(srv.address() as { port: number }).port}`); } finally { srv.close(); }
}

function guardedApp() {
  const app = express();
  guardAsyncRoutes(app);
  app.use(storeFaultResponses());
  app.get('/reject', async () => { throw new Error('synthetic database outage'); });
  app.post('/store-down', async () => { throw new Error('STORE_UNAVAILABLE: failure requires verified reload'); });
  app.get('/store-404', (_req, res) => { res.status(404).json({ error: 'LOCAL_STATE_WRITE_FAILED: serialization failed' }); });
  app.get('/plain-404', (_req, res) => { res.status(404).json({ error: 'Claim not found' }); });
  app.get('/ok', async (_req, res) => { res.json({ ok: true }); });
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (isStoreFault(err)) return res.status(503).json({ error: STORE_FAULT_MESSAGE, code: 'STORAGE_PAUSED' });
    res.status(500).json({ error: 'Something went wrong on our side.' });
  });
  return app;
}

test('F1: a rejected async route reaches the error handler and the server keeps serving', async () => {
  const seen: unknown[] = [];
  const onRejection = (r: unknown) => seen.push(r);
  process.on('unhandledRejection', onRejection);
  try {
    await serve(guardedApp(), async (base) => {
      for (let i = 0; i < 5; i++) assert.equal((await fetch(`${base}/reject`)).status, 500);
      assert.equal((await fetch(`${base}/ok`)).status, 200);
    });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(seen, [], 'no rejection escaped to the process');
  } finally { process.off('unhandledRejection', onRejection); }
});

test('F9: storage faults answer 503 with a plain sentence; real 404s are untouched', async () => {
  await serve(guardedApp(), async (base) => {
    const thrown = await fetch(`${base}/store-down`, { method: 'POST' });
    assert.equal(thrown.status, 503);
    const reported = await fetch(`${base}/store-404`);
    assert.equal(reported.status, 503);
    const body = await reported.json();
    assert.equal(body.error, STORE_FAULT_MESSAGE);
    assert.doesNotMatch(JSON.stringify(body), /LOCAL_STATE_WRITE_FAILED|serialization/);
    assert.equal((await fetch(`${base}/plain-404`)).status, 404);
  });
});

test('F1: the server registers every route through the guard, and app.get(setting) still reads settings', () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'server.ts'), 'utf8');
  const make = src.indexOf('const app = express();');
  assert.ok(make > 0);
  assert.match(src.slice(make, make + 80), /guardAsyncRoutes\(app\)/, 'guard installed before any route');
  assert.match(src, /keepServingOnUnhandledRejection\(\)/);
  const app = express(); guardAsyncRoutes(app); app.set('synthetic', 'yes');
  assert.equal(app.get('synthetic'), 'yes');
});

test('F6: a full limiter refuses new keys instead of wiping everyone\'s counts', () => {
  let t = 0;
  const lim = slidingLimiter({ max: 2, windowMs: 1000, maxKeys: 3, now: () => t });
  assert.ok(lim.allow('a')); assert.ok(lim.allow('a')); assert.equal(lim.allow('a'), false);
  assert.ok(lim.allow('b')); assert.ok(lim.allow('c'));
  assert.equal(lim.allow('d'), false, 'table full of live keys');
  assert.equal(lim.allow('a'), false, 'a is still limited: nothing was cleared');
  t = 1500;
  assert.ok(lim.allow('d'), 'expired keys are pruned to make room');
  assert.ok(lim.allow('a'), 'a window has passed');
});

test('F7: anything but synthetic data refuses to start without sign-in', () => {
  assert.doesNotThrow(() => assertLoginForRealData({}));
  assert.doesNotThrow(() => assertLoginForRealData({ CLAIMTRACE_DATA_MODE: 'synthetic' }));
  assert.throws(() => assertLoginForRealData({ CLAIMTRACE_DATA_MODE: 'live' }), /LOGIN_REQUIRED_FOR_REAL_DATA/);
  assert.throws(() => assertLoginForRealData({ CLAIMTRACE_DATA_MODE: 'pilot', NAHASHIELD_LOGIN: 'off' }), /LOGIN_REQUIRED_FOR_REAL_DATA/);
  assert.doesNotThrow(() => assertLoginForRealData({ CLAIMTRACE_DATA_MODE: 'live', NAHASHIELD_LOGIN: 'on' }));
});

test('F2: a frozen statement keeps the totals its hash was taken over', () => {
  disableSavingsPersistence(); resetSavingsStore();
  const month = new Date().toISOString().slice(0, 7);
  const first = proposeEntry({ tenant_id: 'ten_syn', kind: 'saving', savings_class: 'A', gross_cents: 100_000, description: 'Synthetic saving one for freeze test', proposed_by: 'syn' });
  confirmEntry('ten_syn', first.entry_id, 'syn-finance');
  const frozen = freezeStatement('ten_syn', buildStatement('ten_syn', month).statement_id, 'syn-finance');
  const sealed = JSON.stringify(frozen.totals);
  const later = proposeEntry({ tenant_id: 'ten_syn', kind: 'saving', savings_class: 'A', gross_cents: 900_000, description: 'Synthetic saving two after freeze', proposed_by: 'syn' });
  confirmEntry('ten_syn', later.entry_id, 'syn-finance');
  const again = buildStatement('ten_syn', month);
  assert.equal(again.status, 'frozen');
  assert.equal(again.frozen_hash, frozen.frozen_hash);
  assert.equal(JSON.stringify(again.totals), sealed, 'totals did not move under the sealed hash');
  resetSavingsStore();
});

test('F4: 20 overlapping evidence appends with slow database writes keep one unbroken chain', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-vault-race-'));
  try {
    const store = new NahaShieldStore('ws_' + 'f4'.repeat(16));
    (store as any).stateFile = path.join(root, 'state.json');
    (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
    await store.init();
    const inserted: string[] = [];
    // Stand-in for a networked Postgres: every write takes a different time to come back.
    (store as any).pool = { query: async (sql: string, args: unknown[]) => {
      await new Promise((r) => setTimeout(r, 1 + Math.floor(Math.random() * 15)));
      if (sql.includes('INSERT INTO evidence_items')) inserted.push(String(args[0]));
      return { rows: [], rowCount: 1 };
    } };
    const before = store.getSnapshot().evidence_items.length;
    const items = await Promise.all(Array.from({ length: 20 }, (_, i) => store.appendEvidence({
      case_ref: 'SYN-RACE', evidence_binding: { kind: 'synthetic' }, title: `Synthetic item ${i}`, content_summary: `Synthetic only ${i}`, evidence_tag: 'Inference',
      source_adapter: 'unit', uploader_id: 'synthetic', actor_role: 'head_of_forensics', access_authority: 'synthetic test',
    })));
    const ids = items.map((x) => x.evidence_id);
    assert.equal(new Set(ids).size, 20, 'every append got its own id');
    assert.equal(new Set(inserted).size, 20, 'no primary-key collision reached the database');
    const all = store.getSnapshot().evidence_items;
    assert.equal(all.length, before + 20);
    assert.ok(verifyEvidenceChain(all).valid, 'chain still verifies');
    // A refused append does not block the queue.
    await assert.rejects(store.appendEvidence({ case_ref: 'SYN', evidence_binding: { kind: 'synthetic' }, title: 't', content_summary: 'c', evidence_tag: 'Nope' as never, source_adapter: 'u', uploader_id: 's', actor_role: 'head_of_forensics', access_authority: 'a' }));
    const after = await store.appendEvidence({ case_ref: 'SYN', evidence_binding: { kind: 'synthetic' }, title: 't', content_summary: 'c', evidence_tag: 'Inference', source_adapter: 'u', uploader_id: 's', actor_role: 'head_of_forensics', access_authority: 'a' });
    assert.ok(after.evidence_id);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('F11: decisions recorded in the same millisecond get different ids', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-decision-id-'));
  try {
    const store = new NahaShieldStore('ws_' + 'b1'.repeat(16));
    (store as any).stateFile = path.join(root, 'state.json');
    (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
    await store.init();
    const input = { target_type: 'claim' as never, target_ref: 'SYN-1', selected_action: 'keep_investigating', reviewer_id: 'syn', reviewer_role: 'head_of_forensics' as const, objective_reasons: ['Synthetic reason'] };
    const [a, b] = await Promise.all([store.recordDecision(input), store.recordDecision(input)]);
    assert.notEqual(a.decision_id, b.decision_id);
    assert.match(a.decision_id, /^DEC-[0-9a-f-]{36}$/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('S1: on non-synthetic data the role header cannot choose a desk', () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'server.ts'), 'utf8');
  const fn = src.slice(src.indexOf('function getActorContext('), src.indexOf("const rawRole = named?.role || String(req.header('x-nahashield-role')"));
  // CT-LOCAL-02: the non-synthetic signed-out/access-code fallback is the least-power desk
  // (compliance_dpo), never the finance desk; the x-nahashield-role header is still only read
  // AFTER this branch returns, so a header can never choose a desk on real data.
  assert.match(fn, /if \(!syntheticDataMode\(\) && !named\) \{[\s\S]*?const fallback[\s\S]*?return \{ role: 'compliance_dpo'/, 'header is read only after the non-synthetic return');
  assert.match(src, /const syntheticDataMode = \(\) => \(process\.env\.CLAIMTRACE_DATA_MODE \|\| 'synthetic'\) === 'synthetic';/);
});

test('S5: access code comparison is exact', async () => {
  const { sameSecret } = await import('./auth');
  assert.equal(sameSecret('synthetic-code', 'synthetic-code'), true);
  assert.equal(sameSecret('synthetic-cod', 'synthetic-code'), false);
  assert.equal(sameSecret('', 'synthetic-code'), false);
  assert.equal(sameSecret('synthetic-codf', 'synthetic-code'), false);
});

test('F10: vault writes refuse roles outside the claim book, and no account role is reverse-mapped to a desk', () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'server.ts'), 'utf8');
  for (const route of ['evidence', 'ingest']) {
    const at = src.indexOf(`app.post('/api/vault/${route}', async (req, res) => {`);
    assert.ok(at > 0, route);
    assert.match(src.slice(at, at + 160), /\n\s*if \(refuseOutsideClaimBook\(req, res\)\) return;\n\s*const actor = getActorContext\(req\);/, route);
  }
  assert.match(src, /const NO_CLAIM_BOOK = new Set\(\['policyholder', 'beneficiary', 'agent', 'nahalabs_support'\]\);/);
  assert.doesNotMatch(src, /DEMO_ROLE_MAP\[r\] === signed\.user\.role/);
});
