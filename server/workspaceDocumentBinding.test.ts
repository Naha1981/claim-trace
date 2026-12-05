// Signed synthetic local HTTP/temp JSON; NOT original-content, legal/court or DB acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachSignedInScope, authSecret, signToken, type AuthUser } from './auth';
import { workspaceApiRoutes, workspaceStore, resetWorkspaceStore, disableWorkspacePersistence, initWorkspacePersistence, persistWorkspaceState, rehydrateWorkspaceState } from './workspaceApi';
type Result = { status: number; body: any };
type Call = (method: string, route: string, body?: unknown, user?: string, tenant?: string, role?: AuthUser['role']) => Promise<Result>;
async function withApi(fn: (call: Call, file: string) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-document-binding-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); let seq = 0;
  const call: Call = async (method, route, body, user = 'SYN-maker', tenant = 'SYN-document-binding-A', role = 'claims_manager') => {
    const actor: AuthUser = { user_id: user, tenant_id: tenant, role, email: 'synthetic@example.invalid' };
    const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(actor, authSecret()), 'idempotency-key': 'SYN-document-binding-' + (++seq) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const hash = 'sha256:' + 'a'.repeat(64);
const evidenceBody = (id: string) => ({ claim_id: id, evidence_type: 'bank_statement', source: 'claimant', evidence_class: 'documented_allegation', hash });
async function claim(call: Call, tenant = 'SYN-document-binding-A') {
  const res = await call('POST', '/claims', { policy_id: 'SYN-document-binding-policy', claim_type: 'funeral', amount_claimed_cents: 10000 }, 'SYN-maker', tenant); assert.equal(res.status, 201); return res.body.claim_id as string;
}
const reload = (file: string) => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };

async function document(call: Call, id: string, sha256_hash: unknown = hash, tenant = 'SYN-document-binding-A') {
  const r = await call('POST', `/claims/${id}/documents`, { document_type: 'bank_statement', sha256_hash }, 'SYN-maker', tenant); assert.equal(r.status, 201); return r.body.document_id as string;
}
const evidenceFor = (call: Call, id: string, document_id: unknown, tenant = 'SYN-document-binding-A') => call('POST', '/evidence', { ...evidenceBody(id), document_id }, 'SYN-maker', tenant);
const proposal = (call: Call, id: string, eid: string) => call('POST', '/adverse-actions', { claim_id: id, action_type: 'hold', reason_code: 'SYN-review', reason_text: 'SYN binding review', evidence_ids: [eid] });

test('supplied document reference must be a bounded nonblank string; null is not omission', () => withApi(async call => {
  const id = await claim(call);
  for (const v of [null, '', ' ', 1, {}, ['SYN-id'], 'x'.repeat(257), 'SYN-\n-id']) assert.equal((await evidenceFor(call, id, v)).status, 400);
}));

test('missing document registration cannot be asserted as an evidence binding', () => withApi(async call => {
  const id = await claim(call); const r = await evidenceFor(call, id, 'SYN-missing'); assert.equal(r.status, 422);
  const audit = (await call('GET', `/claims/${id}/audit`)).body.items; assert.equal(audit.filter((x: any) => x.action === 'claim.evidence_added').length, 0);
}));

test('same-tenant other-claim document cannot bind evidence even when claimed hashes match', () => withApi(async call => {
  const id = await claim(call); const other = await claim(call); const d = await document(call, other);
  assert.equal((await evidenceFor(call, id, d)).status, 422);
}));

test('foreign-tenant and missing document references receive identical generic rejection', () => withApi(async call => {
  const id = await claim(call); const other = await claim(call, 'SYN-document-binding-B'); const d = await document(call, other, hash, 'SYN-document-binding-B');
  for (const v of [d, 'SYN-missing']) { const r = await evidenceFor(call, id, v); assert.equal(r.status, 422); assert.equal(r.body.error.code, 'EVIDENCE_DOCUMENT_REVIEW_REQUIRED'); assert(!r.body.error.message.includes(v)); }
}));

test('legacy document claimed digest must be full SHA256 metadata and equal the evidence claimed digest', () => withApi(async (call, file) => {
  const id = await claim(call);
  for (const h of [null, '', 'sha256:abcd', 'b'.repeat(64), 12]) {
    const d = await document(call, id);
    // Retained malformed metadata is a legacy fixture, no longer accepted by registration.
    (workspaceStore.claims.get(id)!.documents.find(row => row.document_id === d) as any).sha256_hash = h; reload(file);
    assert.equal((await evidenceFor(call, id, d)).status, 422);
  }
}));

test('ambiguous duplicate document IDs fail closed without deleting either legacy row', () => withApi(async (call, file) => {
  const id = await claim(call); const d = await document(call, id); const c = workspaceStore.claims.get(id)!; c.documents.push({ ...c.documents[0] }); reload(file);
  assert.equal((await evidenceFor(call, id, d)).status, 422); assert.equal(workspaceStore.claims.get(id)!.documents.length, 2);
}));

