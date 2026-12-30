// Owner, 30 Dec 2026: an insurer must be able to withdraw an imported claim — and the consent
// policy it created — themselves, without an engineer. POST /api/intake/claims/remove-imported
// (and store.removeImportedRecords) removes the claim and/or its policy together, only with a
// reason, only for imported records with no recorded work, and records the removal in the audit
// log under the person's own name and role with snapshots of what stood before. The rows stop
// counting at once; the history stays readable. SYNTHETIC DATA only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { NahaShieldStore } from './store';
import { uploadStoreRoutes } from './uploadStore';
import { resetClaimRouting, disableClaimRoutingPersistence, forgetClaimsSaved, routingWorkRecorded } from './claimRouting';
import { RemoveImportedClaimPanel, RemoveImportedPolicyPanel } from '../src/components/claims/RemoveImportedRecords';
import type { ClaimPreviewRecord, ConsentPolicyInput, RoleId } from '../src/lib/engine/types';

const WS = 'ws_' + 'c9'.repeat(16);
const REASON = 'Wrong cover in the import file — R300 000 belonged to a different policy.';

const cp = (o: Partial<ConsentPolicyInput> = {}): ConsentPolicyInput => ({
  policy_id: 'POL-IMP-1',
  product_type: 'Family Funeral',
  proposer_alias: 'Proposer not named in file',
  assured_alias: 'Fictional Assured X',
  payer_alias: 'Payer not named in file',
  proposer_ne_assured: false,
  payer_ne_assured: true,
  cover_amount: 300000,
  accidental_multiplier: null,
  cover_increase_12m: null,
  unrelated_lives_same_payer: null,
  beneficiary_relationship: null,
  independent_contact_on_file: true,
  contact_source: 'Claims file import',
  consent_record_exists: false,
  consent_via_independent_channel: null,
  preferred_language: null,
  duress_alert: null,
  import_claim_amount: 45000,
  cert_hash: null,
  ...o,
});

async function fixture() {
  resetClaimRouting();
  disableClaimRoutingPersistence();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-remove-imported-'));
  const store = new NahaShieldStore(WS, { kind: 'tenant' });
  const stateFile = path.join(root, 'state.json');
  (store as unknown as { stateFile: string }).stateFile = stateFile;
  await store.init();
  const hooks = { workDone: (ref: string) => routingWorkRecorded(WS, ref), forget: async (ref: string) => { await forgetClaimsSaved(WS, [ref]); } };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: 'ten_sample_roles', user_id: `usr_sample_${role}`, email: `${role}@sample.claimtrace.test` } };
    next();
  });
  app.use('/api/intake', uploadStoreRoutes(() => store as never, () => true, undefined, undefined, hooks));
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const call = async (method: string, url: string, role: string | null = 'insurer_admin', body?: unknown) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', 'idempotency-key': `k-${Math.random()}` };
    if (role) headers['x-test-role'] = role;
    const r = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() as any };
  };
  const seedImport = async (opts: { claim_id: string; policy_id?: string; amount?: number; policy?: Partial<ConsentPolicyInput> } = { claim_id: 'CLM-IMP-1' }) => {
    const policy_id = opts.policy_id ?? 'POL-IMP-1';
    const base = store.getSnapshot().claims_preview[0];
    const claim = {
      ...base,
      claim_id: opts.claim_id,
      policy_ref: policy_id,
      status: 'UPLOADED_SAMPLE',
      sample_book: false,
      claim_amount: opts.amount ?? 45000,
      routing_source: { source_file: 'bad-cover.csv' },
    } as ClaimPreviewRecord;
    await store.addUploadedClaims({
      claims: [claim],
      ledger: [],
      consent_policies: [cp({ policy_id, assured_residential_address: '12 Fictional Street, Johannesburg', ...opts.policy })],
      actor_role: 'insurer_admin',
      actor_id: 'usr_importer',
      file_name: 'bad-cover.csv',
    });
    return { claim_id: opts.claim_id, policy_id };
  };
  const removalAudit = () => store.getSnapshot().audit_log.filter((a) => a.action === 'IMPORTED_RECORD_REMOVED').at(-1);
  return {
    store, call, seedImport, removalAudit, stateFile,
    close: () => { srv.close(); fs.rmSync(root, { recursive: true, force: true }); },
  };
}

