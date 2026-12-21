// UX v2 import, step 2: the column mapping a person confirmed is what the server reads.
// Without the header, columns are matched exactly as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { uploadStoreRoutes, type StoreLike } from './uploadStore';
import type { ClaimPreviewRecord, LedgerEntryInput } from '../src/lib/engine/types';

async function app() {
  const claims: ClaimPreviewRecord[] = [];
  const ledger: LedgerEntryInput[] = [];
  const store: StoreLike = {
    getSnapshot: () => ({ claims_preview: claims, ledger_entries: ledger }),
    addUploadedClaims: async (p) => { claims.push(...p.claims); ledger.push(...p.ledger); },
  };
  const a = express();
  a.use(express.json({ limit: '8mb' }));
  a.use((req, _res, next) => { (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role: 'insurer_admin', tenant_id: 'ten_a', user_id: 'usr_a', email: 'admin@ten-a.test' } }; next(); });
  a.use('/api/intake', uploadStoreRoutes(() => store, () => true));
  const server = a.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/intake`;
  return { claims, base, close: () => server.close() };
}
const post = (base: string, text: string, mapping?: unknown) => fetch(`${base}/store-file`, {
  method: 'POST',
  headers: { 'content-type': 'text/csv', 'x-file-name': encodeURIComponent('synthetic.csv'), ...(mapping === undefined ? {} : { 'x-column-mapping': typeof mapping === 'string' ? mapping : encodeURIComponent(JSON.stringify(mapping)) }) },
  body: text,
});

// "claim_no" is a known alias of claim_ref; "ref_b" is not. The person picks ref_b on the mapping screen.
const CSV = 'claim_no,ref_b,amount_zar\nSYN-A-1,SYN-B-1,1000\nSYN-A-2,SYN-B-2,2000\n';

test('without a confirmed mapping, columns are matched exactly as before', async () => {
  const t = await app();
  try {
    const r = await post(t.base, CSV);
    assert.equal(r.status, 200);
    assert.deepEqual(t.claims.map((c) => c.claim_id), ['SYN-A-1', 'SYN-A-2']);
  } finally { t.close(); }
});

test('with a confirmed mapping, only the confirmed columns are read', async () => {
  const t = await app();
  try {
    const r = await post(t.base, CSV, { claim_ref: 'ref_b', amount_zar: 'amount_zar' });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.deepEqual(t.claims.map((c) => c.claim_id), ['SYN-B-1', 'SYN-B-2']);
    assert.ok(j.columns_mapped.some((c: { from: string; to: string }) => c.from === 'ref_b' && c.to === 'claim_ref'));
  } finally { t.close(); }
});

test('an unreadable or unknown mapping is refused and nothing is added', async () => {
  const t = await app();
  try {
    for (const bad of ['%7Bnot-json', encodeURIComponent('[1,2]'), { not_a_column: 'claim_no' }, { claim_ref: 42 }]) {
      const r = await post(t.base, CSV, bad);
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.equal((await r.json()).code, 'MAPPING_INVALID');
    }
    assert.equal(t.claims.length, 0);
  } finally { t.close(); }
});
