// Unit tests for the Evidence Vault claim binding and the tamper-demonstration gate (CT-UX-006, NF-1).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bindEvidenceToClaim, demoVaultControl, previewTamper, requestFingerprint, requestKeyHash } from './vaultClaimBinding';
import { computeChainHash, computeContentHash, GENESIS_CHAIN_HASH, verifyEvidenceChain } from '../src/lib/engine/vault';
import type { EvidenceItemRecord } from '../src/lib/engine/types';

const book = [
  { claim_id: 'SYN-CLM-001', policy_ref: 'POL-SYN-1' },
  { claim_id: 'SYN-CLM-002', policy_ref: 'POL-SYN-2' },
  { claim_id: 'SYN-CLM-003', policy_ref: 'POL-SYN-2' },
];

test('binding: an exact claim in the caller\'s book binds; nothing else does', () => {
  assert.deepEqual(bindEvidenceToClaim(book, 'SYN-CLM-001'), { ok: true, claim_id: 'SYN-CLM-001', policy_ref: 'POL-SYN-1' });
  assert.deepEqual(bindEvidenceToClaim(book, '  SYN-CLM-002 '), { ok: true, claim_id: 'SYN-CLM-002', policy_ref: 'POL-SYN-2' });
  for (const [raw, code] of [
    ['', 'CLAIM_REQUIRED'], [undefined, 'CLAIM_REQUIRED'], [null, 'CLAIM_REQUIRED'], [42, 'CLAIM_REQUIRED'], [['SYN-CLM-001'], 'CLAIM_REQUIRED'],
    ['SYN-RC-004', 'CLAIM_NOT_IN_BOOK'], ['syn-clm-001', 'CLAIM_NOT_IN_BOOK'], ['FOREIGN-TENANT-CLM-1', 'CLAIM_NOT_IN_BOOK'], ['S'.repeat(61), 'CLAIM_NOT_IN_BOOK'],
    ['POL-SYN-1', 'POLICY_NOT_CLAIM'], ['POL-SYN-2', 'POLICY_NOT_CLAIM'],
  ] as const) {
    const r = bindEvidenceToClaim(book, raw);
    assert.equal(r.ok, false, String(raw));
    if (!r.ok) { assert.equal(r.code, code, String(raw)); assert.equal(r.status, 422); assert.match(r.error, /Nothing was sealed/); }
  }
  const dup = bindEvidenceToClaim([...book, { claim_id: 'SYN-CLM-001' }], 'SYN-CLM-001');
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.code, 'CLAIM_AMBIGUOUS');
  assert.equal(bindEvidenceToClaim([], 'SYN-CLM-001').ok, false, 'an empty book binds nothing');
});

test('binding: request keys are hashed and fingerprints are order-independent', () => {
  assert.equal(requestKeyHash(''), null);
  assert.equal(requestKeyHash(undefined), null);
  assert.equal(requestKeyHash('x'.repeat(201)), null);
  assert.match(String(requestKeyHash('abc')), /^[a-f0-9]{64}$/);
  assert.notEqual(requestKeyHash('abc'), requestKeyHash('abd'));
  assert.equal(requestFingerprint({ a: '1', b: '2' }), requestFingerprint({ b: '2', a: '1' }));
  assert.notEqual(requestFingerprint({ a: '1', b: '2' }), requestFingerprint({ a: '1', b: '3' }));
});

test('tamper demonstration: absent on an insurer service; synthetic data only for the insurer admin account', () => {
  for (const role of [null, 'insurer_admin', 'policyholder', 'claims_manager']) {
    const g = demoVaultControl({ syntheticData: false, tokenRole: role });
    assert.equal(g.allowed, false);
    if (!g.allowed) assert.equal(g.status, 404, String(role));
  }
  const unsigned = demoVaultControl({ syntheticData: true, tokenRole: null });
  assert.equal(unsigned.allowed, false);
  for (const role of ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'nahalabs_support']) {
    const g = demoVaultControl({ syntheticData: true, tokenRole: role });
    assert.equal(g.allowed, false, role);
    if (!g.allowed) { assert.equal(g.status, 403); assert.match(g.error, new RegExp(role.replace(/_/g, ' '))); }
  }
  assert.deepEqual(demoVaultControl({ syntheticData: true, tokenRole: 'insurer_admin' }), { allowed: true });
});

