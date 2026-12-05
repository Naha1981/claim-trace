// Synthetic in-process HTTP and temporary JSON, NOT tenant-plane/DB/financial acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachSignedInScope, authSecret, signToken, type AuthUser } from './auth';
import { workedExampleRoutes } from './workedExample';
import { workspaceApiRoutes, workspaceStore, resetWorkspaceStore, disableWorkspacePersistence, initWorkspacePersistence, persistWorkspaceState, rehydrateWorkspaceState } from './workspaceApi';

type Result = { status: number; body: any };
type Call = (route: string, body?: unknown, actor?: AuthUser | null, headers?: Record<string, string>) => Promise<Result>;
const principal = (tenant = 'SYN-seed-A', role: AuthUser['role'] = 'claims_manager', user = 'SYN-seeder'): AuthUser => ({ tenant_id: tenant, role, user_id: user, email: 'synthetic@example.invalid' });
async function withApi(fn: (call: Call, file: string) => Promise<void>, mode = 'synthetic', trustedTenant?: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-seed-safety-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope());
  if (trustedTenant) app.use((req, _res, next) => { (req as express.Request & { sampleTenant?: string }).sampleTenant = trustedTenant; next(); });
  app.use('/v1/worked-example', workedExampleRoutes({ CLAIMTRACE_DATA_MODE: mode })); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); let seq = 0;
  const call: Call = async (route, body = {}, actor = principal(), headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method: 'POST',
      headers: { connection: 'close', 'content-type': 'application/json', 'idempotency-key': `SYN-seed-${++seq}`, ...(actor ? { authorization: 'Bearer ' + signToken(actor, authSecret()) } : {}), ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const seed = (call: Call, actor: AuthUser | null = principal(), headers: Record<string, string> = {}) => call('/worked-example/seed', {}, actor, headers);
const bytes = () => JSON.stringify({ claims: [...workspaceStore.claims], signals: [...workspaceStore.dupSignals], checks: [...workspaceStore.dupChecks] });

test('seeding another signed tenant never deletes or overwrites the first tenant claims/signals', () => withApi(async call => {
  const a = await seed(call); assert.equal(a.status, 201); const saved = a.body.claims.map((id: string) => structuredClone(workspaceStore.claims.get(id)));
  const b = await seed(call, principal('SYN-seed-B')); assert.equal(b.status, 201);
  assert(a.body.claims.every((id: string) => !b.body.claims.includes(id)));
  assert.deepEqual(a.body.claims.map((id: string) => workspaceStore.claims.get(id)), saved); assert.equal(workspaceStore.claims.size, 6);
}));

test('caller policy names and legacy example-like signal prefixes never authorise deletion', () => withApi(async call => {
  const made = await call('/claims', { policy_id: 'POL-EX-421', claim_type: 'funeral', amount_claimed_cents: 10000 }); assert.equal(made.status, 201);
  const old = structuredClone(workspaceStore.claims.get(made.body.claim_id));
  const signal = { duplicate_signal_id: 'SYN-foreign-signal', tenant_id: 'SYN-other', claim_id: 'CLM-2026-00899', duplicate_check_id: 'SYN-check', match_type: 'SYN', match_confidence: 90, recommended_action: 'human_review', status: 'open' as const };
  workspaceStore.dupSignals.set(signal.duplicate_signal_id, signal);
  assert.equal((await seed(call)).status, 201); assert.deepEqual(workspaceStore.claims.get(made.body.claim_id), old); assert.deepEqual(workspaceStore.dupSignals.get(signal.duplicate_signal_id), signal);
}));

test('fresh-key reseed preserves edits, notes, resolved signals and the original sample-check receipt', () => withApi(async call => {
  const first = await seed(call); assert.equal(first.status, 201); const target = first.body.duplicate_check.claim_id;
  const note = await call(`/claims/${target}/notes`, { note_type: 'investigator_note', content: 'SYN keep this note', visibility: 'internal' }); assert.equal(note.status, 201);
  const signal = [...workspaceStore.dupSignals.values()].find(s => s.claim_id === target)!; signal.status = 'resolved';
  const before = bytes(); const retry = await seed(call);
  assert.equal(retry.status, 200); assert.deepEqual(retry.body, first.body); assert.equal(bytes(), before);
}));

test('same-tenant colleagues reuse one seed while sample/account realms have disjoint seed identities', () => withApi(async call => {
  const first = await seed(call); const colleague = await seed(call, principal('SYN-seed-A', 'claims_manager', 'SYN-colleague'));
  assert.equal(colleague.status, 200); assert.deepEqual(colleague.body, first.body);
  const sample = await seed(call, null, { 'x-tenant-id': 'SYN-seed-A' }); assert.equal(sample.status, 201);
  assert(sample.body.claims.every((id: string) => !first.body.claims.includes(id))); assert.equal(workspaceStore.claims.size, 6);
  // Seed identity only; shared legacy list/read routes are NOT fully realm isolated.
}));

test('signed scope wins over tenant headers and a signed read-only role cannot seed', () => withApi(async call => {
  const made = await seed(call, principal(), { 'x-tenant-id': 'SYN-forged' }); assert.equal(made.status, 201); assert.equal(made.body.tenant_id, 'SYN-seed-A');
  const before = bytes(); assert.equal((await seed(call, principal('SYN-seed-A', 'executive'), { 'x-nahashield-demo-role': 'insurer_admin' })).status, 403); assert.equal(bytes(), before);
}));

test('partial or legacy fixed-ID collision is held without changing any record', () => withApi(async call => {
  const made = await call('/claims', { policy_id: 'SYN-retained', claim_type: 'funeral', amount_claimed_cents: 10000 });
  const row = workspaceStore.claims.get(made.body.claim_id)!; workspaceStore.claims.delete(row.claim_id); row.claim_id = 'CLM-2026-00421'; workspaceStore.claims.set(row.claim_id, row);
  const before = bytes(); const res = await seed(call, null);
  assert.equal(res.status, 409); assert.equal(res.body.error.code, 'SAMPLE_SEED_REVIEW_REQUIRED'); assert.equal(res.body.claims, undefined); assert.equal(bytes(), before);
}));

test('JSON reload retains edited examples and seed receipt without creating duplicates', () => withApi(async (call, file) => {
  const first = await seed(call); const target = first.body.duplicate_check.claim_id;
  workspaceStore.claims.get(target)!.owner_id = 'SYN-retained-owner'; persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const before = bytes(); const res = await seed(call);
  assert.equal(res.status, 200); assert.deepEqual(res.body, first.body); assert.equal(bytes(), before); assert.equal(workspaceStore.claims.size, 3);
}));

test('missing seeded member never triggers partial repair or replacement', () => withApi(async call => {
  const first = await seed(call); workspaceStore.claims.delete(first.body.claims[0]); const before = bytes();
  assert.equal((await seed(call)).status, 409); assert.equal(bytes(), before);
  for (const id of first.body.claims) workspaceStore.claims.delete(id);
  const orphaned = bytes(); assert.equal((await seed(call)).status, 409); assert.equal(bytes(), orphaned);
}));

test('seeded signal IDs match map keys, link an existing check, and remain unique after reload/new scope', () => withApi(async (call, file) => {
  await seed(call); persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); await seed(call, principal('SYN-seed-B'));
  assert(workspaceStore.dupSignals.size >= 2);
  for (const [id, signal] of workspaceStore.dupSignals) {
    assert.equal(id, signal.duplicate_signal_id); assert(workspaceStore.dupChecks.has(signal.duplicate_check_id));
    const c = workspaceStore.claims.get(signal.claim_id)!; assert.equal(c.tenant_id, signal.tenant_id);
  }
}));

test('seed request key is bounded and only the empty built-in fixture request is accepted', () => withApi(async call => {
  for (const headers of [{ 'idempotency-key': '' }, { 'idempotency-key': 'x'.repeat(1025) }]) assert.equal((await seed(call, principal(), headers)).status, 400);
  for (const body of [{ reset: true }, { tenant_id: 'SYN-forged' }, []]) assert.equal((await call('/worked-example/seed', body)).status, 400);
  assert.equal(workspaceStore.claims.size, 0);
}));

test('non-synthetic mode is refused before any seeding', () => withApi(async call => {
  assert.equal((await seed(call)).status, 403); assert.equal(workspaceStore.claims.size, 0);
}, 'live'));

test('simultaneous seeds in one synchronous process create one batch only', () => withApi(async call => {
  const results = await Promise.all([seed(call, null), seed(call, null)]); assert.deepEqual(results.map(r => r.status).sort(), [200, 201]); assert.deepEqual(results[0].body, results[1].body); assert.equal(workspaceStore.claims.size, 3);
  assert.deepEqual(results[0].body.claims, ['CLM-2026-00421', 'CLM-2026-00880', 'CLM-2026-00887']);
}));

test('trusted sample context wins over unsigned tenant headers when the host supplies it', () => withApi(async call => {
  const first = await seed(call, null, { 'x-tenant-id': 'SYN-forged' }); assert.equal(first.status, 201); assert.equal(first.body.tenant_id, 'SYN-context');
  const retry = await seed(call, null, { 'x-tenant-id': 'SYN-other-forged' }); assert.equal(retry.status, 200); assert.deepEqual(retry.body, first.body);
  const signed = await seed(call); assert.equal(signed.status, 201); assert.equal(signed.body.tenant_id, 'SYN-seed-A');
}, 'synthetic', 'SYN-context'));

test('configured JSON already contains the complete batch/receipt before a successful seed reply', () => withApi(async (call, file) => {
  const first = await seed(call); assert.equal(first.status, 201);
  const snapshot = JSON.parse(fs.readFileSync(file, 'utf8')); assert.equal(snapshot.claims.length, 3); assert.equal(snapshot.dupChecks.length, 1);
  const target = snapshot.claims.find((c: any) => c.claim_id === first.body.duplicate_check.claim_id);
  assert.equal(target.worked_example_seed.version, 1); assert.deepEqual(target.worked_example_seed.receipt.body, first.body);
  assert(snapshot.dupSignals.every((entry: any) => entry.duplicate_check_id === first.body.duplicate_check.duplicate_check_id));
}));

test('disk error returns 503 and preserves the in-memory batch for a non-destructive retry', () => withApi(async (call, file) => {
  fs.mkdirSync(file); const first = await seed(call); assert.equal(first.status, 503); assert.equal(first.body.error.code, 'SAMPLE_PERSISTENCE_UNAVAILABLE');
  assert.equal(workspaceStore.claims.size, 3); const before = bytes(); fs.rmdirSync(file);
  const retry = await seed(call); assert.equal(retry.status, 200); assert.equal(bytes(), before); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).claims.length, 3);
}));

