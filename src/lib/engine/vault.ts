import type {
  EvidenceItemRecord,
  EvidenceTag,
  VaultVerificationResult,
} from './types';

export const GENESIS_CHAIN_HASH =
  '0000000000000000000000000000000000000000000000000000000000000000';

export const VALID_EVIDENCE_TAGS: ReadonlySet<EvidenceTag> = new Set([
  'Verified Fact',
  'Documented Allegation',
  'Inference',
  'Hypothesis',
  'Unknown',
]);

// Isomorphic SHA-256 in pure TypeScript. The vault hash chain runs in the
// browser bundle as well as on the server, so node:crypto cannot be imported
// here (it blanked `npm run dev` - audit P0-6). Correctness is pinned by
// known-answer vectors in vault.test.ts and by the recorded chain hashes in
// the engine tests, which were produced by Node's crypto implementation.
const SHA256_K: readonly number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLength = bytes.length * 8;
  const paddedLength = (((bytes.length + 8) >> 6) + 1) << 6;
  const buffer = new ArrayBuffer(paddedLength);
  const view = new DataView(buffer);
  new Uint8Array(buffer).set(bytes);
  view.setUint8(bytes.length, 0x80);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(paddedLength - 4, bitLength >>> 0);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, '0')).join('');
}

export function computeContentHash(contentSummary: string): string {
  return sha256Hex(contentSummary);
}

/**
 * Chain-hash canonical metadata, versioned (Phase 2.1):
 * - v1 (legacy): records sealed before `binding_kind` existed hash exactly
 *   the metadata below — unchanged, so historical chains still verify and
 *   are never rehashed.
 * - v2: records sealed with a `binding_kind` hash the same metadata plus
 *   `v: 2` and the binding kind, so altering the classification after
 *   sealing breaks verification.
 * `computeChainHash` selects by the presence of `binding_kind` in its
 * parameters. `verifyEvidenceChain` accepts either form (see there), which
 * keeps pre-kind records and Phase-2-window records (kind present, hashed
 * v1) verifiable forever, while v2-sealed records fail closed on any kind
 * alteration or removal. Nothing is ever rehashed to migrate a record.
 */
export function computeChainHash(params: {
  prev_chain_hash: string;
  sha256_content: string;
  evidence_id: string;
  org_id: string;
  case_ref: string;
  evidence_tag: EvidenceTag;
  uploader_id: string;
  created_at: string;
  binding_kind?: string;
}): string {
  const bindingKind = typeof params.binding_kind === 'string' && params.binding_kind.length > 0 ? params.binding_kind : null;
  const canonicalMetadata = JSON.stringify(
    bindingKind
      ? {
          v: 2,
          evidence_id: params.evidence_id,
          org_id: params.org_id,
          case_ref: params.case_ref,
          binding_kind: bindingKind,
          evidence_tag: params.evidence_tag,
          uploader_id: params.uploader_id,
          created_at: params.created_at,
        }
      : {
          evidence_id: params.evidence_id,
          org_id: params.org_id,
          case_ref: params.case_ref,
          evidence_tag: params.evidence_tag,
          uploader_id: params.uploader_id,
          created_at: params.created_at,
        },
  );
  return sha256Hex(
    `${params.prev_chain_hash}|${params.sha256_content}|${canonicalMetadata}`,
  );
}

/**
 * Puts evidence items in the order their stored chain links describe, starting
 * from the genesis link. A database read ordered by date can disagree with
 * append order (an item dated earlier can be appended later). Uses only the
 * stored hashes, never recomputes them; when the links do not form one
 * complete chain (fork, gap, deleted item, cycle) the input order is returned
 * unchanged so verification still reports the break.
 */
export function orderByChainLinks<T extends Pick<EvidenceItemRecord, 'prev_chain_hash' | 'chain_hash'>>(items: T[]): T[] {
  const byPrev = new Map<string, T[]>();
  for (const item of items) {
    const list = byPrev.get(item.prev_chain_hash) ?? [];
    list.push(item);
    byPrev.set(item.prev_chain_hash, list);
  }
  const ordered: T[] = [];
  let link = GENESIS_CHAIN_HASH;
  while (ordered.length < items.length) {
    const next = byPrev.get(link);
    if (!next || next.length !== 1) return items.slice();
    ordered.push(next[0]);
    link = next[0].chain_hash;
  }
  return ordered;
}

/**
 * Verifies an ordered chronological sequence of append-only evidence items.
 * Fails closed on any missing tag, content hash mismatch, prev_chain_hash break,
 * or chain_hash mismatch.
 */
