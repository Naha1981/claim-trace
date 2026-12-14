// Evidence audit (14 Dec): downloading an original writes EVIDENCE_ORIGINAL_READ, but nothing read it
// back. The claim's audit trail now shows that row with the reader, the time and the SHA-256.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

process.env.NAHASHIELD_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-evidence-reads-'));
const { evidenceOriginalsRoutes } = await import('./evidenceOriginals');
const { NahaShieldStore, keepAuditRows } = await import('./store');

const bytes = Buffer.from('synthetic original death notice bytes');
const sha = createHash('sha256').update(bytes).digest('hex');
const meta = { filename: 'synthetic-death-notice.pdf', mime_type: 'application/pdf' as const, byte_size: bytes.length, binary_sha256: sha, capture_mode: 'drag_drop' as const, document_class: 'Death Notice / BI-1663' as const, pii_redactions_count: 0, extracted_refs: [], record_count: null };

async function setup(ws: string) {
  const store = new NahaShieldStore(ws);
  await store.init();
  const claimId = store.getSnapshot().claims_preview[0].claim_id;
  const item = await store.appendEvidence({ case_ref: claimId, title: 'Synthetic death notice', content_summary: 'synthetic', evidence_tag: 'Documented Allegation', source_adapter: 'unit test', uploader_id: 'SYN-up', actor_role: 'head_of_forensics', access_authority: 'Synthetic mandate', attachment_meta: meta, original_bytes: bytes });
  const app = express();
  const actor = () => ({ role: 'head_of_forensics' as never, userId: 'usr_syn_reader', displayName: 'reader@synthetic.invalid' });
  const account = (req: express.Request) => String(req.header('x-test-account-role') || '') || null;
  app.use('/api/vault', evidenceOriginalsRoutes(() => store, actor, account));
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  return { store, claimId, item, base, close: () => srv.close() };
}

test('downloading an original shows on the claim audit trail with reader, time and the SHA-256 of the bytes served', async () => {
  const f = await setup('ws_' + 'c3'.repeat(16));
  try {
    const before = Date.now();
    const dl = await fetch(`${f.base}/api/vault/evidence/${f.item.evidence_id}/original`);
    assert.equal(dl.status, 200);
    const served = createHash('sha256').update(Buffer.from(await dl.arrayBuffer())).digest('hex');
    const r = await fetch(`${f.base}/api/vault/claims/${f.claimId}/evidence-reads`);
    assert.equal(r.status, 200);
    const body = await r.json() as { reads: Array<Record<string, string>> };
    assert.equal(body.reads.length, 1);
    const row = body.reads[0];
    assert.equal(row.evidence_id, f.item.evidence_id);
    assert.equal(row.reader_id, 'usr_syn_reader');
    assert.equal(row.reader_name, 'reader@synthetic.invalid');
    assert.equal(row.reader_role, 'head_of_forensics');
    assert.equal(row.binary_sha256, served, 'the hash on the row is the hash of the bytes actually served');
    assert.equal(row.filename, 'synthetic-death-notice.pdf');
    assert.ok(Date.parse(row.at) >= before - 1000 && Date.parse(row.at) <= Date.now() + 1000);
    // The row was read back from storage: a fresh store over the same workspace file sees it too.
    const reopened = new NahaShieldStore('ws_' + 'c3'.repeat(16));
    await reopened.init();
    assert.equal(reopened.evidenceReadsFor(f.claimId)[0]?.audit_id, row.audit_id);
  } finally { f.close(); }
});

test('rows written before this change (no claim reference on the row) are still matched by evidence id', async () => {
  const f = await setup('ws_' + 'c4'.repeat(16));
  try {
    await f.store.logAudit({ actor_role: 'legal_recoveries', actor_id: 'usr_old', action: 'EVIDENCE_ORIGINAL_READ', object_type: 'evidence_item', object_id: f.item.evidence_id, details: { binary_sha256: sha } });
    const reads = f.store.evidenceReadsFor(f.claimId);
    assert.equal(reads.length, 1);
    assert.equal(reads[0].reader_id, 'usr_old');
    assert.equal(reads[0].binary_sha256, sha);
    assert.equal(reads[0].reader_name, null);
  } finally { f.close(); }
});

test('a busy day of other audit rows does not push a download out of the trail', async () => {
  const f = await setup('ws_' + 'c5'.repeat(16));
  try {
    await fetch(`${f.base}/api/vault/evidence/${f.item.evidence_id}/original`).then((r) => r.arrayBuffer());
    for (let i = 0; i < 160; i++) await f.store.logAudit({ actor_role: 'head_of_forensics', actor_id: 'usr_x', action: 'VIEW_SENSITIVE_WORKSPACE', object_type: 'console_view', object_id: 'v' + i });
    assert.equal(f.store.evidenceReadsFor(f.claimId).length, 1);
    assert.ok(f.store.getSnapshot().audit_log.filter((a) => a.action !== 'EVIDENCE_ORIGINAL_READ').length <= 150, 'other rows keep their cap');
  } finally { f.close(); }
});

test('keepAuditRows keeps order, 150 other rows and up to 500 download rows', () => {
  const mk = (action: string, i: number) => ({ audit_id: action + i, action } as never);
  const rows = [...Array.from({ length: 600 }, (_, i) => mk('EVIDENCE_ORIGINAL_READ', i)), ...Array.from({ length: 200 }, (_, i) => mk('OTHER', i))];
  const kept = keepAuditRows(rows) as Array<{ action: string; audit_id: string }>;
  assert.equal(kept.filter((a) => a.action === 'EVIDENCE_ORIGINAL_READ').length, 500);
  assert.equal(kept.filter((a) => a.action === 'OTHER').length, 150);
  assert.equal(kept[0].audit_id, 'EVIDENCE_ORIGINAL_READ0');
});

test("another organisation's store has no such claim (404), and roles outside the claim book are refused (403)", async () => {
  const a = await setup('ws_' + 'c6'.repeat(16));
  const b = await setup('ws_' + 'c7'.repeat(16));
  try {
    await fetch(`${a.base}/api/vault/evidence/${a.item.evidence_id}/original`).then((r) => r.arrayBuffer());
    const cross = await fetch(`${b.base}/api/vault/claims/UPL-ONLY-IN-A/evidence-reads`);
    assert.equal(cross.status, 404);
    const bReads = await (await fetch(`${b.base}/api/vault/claims/${b.claimId}/evidence-reads`)).json() as { reads: unknown[] };
    assert.equal(bReads.reads.length, 0, "organisation B does not see organisation A's download");
    const denied = await fetch(`${a.base}/api/vault/claims/${a.claimId}/evidence-reads`, { headers: { 'x-test-account-role': 'policyholder' } });
    assert.equal(denied.status, 403);
    const bad = await fetch(`${a.base}/api/vault/claims/${encodeURIComponent('../x')}/evidence-reads`);
    assert.equal(bad.status, 400);
  } finally { a.close(); b.close(); }
});
