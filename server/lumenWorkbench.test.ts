import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { NahaShieldStore } from './store';
import { EvidenceOriginals } from './evidenceOriginals';
import { lumenWorkbenchRoutes } from './lumenWorkbench';
import type { RoleId } from '../src/lib/engine/types';

// Phase 1 contract (in-process, Task B): the analysis runs inside this same
// server — no second service, no secret, no upstream fetch. ClaimTrace still
// gates every call (RBAC + synthetic-only data mode), strips claim
// references for summary-only roles, and audit-logs each question. Answer
// correctness against the retired Python service's golden values is pinned
// in lumenEngine.test.ts.

async function rig(opts: { role: string; env?: NodeJS.ProcessEnv }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-lumen-'));
  const store = new NahaShieldStore('ws_' + 'e4'.repeat(16));
  (store as any).stateFile = path.join(root, 'state.json');
  (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
  await store.init();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as unknown as { authUser: unknown }).authUser = {
      user: { user_id: 'usr_test', email: 'test@sample.claimtrace.test', role: opts.role, tenant_id: 'ten_demo' },
      via: 'token',
    };
    next();
  });
  app.use('/api/lumen', lumenWorkbenchRoutes({
    store,
    workspace: () => 'ten_demo',
    actor: () => ({ role: opts.role as RoleId, userId: 'usr_test' }),
    env: opts.env ?? { CLAIMTRACE_DATA_MODE: 'synthetic' } as NodeJS.ProcessEnv,
  }));
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  return {
    store,
    base,
    close: () => { srv.close(); fs.rmSync(root, { recursive: true, force: true }); },
    ask: async (question = 'Which banking references are shared across different insured persons?') => {
      const res = await fetch(`${base}/api/lumen/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      return { status: res.status, body: await res.json() as any };
    },
  };
}

test('synthetic mode: workbench is enabled in-process with no service secret', async () => {
  const r = await rig({ role: 'investigator' });
  try {
    const st = await fetch(`${r.base}/api/lumen/status`);
    assert.equal(st.status, 200);
    const statusBody = (await st.json()) as any;
    assert.equal(statusBody.enabled, true);
    assert.equal(statusBody.dataset, 'synthetic-demo');
    assert.equal(statusBody.access, 'yes');

    const promptsRes = await fetch(`${r.base}/api/lumen/prompts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(promptsRes.status, 200);
    const prompts = (await promptsRes.json()) as any;
    assert.equal(prompts.dataset, 'synthetic-demo');
    assert.equal(prompts.groups[0].name, 'Banking intelligence');
    assert.ok(prompts.groups[0].questions.includes('Which banking references are shared across different insured persons?'));
  } finally { r.close(); }
});

test('answers entirely in-process: no upstream fetch, no service secret, no lumen-service package', async () => {
  // Task B guard: if the workbench ever needs anything beyond this app again
  // (a second service, a shared secret, an upstream URL), this test fails.
  const r = await rig({ role: 'investigator', env: { CLAIMTRACE_DATA_MODE: 'synthetic' } as NodeJS.ProcessEnv });
  const realFetch = globalThis.fetch;
  const offApp: string[] = [];
  globalThis.fetch = (async (input: unknown, init?: unknown) => {
    const url = typeof input === 'string' ? input : String((input as { url?: string })?.url ?? input);
    if (url.startsWith(r.base)) return realFetch(input as never, init as never);
    offApp.push(url);
    throw new Error(`off-app fetch attempted: ${url}`);
  }) as unknown as typeof fetch;
  try {
    const res = await r.ask();
    assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 200));
    const plant = res.body.rows.find((row: any) => row.banking_reference === 'BNK-51ED02AA');
    assert.ok(plant, 'known-answer row returned with no upstream service available');
    assert.deepEqual(offApp, [], 'the workbench must not call anything beyond this app');
  } finally {
    globalThis.fetch = realFetch;
    r.close();
  }
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  assert.equal(fs.existsSync(path.join(repoRoot, 'lumen-service')), false, 'the retired Python service package must not return');
});

test('insurer mode: synthetic-only pilot refuses status and ask', async () => {
  const r = await rig({ role: 'investigator', env: { CLAIMTRACE_DATA_MODE: 'insurer' } as NodeJS.ProcessEnv });
  try {
    const st = await fetch(`${r.base}/api/lumen/status`);
    assert.equal(st.status, 503);
    assert.equal(((await st.json()) as any).code, 'WORKBENCH_SYNTHETIC_ONLY');
    const res = await r.ask();
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'WORKBENCH_SYNTHETIC_ONLY');
  } finally { r.close(); }
});

test('policyholder role is denied portfolio analytics', async () => {
  const r = await rig({ role: 'policyholder' });
  try {
    const res = await r.ask();
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'ROLE_DENIED');
  } finally { r.close(); }
});

test('investigator: known-answer banking question returns the planted row and is audit-logged', async () => {
  const r = await rig({ role: 'investigator' });
  try {
    const res = await r.ask();
    assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 300));
    assert.equal(res.body.intent, 'banking_patterns');
    assert.equal(res.body.snapshot_fingerprint, '2aaddfa91a80');
    const plant = res.body.rows.find((row: any) => row.banking_reference === 'BNK-51ED02AA');
    assert.ok(plant, 'planted banking reference present');
    assert.equal(plant.claims, 4);
    assert.equal(plant.insured_persons, 3);
    assert.deepEqual(plant.claim_refs, ['SYN-CLM-0011', 'SYN-CLM-0012', 'SYN-CLM-0013', 'SYN-CLM-0014']);
    const audit = r.store.getSnapshot().audit_log as Array<{ action: string }>;
    assert.ok(audit.some((a) => a.action === 'WORKBENCH_ASK'), 'WORKBENCH_ASK audit entry written');
  } finally { r.close(); }
});

test('executive: summary-only access strips every claim reference from the real answer', async () => {
  const r = await rig({ role: 'executive' });
  try {
    const res = await r.ask();
    assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 300));
    assert.ok(res.body.rows.length > 0);
    for (const row of res.body.rows) {
      assert.equal('claim_refs' in row, false);
      assert.equal('claim_id' in row, false);
    }
    assert.ok(!res.body.columns.includes('claim_refs'));
    assert.ok(res.body.rows.some((row: any) => row.banking_reference === 'BNK-51ED02AA'), 'aggregate row still visible');
  } finally { r.close(); }
});

test('question validation and honest unsupported answers', async () => {
  const r = await rig({ role: 'investigator' });
  try {
    const tooShort = await r.ask('hi');
    assert.equal(tooShort.status, 400);
    assert.equal(tooShort.body.code, 'QUESTION_INVALID');
    const tooLong = await r.ask('x'.repeat(501));
    assert.equal(tooLong.status, 400);
    const unsupported = await r.ask('What is the airspeed velocity of an unladen swallow?');
    assert.equal(unsupported.status, 200);
    assert.equal(unsupported.body.unsupported, true);
    assert.ok(unsupported.body.supported_questions.length >= 10);
  } finally { r.close(); }
});
