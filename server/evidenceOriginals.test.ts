import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

process.env.NAHASHIELD_DATA_DIR = fs.mkdtempSync(
  path.join(os.tmpdir(), 'nahashield-originals-test-'),
);

const { EvidenceOriginals, evidenceOriginalsRoutes, ORIGINAL_REVIEW_ROLES, ORIGINAL_REVIEW_ACCOUNT_ROLES } =
  await import('./evidenceOriginals');
const { NahaShieldStore } = await import('./store');

const sha = (b: Uint8Array | string) =>
  createHash('sha256').update(b).digest('hex');

const sampleBytes = Buffer.from('synthetic original document bytes');

const sampleMeta = (bytes: Uint8Array) => ({
  filename: 'sample-death-notice.pdf',
  mime_type: 'application/pdf' as const,
  byte_size: bytes.length,
  binary_sha256: sha(bytes),
  capture_mode: 'drag_drop' as const,
  document_class: 'Death Notice / BI-1663' as const,
  pii_redactions_count: 0,
  extracted_refs: [],
  record_count: null,
});

const baseAppend = {
  case_ref: 'SYN-ORIG-01',
  title: 'Originals probe (synthetic)',
  content_summary: 'synthetic originals content',
  evidence_tag: 'Inference' as const,
  source_adapter: 'unit test',
  uploader_id: 'tester',
  actor_role: 'head_of_forensics' as const,
  access_authority: 'test only',
};

test('originals: put/read roundtrip, idempotent re-put, and rejections', () => {
  const org = 'ws_' + 'b2'.repeat(16);
  const originals = new EvidenceOriginals();
  const hash = sha(sampleBytes);

  originals.put(org, hash, sampleBytes);
  assert.deepEqual([...originals.read(org, hash)], [...sampleBytes]);

  // Same content again is idempotent (EEXIST path).
  originals.put(org, hash, sampleBytes);
  assert.deepEqual([...originals.read(org, hash)], [...sampleBytes]);

  // Hash mismatch is refused.
  assert.throws(
    () => originals.put(org, hash, Buffer.from('different bytes')),
    /mismatch/,
  );

  // Oversize payload is refused.
  assert.throws(
    () => originals.put(org, 'f'.repeat(64), Buffer.alloc(5 * 1024 * 1024 + 1)),
    /mismatch/,
  );

  // Invalid identity (bad org or non-hex hash) is refused.
  assert.throws(() => originals.read('', hash), /Invalid/);
  assert.throws(() => originals.read(org, 'not-a-hash'), /Invalid/);
});

test('originals: tamper on disk is detected on read, fail closed', () => {
  const org = 'ws_' + 'c3'.repeat(16);
  const originals = new EvidenceOriginals();
  const hash = sha(sampleBytes);
  originals.put(org, hash, sampleBytes);

  const file = path.join(
    process.env.NAHASHIELD_DATA_DIR!,
    'evidence-originals',
    sha(org),
    hash,
  );
  fs.writeFileSync(file, Buffer.from('tampered content on disk'));
  assert.throws(() => originals.read(org, hash), /integrity/);
});

test('store: appendEvidence retains original bytes and marks original_stored', async () => {
  const store = new NahaShieldStore('ws_' + 'd4'.repeat(16));
  await store.init();
  const meta = sampleMeta(sampleBytes);

  const withBytes = await store.appendEvidence({
    ...baseAppend,
    attachment_meta: meta,
    original_bytes: sampleBytes,
  });
  assert.equal(withBytes.original_stored, true);
  const { bytes, item } = store.readEvidenceOriginal(withBytes.evidence_id);
  assert.deepEqual([...bytes], [...sampleBytes]);
  assert.equal(item.evidence_id, withBytes.evidence_id);

  // Attachment meta without bytes: sealed metadata only, no retained original.
  const metaOnly = await store.appendEvidence({
    ...baseAppend,
    attachment_meta: sampleMeta(Buffer.from('other synthetic doc')),
  });
  assert.notEqual(metaOnly.original_stored, true);
  assert.throws(
    () => store.readEvidenceOriginal(metaOnly.evidence_id),
    /No retained original/,
  );

  // Plain text evidence (no attachment) has no original either.
  const plain = await store.appendEvidence(baseAppend);
  assert.throws(
    () => store.readEvidenceOriginal(plain.evidence_id),
    /No retained original/,
  );
});

