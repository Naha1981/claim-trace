// Signed synthetic local HTTP/temp JSON; NOT original-content, legal/court or DB acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { attachSignedInScope, authSecret, signToken, type AuthUser } from './auth';
import { workspaceApiRoutes, workspaceStore, resetWorkspaceStore, disableWorkspacePersistence, initWorkspacePersistence, persistWorkspaceState, rehydrateWorkspaceState } from './workspaceApi';
type Result = { status: number; body: any; cacheControl: string | null };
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
    return { status: res.status, body: await res.json(), cacheControl: res.headers.get('cache-control') };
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
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('POST', review(id, fid), input, 'SYN-foreign', 'SYN-other-tenant')).status, 404);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('GET', reviews(id), undefined, 'SYN-foreign', 'SYN-other-tenant')).status, 404);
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

const worksheet = (id: string) => `/claims/${id}/document-finding-worksheet`;
test('worksheet is a signed read-only draft with complete counts and retained review proof', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); await call('POST', review(id, fid), input);
  await finding(call, id); const before = readSnapshot(file);
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200);
  assert.equal(r.cacheControl, 'no-store'); assert.equal(r.body.status, 'draft_only'); assert.equal(r.body.schema_version, 1); assert.equal(r.body.claim_id, id); assert.equal(r.body.prepared_by, 'SYN-maker');
  assert.deepEqual(r.body.counts, { findings: 2, not_reviewed: 1, recorded: 1, source_changed: 0, unavailable_citations: 0 });
  assert.equal(r.body.items[0].review.reason, input.reason); assert.equal(r.body.items[0].review.finding_snapshot.finding_id, fid);
  assert.equal(r.body.source_verified, false); assert.equal(r.body.final_report, false); assert.equal(r.body.automatic_adverse_action, false);
  assert(r.body.limitations.length >= 4); assert.deepEqual(readSnapshot(file), before);
}));

test('worksheet preserves source-change conflict and original review rather than silently rebinding', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id); const saved = await call('POST', review(id, fid), input);
  workspaceStore.claims.get(id)!.document_findings[0].summary = 'SYN current changed description';
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200); assert.equal(r.body.counts.source_changed, 1);
  assert.equal(r.body.items[0].review_state, 'source_changed'); assert.deepEqual(r.body.items[0].review, saved.body.review);
  assert.equal(r.body.items[0].finding.summary, 'SYN current changed description');
}));

test('worksheet citations expose only available same-claim metadata and never private storage references', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id);
  const e = await call('POST', '/evidence', { claim_id: id, evidence_type: 'SYN-note', source: 'claimant', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation', description: 'SYN private description' });
  await call('POST', review(id, fid), { ...input, evidence_ids: [e.body.evidence_id] });
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200);
  assert.deepEqual(r.body.items[0].citations, [{ evidence_id: e.body.evidence_id, availability: 'available_metadata', comparison: 'unchanged_metadata', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation', review_metadata: { evidence_id: e.body.evidence_id, hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' } }]);
  assert(!JSON.stringify(r.body).includes('SYN private description'));
}));