test('missing check/signal or corrupted receipt is held after reload without changing stored records', () => withApi(async (call, file) => {
  const first = await seed(call); assert.equal(first.status, 201); const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const change of [
    (s: any) => { s.dupChecks = []; },
    (s: any) => { s.dupSignals = []; },
    (s: any) => { s.claims[2].worked_example_seed.receipt.body.checked_at = 'SYN-forged'; },
    (s: any) => { s.claims[0].worked_example_seed.version = 999; },
    (s: any) => { s.claims[1].tenant_id = 'SYN-other'; },
  ]) {
    const changed = structuredClone(original); change(changed); fs.writeFileSync(file, JSON.stringify(changed)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
    const before = bytes(); assert.equal((await seed(call)).status, 409); assert.equal(bytes(), before);
  }
}));

test('invalid bearer cannot downgrade into a new sample seed', () => withApi(async call => {
  assert.equal((await seed(call, null, { authorization: 'Bearer invalid' })).status, 401); assert.equal(workspaceStore.claims.size, 0);
}));

test('new seed members do not share mutable arrays with one another', () => withApi(async call => {
  const result = await seed(call); const [a, b] = result.body.claims.map((id: string) => workspaceStore.claims.get(id)!);
  for (const field of ['indicators', 'evidence_links', 'escalations_sent', 'pauses', 'document_findings', 'required_documents'] as const) assert.notEqual(a[field], b[field], field);
  a.evidence_links.push({ evidence_id: 'SYN-link', link_type: 'SYN-review' }); assert.equal(b.evidence_links.length, 0);
}));
