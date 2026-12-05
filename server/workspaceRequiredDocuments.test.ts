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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-required-documents-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); let seq = 0;
  const call: Call = async (method, route, body, user = 'SYN-maker', tenant = 'SYN-required-documents-A', role = 'claims_manager') => {
    const actor: AuthUser = { user_id: user, tenant_id: tenant, role, email: 'synthetic@example.invalid' };
    const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(actor, authSecret()), 'idempotency-key': 'SYN-required-documents-' + (++seq) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
async function claim(call: Call, tenant = 'SYN-required-documents-A') {
  const res = await call('POST', '/claims', { policy_id: 'SYN-required-documents-policy', claim_type: 'funeral', amount_claimed_cents: 10000 }, 'SYN-maker', tenant); assert.equal(res.status, 201); return res.body.claim_id as string;
}
const reload = (file: string) => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };

import { requiredDocumentsFor, documentSetComplete } from './pprClock';
const body = { policy_id: 'SYN-requirements-policy', claim_type: 'funeral', amount_claimed_cents: 10000 };
const base = ['death_certificate', 'claimant_id'];
const addDocument = (call: Call, id: string, document_type: string) => call('POST', `/claims/${id}/documents`, { document_type });
const audit = async (call: Call, id: string) => (await call('GET', `/claims/${id}/audit`)).body.items;

test('an explicit empty requirement list cannot vacuously start a new claim clock', () => withApi(async call => {
  const r = await call('POST', '/claims', { ...body, required_documents: [] }); assert.equal(r.status, 400); assert.equal(workspaceStore.claims.size, 0);
}));

test('supplied requirements reject malformed, duplicate, blank, control and oversized values before creation', () => withApi(async call => {
  for (const required_documents of [null, 'claim_form', {}, [12], [''], [' '], ['SYN\nform'], ['x'.repeat(257)], ['claimant_id', 'claimant_id'], Array.from({ length: 257 }, (_, i) => `SYN-${i}`)]) {
    assert.equal((await call('POST', '/claims', { ...body, required_documents })).status, 400); assert.equal(workspaceStore.claims.size, 0);
  }
}));

test('caller requirements add to the existing template rather than replacing its baseline', () => withApi(async call => {
  const r = await call('POST', '/claims', { ...body, required_documents: ['claim_form'], documents: [{ document_type: 'claim_form' }] }); assert.equal(r.status, 201);
  assert.deepEqual(r.body.required_documents, [...base, 'claim_form']); assert.equal(r.body.clock_started_at, null); assert.equal(r.body.clock_status, 'waiting_documents');
  assert.equal((await addDocument(call, r.body.claim_id, 'death_certificate')).status, 201); assert.equal(workspaceStore.claims.get(r.body.claim_id)!.clock_started_at, null);
  assert.equal((await addDocument(call, r.body.claim_id, 'claimant_id')).status, 201); assert(workspaceStore.claims.get(r.body.claim_id)!.clock_started_at);
}));

test('known template lookup cannot be bypassed with mixed case or surrounding whitespace', () => withApi(async call => {
  for (const claim_type of [' Funeral ', 'DEATH']) {
    const r = await call('POST', '/claims', { ...body, claim_type, documents: [{ document_type: 'claim_form' }] }); assert.equal(r.status, 201);
    assert.deepEqual(r.body.required_documents, base); assert.equal(r.body.clock_started_at, null);
  }
}));

test('inherited property names use an independent default template, never object properties', () => {
  for (const name of ['constructor', '__proto__', 'toString']) assert.deepEqual(requiredDocumentsFor(name), ['claim_form']);
});

test('template helper returns independent lists that cannot alias another claim template', () => {
  const a = requiredDocumentsFor('funeral'); const b = requiredDocumentsFor('funeral'); assert.notStrictEqual(a, b); assert.deepEqual(a, b);
  assert.notStrictEqual(requiredDocumentsFor('unknown-type'), requiredDocumentsFor('another-type'));
});

test('omitted required-document lists are not shared across claims in memory', () => withApi(async call => {
  const a = await call('POST', '/claims', body); const b = await call('POST', '/claims', body);
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  assert.notStrictEqual(workspaceStore.claims.get(a.body.claim_id)!.required_documents, workspaceStore.claims.get(b.body.claim_id)!.required_documents);
}));

test('completeness rejects empty/malformed requirement sets instead of vacuous truth', () => {
  for (const required of [[], null, {}, [''], ['a', 'a'], [1]]) assert.equal(documentSetComplete(required as any, ['a']), false);
  assert.equal(documentSetComplete(['a'], ['a']), true); assert.equal(documentSetComplete(['a'], []), false);
});

test('legacy malformed or weakened requirements hold registration before changing clock/history', () => withApi(async call => {
  const id = await claim(call); const c = workspaceStore.claims.get(id)!;
  for (const required of [[], null, ['claim_form'], ['death_certificate', 'death_certificate'], [12]]) {
    (c as any).required_documents = required; c.clock_status = 'running'; c.clock_started_at = '2020-01-01T00:00:00.000Z'; c.clock_due_at = '2020-01-02T00:00:00.000Z';
    const before = structuredClone(c); assert.equal((await addDocument(call, id, 'bank_statement')).status, 409); assert.deepEqual(c, before);
  }
  assert.equal((await audit(call, id)).filter((x: any) => x.action === 'claim.document_added').length, 0);
}));

test('legacy empty requirement history remains readable after reload but cannot acquire a new clock start', () => withApi(async (call, file) => {
  const id = await claim(call); workspaceStore.claims.get(id)!.required_documents = []; reload(file);
  assert.equal((await call('GET', `/claims/${id}`)).status, 200);
  assert.equal((await addDocument(call, id, 'claim_form')).status, 409); assert.deepEqual(workspaceStore.claims.get(id)!.required_documents, []); assert.equal(workspaceStore.claims.get(id)!.clock_started_at, null);
}));

test('complete baseline plus additions starts once and preserves original due/start through reload', () => withApi(async (call, file) => {
  const required_documents = [...base, 'claim_form']; const r = await call('POST', '/claims', { ...body, required_documents, documents: required_documents.map(document_type => ({ document_type })) }); assert.equal(r.status, 201);
  assert(r.body.clock_started_at); const before = [r.body.clock_started_at, r.body.clock_due_at]; reload(file);
  assert.equal((await addDocument(call, r.body.claim_id, 'bank_statement')).status, 201); const c = workspaceStore.claims.get(r.body.claim_id)!; assert.deepEqual([c.clock_started_at, c.clock_due_at], before);
  assert.equal((await audit(call, c.claim_id)).filter((x: any) => x.action === 'claim.clock_started').length, 1);
}));

test('combined baseline and additions respect the 256-entry technical limit, not only caller array length', () => withApi(async call => {
  const extras = Array.from({ length: 255 }, (_, i) => `SYN-${i}`);
  assert.equal((await call('POST', '/claims', { ...body, required_documents: extras })).status, 400);
  const valid = await call('POST', '/claims', { ...body, required_documents: extras.slice(0, 254) }); assert.equal(valid.status, 201); assert.equal(valid.body.required_documents.length, 256);
}));

test('claim type used for requirement selection must be a bounded nonblank string', () => withApi(async call => {
  for (const claim_type of [null, 12, {}, [], ' ', 'x'.repeat(257), 'funeral\n']) {
    const r = await call('POST', '/claims', { ...body, claim_type }); assert.equal(r.status, 400); assert.equal(r.body.error.code, 'INVALID_CLAIM_TYPE');
  }
  assert.equal(workspaceStore.claims.size, 0);
}));