test('missing, foreign or damaged citations stay referenced but disclose no replacement metadata', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id);
  const e = await call('POST', '/evidence', { claim_id: id, evidence_type: 'SYN-note', source: 'claimant', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' });
  await call('POST', review(id, fid), { ...input, evidence_ids: [e.body.evidence_id] });
  const original = readSnapshot(file);
  for (const mode of ['foreign', 'other_claim', 'wrong_id', 'damaged', 'missing']) {
    const snap = structuredClone(original);
    if (mode === 'foreign') { snap.evidence[0].tenant_id = 'SYN-foreign'; snap.evidence[0].hash = 'sha256:' + 'b'.repeat(64); }
    if (mode === 'other_claim') snap.evidence[0].claim_id = 'SYN-other-claim';
    if (mode === 'wrong_id') snap.evidence[0].evidence_id = 'SYN-other-id';
    if (mode === 'damaged') snap.evidence[0].hash = 'bad';
    if (mode === 'missing') snap.evidence = [];
    fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
    const r = await call('GET', worksheet(id)); assert.equal(r.status, 200); assert.equal(r.body.counts.unavailable_citations, 1);
    assert.deepEqual(r.body.items[0].citations, [{ evidence_id: e.body.evidence_id, availability: 'unavailable', comparison: 'unavailable', review_metadata: { evidence_id: e.body.evidence_id, hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' } }]);
    assert.deepEqual(r.body.items[0].review.evidence_ids, [e.body.evidence_id]);
  }
}));

test('worksheet rejects unsigned, foreign-tenant and summary-only access; full read-only role can prepare', () => withApi(async call => {
  const id = await claim(call); await finding(call, id);
  assert.equal((await call('GET', worksheet(id), undefined, 'SYN-unsigned')).status, 401);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('GET', worksheet(id), undefined, 'SYN-foreign', 'SYN-other')).status, 404);
  assert.equal((await call('GET', worksheet(id), undefined, 'SYN-exec', 'SYN-finding-review-A', 'executive')).status, 403);
  const legal = await call('GET', worksheet(id), undefined, 'SYN-legal', 'SYN-finding-review-A', 'legal'); assert.equal(legal.status, 200); assert.equal(legal.body.prepared_by, 'SYN-legal');
}));

test('worksheet holds malformed or orphaned retained history without repairing source state', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); await call('POST', review(id, fid), input);
  workspaceStore.claims.get(id)!.document_findings = []; const before = readSnapshot(file);
  assert.equal((await call('GET', worksheet(id))).status, 409); assert.deepEqual(readSnapshot(file), before);
}));

test('empty worksheet explicitly counts zero without certifying document authenticity', () => withApi(async call => {
  const id = await claim(call); const r = await call('GET', worksheet(id)); assert.equal(r.status, 200);
  assert.deepEqual(r.body.items, []); assert.equal(r.body.counts.findings, 0); assert.equal(r.body.source_verified, false); assert.equal(r.body.final_report, false);
}));

test('worksheet rejects oversized dossiers instead of truncating findings', () => withApi(async call => {
  const id = await claim(call); await finding(call, id); const c = workspaceStore.claims.get(id)!;
  c.document_findings = Array.from({ length: 257 }, (_, i) => ({ ...c.document_findings[0], finding_id: `SYN-${i}` }));
  const before = structuredClone(c); const r = await call('GET', worksheet(id)); assert.equal(r.status, 413); assert.deepEqual(c, before);
}));


test('worksheet refuses a complete payload above four MiB without truncating or mutating findings', () => withApi(async call => {
  const id = await claim(call); await finding(call, id); const c = workspaceStore.claims.get(id)!;
  c.document_findings[0].details = { synthetic_padding: 'x'.repeat(4 * 1024 * 1024) };
  const before = structuredClone(c); const r = await call('GET', worksheet(id)); assert.equal(r.status, 413); assert.deepEqual(c, before);
}));


test('worksheet citation occurrence bound accepts 1024 and refuses 1025 without dropping references', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); await call('POST', review(id, fid), input);
  const snap = readSnapshot(file); const c = snap.claims[0]; const original = c.document_finding_reviews[0];
  delete original.citation_snapshots; // Capacity fixture intentionally represents legacy reviews without captured metadata.
  const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
  c.document_findings = Array.from({ length: 5 }, (_, i) => ({ ...c.document_findings[0], finding_id: `SYN-cap-${i}` }));
  c.document_finding_reviews = c.document_findings.map((f: any, i: number) => {
    const { receipt_sha256: _old, ...base } = original;
    const receipt = { ...base, review_id: `SYN-review-${i}`, finding_id: f.finding_id, finding_snapshot: f, finding_sha256: hash(f), evidence_ids: Array.from({ length: 205 }, (_, n) => `SYN-cite-${n}`) };
    return { ...receipt, receipt_sha256: hash(receipt) };
  });
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('GET', worksheet(id))).status, 413);
  const last = c.document_finding_reviews[4]; last.evidence_ids.pop(); const { receipt_sha256: _old, ...receipt } = last; last.receipt_sha256 = hash(receipt);
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200); assert.equal(r.body.counts.unavailable_citations, 1024); assert.equal(r.body.items.length, 5);
}));