test('claim mode removes the claim and its sole policy; the audit entry keeps reason, refs, source file and the figures that stood', async () => {
  const t = await fixture();
  try {
    await t.seedImport({ claim_id: 'CLM-IMP-1' });
    const before = t.store.getSnapshot();
    assert.ok(before.claims_preview.some((c) => c.claim_id === 'CLM-IMP-1'));
    assert.ok(before.consent_policies.some((p) => p.policy_id === 'POL-IMP-1'));

    const result = await t.store.removeImportedRecords({
      claim_id: 'CLM-IMP-1', remove_policy: true, reason: REASON,
      actor_role: 'insurer_admin', actor_id: 'usr_importer',
    });
    assert.deepEqual(result.removed_claims, ['CLM-IMP-1']);
    assert.equal(result.policy_ref, 'POL-IMP-1');
    assert.equal(result.policy_removed, true);

    const after = t.store.getSnapshot();
    assert.ok(!after.claims_preview.some((c) => c.claim_id === 'CLM-IMP-1'), 'claim gone');
    assert.ok(!after.consent_policies.some((p) => p.policy_id === 'POL-IMP-1'), 'policy gone with it');

    const entry = t.removalAudit();
    assert.ok(entry, 'removal audited');
    assert.equal(entry!.actor_id, 'usr_importer');
    assert.equal(entry!.actor_role, 'insurer_admin');
    assert.equal(entry!.object_id, 'POL-IMP-1');
    const d = entry!.details as Record<string, any>;
    assert.equal(d.reason, REASON);
    assert.deepEqual(d.claim_refs, ['CLM-IMP-1']);
    assert.equal(d.policy_ref, 'POL-IMP-1');
    assert.equal(d.policy_removed, true);
    assert.equal(d.source_file, 'bad-cover.csv');
    assert.deepEqual(d.claims_removed, [{
      claim_id: 'CLM-IMP-1', policy_ref: 'POL-IMP-1', deceased_alias: d.claims_removed[0].deceased_alias,
      claim_amount: 45000, status: 'UPLOADED_SAMPLE', submitted_at: d.claims_removed[0].submitted_at, source_file: 'bad-cover.csv',
    }]);
    // What stood on the record before, including the on-screen exposure figure — but no home address.
    assert.equal(d.policy_figures_on_screen.exposure_at_gap, 300000);
    assert.equal(d.policy_figures_on_screen.consent_gap_status, 'CONSENT GAP');
    assert.equal(d.policy_removed_snapshot.policy_id, 'POL-IMP-1');
    assert.equal(d.policy_removed_snapshot.cover_amount, 300000);
    assert.ok(!('assured_residential_address' in d.policy_removed_snapshot), 'address kept out of the audit snapshot');

    // Persisted: a fresh store over the same file still has neither row.
    const reopened = new NahaShieldStore(WS, { kind: 'tenant' });
    (reopened as unknown as { stateFile: string }).stateFile = t.stateFile;
    await reopened.init();
    assert.ok(!reopened.getSnapshot().claims_preview.some((c) => c.claim_id === 'CLM-IMP-1'));
    assert.ok(!reopened.getSnapshot().consent_policies.some((p) => p.policy_id === 'POL-IMP-1'));
  } finally { t.close(); }
});

test('claim mode keeps a policy other claims still link to, and says so', async () => {
  const t = await fixture();
  try {
    await t.seedImport({ claim_id: 'CLM-IMP-1' });
    await t.seedImport({ claim_id: 'CLM-IMP-2' });
    const result = await t.store.removeImportedRecords({
      claim_id: 'CLM-IMP-1', remove_policy: true, reason: REASON,
      actor_role: 'insurer_admin', actor_id: 'usr_importer',
    });
    assert.equal(result.policy_removed, false);
    assert.match(result.policy_kept_note ?? '', /CLM-IMP-2/);
    const snap = t.store.getSnapshot();
    assert.ok(!snap.claims_preview.some((c) => c.claim_id === 'CLM-IMP-1'));
    assert.ok(snap.claims_preview.some((c) => c.claim_id === 'CLM-IMP-2'));
    assert.ok(snap.consent_policies.some((p) => p.policy_id === 'POL-IMP-1'), 'policy stays for its other claim');
    assert.equal((t.removalAudit()!.details as Record<string, any>).policy_removed, false);
  } finally { t.close(); }
});

