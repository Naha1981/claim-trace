import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { NahaShieldStore } from '../../server/store';

const connection = process.env.DATABASE_TEST_URL;
if (!connection) throw Error('DATABASE_TEST_URL must point to a disposable synthetic PostgreSQL database. Never use a client database.');
process.env.DATABASE_URL = connection;
process.env.NODE_ENV = 'test';

test('PostgreSQL migrations, original metadata seals, audit and append-only enforcement survive reload', async () => {
  const bytes = Buffer.from('SYNTHETIC POSTGRES ORIGINAL');
  const hash = createHash('sha256').update(bytes).digest('hex');
  const store = new NahaShieldStore();
  const reloaded = new NahaShieldStore();
  try {
    await store.init();
    assert.equal(store.dbMode, 'postgres', 'fallback cannot pass this test');
    assert.equal(store.getSnapshot().vault_verification.valid, true);
    const item = await store.appendEvidence({
      case_ref: 'SYN-POSTGRES-RELEASE', title: 'Synthetic PostgreSQL persistence check', content_summary: 'Synthetic release validation only.',
      evidence_tag: 'Unknown', source_adapter: 'Integration test', uploader_id: 'synthetic-reviewer', actor_role: 'head_of_forensics', access_authority: 'Synthetic test only',
      original_bytes: bytes,
      attachment_meta: { filename: 'synthetic.txt', mime_type: 'text/plain', byte_size: bytes.length, binary_sha256: hash, capture_mode: 'drag_drop', document_class: 'Insurance Document / Statement', pii_redactions_count: 0, extracted_refs: [], record_count: null },
    });
    await reloaded.init();
    assert.equal(reloaded.dbMode, 'postgres');
    assert.equal(reloaded.getSnapshot().vault_verification.valid, true);
    const saved = reloaded.getSnapshot().evidence_items.find(row => row.evidence_id === item.evidence_id)!;
    assert.equal(saved.seal_version, 2);
    assert.equal(saved.attachment_meta?.binary_sha256, hash);
    assert.deepEqual(reloaded.readEvidenceOriginal(item.evidence_id).bytes, bytes);
    assert(reloaded.getSnapshot().audit_log.some(row => row.action === 'EVIDENCE_APPENDED' && row.object_id === item.evidence_id));
    // Prove the database trigger, not just an in-memory API convention.
    await assert.rejects(() => (reloaded as any).pool.query('UPDATE evidence_items SET title=$1 WHERE evidence_id=$2', ['ALTERED', item.evidence_id]), /append-only/);
  } finally { await store.close(); await reloaded.close(); }
});
