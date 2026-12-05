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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-evidence-safety-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); let seq = 0;
  const call: Call = async (method, route, body, user = 'SYN-maker', tenant = 'SYN-evidence-A', role = 'claims_manager') => {
    const actor: AuthUser = { user_id: user, tenant_id: tenant, role, email: 'synthetic@example.invalid' };
    const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(actor, authSecret()), 'idempotency-key': 'SYN-evidence-' + (++seq) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const hash = 'sha256:' + 'a'.repeat(64);
const evidenceBody = (id: string) => ({ claim_id: id, evidence_type: 'bank_statement', source: 'claimant', evidence_class: 'documented_allegation', hash });
async function claim(call: Call, tenant = 'SYN-evidence-A') {
  const res = await call('POST', '/claims', { policy_id: 'SYN-evidence-policy', claim_type: 'funeral', amount_claimed_cents: 10000 }, 'SYN-maker', tenant); assert.equal(res.status, 201); return res.body.claim_id as string;
}
async function add(call: Call, id: string, tenant = 'SYN-evidence-A') {
  const res = await call('POST', '/evidence', evidenceBody(id), 'SYN-maker', tenant); assert.equal(res.status, 201); return res.body.evidence_id as string;
}
const propose = (call: Call, id: string, ids: unknown) => call('POST', '/adverse-actions', { claim_id: id, action_type: 'hold', reason_code: 'SYN-review', reason_text: 'SYN sources require review', evidence_ids: ids });
const reload = (file: string) => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };

test('new evidence rejects truncated, unprefixed, nonhex and wrong-type SHA256 claims', () => withApi(async call => {
  const id = await claim(call);
  for (const h of ['sha256:abcd', 'sha256:' + 'a'.repeat(63), 'sha256:' + 'a'.repeat(65), 'sha256:' + 'g'.repeat(64), 'a'.repeat(64), 123]) assert.equal((await call('POST', '/evidence', { ...evidenceBody(id), hash: h })).status, 400);
}));

test('evidence classification rejects inherited object-property names', () => withApi(async call => {
  const id = await claim(call);
  for (const cls of ['constructor', '__proto__', { name: 'verified_fact' }]) assert.equal((await call('POST', '/evidence', { ...evidenceBody(id), evidence_class: cls })).status, 400);
}));

test('same-tenant evidence cannot be linked to a different claim', () => withApi(async call => {
  const a = await claim(call); const b = await claim(call); const e = await add(call, a);
  assert.equal((await call('POST', `/claims/${b}/evidence-links`, { evidence_id: e, link_type: 'supports_indicator' })).status, 422);
  assert.equal(workspaceStore.claims.get(b)!.evidence_links.length, 0);
}));

test('exact fresh-key link retry after reload preserves one link and one link audit event', () => withApi(async (call, file) => {
  const id = await claim(call); const e = await add(call, id); const body = { evidence_id: e, link_type: 'supports_review' };
  const first = await call('POST', `/claims/${id}/evidence-links`, body); assert.equal(first.status, 201); reload(file);
  const retry = await call('POST', `/claims/${id}/evidence-links`, body); assert.equal(retry.status, 200); assert.deepEqual(retry.body, first.body);
  assert.equal(workspaceStore.claims.get(id)!.evidence_links.length, 1);
  const audit = (await call('GET', `/claims/${id}/audit`)).body.items; assert.equal(audit.filter((e: any) => e.action === 'claim.evidence_linked').length, 1);
}));

test('multiple annotations and retained legacy duplicate links cannot inflate the strength score', () => withApi(async (call, file) => {
  const id = await claim(call); const e = await add(call, id); const route = `/evidence/${e}/strength`;
  await call('POST', `/claims/${id}/evidence-links`, { evidence_id: e, link_type: 'supports_review' });
  const first = await call('POST', route, {}); assert.equal(first.status, 200);
  await call('POST', `/claims/${id}/evidence-links`, { evidence_id: e, link_type: 'context' });
  workspaceStore.claims.get(id)!.evidence_links.push({ evidence_id: e, link_type: 'supports_review' }); reload(file);
  const again = await call('POST', route, {}); assert.equal(again.status, 200); assert.equal(again.body.corroboration, first.body.corroboration);
  assert.equal(again.body.evidence_strength_score, first.body.evidence_strength_score); assert.equal(workspaceStore.claims.get(id)!.evidence_links.length, 3, 'History retained, not silently deduplicated');
}));

