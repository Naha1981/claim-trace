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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-document-registration-')); const file = path.join(dir, 'workspace.json');
  disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json()); app.use(attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); let seq = 0;
  const call: Call = async (method, route, body, user = 'SYN-maker', tenant = 'SYN-document-registration-A', role = 'claims_manager') => {
    const actor: AuthUser = { user_id: user, tenant_id: tenant, role, email: 'synthetic@example.invalid' };
    const res = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${route}`, { method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(actor, authSecret()), 'idempotency-key': 'SYN-document-registration-' + (++seq) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call, file); } finally { await new Promise<void>(r => server.close(() => r())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const hash = 'sha256:' + 'a'.repeat(64);
import { syntheticValidSaId } from '../src/lib/engine/syntheticSaId';
const READER_ID = syntheticValidSaId('790502461208');
async function biPdfBase64(idNumber: string): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF();
  doc.setFontSize(10);
  doc.text('BI-1663 Notification of Death', 10, 12);
  doc.text('Deceased full names  Thandiwe Mokoena', 10, 22);
  doc.text(`ID number  ${idNumber}`, 10, 32);
  doc.text('Date of death  22 November 2026', 10, 42);
  return Buffer.from(doc.output('arraybuffer')).toString('base64');
}
async function claim(call: Call, tenant = 'SYN-document-registration-A') {
  const res = await call('POST', '/claims', { policy_id: 'SYN-document-registration-policy', claim_type: 'funeral', amount_claimed_cents: 10000 }, 'SYN-maker', tenant); assert.equal(res.status, 201); return res.body.claim_id as string;
}
const reload = (file: string) => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };

const claimBody = { policy_id: 'SYN-registration-policy', claim_type: 'funeral', amount_claimed_cents: 10000, required_documents: ['claim_form'] };
const audit = async (call: Call, id: string) => (await call('GET', `/claims/${id}/audit`)).body.items;

test('initial documents must be an array, not coerced null/object/string/scalar', () => withApi(async call => {
  for (const documents of [null, {}, 'SYN', 1]) {
    const before = workspaceStore.claims.size;
    assert.equal((await call('POST', '/claims', { ...claimBody, documents })).status, 400);
    assert.equal(workspaceStore.claims.size, before);
  }
}));

test('every initial document is validated before any claim or partial batch is inserted', () => withApi(async call => {
  for (const invalid of [null, [], 'SYN', {}, { document_type: 12 }, { document_type: ' ' }]) {
    assert.equal((await call('POST', '/claims', { ...claimBody, documents: [{ document_type: 'claim_form' }, invalid] })).status, 400);
    assert.equal(workspaceStore.claims.size, 0);
  }
}));

test('document type must be bounded and control-free on initial and append paths', () => withApi(async call => {
  const id = await claim(call);
  for (const value of [null, '', 'x'.repeat(257), 'SYN\nform', ['form'], {}]) {
    const d = { document_type: value };
    assert.equal((await call('POST', '/claims', { ...claimBody, documents: [d] })).status, 400);
    assert.equal((await call('POST', `/claims/${id}/documents`, d)).status, 400);
  }
  assert.equal(workspaceStore.claims.get(id)!.documents.length, 0);
}));

test('supplied digest must be full SHA256 on both paths, without allowing null or coercion', () => withApi(async call => {
  const id = await claim(call);
  for (const value of [null, '', 'sha256:abcd', 'g'.repeat(64), 12, {}]) {
    const d = { document_type: 'claim_form', sha256_hash: value };
    assert.equal((await call('POST', '/claims', { ...claimBody, documents: [d] })).status, 400);
    assert.equal((await call('POST', `/claims/${id}/documents`, d)).status, 400);
  }
}));

test('storage reference is optional but supplied values must be bounded opaque strings', () => withApi(async call => {
  const id = await claim(call);
  for (const value of [null, '', ' ', 'x'.repeat(257), 'SYN\u0000ref', 12, {}]) {
    const d = { document_type: 'claim_form', storage_reference: value };
    assert.equal((await call('POST', '/claims', { ...claimBody, documents: [d] })).status, 400);
    assert.equal((await call('POST', `/claims/${id}/documents`, d)).status, 400);
  }
}));

test('caller document IDs are rejected on both routes instead of overriding server ownership', () => withApi(async call => {
  const id = await claim(call);
  for (const document_id of ['SYN-chosen-id', null, 12]) {
    const d = { document_type: 'claim_form', document_id };
    assert.equal((await call('POST', '/claims', { ...claimBody, documents: [d] })).status, 400);
    assert.equal((await call('POST', `/claims/${id}/documents`, d)).status, 400);
  }
}));

test('initial and appended uploaded_by are session-bound, not body-supplied identity', () => withApi(async call => {
  const r = await call('POST', '/claims', { ...claimBody, documents: [{ document_type: 'claim_form', uploaded_by: 'SYN-impostor' }] }); assert.equal(r.status, 201);
  assert.equal(r.body.documents[0].uploaded_by, 'SYN-maker');
  const added = await call('POST', `/claims/${r.body.claim_id}/documents`, { document_type: 'bank_statement', uploaded_by: 'SYN-impostor' }, 'SYN-uploader'); assert.equal(added.status, 201);
  assert.equal(added.body.uploaded_by, 'SYN-uploader');
  assert.equal((await audit(call, r.body.claim_id)).find((x: any) => x.action === 'claim.document_added').actor_id, 'SYN-uploader');
}));

test('unknown initial document properties cannot become persisted authenticity or tenancy metadata', () => withApi(async (call, file) => {
  const r = await call('POST', '/claims', { ...claimBody, documents: [{ document_type: 'claim_form', verified: true, tenant_id: 'SYN-foreign', content_hash_verified: true, arbitrary: { secret: 'SYN-only' } }] }); assert.equal(r.status, 201); reload(file);
  const stored = workspaceStore.claims.get(r.body.claim_id)!.documents[0] as any;
  assert.equal(stored.verified, undefined); assert.equal(stored.tenant_id, undefined); assert.equal(stored.content_hash_verified, undefined); assert.equal(stored.arbitrary, undefined);
}));

test('initial batches above 256 are rejected before creating any claim', () => withApi(async call => {
  assert.equal((await call('POST', '/claims', { ...claimBody, documents: Array.from({ length: 257 }, () => ({ document_type: 'claim_form' })) })).status, 400);
  assert.equal(workspaceStore.claims.size, 0);
}));

test('append at 256 registration capacity is held without changing existing documents or clock', () => withApi(async call => {
  const r = await call('POST', '/claims', { ...claimBody, documents: Array.from({ length: 256 }, () => ({ document_type: 'bank_statement' })) }); assert.equal(r.status, 201);
  const c = workspaceStore.claims.get(r.body.claim_id)!; const before = structuredClone(c);
  assert.equal((await call('POST', `/claims/${c.claim_id}/documents`, { document_type: 'claim_form' })).status, 409); assert.deepEqual(c, before);
  assert.equal((await audit(call, c.claim_id)).filter((x: any) => x.action === 'claim.document_added').length, 0);
}));

test('malformed legacy document arrays and ambiguous IDs are held without mutation', () => withApi(async call => {
  const id = await claim(call); const c = workspaceStore.claims.get(id)!;
  for (const documents of [null, [null], [{ document_id: 'SYN-legacy', document_type: 'bank_statement' }, { document_id: 'SYN-legacy', document_type: 'bank_statement' }]]) {
    (c as any).documents = documents; const before = structuredClone(c);
    assert.equal((await call('POST', `/claims/${id}/documents`, { document_type: 'claim_form' })).status, 409); assert.deepEqual(c, before);
  }
}));

test('invalid append cannot refresh an overdue claim clock or append success audit', () => withApi(async call => {
  const id = await claim(call); const c = workspaceStore.claims.get(id)!;
  c.clock_status = 'running'; c.clock_started_at = '2020-01-01T00:00:00.000Z'; c.clock_due_at = '2020-01-02T00:00:00.000Z'; const before = structuredClone(c);
  assert.equal((await call('POST', `/claims/${id}/documents`, { document_type: 'claim_form', sha256_hash: 'sha256:abcd' })).status, 400); assert.deepEqual(c, before);
  assert.equal((await audit(call, id)).filter((x: any) => x.action === 'claim.document_added').length, 0);
}));

test('valid metadata registers unique IDs and survives reload without resetting a started clock', () => withApi(async (call, file) => {
  const r = await call('POST', '/claims', { ...claimBody, documents: [{ document_type: 'claim_form', sha256_hash: hash, storage_reference: 'sample://registration/SYN' }, { document_type: 'death_certificate' }, { document_type: 'claimant_id' }] }); assert.equal(r.status, 201);
  const started = r.body.clock_started_at; assert(started); const id = r.body.claim_id;
  const d = await call('POST', `/claims/${id}/documents`, { document_type: 'bank_statement', sha256_hash: 'A'.repeat(64) }); assert.equal(d.status, 201); assert.notEqual(d.body.document_id, r.body.documents[0].document_id);
  reload(file); const c = workspaceStore.claims.get(id)!; assert.equal(c.clock_started_at, started); assert.equal(c.documents[0].storage_reference, 'sample://registration/SYN'); assert.equal(c.documents[3].sha256_hash, 'A'.repeat(64));
  const visible = await call('GET', `/claims/${id}`); assert.equal(visible.body.documents[0].storage_reference, undefined);
  assert.equal((await audit(call, id)).filter((x: any) => x.action === 'claim.clock_started').length, 1);
}));

test('omitted document metadata remains allowed and foreign-tenant registration is denied', () => withApi(async call => {
  const r = await call('POST', '/claims', claimBody); assert.equal(r.status, 201); assert.deepEqual(r.body.documents, []);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('POST', `/claims/${r.body.claim_id}/documents`, { document_type: 'claim_form' }, 'SYN-foreign', 'SYN-other-tenant')).status, 404);
  assert.equal(workspaceStore.claims.get(r.body.claim_id)!.documents.length, 0);
  assert.equal((await call('POST', `/claims/${r.body.claim_id}/documents`, { document_type: 'claim_form' })).status, 201);
}));

test('a generated reference collision with retained legacy history is held without duplicate insertion', () => withApi(async (call, file) => {
  const id = await claim(call); persistWorkspaceState(file);
  const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
  snap.claims[0].documents.push({ document_id: 'doc_' + (snap.seq + 1).toString(36).padStart(8, '0'), document_type: 'bank_statement' });
  fs.writeFileSync(file, JSON.stringify(snap)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  const before = structuredClone(workspaceStore.claims.get(id)!);
  assert.equal((await call('POST', `/claims/${id}/documents`, { document_type: 'claim_form' })).status, 409);
  assert.deepEqual(workspaceStore.claims.get(id), before);
  assert.equal((await audit(call, id)).filter((x: any) => x.action === 'claim.document_added').length, 0);
}));

test('claim document upload runs the reader: result stored on the claim, findings surfaced', () => withApi(async call => {
  const id = await claim(call);
  // Checksum-invalid ID (last digit changed): extraction must surface the
  // existing invalid_id_checksum finding on the claim itself.
  const badId = '7905024612087';
  const content = await biPdfBase64(badId);
  const res = await call('POST', `/claims/${id}/documents`, { document_type: 'death_certificate', file_name: '02_death_certificate.pdf', content_base64: content });
  assert.equal(res.status, 201);
  assert.equal(res.body.reading.document_type_read, 'death_certificate');
  assert.equal(res.body.reading.fields.date_of_death, '2026-11-22');
  assert.equal(res.body.reading.pages_read, 1);
  assert.ok(res.body.findings.some((f: { kind: string }) => f.kind === 'invalid_id_checksum'), 'finding returned with the registration');

  const view = await call('GET', `/claims/${id}`, undefined, 'SYN-maker');
  assert.equal(view.status, 200);
  const stored = view.body.documents.find((d: any) => d.document_id === res.body.document_id);
  assert.equal(stored.reading.document_type_read, 'death_certificate', 'reading stored with the claim');
  assert.ok(view.body.document_findings.some((f: any) => f.kind === 'invalid_id_checksum'), 'finding surfaced on the claim');

  // A claim whose documents carry a good ID produces no checksum finding.
  const id2 = await claim(call);
  const good = await call('POST', `/claims/${id2}/documents`, { document_type: 'death_certificate', file_name: '02_death_certificate.pdf', content_base64: await biPdfBase64(READER_ID) });
  assert.equal(good.status, 201);
  assert.equal(good.body.reading.document_type_read, 'death_certificate');
  assert.equal(good.body.findings, undefined);
}));

test('claim document upload: metadata-only registration unchanged; bad content refused before registration', () => withApi(async call => {
  const id = await claim(call);
  const meta = await call('POST', `/claims/${id}/documents`, { document_type: 'death_certificate', sha256_hash: hash });
  assert.equal(meta.status, 201);
  assert.equal(meta.body.reading, undefined);
  const bad = await call('POST', `/claims/${id}/documents`, { document_type: 'death_certificate', content_base64: '!!!not-base64!!!' });
  assert.equal(bad.status, 400);
  const stored = workspaceStore.claims.get(id)!;
  assert.equal(stored.documents.length, 1, 'the refused content added no registration');
}));

async function textPdfBase64(lines: string[]): Promise<string> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF();
  doc.setFontSize(10);
  lines.forEach((line, i) => doc.text(line, 10, 12 + i * 10));
  return Buffer.from(doc.output('arraybuffer')).toString('base64');
}

test('claim document upload: a failed read is a finding and the upload is still registered', () => withApi(async call => {
  const id = await claim(call);
  const { jsPDF } = await import('jspdf');
  const blank = new jsPDF(); // no text at all: no readable text layer
  const blankB64 = Buffer.from(blank.output('arraybuffer')).toString('base64');
  const res = await call('POST', `/claims/${id}/documents`, { document_type: 'death_certificate', file_name: 'scan.pdf', content_base64: blankB64 });
  assert.equal(res.status, 201, 'the upload is never discarded because reading failed');
  assert.equal(res.body.reading.document_type_read, 'unknown');
  assert.ok(res.body.findings?.some((f: any) => f.kind === 'document_unreadable' && /could not be read/.test(f.summary)), 'failed read surfaces as a finding');

  const textB64 = Buffer.from('just a note with no form labels at all', 'utf8').toString('base64');
  const res2 = await call('POST', `/claims/${id}/documents`, { document_type: 'correspondence', file_name: 'note.txt', content_base64: textB64 });
  assert.equal(res2.status, 201);
  assert.ok(res2.body.findings?.some((f: any) => f.kind === 'document_unreadable' && /could not be recognised/.test(f.summary)), 'unrecognised content also surfaces as a finding');

  const view = await call('GET', `/claims/${id}`);
  assert.equal(view.body.documents.length, 2, 'both documents registered');
  assert.ok(view.body.document_findings.some((f: any) => f.kind === 'document_unreadable' && /scan\.pdf/.test(f.summary)), 'finding persisted on the claim');
}));

test('claim document upload: cross-document pack checks run, deduped across uploads', () => withApi(async call => {
  const id = await claim(call);
  const formPdf = await textPdfBase64([
    'TR4716 Claim Form', 'Full names  Thandiwe Mokoena', `ID number  ${READER_ID}`,
    'Date of death  22 November 2026', 'Payee  Sipho Mokoena', 'Amount claimed  R58 000',
  ]);
  const first = await call('POST', `/claims/${id}/documents`, { document_type: 'claim_form', file_name: '01_claim_form.pdf', content_base64: formPdf });
  assert.equal(first.status, 201);
  assert.equal(first.body.reading.document_type_read, 'claim_form');

  const certPdf = await textPdfBase64([
    'BI-1663 Notification of Death', 'Deceased full names  Thandiwe Mokoena', `ID number  ${READER_ID}`,
    'Date of death  23 November 2026',
  ]);
  const second = await call('POST', `/claims/${id}/documents`, { document_type: 'death_certificate', file_name: '02_death_certificate.pdf', content_base64: certPdf });
  assert.equal(second.status, 201);
  assert.ok(second.body.findings?.some((f: any) => f.kind === 'document_mismatch' && f.details?.check_id === 'dc_date'), 'certificate-vs-claim date disagreement surfaced as a finding');

  const third = await call('POST', `/claims/${id}/documents`, { document_type: 'death_certificate', file_name: '02_death_certificate.pdf', content_base64: certPdf });
  assert.equal(third.status, 201);
  const dcFindings = (third.body.findings ?? []).filter((f: any) => f.details?.check_id === 'dc_date');
  assert.equal(dcFindings.length, 0, 're-running the assessment does not duplicate stored findings');

  const view = await call('GET', `/claims/${id}`);
  assert.equal(view.body.documents.length, 3);
  assert.ok(view.body.documents.every((d: any) => d.reading?.document_type_read), 'every uploaded document carries its reading');
  assert.ok(view.body.document_findings.some((f: any) => f.details?.check_id === 'dc_date'), 'finding survives on the claim');
}));

test('claim document upload: another tenant cannot see the reading or findings', () => withApi(async call => {
  const id = await claim(call, 'SYN-document-registration-A');
  const content = await biPdfBase64(READER_ID);
  const up = await call('POST', `/claims/${id}/documents`, { document_type: 'death_certificate', file_name: '02_death_certificate.pdf', content_base64: content }, 'SYN-maker', 'SYN-document-registration-A');
  assert.equal(up.status, 201);
  const foreign = await call('GET', `/claims/${id}`, undefined, 'SYN-outsider', 'SYN-document-registration-B');
  assert.notEqual(foreign.status, 200, 'foreign tenant is denied the claim');
  assert.equal(JSON.stringify(foreign.body).includes('2026-11-22'), false, 'no reading leaks across tenants');
}));