function chain(n: number): EvidenceItemRecord[] {
  const out: EvidenceItemRecord[] = [];
  for (let i = 0; i < n; i++) {
    const prev = out.length ? out[out.length - 1].chain_hash : GENESIS_CHAIN_HASH;
    const base = { evidence_id: `EVD-${i + 1}`, org_id: 'org', case_ref: 'SYN-CLM-001', evidence_tag: 'Inference' as const, uploader_id: 'u', created_at: '2026-12-18T00:00:00.000Z' };
    const sha = computeContentHash(`summary ${i}`);
    out.push({ ...base, title: 't', content_summary: `summary ${i}`, source_adapter: 's', sha256_content: sha, prev_chain_hash: prev, chain_hash: computeChainHash({ ...base, prev_chain_hash: prev, sha256_content: sha }), access_authority: 'a', custody_log: [] });
  }
  return out;
}

test('tamper demonstration runs on a disposable copy: the input records are never changed', () => {
  const items = chain(3);
  assert.equal(verifyEvidenceChain(items).valid, true);
  const before = JSON.stringify(items);
  const r = previewTamper(items);
  assert.equal(r.valid, false);
  assert.equal(r.failed_evidence_id, 'EVD-2');
  assert.equal(r.stored_vault_changed, false);
  assert.equal(JSON.stringify(items), before);
  assert.equal(verifyEvidenceChain(items).valid, true);
  assert.equal(previewTamper(chain(1)).valid, false, 'one record is not enough for the demonstration; nothing changes');
});

test('server routes: binding runs before any write, and the demonstration routes are gated before the store', () => {
  const src = fs.readFileSync('server.ts', 'utf8');
  for (const route of ["app.post('/api/vault/evidence'", "app.post('/api/vault/ingest'"]) {
    const at = src.indexOf(route);
    const body = src.slice(at, src.indexOf('app.post(', at + 10));
    assert.ok(body.indexOf('bindEvidenceToClaim(') > 0 && body.indexOf('bindEvidenceToClaim(') < body.indexOf('store.appendEvidence('), route);
    assert.ok(!body.includes("'SYN-RC-004'"), `${route} has no default reference`);
    assert.ok(!/case_ref:\s*caseRef[\s\S]{0,40}suggested_case_ref/.test(body));
  }
  for (const route of ["app.post('/api/vault/simulate-tamper'", "app.post('/api/vault/restore'"]) {
    const at = src.indexOf(route);
    const body = src.slice(at, src.indexOf('app.post(', at + 10));
    const gate = body.indexOf('demoVaultControl(');
    const firstUse = Math.min(...['store.', 'previewTamper(', 'getActorContext('].map((x) => body.indexOf(x)).filter((i) => i >= 0));
    assert.ok(gate > 0 && gate < firstUse, `${route} gates before touching the store`);
    assert.ok(!body.includes('simulateTamperAttack('), `${route} never alters stored records`);
  }
});