async function citedFinding(call: Call) {
  const id = await claim(call); const fid = await finding(call, id);
  const e = await call('POST', '/evidence', { claim_id: id, evidence_type: 'SYN-note', source: 'claimant', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation', description: 'SYN excluded description' }); assert.equal(e.status, 201);
  const body = { ...input, evidence_ids: [e.body.evidence_id], citation_snapshots: [{ evidence_id: 'SYN-forged', hash: 'bad' }] };
  const recorded = await call('POST', review(id, fid), body); assert.equal(recorded.status, 201);
  return { id, fid, eid: e.body.evidence_id as string, body, recorded };
}

test('new review captures server-owned minimal citation metadata, not caller snapshots', () => withApi(async call => {
  const { id, eid, recorded } = await citedFinding(call);
  const expected = [{ evidence_id: eid, hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' }];
  assert.deepEqual(recorded.body.review.citation_snapshots, expected);
  assert(!JSON.stringify(recorded.body.review).includes('SYN excluded description'));
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200);
  assert.equal(r.body.items[0].citations[0].comparison, 'unchanged_metadata'); assert.deepEqual(r.body.items[0].citations[0].review_metadata, expected[0]);
}));

test('changed usable citation metadata retains review-time proof and exact retry after reload', () => withApi(async (call, file) => {
  const { id, fid, body, recorded } = await citedFinding(call); const snap = readSnapshot(file);
  snap.evidence[0].hash = 'sha256:' + 'b'.repeat(64); snap.evidence[0].evidence_class = 'inference';
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200); const c = r.body.items[0].citations[0];
  assert.equal(c.comparison, 'metadata_changed'); assert.equal(c.hash, snap.evidence[0].hash); assert.equal(c.review_metadata.hash, 'sha256:' + 'a'.repeat(64));
  const retry = await call('POST', review(id, fid), body); assert.equal(retry.status, 200); assert.deepEqual(retry.body.review, recorded.body.review);
  assert.equal(readSnapshot(file).auditEvents.filter((a: any) => a.action === 'claim.document_finding_reviewed').length, 1);
}));

test('legacy review remains byte-equivalent with explicit uncaptured citation state, never backfilled', () => withApi(async (call, file) => {
  const { id } = await citedFinding(call); const snap = readSnapshot(file); const row = snap.claims[0].document_finding_reviews[0];
  delete row.citation_snapshots; const { receipt_sha256: _old, ...receipt } = row; row.receipt_sha256 = createHash('sha256').update(JSON.stringify(receipt)).digest('hex');
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file); const before = readSnapshot(file);
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200); assert.equal(r.body.items[0].citations[0].comparison, 'not_captured');
  assert.equal(r.body.items[0].citations[0].review_metadata, undefined); assert.deepEqual(r.body.items[0].review, row); assert.deepEqual(readSnapshot(file), before);
}));

test('unavailable or foreign current citations retain only historical same-claim metadata without foreign replacement', () => withApi(async (call, file) => {
  const { id } = await citedFinding(call); const snap = readSnapshot(file);
  snap.evidence[0].tenant_id = 'SYN-foreign'; snap.evidence[0].hash = 'sha256:' + 'b'.repeat(64);
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200); const c = r.body.items[0].citations[0];
  assert.equal(c.comparison, 'unavailable'); assert.equal(c.hash, undefined); assert.equal(c.review_metadata.hash, 'sha256:' + 'a'.repeat(64)); assert(!JSON.stringify(c).includes('b'.repeat(64)));
}));

test('malformed, reordered or tampered citation snapshots are held even with recomputed outer receipt', () => withApi(async (call, file) => {
  const { id } = await citedFinding(call); const original = readSnapshot(file);
  for (const value of [null, [], [{ evidence_id: 'SYN-other', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'inference' }], [{ evidence_id: original.evidence[0].evidence_id, hash: 'bad', evidence_class: 'inference' }], [{ evidence_id: original.evidence[0].evidence_id, hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'inference', storage_reference: 'SYN-forbidden-field' }]]) {
    const snap = structuredClone(original); const row = snap.claims[0].document_finding_reviews[0]; row.citation_snapshots = value;
    const { receipt_sha256: _old, ...receipt } = row; row.receipt_sha256 = createHash('sha256').update(JSON.stringify(receipt)).digest('hex');
    fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file); const before = readSnapshot(file);
    assert.equal((await call('GET', worksheet(id))).status, 409); assert.equal((await call('GET', reviews(id))).status, 409); assert.deepEqual(readSnapshot(file), before);
  }
}));