export function verifyEvidenceChain(
  items: EvidenceItemRecord[],
): VaultVerificationResult {
  let expectedPrevHash = GENESIS_CHAIN_HASH;
  const merkleRoot = computeMerkleRoot(items);

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];

    if (!item.evidence_tag || !VALID_EVIDENCE_TAGS.has(item.evidence_tag)) {
      return {
        merkle_root: merkleRoot,
        valid: false,
        checked_count: i + 1,
        failed_index: i,
        failed_evidence_id: item.evidence_id,
        reason: `Missing or invalid evidence_tag on ${item.evidence_id}`,
      };
    }

    const actualContentHash = computeContentHash(item.content_summary);
    if (actualContentHash !== item.sha256_content) {
      return {
        merkle_root: merkleRoot,
        valid: false,
        checked_count: i + 1,
        failed_index: i,
        failed_evidence_id: item.evidence_id,
        reason: `Content hash mismatch on ${item.evidence_id} (payload modified after sealing)`,
      };
    }

    if (item.prev_chain_hash !== expectedPrevHash) {
      return {
        merkle_root: merkleRoot,
        valid: false,
        checked_count: i + 1,
        failed_index: i,
        failed_evidence_id: item.evidence_id,
        reason: `Previous chain link broken at ${item.evidence_id} (prior item altered or deleted)`,
      };
    }

    // Backwards-compatible verification (Phase 2.1): a record verifies when
    // its sealed hash matches the v2 canonical form (binding_kind included)
    // or the legacy v1 form. Records sealed before binding_kind existed
    // have no kind and match only v1; records sealed in the Phase-2 window
    // carry a kind but were hashed v1 and also match; records sealed now
    // hash v2, so altering or removing their kind matches neither form and
    // fails. New seals always use v2 (see computeChainHash).
    const hashParams = {
      prev_chain_hash: item.prev_chain_hash,
      sha256_content: item.sha256_content,
      evidence_id: item.evidence_id,
      org_id: item.org_id,
      case_ref: item.case_ref,
      evidence_tag: item.evidence_tag,
      uploader_id: item.uploader_id,
      created_at: item.created_at,
    };
    const expectedChainHashes = item.binding_kind
      ? [computeChainHash({ ...hashParams, binding_kind: item.binding_kind }), computeChainHash(hashParams)]
      : [computeChainHash(hashParams)];

    if (!expectedChainHashes.includes(item.chain_hash)) {
      return {
        merkle_root: merkleRoot,
        valid: false,
        checked_count: i + 1,
        failed_index: i,
        failed_evidence_id: item.evidence_id,
        reason: `Chain hash signature invalid at ${item.evidence_id}`,
      };
    }

    expectedPrevHash = item.chain_hash;
  }

  return {
    merkle_root: merkleRoot,
    valid: true,
    checked_count: items.length,
    failed_index: null,
    failed_evidence_id: null,
    reason: null,
  };
}

/**
 * Merkle tree over the evidence chain. Leaves are the per-item chain_hash
 * values in chain order; a parent is sha256(left|right), an odd final leaf is
 * paired with itself. One root fingerprints the whole vault: any changed,
 * reordered or deleted record changes it.
 */
export function computeMerkleRoot(
  items: Pick<EvidenceItemRecord, 'chain_hash'>[],
): string | null {
  if (items.length === 0) return null;
  let level = items.map((i) => i.chain_hash);
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const right = i + 1 < level.length ? level[i + 1] : level[i];
      next.push(sha256Hex(`${level[i]}|${right}`));
    }
    level = next;
  }
  return level[0];
}

export interface MerkleProofStep {
  hash: string;
  side: 'left' | 'right';
}

/** Inclusion proof for one record: the sibling hashes up to the root. */
export function computeMerkleProof(
  items: Pick<EvidenceItemRecord, 'chain_hash' | 'evidence_id'>[],
  evidenceId: string,
): MerkleProofStep[] | null {
  let index = items.findIndex((i) => i.evidence_id === evidenceId);
  if (index < 0 || items.length === 0) return null;
  let level = items.map((i) => i.chain_hash);
  const proof: MerkleProofStep[] = [];
  while (level.length > 1) {
    const sibling = index % 2 === 0 ? index + 1 : index - 1;
    proof.push({
      hash: level[sibling] ?? level[index],
      side: index % 2 === 0 ? 'right' : 'left',
    });
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const right = i + 1 < level.length ? level[i + 1] : level[i];
      next.push(sha256Hex(`${level[i]}|${right}`));
    }
    level = next;
    index = Math.floor(index / 2);
  }
  return proof;
}

/** Recomputes a root from a leaf and its proof; true when it matches. */
export function verifyMerkleProof(
  root: string,
  leafChainHash: string,
  proof: MerkleProofStep[],
): boolean {
  let acc = leafChainHash;
  for (const step of proof) {
    acc =
      step.side === 'right'
        ? sha256Hex(`${acc}|${step.hash}`)
        : sha256Hex(`${step.hash}|${acc}`);
  }
  return acc === root;
}