async function freshStore(run: (store: import('./store').NahaShieldStore) => Promise<void>) {
  const os = await import('node:os'); const path = await import('node:path');
  const { NahaShieldStore } = await import('./store'); const { EvidenceOriginals } = await import('./evidenceOriginals');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-vault-binding-'));
  try {
    const store = new NahaShieldStore('ws_' + 'b6'.repeat(16));
    (store as any).stateFile = path.join(root, 'state.json'); (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
    await store.init(); await run(store);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const seal = (claim: string, summary: string, key: string | null, fingerprint = summary) => ({
  case_ref: claim, title: 'Synthetic note', content_summary: summary, evidence_tag: 'Inference' as const, source_adapter: 'test',
  uploader_id: 'synthetic', actor_role: 'head_of_forensics' as const, access_authority: 'test',
  request: { key_sha256: key ? requestKeyHash(key) : null, fingerprint: requestFingerprint({ f: fingerprint }), content_key: `sum:${computeContentHash(summary)}`, claim_binding: { claim_id: claim, policy_ref: null } },
});

test('store: a repeat returns the sealed record; a reused key or the same content again writes nothing', () => freshStore(async (store) => {
  const items = (): any[] => (store as any).state.evidence_items; const count = async () => items().length;
  const base = await count();
  const first = await store.appendEvidence(seal('SYN-CLM-001', 'note one', 'k1'));
  assert.equal(first.case_ref, 'SYN-CLM-001');
  assert.equal(first.custody_log[0].claim_binding?.claim_id, 'SYN-CLM-001');
  assert.equal(first.custody_log[0].claim_binding?.method, 'server_resolved_from_own_claims_book');
  assert.match(String(first.custody_log[0].request_key), /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(first).includes('"k1"'), 'the raw request key is never stored');
  const again = await store.appendEvidence(seal('SYN-CLM-001', 'note one', 'k1'));
  assert.equal(again.evidence_id, first.evidence_id); assert.equal(again.replayed, true);
  await assert.rejects(store.appendEvidence(seal('SYN-CLM-001', 'note two', 'k1')), (e: any) => e.code === 'IDEMPOTENCY_CONFLICT' && e.status === 409);
  await assert.rejects(store.appendEvidence(seal('SYN-CLM-001', 'note one', 'k2')), (e: any) => e.code === 'DUPLICATE_EVIDENCE' && e.evidence_id === first.evidence_id);
  await assert.rejects(store.appendEvidence(seal('SYN-CLM-001', 'note one', null)), (e: any) => e.code === 'DUPLICATE_EVIDENCE');
  assert.equal(await count(), base + 1, 'only the first request wrote anything');
  const other = await store.appendEvidence(seal('SYN-CLM-002', 'note one', 'k3'));
  assert.equal(other.case_ref, 'SYN-CLM-002', 'the same document may be sealed to a different claim on purpose');
  const burst = await Promise.all(Array.from({ length: 6 }, () => store.appendEvidence(seal('SYN-CLM-003', 'burst', 'k4'))));
  assert.equal(new Set(burst.map((b) => b.evidence_id)).size, 1, 'concurrent repeats seal once');
  assert.equal(await count(), base + 3);
  assert.equal(verifyEvidenceChain(items()).valid, true);
}));

test('insurer service: the routes read the live data mode, so an insurer (or invalid) mode answers 404 for every role', async () => {
  const { syntheticData } = await import('./dataMode');
  // The routes call syntheticData() with no argument, i.e. the server's own environment at request time.
  const src = fs.readFileSync('server.ts', 'utf8');
  assert.equal((src.match(/demoVaultControl\(\{ syntheticData: syntheticData\(\), tokenRole: tokenRoleOf\(req\) \}\)/g) || []).length, 2);
  for (const mode of ['insurer', 'INSURER', 'production', 'demo', '']) {
    const synthetic = syntheticData({ CLAIMTRACE_DATA_MODE: mode } as NodeJS.ProcessEnv);
    if (mode === '') continue; // unset falls back to the sample-data default, covered by the synthetic cases above
    assert.equal(synthetic, false, mode);
    for (const role of [null, 'insurer_admin', 'claims_manager', 'policyholder', 'executive']) {
      const g = demoVaultControl({ syntheticData: synthetic, tokenRole: role });
      assert.equal(g.allowed, false); if (!g.allowed) assert.equal(g.status, 404, `${mode}/${role}`);
    }
  }
});
