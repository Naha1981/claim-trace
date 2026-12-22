import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NahaShieldStore } from './store';
import { EvidenceOriginals } from './evidenceOriginals';

async function isolated(run: (store: NahaShieldStore) => Promise<void>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-remove-scope-'));
  try {
    const store = new NahaShieldStore('ws_' + 'b7'.repeat(16));
    const file = path.join(root, 'state.json');
    (store as any).stateFile = file;
    (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
    await store.init();
    await run(store);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// P2-1: removeClaims may only use the pooled PostgreSQL path on the 'original'
// workspace, whose rows live under DEFAULT_ORG_ID. A non-original workspace must
// never issue that DELETE — here proven with zero pool queries and a fail-closed
// guard if a pool is ever wrongly attached.
test('a non-original workspace never touches PostgreSQL through removeClaims', () => isolated(async (store) => {
  assert.equal((store as any).pool ?? null, null, 'workspace stores carry no pooled connection');
  const ids = store.getSnapshot().claims_preview.map((c) => c.claim_id);
  assert.ok(ids.length >= 2, 'seed workspace has at least two claims');

  const removed = await store.removeClaims([ids[0]], 'synthetic', 'insurer_admin');
  assert.equal(removed, 1);
  assert(!store.getSnapshot().claims_preview.some((c) => c.claim_id === ids[0]));

  let queries = 0;
  (store as any).pool = {
    connect: async () => ({ query: async () => { queries++; return { rows: [] }; }, release: () => {} }),
  };
  await assert.rejects(() => store.removeClaims([ids[1]]), /REMOVE_CLAIMS_PG_SCOPE_VIOLATION/);
  assert.equal(queries, 0, 'the scope guard refuses before any query runs');
  assert(store.getSnapshot().claims_preview.some((c) => c.claim_id === ids[1]), 'the refused claim is untouched');
  (store as any).pool = null;
}));
