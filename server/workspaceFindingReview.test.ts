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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-finding-review-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); let seq = 0;
  const call: Call = async (method, route, body, user = 'SYN-maker', tenant = 'SYN-finding-review-A', role = 'claims_manager') => {
    const actor: AuthUser = { user_id: user, tenant_id: tenant, role, email: 'synthetic@example.invalid' };
    const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method,
      headers: { connection: 'close', 'content-type': 'application/json', ...(user === 'SYN-unsigned' ? {} : { authorization: 'Bearer ' + signToken(actor, authSecret()) }), 'idempotency-key': 'SYN-finding-review-' + (++seq) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
async function claim(call: Call, tenant = 'SYN-finding-review-A') {
  const res = await call('POST', '/claims', { policy_id: 'SYN-finding-review-policy', claim_type: 'funeral', amount_claimed_cents: 10000 }, 'SYN-maker', tenant); assert.equal(res.status, 201); return res.body.claim_id as string;
}
const reload = (file: string) => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };

const input = { outcome: 'needs_source_check', reason: 'SYN original issuing record still required.', evidence_ids: [], acknowledged_unverified: true };
const reviews = (id: string) => `/claims/${id}/document-finding-reviews`;
const review = (id: string, fid: string) => `/claims/${id}/document-findings/${fid}/review`;
async function finding(call: Call, id: string) {
  const r = await call('POST', `/claims/${id}/document-findings`, { serial: { document_label: 'SYN-certificate', serial_number: 'SYN-A', reference_serial_number: 'SYN-B' } }); assert.equal(r.status, 200); return r.body.findings[0].finding_id as string;
}
const readSnapshot = (file: string) => { persistWorkspaceState(file); return JSON.parse(fs.readFileSync(file, 'utf8')); };

test('records a session-bound snapshot review and audit without adjudication or payment', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); const before = structuredClone(workspaceStore.claims.get(id)!);
  const r = await call('POST', review(id, fid), { ...input, reviewed_by: 'SYN-impostor', source_verified: true }); assert.equal(r.status, 201);
  assert.equal(r.body.review.reviewed_by, 'SYN-maker'); assert.equal(r.body.review.source_verified, false); assert.equal(r.body.review.finding_id, fid); assert.deepEqual(r.body.review.finding_snapshot, before.document_findings[0]);
  const c = workspaceStore.claims.get(id)!; assert.equal(c.status, before.status); assert.equal(c.amount_paid_cents, 0); assert.deepEqual(c.document_findings, before.document_findings); assert.equal(c.clock_started_at, before.clock_started_at);
  assert.equal(readSnapshot(file).auditEvents.filter((a: any) => a.action === 'claim.document_finding_reviewed').length, 1);
}));

test('fresh-key exact retry after reload preserves original proof/time and one audit event', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); const first = await call('POST', review(id, fid), input); assert.equal(first.status, 201); reload(file);
  const retry = await call('POST', review(id, fid), input); assert.equal(retry.status, 200); assert.deepEqual(retry.body.review, first.body.review);
  assert.equal(readSnapshot(file).auditEvents.filter((a: any) => a.action === 'claim.document_finding_reviewed').length, 1);
}));

test('completed review cannot be overwritten by another actor, outcome, reason or evidence intent', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id); assert.equal((await call('POST', review(id, fid), input)).status, 201);
  for (const changed of [{ ...input, outcome: 'explained' }, { ...input, reason: 'SYN changed reason' }]) assert.equal((await call('POST', review(id, fid), changed)).status, 409);
  assert.equal((await call('POST', review(id, fid), input, 'SYN-other-reviewer')).status, 409);
}));

test('review input requires supported outcome, reason and explicit unverified acknowledgement', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id);
  for (const b of [{}, { ...input, outcome: 'approve' }, { ...input, reason: '' }, { ...input, reason: 'x'.repeat(2001) }, { ...input, reason: 'SYN\u0000reason' }, { ...input, acknowledged_unverified: 'true' }, { ...input, acknowledged_unverified: false }]) assert.equal((await call('POST', review(id, fid), b)).status, 400);
}));

test('review citations are bounded same-claim usable evidence, not arbitrary references', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id); const other = await claim(call);
  const e = await call('POST', '/evidence', { claim_id: other, evidence_type: 'SYN-note', source: 'claimant', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' }); assert.equal(e.status, 201);
  for (const evidence_ids of [['SYN-missing'], [e.body.evidence_id]]) assert.equal((await call('POST', review(id, fid), { ...input, evidence_ids })).status, 422);
  for (const evidence_ids of [null, ['SYN-repeat', 'SYN-repeat'], Array.from({ length: 257 }, (_, i) => 'SYN-' + i)]) assert.equal((await call('POST', review(id, fid), { ...input, evidence_ids })).status, 400);
}));

