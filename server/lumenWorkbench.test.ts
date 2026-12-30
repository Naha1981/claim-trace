import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { NahaShieldStore } from './store';
import { EvidenceOriginals } from './evidenceOriginals';
import { lumenWorkbenchRoutes } from './lumenWorkbench';
import type { RoleId } from '../src/lib/engine/types';

// Phase 1 contract: ClaimTrace gates every Workbench call (RBAC + data mode),
// signs a short-lived assertion for the isolated Lumen service, strips claim
// references for summary-only roles, and audit-logs each question. The
// upstream service here is a stub; the real one is covered by lumen-service
// Python tests (test_service.py).

const SECRET = 'lumen-workbench-test-secret-0123456789';
const SAMPLE_BODY = {
  dataset: 'synthetic-demo',
  snapshot_id: 'synthetic-demo-20261230-r1',
  intent: 'banking_patterns',
  title: 'Banking references shared across different insured persons',
  sql: 'SELECT bank_token FROM claims',
  columns: ['banking_reference', 'claim_refs', 'claim_id'],
  rows: [{ banking_reference: 'BNK-51ED02AA', claims: 4, claim_refs: ['SYN-CLM-0011'], claim_id: 'SYN-CLM-0011' }],
  row_count: 1,
  chart: { type: 'bar', title: 'Banking references' },
  explanation_level: 'Confirmed',
  explanation: 'Synthetic test explanation.',
  unsupported: false,
};

async function rig(opts: { role: string; env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch }) {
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
    env: opts.env ?? { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_LUMEN_SERVICE_SECRET: SECRET } as NodeJS.ProcessEnv,
    fetchFn: opts.fetchFn,
  }));
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  return {
    store,
    base,
    close: () => { srv.close(); fs.rmSync(root, { recursive: true, force: true }); },
    ask: async (question = 'Which banking references are shared?') => {
      const res = await fetch(`${base}/api/lumen/ask`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      return { status: res.status, body: await res.json() as any };
    },
  };
}

const okFetch = (async () => ({ ok: true, status: 200, json: async () => SAMPLE_BODY })) as unknown as typeof fetch;

test('not configured: status says disabled and ask refuses 503 without calling upstream', async () => {
  let calls = 0;
  const r = await rig({ role: 'investigator', env: { CLAIMTRACE_DATA_MODE: 'synthetic' } as NodeJS.ProcessEnv, fetchFn: (async () => { calls++; return { ok: true, status: 200, json: async () => SAMPLE_BODY }; }) as unknown as typeof fetch });
  try {
    const st = await fetch(`${r.base}/api/lumen/status`);
    assert.equal(st.status, 200);
    assert.equal(((await st.json()) as any).enabled, false);
    const res = await r.ask();
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'LUMEN_NOT_CONFIGURED');
    assert.equal(calls, 0);
  } finally { r.close(); }
});

test('insurer mode: synthetic-only pilot refuses even when configured', async () => {
  const r = await rig({ role: 'investigator', env: { CLAIMTRACE_DATA_MODE: 'insurer', CLAIMTRACE_LUMEN_SERVICE_SECRET: SECRET } as NodeJS.ProcessEnv, fetchFn: okFetch });
  try {
    const res = await r.ask();
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'WORKBENCH_SYNTHETIC_ONLY');
  } finally { r.close(); }
});

test('policyholder role is denied portfolio analytics', async () => {
  const r = await rig({ role: 'policyholder', fetchFn: okFetch });
  try {
    const res = await r.ask();
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'ROLE_DENIED');
  } finally { r.close(); }
});

test('investigator: answer passes through intact and the question is audit-logged', async () => {
  const r = await rig({ role: 'investigator', fetchFn: okFetch });
  try {
    const res = await r.ask();
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.rows[0].claim_refs[0], 'SYN-CLM-0011');
    const audit = r.store.getSnapshot().audit_log as Array<{ action: string }>;
    assert.ok(audit.some((a) => a.action === 'WORKBENCH_ASK'), 'WORKBENCH_ASK audit entry written');
  } finally { r.close(); }
});

test('executive: summary-only access strips every claim reference', async () => {
  const r = await rig({ role: 'executive', fetchFn: okFetch });
  try {
    const res = await r.ask();
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal('claim_refs' in res.body.rows[0], false);
    assert.equal('claim_id' in res.body.rows[0], false);
    assert.ok(!res.body.columns.includes('claim_refs'));
    assert.ok(!res.body.columns.includes('claim_id'));
    assert.equal(res.body.rows[0].banking_reference, 'BNK-51ED02AA');
  } finally { r.close(); }
});

test('upstream unavailable: honest 503, ClaimTrace unaffected', async () => {
  const r = await rig({ role: 'investigator', fetchFn: (async () => { throw new Error('connect ECONNREFUSED'); }) as unknown as typeof fetch });
  try {
    const res = await r.ask();
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'LUMEN_UNAVAILABLE');
    assert.equal(r.store.getSnapshot().db_mode.length > 0, true);
  } finally { r.close(); }
});
