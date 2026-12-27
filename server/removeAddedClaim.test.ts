// Owner, 20 Dec 2026, defect 3: a claim added by hand (SYN-IMP-01, R 12,345, POL-IMP-01, Test Import
// Parlour) could not be removed, so the private sample workspace showed 11 claims instead of 10.
// DELETE /api/intake/claims/:ref removes one claim a person added, guarded like adding one, against the
// real workspace store, and its route goes too.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { NahaShieldStore } from './store';
import { uploadStoreRoutes, UPLOAD_ROLES, isAddedByPerson, type RemoveHooks } from './uploadStore';
import { claimRoutingRoutes, resetClaimRouting, disableClaimRoutingPersistence, forgetClaimsSaved, routingWorkRecorded, assessmentPassesIdle } from './claimRouting';
import { REMOVE_CLAIM_ROLES, isAddedByPerson as clientAddedByPerson } from '../src/components/claims/RemoveAddedClaim';

const WS = 'ws_' + 'b8'.repeat(16);
const SYN_IMP = { claim_ref: 'SYN-IMP-01', amount_zar: '12345', policy_ref: 'POL-IMP-01', funeral_parlour: 'Test Import Parlour' };

async function fixture(opts: { loginOn?: boolean } = {}) {
  resetClaimRouting(); disableClaimRoutingPersistence();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-remove-claim-'));
  // The signed-in sample tenant's workspace: the private sample workspace with its ten built-in claims.
  const store = new NahaShieldStore(WS, { kind: 'tenant' });
  (store as unknown as { stateFile: string }).stateFile = path.join(root, 'state.json');
  await store.init();
  const hooks: RemoveHooks = { workDone: (ref) => routingWorkRecorded(WS, ref), forget: async (ref) => { await forgetClaimsSaved(WS, [ref]); } };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: 'ten_sample_roles', user_id: `usr_sample_${role}`, email: `${role}@sample.claimtrace.test` } };
    next();
  });
  app.use('/api/intake', uploadStoreRoutes(() => store as never, () => opts.loginOn ?? true, undefined, undefined, hooks));
  app.use('/api/v1/claim-routing', claimRoutingRoutes({ workspace: () => WS, claims: () => store.getSnapshot().claims_preview, env: {} }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const call = async (method: string, url: string, role: string | null = 'claims_manager', body?: unknown) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', 'idempotency-key': `k-${Math.random()}` };
    if (role) headers['x-test-role'] = role;
    const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() as any };
  };
  const refs = () => store.getSnapshot().claims_preview.map((c) => c.claim_id);
  return { store, call, refs, close: () => { srv.close(); fs.rmSync(root, { recursive: true, force: true }); } };
}

test('defect 3: SYN-IMP-01, added by hand, is removed and the private sample workspace is back to 10 claims', async () => {
  const t = await fixture();
  try {
    assert.equal(t.refs().length, 10, 'the private sample workspace starts with its ten claims');
    const added = await t.call('POST', '/api/intake/add-claim', 'claims_manager', SYN_IMP);
    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.equal(t.refs().length, 11);
    const imp = t.store.getSnapshot().claims_preview.find((c) => c.claim_id === 'SYN-IMP-01')!;
    assert.deepEqual([imp.claim_amount, imp.policy_ref, imp.parlour_name], [12345, 'POL-IMP-01', 'Test Import Parlour']);
    // It gets a route like any claim, so it sits on a tile. Wedge fix: the first read kicks
    // the pass off the request path; settle, so the totals here are the pass-backed ones.
    const before = await t.call('GET', '/api/v1/claim-routing/overview');
    await assessmentPassesIdle();
    const settledBefore = await t.call('GET', '/api/v1/claim-routing/overview');
    assert.ok(settledBefore.body.claims.some((c: { claim_ref: string }) => c.claim_ref === 'SYN-IMP-01'));
    const totalBefore = settledBefore.body.metrics.total;

    const r = await t.call('DELETE', '/api/intake/claims/SYN-IMP-01');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.removed, 1);
    assert.equal(t.refs().length, 10, 'back to 10 claims');
    assert.ok(!t.refs().includes('SYN-IMP-01'));
    // Its route went with it: no tile keeps a claim that no longer exists. Removing a claim
    // changes the inputs, so this read honestly kicks a fresh pass over the smaller book.
    const after = await t.call('GET', '/api/v1/claim-routing/overview');
    await assessmentPassesIdle();
    const settledAfter = await t.call('GET', '/api/v1/claim-routing/overview');
    assert.ok(!settledAfter.body.claims.some((c: { claim_ref: string }) => c.claim_ref === 'SYN-IMP-01'));
    assert.equal(settledAfter.body.metrics.total, totalBefore - 1);
    // Who removed what, and when, is in the audit log.
    const entry = t.store.getSnapshot().audit_log.find((a) => a.action === 'CLAIM_REMOVED_BY_HAND');
    assert.ok(entry, 'removal audited');
    assert.equal(entry!.actor_id, 'usr_sample_claims_manager');
    assert.equal(entry!.actor_role, 'claims_manager');
    assert.deepEqual((entry!.details as { refs: string[] }).refs, ['SYN-IMP-01']);
    assert.deepEqual((entry!.details as { removed: unknown[] }).removed, [{ claim_ref: 'SYN-IMP-01', policy_ref: 'POL-IMP-01', claim_amount: 12345 }]);
    // Pressing it again removes nothing more.
    assert.equal((await t.call('DELETE', '/api/intake/claims/SYN-IMP-01')).status, 404);
    assert.equal(t.refs().length, 10);
  } finally { t.close(); }
});