test('snapshot metadata mutation without matching receipt is held without history repair', () => withApi(async (call, file) => {
  const { id, fid, recorded } = await citedFinding(call); const snap = readSnapshot(file);
  const row = snap.claims[0].document_finding_reviews[0]; row.citation_snapshots[0].hash = 'sha256:' + 'd'.repeat(64);
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('GET', reviews(id))).status, 409); assert.equal((await call('POST', review(id, fid), input)).status, 409);
  assert.notDeepEqual(readSnapshot(file).claims[0].document_finding_reviews[0], recorded.body.review);
}));

test('captured registered-document reference remains fixed when current evidence binding changes', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); const digest = 'sha256:' + 'a'.repeat(64);
  const d = await call('POST', `/claims/${id}/documents`, { document_type: 'SYN-note', sha256_hash: digest }); assert.equal(d.status, 201);
  const documentId = workspaceStore.claims.get(id)!.documents.at(-1)!.document_id;
  const e = await call('POST', '/evidence', { claim_id: id, evidence_type: 'SYN-note', source: 'claimant', hash: digest, evidence_class: 'documented_allegation', document_id: documentId }); assert.equal(e.status, 201);
  const saved = await call('POST', review(id, fid), { ...input, evidence_ids: [e.body.evidence_id] }); assert.equal(saved.status, 201); assert.equal(saved.body.review.citation_snapshots[0].document_id, documentId);
  const snap = readSnapshot(file); delete snap.evidence[0].document_id;
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200); assert.equal(r.body.items[0].citations[0].comparison, 'metadata_changed'); assert.equal(r.body.items[0].citations[0].review_metadata.document_id, documentId);
}));

test('hash case-only change is not a false metadata-change warning and empty citation snapshot is explicit', () => withApi(async (call, file) => {
  const { id } = await citedFinding(call); const snap = readSnapshot(file); snap.evidence[0].hash = snap.evidence[0].hash.toUpperCase();
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const r = await call('GET', worksheet(id)); assert.equal(r.status, 200); assert.equal(r.body.items[0].citations[0].comparison, 'unchanged_metadata');
  const other = await claim(call); const fid = await finding(call, other); const saved = await call('POST', review(other, fid), input); assert.equal(saved.status, 201); assert.deepEqual(saved.body.review.citation_snapshots, []);
}));

test('review captures citation order and refuses reordered snapshot metadata even with recomputed receipt', () => withApi(async (call, file) => {
  const id = await claim(call); const fid = await finding(call, id); const ids: string[] = [];
  for (const letter of ['a', 'b']) {
    const e = await call('POST', '/evidence', { claim_id: id, evidence_type: 'SYN-note', source: 'claimant', hash: 'sha256:' + letter.repeat(64), evidence_class: 'inference' }); assert.equal(e.status, 201); ids.push(e.body.evidence_id);
  }
  const recorded = await call('POST', review(id, fid), { ...input, evidence_ids: ids }); assert.equal(recorded.status, 201); assert.deepEqual(recorded.body.review.citation_snapshots.map((c: any) => c.evidence_id), ids);
  const snap = readSnapshot(file); const row = snap.claims[0].document_finding_reviews[0]; row.citation_snapshots.reverse();
  const { receipt_sha256: _old, ...receipt } = row; row.receipt_sha256 = createHash('sha256').update(JSON.stringify(receipt)).digest('hex');
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file); const before = readSnapshot(file);
  assert.equal((await call('GET', worksheet(id))).status, 409); assert.deepEqual(readSnapshot(file), before);
}));

const secondReview = (id: string, fid: string) => `/claims/${id}/document-findings/${fid}/second-review`;
const secondInput = { outcome: 'agree_with_review', reason: 'SYN independently considered the retained reason and limitations.', acknowledged_unverified: true };
test('independent second review binds signed actor and original receipt without altering first review or claim', () => withApi(async (call, file) => {
  const { id, fid, recorded } = await citedFinding(call); const before = structuredClone(workspaceStore.claims.get(id)!);
  const r = await call('POST', secondReview(id, fid), { ...secondInput, reviewed_by: 'SYN-forged', source_verified: true }, 'SYN-checker'); assert.equal(r.status, 201);
  assert.equal(r.body.second_review.reviewed_by, 'SYN-checker'); assert.equal(r.body.second_review.review_receipt_sha256, recorded.body.review.receipt_sha256); assert.equal(r.body.second_review.source_verified, false);
  const c = workspaceStore.claims.get(id)!; assert.deepEqual(c.document_finding_reviews, before.document_finding_reviews); assert.equal(c.status, before.status); assert.equal(c.amount_paid_cents, before.amount_paid_cents); assert.equal(c.clock_status, before.clock_status);
  const get = await call('GET', reviews(id)); assert.deepEqual(get.body.items[0].second_review, r.body.second_review);
  const sheet = await call('GET', worksheet(id)); assert.deepEqual(sheet.body.items[0].second_review, r.body.second_review);
  assert.equal(readSnapshot(file).auditEvents.filter((a: any) => a.action === 'claim.document_finding_second_reviewed').length, 1);
}));