test('router: role gate, byte-exact download, audit, cross-tenant denial', async () => {
  const storeA = new NahaShieldStore('ws_' + 'e5'.repeat(16));
  await storeA.init();
  const storeB = new NahaShieldStore('ws_' + 'f6'.repeat(16));
  await storeB.init();

  const item = await storeA.appendEvidence({
    ...baseAppend,
    attachment_meta: sampleMeta(sampleBytes),
    original_bytes: sampleBytes,
  });
  assert.equal(item.original_stored, true);

  const actor = (req: express.Request) => ({
    role: String(req.header('x-nahashield-role') || 'head_of_forensics') as never,
    userId: 'tester',
  });

  const appA = express();
  appA.use('/api/vault', evidenceOriginalsRoutes(() => storeA, actor));
  const srvA = appA.listen(0);
  await new Promise((r) => srvA.once('listening', r));
  const baseA = `http://127.0.0.1:${(srvA.address() as { port: number }).port}`;

  // Allowed role downloads the exact original bytes.
  const ok = await fetch(`${baseA}/api/vault/evidence/${item.evidence_id}/original`, {
    headers: { 'x-nahashield-role': 'legal_recoveries' },
  });
  assert.equal(ok.status, 200);
  assert.deepEqual([...Buffer.from(await ok.arrayBuffer())], [...sampleBytes]);
  assert.match(
    String(ok.headers.get('content-disposition')),
    /attachment; filename="sample-death-notice\.pdf"/,
  );

  // The read is audited.
  const audit = storeA
    .getSnapshot()
    .audit_log.find((a) => a.action === 'EVIDENCE_ORIGINAL_READ');
  assert.ok(audit, 'EVIDENCE_ORIGINAL_READ audit record exists');
  assert.equal(audit!.object_id, item.evidence_id);
  assert.equal(audit!.actor_role, 'legal_recoveries');

  // A valid signed-in role outside the review set is refused.
  const denied = await fetch(
    `${baseA}/api/vault/evidence/${item.evidence_id}/original`,
    { headers: { 'x-nahashield-role': 'finance_cfo' } },
  );
  assert.equal(denied.status, 403);

  srvA.close();

  // Cross-tenant: tenant B's store cannot serve tenant A's evidence id.
  const appB = express();
  appB.use('/api/vault', evidenceOriginalsRoutes(() => storeB, actor));
  const srvB = appB.listen(0);
  await new Promise((r) => srvB.once('listening', r));
  const baseB = `http://127.0.0.1:${(srvB.address() as { port: number }).port}`;
  const cross = await fetch(`${baseB}/api/vault/evidence/${item.evidence_id}/original`, {
    headers: { 'x-nahashield-role': 'head_of_forensics' },
  });
  assert.equal(cross.status, 404);
  srvB.close();

  // Role set is exactly the three evidence-review roles.
  assert.deepEqual(
    [...ORIGINAL_REVIEW_ROLES].sort(),
    ['compliance_dpo', 'head_of_forensics', 'legal_recoveries'],
  );
});

test('router: an insurer admin account downloads its own originals; other accounts on the finance desk do not; another organisation gets 404', async () => {
  const storeA = new NahaShieldStore('ws_' + 'a7'.repeat(16));
  await storeA.init();
  const storeB = new NahaShieldStore('ws_' + 'b8'.repeat(16));
  await storeB.init();
  const item = await storeA.appendEvidence({ ...baseAppend, attachment_meta: sampleMeta(sampleBytes), original_bytes: sampleBytes });
  // A signed-in admin works on the finance desk (no review desk of its own); the account role decides.
  const actor = () => ({ role: 'finance_cfo' as never, userId: 'usr_admin' });
  const account = (req: express.Request) => String(req.header('x-test-account-role') || '') || null;
  const serve = async (store: InstanceType<typeof NahaShieldStore>) => {
    const app = express(); app.use('/api/vault', evidenceOriginalsRoutes(() => store, actor, account));
    const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
    return { srv, base: `http://127.0.0.1:${(srv.address() as { port: number }).port}` };
  };
  const a = await serve(storeA);
  try {
    const ok = await fetch(`${a.base}/api/vault/evidence/${item.evidence_id}/original`, { headers: { 'x-test-account-role': 'insurer_admin' } });
    assert.equal(ok.status, 200);
    assert.deepEqual([...Buffer.from(await ok.arrayBuffer())], [...sampleBytes]);
    const audit = storeA.getSnapshot().audit_log.find((x) => x.action === 'EVIDENCE_ORIGINAL_READ');
    assert.equal(audit!.actor_role, 'insurer_admin');
    for (const role of ['finance', 'executive', '']) {
      const r = await fetch(`${a.base}/api/vault/evidence/${item.evidence_id}/original`, { headers: { 'x-test-account-role': role } });
      assert.equal(r.status, 403, role || 'no account');
    }
  } finally { a.srv.close(); }
  const b = await serve(storeB);
  try {
    const cross = await fetch(`${b.base}/api/vault/evidence/${item.evidence_id}/original`, { headers: { 'x-test-account-role': 'insurer_admin' } });
    assert.equal(cross.status, 404);
  } finally { b.srv.close(); }
  assert.deepEqual([...ORIGINAL_REVIEW_ACCOUNT_ROLES], ['insurer_admin']);
});