test('the same guard as adding a claim: signed in, a role that may add claims, sign-in on', async () => {
  const t = await fixture();
  try {
    await t.call('POST', '/api/intake/add-claim', 'claims_manager', SYN_IMP);
    assert.equal((await t.call('DELETE', '/api/intake/claims/SYN-IMP-01', null)).status, 401, 'signed out');
    for (const role of ['assessor', 'finance', 'executive', 'compliance', 'policyholder']) {
      const r = await t.call('DELETE', '/api/intake/claims/SYN-IMP-01', role);
      assert.equal(r.status, 403, role);
      assert.equal(r.body.code, 'ROLE_NOT_ALLOWED');
    }
    assert.ok(t.refs().includes('SYN-IMP-01'), 'nothing removed by a refused request');
  } finally { t.close(); }
  const off = await fixture({ loginOn: false });
  try { assert.equal((await off.call('DELETE', '/api/intake/claims/SYN-CLM-001')).status, 403); } finally { off.close(); }
});

test('never a claim ClaimTrace put there, never a claim someone has worked on, never on insurer data', async () => {
  const t = await fixture();
  try {
    // A built-in sample claim is not a hand-added one.
    const builtIn = t.refs()[0];
    const r = await t.call('DELETE', `/api/intake/claims/${builtIn}`);
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'NOT_ADDED_BY_HAND');
    assert.equal(t.refs().length, 10);
    // A hand-added claim with a recorded decision stays on file.
    await t.call('POST', '/api/intake/add-claim', 'claims_manager', { claim_ref: 'QA-KEEP-1', amount_zar: '100' });
    (t.store as unknown as { state: { decisions: Array<{ target_ref: string }> } }).state.decisions.push({ target_ref: 'QA-KEEP-1' } as never);
    const kept = await t.call('DELETE', '/api/intake/claims/QA-KEEP-1');
    assert.equal(kept.status, 409);
    assert.equal(kept.body.code, 'CLAIM_HAS_RECORDED_WORK');
    assert.ok(t.refs().includes('QA-KEEP-1'));
    assert.equal((await t.call('DELETE', '/api/intake/claims/NOPE-1')).status, 404);
    // On an insurer's own data the record is the insurer's to keep or delete: refused.
    const saved = process.env.CLAIMTRACE_DATA_MODE;
    process.env.CLAIMTRACE_DATA_MODE = 'insurer';
    try {
      const ins = await t.call('DELETE', '/api/intake/claims/QA-KEEP-1');
      assert.equal(ins.status, 403);
      assert.equal(ins.body.code, 'REMOVE_NOT_ON_INSURER_DATA');
    } finally { if (saved === undefined) delete process.env.CLAIMTRACE_DATA_MODE; else process.env.CLAIMTRACE_DATA_MODE = saved; }
  } finally { t.close(); }
});

test('a person\'s action on a route counts as recorded work; made-up scenario payments do not', async () => {
  const t = await fixture();
  try {
    const o0 = await t.call('GET', '/api/v1/claim-routing/overview');
    await assessmentPassesIdle();
    const o = await t.call('GET', '/api/v1/claim-routing/overview');
    assert.equal(await routingWorkRecorded(WS, 'SYN-TL-03'), false, 'the scenario book\'s own payment is not a person\'s work');
    const red = o.body.reviews.find((r: { claim_ref: string; kind: string }) => r.claim_ref === 'SYN-TL-09' && r.kind === 'red_pre_payout');
    assert.equal(await routingWorkRecorded(WS, 'SYN-TL-09'), false, 'an untouched review is not work');
    const d = await t.call('POST', `/api/v1/claim-routing/reviews/${red.review_id}/disposition`, 'claims_manager', { action: 'clear_for_normal_processing', reason: 'Account belongs to a registered burial society paying both funerals; society letter on file.', evidence_refs: ['routing-scenario:SYN-TL-09#bank-details'] });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.equal(await routingWorkRecorded(WS, 'SYN-TL-09'), true);
  } finally { t.close(); }
});

test('the screen shows Remove for the same claims and roles the server allows', () => {
  assert.deepEqual([...REMOVE_CLAIM_ROLES].sort(), [...UPLOAD_ROLES].sort());
  const c = (status: string, sample_book?: boolean) => ({ status, ...(sample_book === undefined ? {} : { sample_book }) }) as never;
  for (const row of [c('UPLOADED_SAMPLE'), c('UPLOADED_SAMPLE', true), c('SAMPLE_BOOK', true), c('ADDED_FROM_CONNECTOR'), c('UNDER_REVIEW')]) {
    assert.equal(clientAddedByPerson(row), isAddedByPerson(row));
  }
  assert.equal(isAddedByPerson(c('UPLOADED_SAMPLE')), true);
  assert.equal(isAddedByPerson(c('UPLOADED_SAMPLE', true)), false);
});