test('original reviewer cannot self-check and unsigned, foreign, summary or read-only subjects cannot write second review', () => withApi(async call => {
  const { id, fid } = await citedFinding(call);
  for (const args of [['SYN-maker', 'SYN-finding-review-A', 'claims_manager'], ['SYN-unsigned', 'SYN-finding-review-A', 'claims_manager'], ['SYN-checker', 'SYN-foreign', 'claims_manager'], ['SYN-checker', 'SYN-finding-review-A', 'executive'], ['SYN-checker', 'SYN-finding-review-A', 'legal']] as const) {
    // Phase 2 F-09: the foreign subject gets 404 (no existence signal); same-tenant refusals stay 401/403.
    const r = await call('POST', secondReview(id, fid), secondInput, ...args); assert(args[1] === 'SYN-foreign' ? r.status === 404 : [401, 403].includes(r.status), `${args.join('/')}: ${r.status}`);
  }
}));

test('second review exact retry survives reload, while changed actor, reason or outcome cannot overwrite it', () => withApi(async (call, file) => {
  const { id, fid } = await citedFinding(call); const saved = await call('POST', secondReview(id, fid), secondInput, 'SYN-checker'); assert.equal(saved.status, 201); reload(file);
  const retry = await call('POST', secondReview(id, fid), secondInput, 'SYN-checker'); assert.equal(retry.status, 200); assert.deepEqual(retry.body.second_review, saved.body.second_review);
  for (const body of [{ ...secondInput, reason: 'SYN changed intent' }, { ...secondInput, outcome: 'request_reconciliation' }]) assert.equal((await call('POST', secondReview(id, fid), body, 'SYN-checker')).status, 409);
  assert.equal((await call('POST', secondReview(id, fid), secondInput, 'SYN-third')).status, 409);
  assert.equal(readSnapshot(file).auditEvents.filter((a: any) => a.action === 'claim.document_finding_second_reviewed').length, 1);
}));

test('second review requires original review, bounded reason, explicit acknowledgement and supported outcome', () => withApi(async call => {
  const id = await claim(call); const fid = await finding(call, id);
  assert.equal((await call('POST', secondReview(id, fid), secondInput, 'SYN-checker')).status, 409);
  await call('POST', review(id, fid), input);
  for (const b of [{}, { ...secondInput, outcome: 'approve' }, { ...secondInput, reason: '' }, { ...secondInput, reason: 'x'.repeat(2001) }, { ...secondInput, acknowledged_unverified: false }]) assert.equal((await call('POST', secondReview(id, fid), b, 'SYN-checker')).status, 400);
  const r = await call('POST', secondReview(id, fid), { ...secondInput, outcome: 'request_reconciliation' }, 'SYN-checker'); assert.equal(r.status, 201);
  assert.equal(r.body.second_review.outcome, 'request_reconciliation'); assert.equal(workspaceStore.claims.get(id)!.status, 'received');
}));

test('changed finding, changed citation or missing review-time metadata holds new second-review recording', () => withApi(async (call, file) => {
  const { id, fid } = await citedFinding(call); const original = readSnapshot(file);
  for (const mode of ['finding', 'citation', 'legacy']) {
    const snap = structuredClone(original);
    if (mode === 'finding') snap.claims[0].document_findings[0].summary = 'SYN changed source';
    if (mode === 'citation') snap.evidence[0].hash = 'sha256:' + 'b'.repeat(64);
    if (mode === 'legacy') { const row = snap.claims[0].document_finding_reviews[0]; delete row.citation_snapshots; const { receipt_sha256: _old, ...receipt } = row; row.receipt_sha256 = createHash('sha256').update(JSON.stringify(receipt)).digest('hex'); }
    fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file); const before = readSnapshot(file);
    assert.equal((await call('POST', secondReview(id, fid), secondInput, 'SYN-checker')).status, 409); assert.deepEqual(readSnapshot(file).claims, before.claims);
  }
}));