test('finding reference must resolve uniquely on the target claim, without cross-claim adoption', () => withApi(async call => {
  const id = await claim(call); const other = await claim(call); const fid = await finding(call, other);
  assert.equal((await call('POST', review(id, fid), input)).status, 404);
  const c = workspaceStore.claims.get(other)!; c.document_findings.push({ ...c.document_findings[0] });
  assert.equal((await call('POST', review(other, fid), input)).status, 409);
}));

test('read-only and summary roles cannot record a review; summary roles cannot read review detail', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id);
  for (const role of ['executive', 'compliance', 'legal', 'beneficiary'] as const) assert.equal((await call('POST', review(id, fid), input, 'SYN-reader', 'SYN-finding-review-A', role)).status, 403);
  assert.equal((await call('GET', reviews(id), undefined, 'SYN-reader', 'SYN-finding-review-A', 'executive')).status, 403);
}));

test('foreign tenant cannot read or record reviews on the target claim', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id);
  assert.equal((await call('POST', review(id, fid), input, 'SYN-foreign', 'SYN-other-tenant')).status, 403);
  assert.equal((await call('GET', reviews(id), undefined, 'SYN-foreign', 'SYN-other-tenant')).status, 403);
}));

test('legacy absent review collection reads as unreviewed without mutating history', () => withApi(async call => {
  const id = await claim(call); await finding(call, id); const c = workspaceStore.claims.get(id)!; const before = structuredClone(c);
  const r = await call('GET', reviews(id)); assert.equal(r.status, 200); assert.equal(r.body.items[0].review, null); assert.equal(r.body.items[0].review_state, 'not_reviewed'); assert.deepEqual(c, before);
}));

test('source changes retain original review and surface a conflict rather than silently rebinding', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); const first = await call('POST', review(id, fid), input); assert.equal(first.status, 201);
  workspaceStore.claims.get(id)!.document_findings[0].summary = 'SYN changed source description'; reload(file);
  const r = await call('GET', reviews(id)); assert.equal(r.status, 200); assert.equal(r.body.items[0].review_state, 'source_changed'); assert.deepEqual(r.body.items[0].review, first.body.review);
  assert.equal((await call('POST', review(id, fid), input)).status, 409);
}));

test('tampered review snapshot/hash and duplicate review history are held without auto-repair', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); assert.equal((await call('POST', review(id, fid), input)).status, 201);
  const original = readSnapshot(file);
  for (const kind of ['hash', 'duplicate']) {
    const snap = structuredClone(original); const rows = snap.claims[0].document_finding_reviews;
    if (kind === 'hash') rows[0].finding_snapshot.summary = 'SYN unreviewed alteration'; else rows.push({ ...rows[0] });
    fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
    assert.equal((await call('GET', reviews(id))).status, 409); assert.equal((await call('POST', review(id, fid), input)).status, 409);
    assert.deepEqual(readSnapshot(file).claims[0].document_finding_reviews, rows);
  }
}));

test('a valid cited review retains original citation list and rejects changed citations on retry', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id);
  const e = await call('POST', '/evidence', { claim_id: id, evidence_type: 'SYN-note', source: 'claimant', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' }); assert.equal(e.status, 201);
  const r = await call('POST', review(id, fid), { ...input, evidence_ids: [e.body.evidence_id], outcome: 'explained' }); assert.equal(r.status, 201); assert.deepEqual(r.body.review.evidence_ids, [e.body.evidence_id]);
  assert.equal((await call('POST', review(id, fid), { ...input, outcome: 'explained' })).status, 409);
}));

test('unsigned/sample headers cannot record or read the signed review workflow', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id);
  assert.equal((await call('GET', reviews(id), undefined, 'SYN-unsigned')).status, 401);
  assert.equal((await call('POST', review(id, fid), input, 'SYN-unsigned')).status, 401);
}));

test('UI review permission is derived from signed server capability, not a role dropdown', () => withApi(async call => {
  const id = await claim(call); await finding(call, id);
  const legal = await call('GET', reviews(id), undefined, 'SYN-legal', 'SYN-finding-review-A', 'legal'); assert.equal(legal.status, 200); assert.equal(legal.body.can_record_review, false);
  const writer = await call('GET', reviews(id)); assert.equal(writer.status, 200); assert.equal(writer.body.can_record_review, true);
}));

test('orphaned review history remains retained and held instead of disappearing from the report', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); assert.equal((await call('POST', review(id, fid), input)).status, 201);
  workspaceStore.claims.get(id)!.document_findings = []; reload(file);
  assert.equal((await call('GET', reviews(id))).status, 409); assert.equal(readSnapshot(file).claims[0].document_finding_reviews.length, 1);
}));
