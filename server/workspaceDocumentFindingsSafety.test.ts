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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-document-findings-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); let seq = 0;
  const call: Call = async (method, route, body, user = 'SYN-maker', tenant = 'SYN-document-findings-A', role = 'claims_manager') => {
    const actor: AuthUser = { user_id: user, tenant_id: tenant, role, email: 'synthetic@example.invalid' };
    const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(actor, authSecret()), 'idempotency-key': 'SYN-document-findings-' + (++seq) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
async function claim(call: Call, tenant = 'SYN-document-findings-A') {
  const res = await call('POST', '/claims', { policy_id: 'SYN-document-findings-policy', claim_type: 'funeral', amount_claimed_cents: 10000 }, 'SYN-maker', tenant); assert.equal(res.status, 201); return res.body.claim_id as string;
}
const reload = (file: string) => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };

const hash = 'sha256:' + 'a'.repeat(64);
const route = (id: string) => `/claims/${id}/document-findings`;
const serial = { serial: { document_label: 'SYN certificate', serial_number: 'SYN-a', reference_serial_number: 'SYN-b' } };
const signatures = (id: string, doctor_id = 'SYN-doctor-A') => ({ signature_facts: [{ claim_id: id, doctor_id, signature_hash: hash }] });
const snapshot = (file: string) => { persistWorkspaceState(file); return JSON.parse(fs.readFileSync(file, 'utf8')); };

test('view-only roles cannot generate persisted findings or mutate the claim clock', () => withApi(async (call, file) => {
  const id = await claim(call); const c = workspaceStore.claims.get(id)!; c.clock_status = 'running'; c.clock_started_at = '2020-01-01T00:00:00Z'; c.clock_due_at = '2020-01-02T15:00:00Z'; const before = structuredClone(c);
  for (const role of ['executive', 'compliance', 'legal'] as const) assert.equal((await call('POST', route(id), serial, 'SYN-reader', 'SYN-document-findings-A', role)).status, 403);
  assert.deepEqual(c, before); assert.equal(snapshot(file).docRegistry.length, 0);
}));

test('document date facts cannot override the target claim date to suppress a conflict', () => withApi(async call => {
  const id = await claim(call); workspaceStore.claims.get(id)!.date_of_death = '2026-11-20';
  const r = await call('POST', route(id), { doc_dates: { document_label: 'SYN-certificate', document_date_of_death: '2026-11-22', claim_date_of_death: '2026-11-22', claim_id: 'SYN-forged' } });
  assert.equal(r.status, 200); assert.equal(r.body.findings[0].details.claim_date, '2026-11-20');
}));

test('submitted-at comparison uses retained claim timestamp, not caller suppression', () => withApi(async call => {
  const id = await claim(call); const c = workspaceStore.claims.get(id)!; c.submitted_at = '2026-11-01T12:00:00Z';
  const r = await call('POST', route(id), { doc_dates: { document_label: 'SYN-certificate', document_issue_date: '2026-11-02', claim_submitted_at: '2099-01-01' } });
  assert.equal(r.status, 200); assert.equal(r.body.findings[0].details.claim_submitted_at, c.submitted_at);
}));

test('signature inputs can describe only the target claim, not missing/same-tenant/foreign claim IDs', () => withApi(async (call, file) => {
  const id = await claim(call); const other = await claim(call); const foreign = await claim(call, 'SYN-other-tenant');
  for (const ref of ['SYN-missing', other, foreign]) { const r = await call('POST', route(id), signatures(ref)); assert.equal(r.status, 422); assert(!r.body.error.message.includes(ref)); }
  assert.equal(snapshot(file).docRegistry.length, 0);
}));

test('signature shapes, full hashes, duplicates and capacity are bounded before persistence', () => withApi(async call => {
  const id = await claim(call); const valid = signatures(id).signature_facts[0];
  for (const signature_facts of [null, {}, 'SYN', [null], [{ ...valid, signature_hash: 'sha256:abcd' }], [{ ...valid, doctor_id: {} }], [valid, valid], Array.from({ length: 257 }, (_, i) => ({ ...valid, doctor_id: 'SYN-' + i }))]) assert.equal((await call('POST', route(id), { signature_facts })).status, 400);
}));

test('signature matches use independently registered same-tenant claims without repeat-run count inflation', () => withApi(async (call, file) => {
  const a = await claim(call); const b = await claim(call);
  assert.equal((await call('POST', route(a), signatures(a))).status, 200); reload(file);
  const first = await call('POST', route(b), signatures(b, 'SYN-doctor-B')); assert.equal(first.status, 200); const f = first.body.findings.find((x: any) => x.kind === 'signature_reuse'); assert(f); assert.deepEqual(new Set(f.details.claim_ids), new Set([a, b]));
  const retry = await call('POST', route(b), signatures(b, 'SYN-doctor-B')); assert.equal(retry.status, 200); assert.equal(retry.body.findings.find((x: any) => x.kind === 'signature_reuse').summary, f.summary);
}));

test('date and serial input sections reject malformed values instead of producing pseudo-findings', () => withApi(async call => {
  const id = await claim(call);
  for (const doc_dates of [null, [], {}, { document_label: 'SYN', document_issue_date: '2026-02-30' }, { document_label: {}, document_date_of_death: '2026-11-01' }, { document_label: 'SYN', document_date_of_death: 1 }]) assert.equal((await call('POST', route(id), { doc_dates })).status, 400);
  for (const serial of [null, [], {}, { document_label: 'SYN', serial_number: {} }, { document_label: 'SYN', sa_id_number: 123 }]) assert.equal((await call('POST', route(id), { serial })).status, 400);
}));

