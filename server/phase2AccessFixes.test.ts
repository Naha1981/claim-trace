// Phase 2 fixes F-09, F-10, F-11, F-12, F-17. Synthetic data only, local servers only.
// Each test fails on the code before its fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { workspaceApiRoutes, resetWorkspaceStore, workspaceStore } from './workspaceApi';
import { incidentControlRoutes, resetIncidentStore } from './incidentControl';
import { identityRoutes, resetIdentityStore, disableIdentityPersistence } from './identity';
import { refuseEvidenceWrite, EVIDENCE_WRITE_REFUSED } from './evidenceWriteGate';

type Res = { status: number; body: any };
async function serve(mount: (a: express.Express) => void) {
  const a = express();
  a.use(express.json());
  mount(a);
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  let k = 0;
  const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `p2-${++k}-${Date.now()}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { call, close: () => srv.close() };
}
const OTHER = { 'x-tenant-id': 'ten_other_synthetic' };
/** The error body minus the per-request trace id, which differs on every call. */
const errOf = (r: Res) => { const { request_id: _rid, ...rest } = (r.body?.error ?? {}) as Record<string, unknown>; return rest; };
const claimBody = { policy_id: 'pol_p2', claim_type: 'funeral', deceased_person_id: 'psn_dec_p2', claimant_person_id: 'psn_cl_p2', date_of_death: '2026-11-20', amount_claimed_cents: 1000000, channel: 'agent_app', agent_id: 'agt_p2', consent_id: 'cns_p2' };

// ---------- F-09: no existence oracle ----------
test('F-09 another insurer\'s claim, evidence or incident answers exactly like a missing one', async () => {
  resetWorkspaceStore();
  const ws = await serve((a) => a.use('/v1', workspaceApiRoutes()));
  try {
    const id = (await ws.call('POST', '/v1/claims', claimBody)).body.claim_id;
    assert.ok(id);
    const ev = await ws.call('POST', '/v1/evidence', { claim_id: id, evidence_type: 'document', source: 'synthetic', evidence_class: 'documented_allegation', hash: 'sha256:' + 'a'.repeat(64) });
    const pairs: Array<[string, string, string, unknown?]> = [
      ['GET', `/v1/claims/${id}`, '/v1/claims/clm_does_not_exist'],
      ['GET', `/v1/claims/${id}/audit`, '/v1/claims/clm_does_not_exist/audit'],
      ['POST', `/v1/claims/${id}/checks`, '/v1/claims/clm_does_not_exist/checks', { checks: ['documents'] }],
    ];
    assert.equal(ev.status, 201, JSON.stringify(ev.body).slice(0, 200));
    if (ev.body.evidence_id) pairs.push(['GET', `/v1/evidence/${ev.body.evidence_id}`, '/v1/evidence/evd_does_not_exist']);
    for (const role of ['claims_manager', 'assessor', 'executive']) {
      for (const [m, real, fake, body] of pairs) {
        const h = { ...OTHER, 'x-nahashield-demo-role': role };
        const foreign = await ws.call(m, real, body, h);
        const missing = await ws.call(m, fake, body, h);
        assert.equal(foreign.status, missing.status, `${role} ${m} ${real}: status`);
        assert.deepEqual(errOf(foreign), errOf(missing), `${role} ${m} ${real}: same error body`);
        assert.notEqual(foreign.status, 200, `${role} ${m} ${real}: no data`);
        assert.ok(!JSON.stringify(foreign.body).includes('another organisation'));
      }
    }
    assert.equal(workspaceStore.claims.get(id)!.duplicate_risk_score, null, 'foreign callers changed nothing');
  } finally { ws.close(); }

  resetIncidentStore();
  const ops = await serve((a) => a.use('/ops', incidentControlRoutes({ allowDemoHeaders: true })));
  try {
    const inc = (await ops.call('POST', '/ops/incidents', { severity: 'S3', trigger: 'Synthetic drill.', affected_target: { type: 'rule', id: 'DUP-01' } })).body;
    assert.ok(inc.incident_id);
    const h = { ...OTHER, 'x-nahashield-demo-role': 'compliance' };
    for (const [m, p, body] of [['GET', '', undefined], ['POST', '/steps', { step: 'preserve_evidence' }]] as const) {
      const foreign = await ops.call(m, `/ops/incidents/${inc.incident_id}${p}`, body, h);
      const missing = await ops.call(m, `/ops/incidents/inc_does_not_exist${p}`, body, h);
      assert.equal(foreign.status, 404);
      assert.deepEqual({ s: foreign.status, e: errOf(foreign) }, { s: missing.status, e: errOf(missing) });
    }
  } finally { ops.close(); }
});

// ---------- F-10 and F-12: read-only roles ----------
test('F-10 Executive cannot read a claim audit trail; compliance still can', async () => {
  resetWorkspaceStore();
  const ws = await serve((a) => a.use('/v1', workspaceApiRoutes()));
  try {
    const id = (await ws.call('POST', '/v1/claims', claimBody)).body.claim_id;
    const exec = await ws.call('GET', `/v1/claims/${id}/audit`, undefined, { 'x-nahashield-demo-role': 'executive' });
    assert.equal(exec.status, 403);
    assert.equal(exec.body.items, undefined);
    const comp = await ws.call('GET', `/v1/claims/${id}/audit`, undefined, { 'x-nahashield-demo-role': 'compliance' });
    assert.equal(comp.status, 200);
    assert.ok(Array.isArray(comp.body.items));
  } finally { ws.close(); }
});

test('F-12 Executive cannot run claim checks, and the score stays empty', async () => {
  resetWorkspaceStore();
  const ws = await serve((a) => a.use('/v1', workspaceApiRoutes()));
  try {
    const id = (await ws.call('POST', '/v1/claims', claimBody)).body.claim_id;
    const exec = await ws.call('POST', `/v1/claims/${id}/checks`, { checks: ['duplicate'] }, { 'x-nahashield-demo-role': 'executive' });
    assert.equal(exec.status, 403);
    assert.equal(workspaceStore.claims.get(id)!.duplicate_risk_score, null, 'no write by a read-only role');
    const assessor = await ws.call('POST', `/v1/claims/${id}/checks`, { checks: ['duplicate'] }, { 'x-nahashield-demo-role': 'assessor' });
    assert.equal(assessor.status, 200);
  } finally { ws.close(); }
});

test('F-12 a duplicate check that could not run leaves the score null, never 0', async () => {
  resetWorkspaceStore();
  const ws = await serve((a) => a.use('/v1', workspaceApiRoutes()));
  try {
    const id = (await ws.call('POST', '/v1/claims', claimBody)).body.claim_id;
    const c = workspaceStore.claims.get(id)!;
    // Strip every identifier so the engine refuses to run (no signal to compare).
    Object.assign(c, { deceased_person_id: undefined, claimant_person_id: undefined, agent_id: undefined, documents: [], consent_ids: [] });
    const r = await ws.call('POST', `/v1/claims/${id}/checks`, { checks: ['duplicate'] }, { 'x-nahashield-demo-role': 'assessor' });
    assert.equal(r.status, 200);
    const dup = r.body.checks?.find((x: { check_type: string }) => x.check_type === 'duplicate');
    assert.ok(dup, JSON.stringify(r.body).slice(0, 300));
    assert.notEqual(dup.status, 'passed', 'a check that did not run is not a pass');
    assert.equal(c.duplicate_risk_score, null, 'score stays empty');
  } finally { ws.close(); }
});

// ---------- F-11: evidence writes ----------
test('F-11 signed-in Executive and Finance cannot add evidence; investigators can; sample desks unchanged', async () => {
  const s = await serve((a) => {
    a.use((req, _res, next) => {
      const role = req.headers['x-test-signed-in-role'];
      if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { user_id: 'usr_p2', tenant_id: 'ten_p2', role, email: 'p2@synthetic.invalid', name: 'P2' } };
      next();
    });
    a.post('/api/vault/ingest', (req, res) => { if (refuseEvidenceWrite(req, res)) return; res.status(201).json({ ok: true }); });
  });
  try {
    for (const role of ['executive', 'finance', 'compliance', 'insurer_admin', 'nahalabs_support', 'made_up_role']) {
      const r = await s.call('POST', '/api/vault/ingest', { content_base64: 'QQ==' }, { 'x-test-signed-in-role': role });
      assert.equal(r.status, 403, role);
      assert.equal(r.body.error, EVIDENCE_WRITE_REFUSED);
    }
    for (const role of ['assessor', 'claims_manager', 'investigator', 'senior_investigator']) {
      assert.equal((await s.call('POST', '/api/vault/ingest', { content_base64: 'QQ==' }, { 'x-test-signed-in-role': role })).status, 201, role);
    }
    assert.equal((await s.call('POST', '/api/vault/ingest', { content_base64: 'QQ==' })).status, 201, 'not signed in: the existing sample-desk gates apply');
  } finally { s.close(); }
  const fs = await import('node:fs');
  const src = fs.readFileSync('server.ts', 'utf8');
  for (const route of ["app.post('/api/vault/evidence'", "app.post('/api/vault/ingest'"]) {
    const at = src.indexOf(route);
    assert.ok(at > 0, route);
    assert.match(src.slice(at, at + 200), /refuseEvidenceWrite\(req, res\)/, `${route} is gated`);
  }
});

// ---------- F-17: vendor role ----------
test('F-17 an insurer admin cannot create or promote anyone to NahaLabs support', async () => {
  resetIdentityStore(); disableIdentityPersistence();
  const id = await serve((a) => a.use('/api/v1/auth', identityRoutes()));
  try {
    const su = await id.call('POST', '/api/v1/auth/signup', { email: 'admin@p2-synthetic.example', password: 'synthetic pass 9', tenant_name: 'P2 Synthetic Insurer' });
    assert.equal(su.status, 201, JSON.stringify(su.body));
    const auth = { authorization: `Bearer ${su.body.access_token}` };
    const made = await id.call('POST', '/api/v1/auth/users', { email: 'support@p2-synthetic.example', password: 'synthetic pass 9', role: 'nahalabs_support' }, auth);
    assert.equal(made.status, 400);
    assert.equal(made.body.error.code, 'ROLE_UNKNOWN');
    assert.ok(!made.body.error.message.includes('nahalabs_support'), 'the vendor role is not offered');
    const staff = await id.call('POST', '/api/v1/auth/users', { email: 'inv@p2-synthetic.example', password: 'synthetic pass 9', role: 'investigator' }, auth);
    assert.equal(staff.status, 201);
    const promote = await id.call('POST', `/api/v1/auth/users/${staff.body.user.user_id}/role`, { role: 'nahalabs_support' }, auth);
    assert.equal(promote.status, 400);
  } finally { id.close(); resetIdentityStore(); }
});

// ---------- F-13: documents check ----------
test('F-13 documents check fails while a required document is missing, passes once the set is complete', async () => {
  resetWorkspaceStore();
  const ws = await serve((a) => a.use('/v1', workspaceApiRoutes()));
  try {
    const h = { 'x-nahashield-demo-role': 'assessor' };
    const id = (await ws.call('POST', '/v1/claims', claimBody)).body.claim_id;
    const required: string[] = workspaceStore.claims.get(id)!.required_documents;
    assert.ok(required.length >= 2, `funeral claims need several documents: ${required}`);
    const docCheck = async () => (await ws.call('POST', `/v1/claims/${id}/checks`, { checks: ['documents'] }, h)).body.checks[0];
    assert.equal((await docCheck()).status, 'failed', 'no documents');
    // One document only (the Phase 2 repro: claim form only).
    assert.equal((await ws.call('POST', `/v1/claims/${id}/documents`, { document_type: required[0], sha256_hash: 'sha256:' + '1'.repeat(64) }, h)).status, 201);
    const partial = await docCheck();
    assert.equal(partial.status, 'failed', 'one of several required documents is not a pass');
    assert.deepEqual(partial.missing_documents, required.slice(1));
    let n = 2;
    for (const t of required.slice(1)) await ws.call('POST', `/v1/claims/${id}/documents`, { document_type: t, sha256_hash: 'sha256:' + String(n++).repeat(64) }, h);
    assert.equal((await docCheck()).status, 'passed');
  } finally { ws.close(); }
});

// ---------- F-14: lost update ----------
test('F-14 a stale edit is refused with 409 and the audit keeps old and new values', async () => {
  resetWorkspaceStore();
  const ws = await serve((a) => a.use('/v1', workspaceApiRoutes()));
  try {
    const h = { 'x-nahashield-demo-role': 'claims_manager' };
    const id = (await ws.call('POST', '/v1/claims', claimBody)).body.claim_id;
    const read = await ws.call('GET', `/v1/claims/${id}`, undefined, h);
    assert.equal(read.body.version, 1);
    // Two people opened version 1. The first save wins; the second is refused, not silently applied.
    const first = await ws.call('PATCH', `/v1/claims/${id}`, { owner_id: 'usr_first' }, { ...h, 'if-match': '"v1"' });
    assert.equal(first.status, 200);
    assert.equal(first.body.version, 2);
    const second = await ws.call('PATCH', `/v1/claims/${id}`, { owner_id: 'usr_second' }, { ...h, 'if-match': '"v1"' });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'VERSION_CONFLICT');
    assert.equal(second.body.error.current_version, 2);
    assert.equal(workspaceStore.claims.get(id)!.owner_id, 'usr_first', 'the second write changed nothing');
    // Body form works too, and a fresh version is accepted.
    assert.equal((await ws.call('PATCH', `/v1/claims/${id}`, { owner_id: 'usr_second', expected_version: 1 }, h)).status, 409);
    assert.equal((await ws.call('PATCH', `/v1/claims/${id}`, { owner_id: 'usr_second', expected_version: 2 }, h)).status, 200);
    const audit = (await ws.call('GET', `/v1/claims/${id}/audit`, undefined, { 'x-nahashield-demo-role': 'compliance' })).body.items
      .filter((e: { action: string }) => e.action === 'claim.updated');
    assert.equal(audit.length, 2, 'refused writes are not recorded as changes');
    const details = (e: any) => e.details ?? e.metadata ?? e;
    assert.deepEqual(details(audit[0]).changes.owner_id, { from: null, to: 'usr_first' });
    assert.deepEqual(details(audit[1]).changes.owner_id, { from: 'usr_first', to: 'usr_second' });
  } finally { ws.close(); }
});