test('duplicate, orphaned and altered second-review history is held on reads without repair', () => withApi(async (call, file) => {
  const { id, fid } = await citedFinding(call); assert.equal((await call('POST', secondReview(id, fid), secondInput, 'SYN-checker')).status, 201); const original = readSnapshot(file);
  for (const mode of ['duplicate', 'orphan', 'reason']) {
    const snap = structuredClone(original); const rows = snap.claims[0].document_finding_second_reviews;
    if (mode === 'duplicate') rows.push({ ...rows[0] });
    if (mode === 'orphan') rows[0].review_id = 'SYN-missing';
    if (mode === 'reason') rows[0].reason = 'SYN altered reason';
    fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file); const before = readSnapshot(file);
    assert.equal((await call('GET', reviews(id))).status, 409); assert.equal((await call('GET', worksheet(id))).status, 409); assert.deepEqual(readSnapshot(file).claims, before.claims);
  }
}));

test('second-review UI permission comes from signed server subject and current source state', () => withApi(async (call, file) => {
  const { id } = await citedFinding(call);
  assert.equal((await call('GET', reviews(id))).body.items[0].can_record_second_review, false);
  assert.equal((await call('GET', reviews(id), undefined, 'SYN-checker')).body.items[0].can_record_second_review, true);
  assert.equal((await call('GET', reviews(id), undefined, 'SYN-legal', 'SYN-finding-review-A', 'legal')).body.items[0].can_record_second_review, false);
  const snap = readSnapshot(file); snap.evidence[0].hash = 'sha256:' + 'b'.repeat(64); fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('GET', reviews(id), undefined, 'SYN-checker')).body.items[0].can_record_second_review, false);
}));

test('legacy absent second-review collection stays absent and completed review survives later citation change', () => withApi(async (call, file) => {
  const { id, fid } = await citedFinding(call); const before = readSnapshot(file);
  const legacy = await call('GET', reviews(id), undefined, 'SYN-checker'); assert.equal(legacy.body.items[0].second_review, null); assert.deepEqual(readSnapshot(file).claims, before.claims);
  const saved = await call('POST', secondReview(id, fid), secondInput, 'SYN-checker'); assert.equal(saved.status, 201);
  const snap = readSnapshot(file); snap.evidence[0].hash = 'sha256:' + 'b'.repeat(64); fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const sheet = await call('GET', worksheet(id)); assert.equal(sheet.status, 200); assert.deepEqual(sheet.body.items[0].second_review, saved.body.second_review); assert.equal(sheet.body.items[0].citations[0].comparison, 'metadata_changed');
  const retry = await call('POST', secondReview(id, fid), secondInput, 'SYN-checker'); assert.equal(retry.status, 200); assert.deepEqual(retry.body.second_review, saved.body.second_review);
}));

const picker = '/finding-review-claims';
test('signed finding claim picker lists only same-tenant IDs without refreshing clocks or exposing claim content', () => withApi(async (call, file) => {
  const id = await claim(call); await claim(call, 'SYN-other'); const before = readSnapshot(file);
  const r = await call('GET', picker); assert.equal(r.status, 200); assert.equal(r.cacheControl, 'no-store');
  assert.deepEqual(r.body.items, [{ claim_id: id }]); assert.equal(r.body.total_count, 1); assert.equal(r.body.has_more, false); assert.deepEqual(readSnapshot(file), before);
  assert(!JSON.stringify(r.body).includes('SYN-finding-review-policy')); assert(!JSON.stringify(r.body).includes('amount'));
}));

test('picker denies unsigned and summary subjects but permits full evidence readers', () => withApi(async call => {
  await claim(call);
  assert.equal((await call('GET', picker, undefined, 'SYN-unsigned')).status, 401);
  assert.equal((await call('GET', picker, undefined, 'SYN-exec', 'SYN-finding-review-A', 'executive')).status, 403);
  const legal = await call('GET', picker, undefined, 'SYN-legal', 'SYN-finding-review-A', 'legal'); assert.equal(legal.status, 200); assert.equal(legal.body.items.length, 1);
}));

