import test from 'node:test';
import assert from 'node:assert/strict';
import { NahaShieldStore } from './store';

const base = {
  case_ref: 'SYN-WORM-01',
  evidence_binding: { kind: 'synthetic' as const },
  title: 'WORM guard probe (synthetic)',
  content_summary: 'synthetic worm guard content',
  evidence_tag: 'Inference' as const,
  source_adapter: 'unit test',
  uploader_id: 'tester',
  actor_role: 'head_of_forensics' as const,
  access_authority: 'test only',
};

test('vault WORM guard: append-only store refuses to extend a corrupted history', async () => {
  const store = new NahaShieldStore('ws_' + 'a1b2c3'.repeat(5) + 'a1');
  await store.init();
  const before = store.getSnapshot().evidence_items.length;

  // A healthy vault accepts an append.
  await store.appendEvidence(base);
  assert.equal(store.getSnapshot().evidence_items.length, before + 1);

  // Corrupt a sealed record in place (bypasses the tamper flag on purpose).
  const items = (store as any).state.evidence_items;
  items[0] = { ...items[0], content_summary: items[0].content_summary + ' [ALTERED]' };

  // The append is refused: WORM semantics fail closed on corrupted history.
  await assert.rejects(() => store.appendEvidence(base), /failed closed/);
  assert.equal(store.getSnapshot().evidence_items.length, before + 1, 'no write landed');
});
