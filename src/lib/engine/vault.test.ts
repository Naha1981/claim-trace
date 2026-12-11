import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex, computeChainHash, GENESIS_CHAIN_HASH, orderByChainLinks, verifyEvidenceChain } from './vault';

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

function sealedChain(dates: string[]) {
  let prev = GENESIS_CHAIN_HASH;
  return dates.map((created_at, i) => {
    const content_summary = `Synthetic evidence ${i + 1}`;
    const item = { evidence_id: `EVD-${String(i + 1).padStart(4, '0')}`, org_id: 'org_demo', case_ref: 'SYN-1', evidence_tag: 'Inference' as const, uploader_id: 'usr_1', created_at, content_summary, sha256_content: sha256Hex(content_summary), prev_chain_hash: prev, chain_hash: '' };
    item.chain_hash = computeChainHash(item);
    prev = item.chain_hash;
    return item;
  });
}

test('a database read ordered by date is put back in chain order, so a valid vault stays valid', () => {
  // Item 3 is dated before item 2 but was appended after it (as in the seed data).
  const chain = sealedChain(['2026-10-01T08:00:00.000Z', '2026-11-23T10:00:00.000Z', '2026-11-13T15:00:00.000Z']);
  const byDate = [...chain].sort((a, b) => a.created_at.localeCompare(b.created_at));
  assert.equal(verifyEvidenceChain(byDate as never).valid, false, 'date order alone breaks the chain');
  const restored = orderByChainLinks(byDate);
  assert.deepEqual(restored.map((x) => x.evidence_id), ['EVD-0001', 'EVD-0002', 'EVD-0003']);
  assert.equal(verifyEvidenceChain(restored as never).valid, true);
});

test('chain ordering never hides tampering: a gap, a fork or an edit still fails verification', () => {
  const chain = sealedChain(['2026-10-01T08:00:00.000Z', '2026-10-02T08:00:00.000Z', '2026-10-03T08:00:00.000Z']);
  const gap = [chain[0], chain[2]];
  assert.deepEqual(orderByChainLinks(gap), gap, 'deleted middle item: input order kept');
  assert.equal(verifyEvidenceChain(orderByChainLinks(gap) as never).valid, false);
  const fork = [...chain, { ...chain[2], evidence_id: 'EVD-0099' }];
  assert.deepEqual(orderByChainLinks(fork), fork, 'two items on one link: input order kept');
  const edited = chain.map((x, i) => (i === 1 ? { ...x, content_summary: 'changed' } : x));
  assert.equal(verifyEvidenceChain(orderByChainLinks(edited) as never).valid, false, 'edited content still caught');
  assert.deepEqual(orderByChainLinks([]), []);
});