test('picker substring filtering and stable pagination expose all matching IDs without silent truncation', () => withApi(async call => {
  const ids = [await claim(call), await claim(call), await claim(call)].sort();
  for (const [n, id] of ids.entries()) {
    const r = await call('GET', `${picker}?page=${n + 1}&page_size=1`); assert.equal(r.status, 200); assert.deepEqual(r.body.items, [{ claim_id: id }]); assert.equal(r.body.total_count, 3); assert.equal(r.body.has_more, n < 2);
  }
  const search = await call('GET', `${picker}?q=${encodeURIComponent(ids[1].toUpperCase())}`); assert.equal(search.status, 200); assert.deepEqual(search.body.items, [{ claim_id: ids[1] }]);
  const empty = await call('GET', `${picker}?page=4&page_size=1`); assert.deepEqual(empty.body.items, []); assert.equal(empty.body.total_count, 3);
}));

test('picker rejects malformed queries, unsupported scope overrides and unbounded pagination', () => withApi(async call => {
  for (const q of ['page=0', 'page=-1', 'page=1.5', 'page_size=26', 'page_size=0', 'page_size=1e1', 'q[x]=SYN', 'q=a&q=b', 'page=1000000', 'q=' + 'x'.repeat(257), 'q=%00', 'tenant_id=SYN-foreign']) assert.equal((await call('GET', `${picker}?${q}`)).status, 400, q);
}));

test('picker empty scope remains empty rather than substituting sample claims', () => withApi(async call => {
  await claim(call);
  const r = await call('GET', picker, undefined, 'SYN-empty', 'SYN-empty-tenant'); assert.equal(r.status, 200); assert.deepEqual(r.body.items, []); assert.equal(r.body.total_count, 0);
}));

test('picker holds malformed same-tenant record IDs instead of returning inconsistent references', () => withApi(async call => {
  const id = await claim(call); const c = workspaceStore.claims.get(id)!; c.claim_id = 'SYN-changed-map-identity';
  const r = await call('GET', picker); assert.equal(r.status, 409); assert.equal(workspaceStore.claims.get(id)!.claim_id, 'SYN-changed-map-identity');
}));

