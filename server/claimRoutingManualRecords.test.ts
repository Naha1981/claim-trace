// SYNTHETIC DATA, no real people. UX v2 additions to claim routing: manual verifications, logged
// corrections and the export/print audit. None of them changes a light, an assessment or a file;
// all need a signed-in person with the right role; refusals are audited; workspaces never mix.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { claimRoutingRoutes, resetClaimRouting, disableClaimRoutingPersistence, assessmentPassesIdle } from './claimRouting';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../db/seeds/syntheticData';

async function harness() {
  resetClaimRouting(); disableClaimRoutingPersistence();
  const claims = structuredClone(SYNTHETIC_CLAIMS_PREVIEW);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: String(req.headers['x-test-tenant'] ?? 'ten_a'), user_id: `usr_${role}`, email: `${role}@synthetic-insurer.test`, ...(req.headers['x-test-extra'] ? { extra_roles: [String(req.headers['x-test-extra'])] } : {}) } };
    next();
  });
  let ws = 'ws_a';
  app.use((req, _res, next) => { ws = String(req.headers['x-test-tenant'] ?? 'ten_a') === 'ten_b' ? 'ws_b' : 'ws_a'; next(); });
  app.use('/r', claimRoutingRoutes({ workspace: () => ws, claims: () => claims, now: () => '2026-12-21T08:00:00.000Z', env: {}, scenarios: () => true }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/r`;
  let k = 0;
  const call = async (method: string, path: string, role: string | null, body?: unknown, opts: { tenant?: string; key?: string | null; extra?: string } = {}) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', 'x-test-tenant': opts.tenant ?? 'ten_a' };
    if (role) headers['x-test-role'] = role;
    if (opts.extra) headers['x-test-extra'] = opts.extra;
    if (method !== 'GET' && opts.key !== null) headers['idempotency-key'] = opts.key ?? `k${++k}`;
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() as any };
  };
  return { call, close: () => srv.close(), drain: () => assessmentPassesIdle() };
}

const SHA = 'a'.repeat(64);
const good = { check: 'dha', outcome: 'confirmed', reference: 'MAN-DHA-0001', verifier_name: 'T. Synthetic', verified_on: '2026-12-20', proof_name: 'dha-confirmation.pdf', proof_sha256: SHA };

test('a manual verification needs reference, verifier, date and proof; it is stored, audited and never changes the light', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'investigator'); await h.drain(); // the pass is off the request path now
    const before = (await h.call('GET', '/claims/SYN-TL-04', 'investigator')).body;
    for (const [field, code] of [['reference', 'REFERENCE_REQUIRED'], ['verifier_name', 'VERIFIER_REQUIRED'], ['verified_on', 'DATE_REQUIRED'], ['proof_name', 'PROOF_REQUIRED'], ['proof_sha256', 'PROOF_REQUIRED']] as const) {
      const r = await h.call('POST', '/claims/SYN-TL-04/manual-verifications', 'investigator', { ...good, [field]: '' });
      assert.equal(r.status, 400, field);
      assert.equal(r.body.code ?? r.body.error?.code, code, field);
    }
    assert.equal((await h.call('POST', '/claims/SYN-TL-04/manual-verifications', 'investigator', { ...good, verified_on: '2027-01-30' })).status, 400, 'no future dates');
    assert.equal((await h.call('POST', '/claims/SYN-TL-04/manual-verifications', 'investigator', { ...good, check: 'oracle' })).status, 400);
    assert.equal((await h.call('POST', '/claims/SYN-TL-04/manual-verifications', 'investigator', good, { key: null })).status, 400, 'idempotency key required');

    const ok = await h.call('POST', '/claims/SYN-TL-04/manual-verifications', 'investigator', good, { key: 'same' });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.changes_light, false);
    assert.equal(ok.body.record.proof_sha256, `sha256:${SHA}`);
    const again = await h.call('POST', '/claims/SYN-TL-04/manual-verifications', 'investigator', good, { key: 'same' });
    assert.equal(again.body.record.record_id, ok.body.record.record_id, 'a retried request is not stored twice');

    const after = (await h.call('GET', '/claims/SYN-TL-04', 'investigator')).body;
    assert.equal(after.claim.light, before.claim.light, 'the light is the engine\'s, untouched');
    assert.equal(after.assessment.inputs_sha256, before.assessment.inputs_sha256);
    assert.equal(after.manual_records.length, 1);
    assert.ok(after.audit.some((a: any) => a.action === 'routing.manual_verification_logged' && a.details.changes_light === false));
  } finally { h.close(); }
});

test('only people who act on reviews may log verifications or corrections; refusals are audited; other insurers see nothing', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'investigator'); await h.drain(); // the pass is off the request path now
    // The organisation creator's view-only grant reads routes but cannot log anything.
    const viewer = await h.call('POST', '/claims/SYN-TL-04/manual-verifications', 'insurer_admin', good, { extra: 'routing_viewer' });
    assert.equal(viewer.status, 403);
    assert.equal((await h.call('POST', '/claims/SYN-TL-04/corrections', 'finance', { field: 'Serial number', corrected_value: 'SZ-1', reason: 'Typed from the original page' })).status, 403);
    assert.equal((await h.call('POST', '/claims/SYN-TL-04/manual-verifications', null, good)).status, 401);
    const audit = (await h.call('GET', '/claims/SYN-TL-04', 'investigator')).body.audit;
    assert.ok(audit.some((a: any) => a.action === 'security.routing_action_denied' && a.details.attempted === 'manual-verification'));

    await h.call('POST', '/claims/SYN-TL-04/manual-verifications', 'investigator', good);
    const other = await h.call('GET', '/claims/SYN-TL-04', 'investigator', undefined, { tenant: 'ten_b' });
    assert.deepEqual(other.body.manual_records ?? [], [], 'another workspace never sees the record');
    assert.equal((await h.call('POST', '/claims/NOPE-1/manual-verifications', 'investigator', good)).status, 404);
  } finally { h.close(); }
});

test('a correction is logged with a reason and never changes the original or the light', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'investigator'); await h.drain(); // the pass is off the request path now
    assert.equal((await h.call('POST', '/claims/SYN-TL-04/corrections', 'investigator', { field: 'Serial number', corrected_value: 'SZ-1', reason: 'short' })).status, 400);
    const r = await h.call('POST', '/claims/SYN-TL-04/corrections', 'investigator', { field: 'Serial number', read_value: 'SZ-448192', corrected_value: 'SZ-448120', reason: 'Read again from page 1 of the original' });
    assert.equal(r.status, 201);
    assert.equal(r.body.changes_original, false);
    assert.equal(r.body.changes_light, false);
  } finally { h.close(); }
});

test('exports, prints, PDF downloads and copied drafts are audited, and say nothing was sent', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'investigator'); await h.drain(); // the pass is off the request path now
    assert.equal((await h.call('POST', '/ui-audit', 'investigator', { action: 'send_email' })).status, 400);
    assert.equal((await h.call('POST', '/ui-audit', null, { action: 'export_csv' })).status, 401);
    const csv = await h.call('POST', '/ui-audit', 'investigator', { action: 'export_csv', route: 'red', rows: 3 });
    assert.equal(csv.status, 201);
    const pdf = await h.call('POST', '/ui-audit', 'investigator', { action: 'download_pdf', claim_ref: 'SYN-TL-04' });
    assert.equal(pdf.status, 201);
    assert.equal((await h.call('POST', '/ui-audit', 'investigator', { action: 'print', claim_ref: 'NOPE-1' })).status, 404);
    const audit = (await h.call('GET', '/claims/SYN-TL-04', 'investigator')).body.audit;
    assert.ok(audit.some((a: any) => a.action === 'ui.download_pdf' && a.details.sent_anywhere === false));
  } finally { h.close(); }
});

test('the claim detail carries the policy timing facts with their source', async () => {
  const h = await harness();
  try {
    await h.call('GET', '/overview', 'investigator'); await h.drain(); // the pass is off the request path now
    const d = (await h.call('GET', '/claims/SYN-TL-04', 'investigator')).body;
    assert.ok('timing' in d, 'timing is part of the claim detail');
    if (d.timing) {
      for (const k of ['commencement_date', 'cover_effective_date', 'death_date', 'death_type']) {
        assert.ok(k in d.timing, k);
        if (d.timing[k]) assert.equal(typeof d.timing[k].source, 'string', `${k} names its source`);
      }
    }
    assert.ok(Array.isArray(d.manual_records));
  } finally { h.close(); }
});