test('optional indicator reference must belong to the linked claim', () => withApi(async call => {
  const id = await claim(call); const e = await add(call, id);
  assert.equal((await call('POST', `/claims/${id}/evidence-links`, { evidence_id: e, link_type: 'supports_indicator', indicator_id: 'SYN-foreign-or-missing' })).status, 422);
  assert.equal(workspaceStore.claims.get(id)!.evidence_links.length, 0);
}));

test('both adverse proposal entry points reject missing/foreign-claim evidence references', () => withApi(async call => {
  const a = await claim(call); const b = await claim(call); const e = await add(call, b);
  for (const ids of [['SYN-missing'], [e]]) {
    assert.equal((await propose(call, a, ids)).status, 422);
    assert.equal((await call('POST', `/claims/${a}/decision`, { decision: 'decline', reason_code: 'SYN', evidence_ids: ids })).status, 422);
  }
  assert.equal(workspaceStore.claims.get(a)!.status, 'received');
}));

test('citation shape/duplicates/capacity are bounded rather than silently coerced or ignored', () => withApi(async call => {
  const id = await claim(call); const e = await add(call, id);
  for (const ids of [null, 'SYN-id', {}, [e, e], [1], Array.from({ length: 257 }, (_, i) => `SYN-${i}`)]) assert.equal((await propose(call, id, ids)).status, 400);
}));

test('direct approval cannot silently ignore invalid evidence citations', () => withApi(async call => {
  const id = await claim(call);
  assert.equal((await call('POST', `/claims/${id}/decision`, { decision: 'approve', reason_code: 'SYN', evidence_ids: ['SYN-missing'] })).status, 422);
  assert.equal(workspaceStore.claims.get(id)!.status, 'received');
}));

test('pending legacy proposal is rechecked against its evidence before approval, without repairing history', () => withApi(async (call, file) => {
  const id = await claim(call); const e = await add(call, id); const a = await propose(call, id, [e]); assert.equal(a.status, 201);
  persistWorkspaceState(file); const snap = JSON.parse(fs.readFileSync(file, 'utf8')); snap.evidence[0].claim_id = 'SYN-wrong-parent'; fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('POST', `/adverse-actions/${a.body.adverse_action_id}/approval`, { decision: 'approve' }, 'SYN-checker')).status, 409);
  assert.equal(workspaceStore.claims.get(id)!.status, 'received');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).evidence[0].claim_id, 'SYN-wrong-parent');
}));

test('appeal outcome must validate and retain the reviewer evidence citations', () => withApi(async (call, file) => {
  const id = await claim(call); const other = await claim(call); const e = await add(call, id); const wrong = await add(call, other);
  const a = await propose(call, id, [e]); await call('POST', `/adverse-actions/${a.body.adverse_action_id}/approval`, { decision: 'approve' }, 'SYN-checker');
  const ap = await call('POST', '/appeals', { claim_id: id, adverse_action_id: a.body.adverse_action_id, claimant_id: 'SYN-claimant', appeal_reason: 'SYN-source-correction' }); const route = `/appeals/${ap.body.appeal_id}/decision`;
  assert.equal((await call('POST', route, { outcome: 'overturned', evidence_ids: [wrong] }, 'SYN-reviewer')).status, 422);
  const valid = await call('POST', route, { outcome: 'overturned', evidence_ids: [e] }, 'SYN-reviewer'); assert.equal(valid.status, 200); assert.deepEqual(valid.body.decision.evidence_ids, [e]);
  reload(file); const retry = await call('POST', route, { outcome: 'overturned', evidence_ids: [e] }, 'SYN-reviewer'); assert.equal(retry.status, 200); assert.deepEqual(retry.body.decision, valid.body.decision);
  assert.equal((await call('POST', route, { outcome: 'overturned', evidence_ids: [] }, 'SYN-reviewer')).status, 409);
}));