test('bank statements require bounded lists and signed safe integer cents including arithmetic result/difference', () => withApi(async call => {
  const id = await claim(call); const valid = { document_label: 'SYN-bank', opening_balance_cents: 0, closing_balance_cents: 0, transactions: [] };
  for (const bank_statement of [null, {}, { ...valid, transactions: {} }, { ...valid, opening_balance_cents: '0' }, { ...valid, closing_balance_cents: 1.5 }, { ...valid, transactions: [null] }, { ...valid, transactions: [{ amount_cents: '1' }] }, { ...valid, opening_balance_cents: Number.MAX_SAFE_INTEGER, transactions: [{ amount_cents: 1 }] }, { ...valid, opening_balance_cents: -Number.MAX_SAFE_INTEGER, closing_balance_cents: Number.MAX_SAFE_INTEGER }]) assert.equal((await call('POST', route(id), { bank_statement })).status, 400);
  assert.equal((await call('POST', route(id), { bank_statement: { ...valid, opening_balance_cents: 100, closing_balance_cents: 50, transactions: [{ amount_cents: -50 }] } })).status, 200);
}));

test('image dimensions, pixel budget and exact integer RGBA bytes are validated before allocation', () => withApi(async call => {
  const id = await claim(call);
  for (const image_rgba of [null, {}, { width: 1.5, height: 1, pixels: [0, 0, 0, 255] }, { width: 1, height: 1, pixels: [0] }, { width: 1, height: 1, pixels: [0, -1, 0, 255] }, { width: 1, height: 1, pixels: [0, 256, 0, 255] }, { width: 100000, height: 100000, pixels: [] }]) assert.equal((await call('POST', route(id), { image_rgba })).status, 400);
}));

test('PDF input must be bounded canonical base64 with a PDF header, not arbitrary bytes', () => withApi(async call => {
  const id = await claim(call);
  for (const pdf_base64 of [null, 12, '', '%%%%', Buffer.from('SYN not a PDF').toString('base64')]) assert.equal((await call('POST', route(id), { pdf_base64 })).status, 400);
}));

test('empty or unknown-only input cannot create a no-checks clean-result registry entry', () => withApi(async (call, file) => {
  const id = await claim(call);
  for (const b of [{}, [], { unknown: 'SYN' }, { signature_facts: [] }]) assert.equal((await call('POST', route(id), b)).status, 400);
  assert.equal(snapshot(file).docRegistry.length, 0);
}));

test('invalid multi-section input leaves no partial findings, registry, audit or clock refresh', () => withApi(async (call, file) => {
  const id = await claim(call); const c = workspaceStore.claims.get(id)!; c.clock_status = 'running'; c.clock_started_at = '2020-01-01T00:00:00Z'; c.clock_due_at = '2020-01-02T15:00:00Z'; const before = structuredClone(c);
  assert.equal((await call('POST', route(id), { ...serial, bank_statement: { document_label: 'SYN' } })).status, 400);
  assert.deepEqual(c, before); const snap = snapshot(file); assert.equal(snap.docRegistry.length, 0); assert.equal(snap.auditEvents.filter((a: any) => a.action === 'claim.document_findings_run').length, 0);
}));

test('malformed same-tenant legacy registry is retained and held, not silently used as corroboration', () => withApi(async (call, file) => {
  const id = await claim(call); await call('POST', route(id), signatures(id)); const snap = snapshot(file); snap.docRegistry[0].signatures[0].claim_id = 'SYN-forged'; fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('POST', route(id), serial)).status, 409); assert.equal(snapshot(file).docRegistry[0].signatures[0].claim_id, 'SYN-forged');
}));

test('new findings stay explicitly unverified human-review inferences and do not adjudicate or pay', () => withApi(async call => {
  const id = await claim(call); const before = structuredClone(workspaceStore.claims.get(id)!); const r = await call('POST', route(id), serial); assert.equal(r.status, 200);
  assert(r.body.findings.length); assert(r.body.findings.every((x: any) => x.evidence_class === 'inference')); assert.equal(r.body.content_hash_verified, false); assert.equal(r.body.source_authenticated, false); assert.equal(r.body.human_review_required, true); assert.equal(r.body.automatic_adverse_action, false);
  const c = workspaceStore.claims.get(id)!; assert.equal(c.status, before.status); assert.equal(c.amount_paid_cents, 0);
}));

test('an unrelated signature conflict in the tenant registry is not attached to a claim with no matching input', () => withApi(async call => {
  const a = await claim(call); const b = await claim(call); const target = await claim(call);
  await call('POST', route(a), signatures(a)); await call('POST', route(b), signatures(b, 'SYN-doctor-B'));
  const r = await call('POST', route(target), serial); assert.equal(r.status, 200); assert(!r.body.findings.some((f: any) => f.kind === 'signature_reuse'));
}));

test('same-hash signatures on another tenant cannot become comparisons or be written through the target route', () => withApi(async call => {
  const id = await claim(call); const other = await claim(call, 'SYN-foreign-tenant');
  assert.equal((await call('POST', route(other), signatures(other, 'SYN-foreign-doctor'), 'SYN-foreign', 'SYN-foreign-tenant')).status, 200);
  const r = await call('POST', route(id), signatures(id)); assert.equal(r.status, 200); assert.equal(r.body.findings.length, 0);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('POST', route(id), serial, 'SYN-foreign', 'SYN-foreign-tenant')).status, 404);
}));
