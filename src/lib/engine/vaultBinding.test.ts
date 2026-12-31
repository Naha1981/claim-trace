// Phase 2.1: binding_kind is part of the sealed chain metadata for records
// created with a classification (hash v2), while historical records without
// one keep verifying under the original v1 canonical form — never rehashed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { computeChainHash, computeContentHash, GENESIS_CHAIN_HASH, verifyEvidenceChain } from './vault';
import { buildSeedEvidenceVault } from '../../../db/seeds/syntheticData';
import type { EvidenceBindingKind, EvidenceItemRecord } from './types';

function sealChain(specs: Array<{ case_ref: string; binding_kind?: EvidenceBindingKind }>): EvidenceItemRecord[] {
  let prev = GENESIS_CHAIN_HASH;
  return specs.map((spec, i) => {
    const content_summary = `Synthetic sealed evidence ${i + 1}`;
    const item = {
      evidence_id: `EVD-${String(i + 1).padStart(4, '0')}`,
      org_id: 'org_demo',
      case_ref: spec.case_ref,
      ...(spec.binding_kind ? { binding_kind: spec.binding_kind } : {}),
      title: 'Synthetic',
      content_summary,
      evidence_tag: 'Inference' as const,
      source_adapter: 'unit test',
      sha256_content: computeContentHash(content_summary),
      prev_chain_hash: prev,
      chain_hash: '',
      uploader_id: 'usr_1',
      access_authority: 'test only',
      custody_log: [],
      created_at: `2026-12-01T08:00:00.000Z`,
    } as EvidenceItemRecord;
    item.chain_hash = computeChainHash(item);
    prev = item.chain_hash;
    return item;
  });
}

test('v2 records (with binding_kind) verify, and altering the kind after sealing breaks the chain', () => {
  const chain = sealChain([
    { case_ref: 'CLM-A-001', binding_kind: 'claim' },
    { case_ref: 'POL-A-001', binding_kind: 'policy' },
    { case_ref: 'SYN-RC-004', binding_kind: 'synthetic' },
  ]);
  assert.equal(verifyEvidenceChain(chain).valid, true);

  const alteredKind = chain.map((item, i) => (i === 0 ? { ...item, binding_kind: 'policy' as const } : item));
  assert.equal(verifyEvidenceChain(alteredKind).valid, false, 'claim -> policy relabel must fail');
  assert.equal(verifyEvidenceChain(alteredKind).failed_evidence_id, 'EVD-0001');

  const removedKind = chain.map((item, i) => {
    if (i !== 1) return item;
    const { binding_kind: _dropped, ...rest } = item;
    return rest as EvidenceItemRecord;
  });
  assert.equal(verifyEvidenceChain(removedKind).valid, false, 'dropping binding_kind must fail (v1 form != sealed v2 hash)');
});

test('legacy v1 records (no binding_kind) still verify under the original canonical form', () => {
  // Hand-compute a v1 hash exactly as pre-Phase-2.1 code did, then verify.
  const content_summary = 'Synthetic legacy evidence';
  const sha256_content = computeContentHash(content_summary);
  const canonical = JSON.stringify({
    evidence_id: 'EVD-0001', org_id: 'org_demo', case_ref: 'CLM-LEGACY-1',
    evidence_tag: 'Inference', uploader_id: 'usr_1', created_at: '2026-01-01T08:00:00.000Z',
  });
  const chain_hash = createHash('sha256').update(`${GENESIS_CHAIN_HASH}|${sha256_content}|${canonical}`).digest('hex');
  const legacy: EvidenceItemRecord = {
    evidence_id: 'EVD-0001', org_id: 'org_demo', case_ref: 'CLM-LEGACY-1',
    title: 'Legacy', content_summary, evidence_tag: 'Inference', source_adapter: 'unit test',
    sha256_content, prev_chain_hash: GENESIS_CHAIN_HASH, chain_hash,
    uploader_id: 'usr_1', access_authority: 'test only', custody_log: [], created_at: '2026-01-01T08:00:00.000Z',
  };
  assert.equal(verifyEvidenceChain([legacy]).valid, true, 'historical record verifies untouched');
  assert.equal(computeChainHash({ ...legacy, prev_chain_hash: GENESIS_CHAIN_HASH, sha256_content }), chain_hash, 'v1 hash is bit-for-bit the pre-2.1 hash');

  // Records sealed in the Phase-2 window carry binding_kind but were hashed
  // with the v1 canonical form (binding_kind was not yet in the hash). They
  // must keep verifying — verification accepts either form; only records
  // sealed from Phase 2.1 onward are kind-tamper-evident (v2).
  const phase2Window: EvidenceItemRecord = { ...legacy, binding_kind: 'claim' };
  assert.equal(verifyEvidenceChain([phase2Window]).valid, true, 'Phase-2-window record (kind present, v1 hash) still verifies');
});

test('a mixed chain (legacy seed items followed by v2 appends) verifies end to end', () => {
  const seed = buildSeedEvidenceVault();
  assert.ok(seed.length > 0 && seed.every((i) => i.binding_kind === undefined), 'seed vault is legacy-shaped');
  let prev = seed[seed.length - 1].chain_hash;
  const appended = ['claim', 'policy', 'synthetic'].map((kind, i) => {
    const content_summary = `Synthetic v2 append ${i + 1}`;
    const item = {
      evidence_id: `EVD-9${String(i + 1).padStart(3, '0')}`,
      org_id: seed[0].org_id,
      case_ref: kind === 'claim' ? 'CLM-NEW-1' : kind === 'policy' ? 'POL-NEW-1' : 'SYN-RC-004',
      binding_kind: kind as EvidenceBindingKind,
      title: 'Synthetic append',
      content_summary,
      evidence_tag: 'Inference' as const,
      source_adapter: 'unit test',
      sha256_content: computeContentHash(content_summary),
      prev_chain_hash: prev,
      chain_hash: '',
      uploader_id: 'usr_1',
      access_authority: 'test only',
      custody_log: [],
      created_at: '2026-12-02T08:00:00.000Z',
    } as EvidenceItemRecord;
    item.chain_hash = computeChainHash(item);
    prev = item.chain_hash;
    return item;
  });
  assert.equal(verifyEvidenceChain([...seed, ...appended]).valid, true);
});