test('legacy malformed evidence hash can be read for review but cannot be scored or newly linked', () => withApi(async (call, file) => {
  const id = await claim(call); const e = await add(call, id); persistWorkspaceState(file); const snap = JSON.parse(fs.readFileSync(file, 'utf8')); snap.evidence[0].hash = 'sha256:abcd'; fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('GET', `/evidence/${e}`)).status, 200);
  assert.equal((await call('POST', `/evidence/${e}/strength`, {})).status, 409);
  assert.equal((await call('POST', `/claims/${id}/evidence-links`, { evidence_id: e, link_type: 'supports_review' })).status, 409);
  assert.equal(workspaceStore.claims.get(id)!.evidence_strength_score, null);
}));

test('metadata heuristic explicitly does not authenticate content/source or authorise an adverse action', () => withApi(async call => {
  const id = await claim(call); const e = await add(call, id);
  const res = await call('POST', `/evidence/${e}/strength`, {}); assert.equal(res.status, 200);
  assert.equal(res.body.provenance, 0); assert.equal(res.body.provenance_basis, 'not_verified_no_points_awarded'); assert.equal(res.body.content_hash_verified, false); assert.equal(res.body.source_authenticated, false); assert.equal(res.body.automatic_adverse_action, false); assert.equal(res.body.human_review_required, true);
}));

test('source-property names cannot create NaN strength and caller labels remain unauthenticated', () => withApi(async call => {
  const id = await claim(call);
  const res = await call('POST', '/evidence', { ...evidenceBody(id), source: 'constructor' }); assert.equal(res.status, 201);
  const score = await call('POST', `/evidence/${res.body.evidence_id}/strength`, {}); assert.equal(score.status, 200);
  assert(Number.isFinite(score.body.evidence_strength_score)); assert.equal(score.body.source_reliability, 50); assert.equal(score.body.source_authenticated, false);
}));

test('repeated document metadata rows do not count as additional documents in the heuristic', () => withApi(async call => {
  const id = await claim(call); const e = await add(call, id); const c = workspaceStore.claims.get(id)!;
  const document = { document_id: 'SYN-doc', document_type: 'SYN-source' }; c.documents.push(document);
  const first = await call('POST', `/evidence/${e}/strength`, {});
  c.documents.push({ ...document });
  const retry = await call('POST', `/evidence/${e}/strength`, {}); assert.equal(retry.body.corroboration, first.body.corroboration);
  assert.equal(c.documents.length, 2, 'Legacy rows are not removed');
}));

test('summary/limited roles cannot mutate the evidence assessment', () => withApi(async call => {
  const id = await claim(call); const e = await add(call, id);
  for (const role of ['executive', 'beneficiary'] as const) assert.equal((await call('POST', `/evidence/${e}/strength`, {}, 'SYN-viewer', 'SYN-evidence-A', role)).status, 403);
  assert.equal(workspaceStore.claims.get(id)!.evidence_strength_score, null);
}));

test('unknown or foreign-tenant evidence produces a generic citation rejection without foreign IDs', () => withApi(async call => {
  const id = await claim(call); const other = await claim(call, 'SYN-evidence-B'); const e = await add(call, other, 'SYN-evidence-B');
  for (const value of ['SYN-missing', e]) {
    const res = await propose(call, id, [value]); assert.equal(res.status, 422); assert.equal(res.body.evidence_id, undefined); assert(!JSON.stringify(res.body).includes(value));
  }
}));

test('valid direct decision citations are retained in the local audit without verifying originals', () => withApi(async call => {
  const id = await claim(call); const e = await add(call, id);
  const res = await call('POST', `/claims/${id}/decision`, { decision: 'approve', reason_code: 'SYN-source-review', evidence_ids: [e] }); assert.equal(res.status, 200);
  const events = (await call('GET', `/claims/${id}/audit`)).body.items;
  assert.deepEqual(events.find((a: any) => a.action === 'claim.decision.approved').details.evidence_ids, [e]);
  assert.equal(workspaceStore.claims.get(id)!.amount_paid_cents, 0);
}));
