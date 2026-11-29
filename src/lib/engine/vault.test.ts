import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex, computeChainHash, GENESIS_CHAIN_HASH, verifyEvidenceChain } from './vault';

// P0-6: the vault hashing is pure TypeScript now so the browser dev bundle
// renders. These vectors and the differential check pin it to the exact
// outputs Node's crypto produced before the swap.

test('sha256 known-answer vectors', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
});

test('sha256 matches Node crypto on varied inputs (multi-block, unicode, long)', () => {
  const samples = [
    'Thabiso Naha - CLM-2026-00421',
    'R75,000 protected. R75,000 saved. ✓',
    'x'.repeat(1000),
    JSON.stringify({ evidence_id: 'evd_1', org_id: 'org', case_ref: 'CLM-2026-00887' }),
  ];
  for (const s of samples) {
    assert.equal(sha256Hex(s), createHash('sha256').update(s, 'utf8').digest('hex'));
  }
});

test('chain hash and verification still work end to end', () => {
  const content = 'Death certificate scan, certified copy';
  const sha = sha256Hex(content);
  const params = {
    prev_chain_hash: GENESIS_CHAIN_HASH,
    sha256_content: sha,
    evidence_id: 'evd_test1',
    org_id: 'org_demo',
    case_ref: 'CLM-2026-00421',
    evidence_tag: 'Verified Fact' as const,
    uploader_id: 'usr_1',
    created_at: '2026-11-29T06:00:00.000Z',
  };
  const chain = computeChainHash(params);
  assert.equal(chain.length, 64);
  assert.equal(chain, computeChainHash(params), 'deterministic');
  const result = verifyEvidenceChain([
    {
      evidence_id: params.evidence_id,
      content_summary: content,
      sha256_content: sha,
      chain_hash: chain,
      prev_chain_hash: GENESIS_CHAIN_HASH,
      evidence_tag: params.evidence_tag,
      org_id: params.org_id,
      case_ref: params.case_ref,
      uploader_id: params.uploader_id,
      created_at: params.created_at,
    } as never,
  ]);
  assert.equal(result.valid, true);
});