const citationPicker = (id: string) => `/claims/${id}/finding-review-evidence`;
async function citationRecord(call: Call, id: string, tenant = 'SYN-finding-review-A') {
  const r = await call('POST', '/evidence', { claim_id: id, evidence_type: 'SYN-note', source: 'claimant', description: 'SYN private description', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' }, 'SYN-maker', tenant);
  assert.equal(r.status, 201); return r.body.evidence_id as string;
}
test('citation picker returns only this claim IDs and changes no clock, audit or persisted state', () => withApi(async (call, file) => {
  const id = await claim(call); const eid = await citationRecord(call, id); await citationRecord(call, await claim(call)); await citationRecord(call, await claim(call, 'SYN-foreign'), 'SYN-foreign');
  const before = readSnapshot(file); const r = await call('GET', citationPicker(id));
  assert.equal(r.status, 200); assert.equal(r.cacheControl, 'no-store'); assert.equal(r.body.claim_id, id); assert.equal(r.body.source_verified, false); assert.deepEqual(r.body.items, [{ evidence_id: eid }]); assert.equal(r.body.total_count, 1); assert.equal(r.body.has_more, false);
  assert(!JSON.stringify(r.body).includes('private description')); assert(!JSON.stringify(r.body).includes('sha256:')); assert.deepEqual(readSnapshot(file), before);
}));
test('citation picker requires signed full evidence access and same tenant claim', () => withApi(async call => {
  const id = await claim(call); await citationRecord(call, id);
  for (const [user, tenant, role, status] of [['SYN-unsigned', 'SYN-finding-review-A', 'claims_manager', 401], ['SYN-exec', 'SYN-finding-review-A', 'executive', 403], ['SYN-other', 'SYN-other', 'claims_manager', 404 /* Phase 2 F-09 */], ['SYN-legal', 'SYN-finding-review-A', 'legal', 200]] as const) {
    const r = await call('GET', citationPicker(id), undefined, user, tenant, role); assert.equal(r.status, status); assert.equal(r.cacheControl, 'no-store');
  }
  assert.equal((await call('GET', citationPicker('SYN-missing'))).status, 404);
}));
test('citation picker searches and paginates complete eligible ID lists in stable lexical order', () => withApi(async call => {
  const id = await claim(call); const ids = [await citationRecord(call, id), await citationRecord(call, id), await citationRecord(call, id)].sort();
  for (const [i, eid] of ids.entries()) {
    const r = await call('GET', `${citationPicker(id)}?page=${i + 1}&page_size=1`); assert.equal(r.status, 200); assert.deepEqual(r.body.items, [{ evidence_id: eid }]); assert.equal(r.body.total_count, 3); assert.equal(r.body.has_more, i < 2);
  }
  const r = await call('GET', `${citationPicker(id)}?q=${ids[1].toUpperCase()}`); assert.equal(r.status, 200); assert.deepEqual(r.body.items, [{ evidence_id: ids[1] }]);
  const empty = await call('GET', `${citationPicker(id)}?page=4&page_size=1`); assert.deepEqual(empty.body.items, []); assert.equal(empty.body.total_count, 3);
}));
test('citation picker rejects malformed, repeated and scope-override query parameters', () => withApi(async call => {
  const id = await claim(call);
  for (const q of ['page=0', 'page=1.5', 'page=100001', 'page_size=26', 'page_size=0', 'page_size=1e1', 'page=1&page=2', 'q[x]=SYN', 'q=a&q=b', 'q=' + 'x'.repeat(257), 'q=%00', 'tenant_id=SYN-other', 'claim_id=SYN-other']) assert.equal((await call('GET', `${citationPicker(id)}?${q}`)).status, 400, q);
}));
test('citation picker holds malformed identity, digest, class and registered-document binding without partial list or repair', () => withApi(async (call, file) => {
  const id = await claim(call); await citationRecord(call, id); const original = readSnapshot(file);
  for (const patch of [{ evidence_id: '' }, { hash: 'sha256:short' }, { evidence_class: 'SYN-invalid' }, { document_id: 'SYN-missing' }]) {
    const snap = structuredClone(original); Object.assign(snap.evidence[0], patch); fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file); const before = readSnapshot(file);
    // Even a nonmatching search must not hide an in-scope integrity problem.
    const r = await call('GET', `${citationPicker(id)}?q=SYN-no-match`); assert.equal(r.status, 409); assert.equal(r.body.items, undefined); assert.deepEqual(readSnapshot(file), before);
  }
}));
test('citation picker does not substitute other claims or samples and saving rechecks discovered metadata', () => withApi(async (call, file) => {
  const id = await claim(call); await citationRecord(call, await claim(call)); const empty = await call('GET', citationPicker(id)); assert.equal(empty.status, 200); assert.deepEqual(empty.body.items, []);
  const eid = await citationRecord(call, id); const fid = await finding(call, id); assert.equal((await call('GET', citationPicker(id))).body.items[0].evidence_id, eid);
  const snap = readSnapshot(file); snap.evidence.find((e: any) => e.evidence_id === eid).hash = 'SYN-invalidated-after-discovery'; fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('POST', review(id, fid), { ...input, evidence_ids: [eid] })).status, 422); assert.equal(workspaceStore.claims.get(id)!.document_finding_reviews, undefined);
}));

test('citation discovery accepts matching registered-document metadata then holds later binding drift', () => withApi(async (call, file) => {
  const id = await claim(call); const doc = await call('POST', `/claims/${id}/documents`, { document_type: 'SYN-certificate', sha256_hash: 'a'.repeat(64) }); assert.equal(doc.status, 201);
  const e = await call('POST', '/evidence', { claim_id: id, document_id: doc.body.document_id, evidence_type: 'SYN-certificate', source: 'claimant', hash: 'sha256:' + 'a'.repeat(64), evidence_class: 'documented_allegation' }); assert.equal(e.status, 201);
  assert.deepEqual((await call('GET', citationPicker(id))).body.items, [{ evidence_id: e.body.evidence_id }]);
  workspaceStore.claims.get(id)!.documents[0].sha256_hash = 'b'.repeat(64); const before = readSnapshot(file);
  assert.equal((await call('GET', citationPicker(id))).status, 409); assert.deepEqual(readSnapshot(file), before);
}));
test('citation discovery holds inconsistent parent identity instead of adopting another record', () => withApi(async call => {
  const id = await claim(call); await citationRecord(call, id); workspaceStore.claims.get(id)!.claim_id = 'SYN-changed-parent';
  const r = await call('GET', citationPicker(id)); assert.equal(r.status, 409); assert.equal(r.body.items, undefined); assert.equal(workspaceStore.claims.get(id)!.claim_id, 'SYN-changed-parent');
}));