test('policy mode removes the policy and every imported claim linked to it', async () => {
  const t = await fixture();
  try {
    await t.seedImport({ claim_id: 'CLM-IMP-1' });
    await t.seedImport({ claim_id: 'CLM-IMP-2' });
    const result = await t.store.removeImportedRecords({
      policy_id: 'POL-IMP-1', reason: REASON,
      actor_role: 'claims_manager', actor_id: 'usr_manager',
    });
    assert.deepEqual([...result.removed_claims].sort(), ['CLM-IMP-1', 'CLM-IMP-2']);
    assert.equal(result.policy_removed, true);
    const snap = t.store.getSnapshot();
    assert.ok(!snap.claims_preview.some((c) => ['CLM-IMP-1', 'CLM-IMP-2'].includes(c.claim_id)));
    assert.ok(!snap.consent_policies.some((p) => p.policy_id === 'POL-IMP-1'));
    assert.equal(t.removalAudit()!.object_id, 'POL-IMP-1');
  } finally { t.close(); }
});

test('refusals: no reason, sample book, recorded work, unknown records — nothing is removed', async () => {
  const t = await fixture();
  try {
    await t.seedImport({ claim_id: 'CLM-IMP-1' });
    const actor = { actor_role: 'insurer_admin', actor_id: 'usr_importer' };
    await assert.rejects(t.store.removeImportedRecords({ claim_id: 'CLM-IMP-1', remove_policy: true, reason: 'no', ...actor }), /reason/i);
    await assert.rejects(t.store.removeImportedRecords({ claim_id: 'CLM-IMP-1', policy_id: 'POL-IMP-1', reason: REASON, ...actor }), /not both/i);
    await assert.rejects(t.store.removeImportedRecords({ claim_id: 'CLM-GONE-1', reason: REASON, ...actor }), /not found/i);
    await assert.rejects(t.store.removeImportedRecords({ policy_id: 'POL-GONE-1', reason: REASON, ...actor }), /not found/i);
    assert.ok(t.store.getSnapshot().claims_preview.some((c) => c.claim_id === 'CLM-IMP-1'), 'still there after refused attempts');

    // A claim someone has worked on stays on file.
    (t.store as unknown as { state: { decisions: Array<{ target_ref: string }> } }).state.decisions.push({ target_ref: 'CLM-IMP-1' } as never);
    await assert.rejects(t.store.removeImportedRecords({ claim_id: 'CLM-IMP-1', reason: REASON, ...actor }), /recorded work/i);
    (t.store as unknown as { state: { decisions: Array<{ target_ref: string }> } }).state.decisions =
      (t.store as unknown as { state: { decisions: Array<{ target_ref: string }> } }).state.decisions.filter((d) => d.target_ref !== 'CLM-IMP-1');

    // The sample book is never removed this way — neither a seeded claim nor one flagged as sample.
    const seeded = t.store.getSnapshot().claims_preview.find((c) => c.claim_id !== 'CLM-IMP-1');
    assert.ok(seeded, 'seeded claims present');
    await assert.rejects(t.store.removeImportedRecords({ claim_id: seeded!.claim_id, reason: REASON, ...actor }), /sample book|not added from a file/i);
    assert.ok(t.store.getSnapshot().claims_preview.some((c) => c.claim_id === seeded!.claim_id));
    const st = (t.store as unknown as { state: { claims_preview: ClaimPreviewRecord[] } }).state;
    st.claims_preview.find((c) => c.claim_id === 'CLM-IMP-1')!.sample_book = true;
    await assert.rejects(t.store.removeImportedRecords({ claim_id: 'CLM-IMP-1', reason: REASON, ...actor }), /sample book/i);
    st.claims_preview.find((c) => c.claim_id === 'CLM-IMP-1')!.sample_book = false;

    // And the imported claim can still be removed cleanly afterwards.
    const ok = await t.store.removeImportedRecords({ claim_id: 'CLM-IMP-1', remove_policy: true, reason: REASON, ...actor });
    assert.deepEqual(ok.removed_claims, ['CLM-IMP-1']);
  } finally { t.close(); }
});