test('legacy evidence document mismatch blocks assessment and linking but remains readable', () => withApi(async (call, file) => {
  const id = await claim(call); const d = await document(call, id); const e = await evidenceFor(call, id, d); assert.equal(e.status, 201);
  workspaceStore.claims.get(id)!.documents[0].sha256_hash = 'b'.repeat(64); reload(file);
  assert.equal((await call('GET', `/evidence/${e.body.evidence_id}`)).status, 200);
  assert.equal((await call('POST', `/evidence/${e.body.evidence_id}/strength`, {})).status, 409);
  assert.equal((await call('POST', `/claims/${id}/evidence-links`, { evidence_id: e.body.evidence_id, link_type: 'supports_review' })).status, 409);
  assert.equal(workspaceStore.claims.get(id)!.documents[0].sha256_hash, 'b'.repeat(64));
}));

test('decision and proposal paths reject stale document bindings without changing claim state', () => withApi(async call => {
  const id = await claim(call); const d = await document(call, id); const e = await evidenceFor(call, id, d); workspaceStore.claims.get(id)!.documents = [];
  assert.equal((await proposal(call, id, e.body.evidence_id)).status, 422);
  for (const decision of ['approve', 'decline', 'reduce']) assert.equal((await call('POST', `/claims/${id}/decision`, { decision, amount_approved_cents: 5000, reason_code: 'SYN-review', evidence_ids: [e.body.evidence_id] })).status, 422);
  assert.equal(workspaceStore.claims.get(id)!.status, 'received');
}));

test('pending adverse approval rechecks document binding after a local snapshot reload', () => withApi(async (call, file) => {
  const id = await claim(call); const d = await document(call, id); const e = await evidenceFor(call, id, d); const a = await proposal(call, id, e.body.evidence_id); assert.equal(a.status, 201);
  workspaceStore.claims.get(id)!.documents[0].sha256_hash = 'sha256:abcd'; reload(file);
  assert.equal((await call('POST', `/adverse-actions/${a.body.adverse_action_id}/approval`, { decision: 'approve' }, 'SYN-checker')).status, 409);
  assert.equal(workspaceStore.claims.get(id)!.status, 'received');
}));

test('appeal outcome cannot cite evidence whose document binding no longer resolves', () => withApi(async call => {
  const id = await claim(call); const d = await document(call, id); const e = await evidenceFor(call, id, d); const a = await proposal(call, id, e.body.evidence_id);
  assert.equal((await call('POST', `/adverse-actions/${a.body.adverse_action_id}/approval`, { decision: 'approve' }, 'SYN-checker')).status, 200);
  const ap = await call('POST', '/appeals', { claim_id: id, adverse_action_id: a.body.adverse_action_id, claimant_id: 'SYN-claimant', appeal_reason: 'SYN-binding-review' }); assert.equal(ap.status, 201);
  workspaceStore.claims.get(id)!.documents = [];
  assert.equal((await call('POST', `/appeals/${ap.body.appeal_id}/decision`, { outcome: 'overturned', evidence_ids: [e.body.evidence_id] }, 'SYN-reviewer')).status, 422);
  assert.equal(workspaceStore.claims.get(id)!.status, 'on_hold');
}));

test('matching full digests accept bare/prefixed uppercase metadata and persist binding without claiming byte verification', () => withApi(async (call, file) => {
  const id = await claim(call); const d = await document(call, id, 'A'.repeat(64));
  const e = await call('POST', '/evidence', { ...evidenceBody(id), hash: 'SHA256:' + 'A'.repeat(64), document_id: d }); assert.equal(e.status, 201); reload(file);
  const stored = await call('GET', `/evidence/${e.body.evidence_id}`); assert.equal(stored.body.document_id, d);
  const score = await call('POST', `/evidence/${e.body.evidence_id}/strength`, {}); assert.equal(score.status, 200); assert.equal(score.body.content_hash_verified, false); assert.equal(score.body.source_authenticated, false); assert.equal(score.body.provenance, 0);
  assert.equal(score.body.document_reference_check, 'same_claim_matching_claimed_digest');
  const audit = (await call('GET', `/claims/${id}/audit`)).body.items;
  assert.equal(audit.find((x: any) => x.action === 'claim.evidence_added').details.document_id, d);
  assert.equal((await proposal(call, id, e.body.evidence_id)).status, 201);
}));

test('omitted document reference remains explicitly metadata-only compatible', () => withApi(async call => {
  const id = await claim(call); const e = await call('POST', '/evidence', evidenceBody(id)); assert.equal(e.status, 201); assert.equal(e.body.document_id, undefined);
  assert.equal((await call('POST', `/evidence/${e.body.evidence_id}/strength`, {})).body.document_reference_check, 'not_supplied');
  assert.equal((await proposal(call, id, e.body.evidence_id)).status, 201);
}));