test('route: signed-in insurer_admin removes with a reason; role, token, reason and target are all checked', async () => {
  const t = await fixture();
  try {
    await t.seedImport({ claim_id: 'CLM-IMP-1' });

    assert.equal((await t.call('POST', '/api/intake/claims/remove-imported', null, { claim_id: 'CLM-IMP-1', reason: REASON })).status, 401, 'signed out');
    const role = await t.call('POST', '/api/intake/claims/remove-imported', 'assessor', { claim_id: 'CLM-IMP-1', reason: REASON });
    assert.equal(role.status, 403, 'assessor may not remove records');
    assert.equal(role.body.code, 'ROLE_NOT_ALLOWED');
    const noReason = await t.call('POST', '/api/intake/claims/remove-imported', 'insurer_admin', { claim_id: 'CLM-IMP-1', reason: '' });
    assert.equal(noReason.status, 400);
    assert.equal(noReason.body.code, 'REASON_REQUIRED');
    const both = await t.call('POST', '/api/intake/claims/remove-imported', 'insurer_admin', { claim_id: 'CLM-IMP-1', policy_id: 'POL-IMP-1', reason: REASON });
    assert.equal(both.status, 400);
    assert.equal(both.body.code, 'AMBIGUOUS_TARGET');
    assert.ok(t.store.getSnapshot().claims_preview.some((c) => c.claim_id === 'CLM-IMP-1'), 'nothing removed by refused requests');

    const ok = await t.call('POST', '/api/intake/claims/remove-imported', 'insurer_admin', { claim_id: 'CLM-IMP-1', remove_policy: true, reason: REASON });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.policy_removed, true);
    const entry = t.removalAudit();
    assert.equal(entry!.actor_id, 'usr_sample_insurer_admin');
    assert.equal(entry!.actor_role, 'insurer_admin');
    assert.equal((entry!.details as Record<string, any>).reason, REASON);

    const gone = await t.call('POST', '/api/intake/claims/remove-imported', 'insurer_admin', { claim_id: 'CLM-IMP-1', reason: REASON });
    assert.equal(gone.status, 400, 'removing again finds nothing');
  } finally { t.close(); }
});

test('panels show only to a signed-in importer, only for imported records', () => {
  const g = globalThis as unknown as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } };
  const session = (role: string) => ({
    getItem: () => JSON.stringify({ token: 't', userId: 'usr_1', email: 'a@b.c', name: 'A Person', role, expiresAt: Date.now() + 3_600_000 }),
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  const claim = { claim_id: 'CLM-IMP-1', policy_ref: 'POL-IMP-1', status: 'UPLOADED_SAMPLE', sample_book: false } as ClaimPreviewRecord;
  const sampleClaim = { claim_id: 'CLM-SAMPLE-1', policy_ref: 'POL-S-1', status: 'SAMPLE_BOOK', sample_book: true } as unknown as ClaimPreviewRecord;
  try {
    g.localStorage = session('insurer_admin');
    const claimHtml = renderToStaticMarkup(React.createElement(RemoveImportedClaimPanel, { claim, activeRole: 'insurer_admin' as RoleId, hasPolicy: true, siblingClaimIds: [], onRemoved: () => undefined }));
    assert.match(claimHtml, /remove-imported-claim-btn/);
    assert.match(claimHtml, /Remove this imported claim/);
    const sampleHtml = renderToStaticMarkup(React.createElement(RemoveImportedClaimPanel, { claim: sampleClaim, activeRole: 'insurer_admin' as RoleId, hasPolicy: false, siblingClaimIds: [], onRemoved: () => undefined }));
    assert.doesNotMatch(sampleHtml, /remove-imported-claim/);

    const policyHtml = renderToStaticMarkup(React.createElement(RemoveImportedPolicyPanel, { policy: cp(), activeRole: 'insurer_admin' as RoleId, onRemoved: () => undefined }));
    assert.match(policyHtml, /remove-imported-policy/);
    assert.match(policyHtml, /Remove this imported policy/);
    const samplePolicyHtml = renderToStaticMarkup(React.createElement(RemoveImportedPolicyPanel, { policy: cp({ contact_source: 'CRM Primary' }), activeRole: 'insurer_admin' as RoleId, onRemoved: () => undefined }));
    assert.doesNotMatch(samplePolicyHtml, /remove-imported-policy/);

    g.localStorage = session('assessor');
    const denied = renderToStaticMarkup(React.createElement(RemoveImportedClaimPanel, { claim, activeRole: 'assessor' as RoleId, hasPolicy: true, siblingClaimIds: [], onRemoved: () => undefined }));
    assert.doesNotMatch(denied, /remove-imported-claim/);
  } finally {
    delete g.localStorage;
  }
});
