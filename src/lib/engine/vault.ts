import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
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

export function sha256Hex(input: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(input)));
}

export function computeContentHash(contentSummary: string): string {
  return sha256Hex(contentSummary);
}

export function computeChainHash(params: {
  seal_version?: 2;
  title?: string;
  source_adapter?: string;
  access_authority?: string;
  attachment_meta?: EvidenceItemRecord['attachment_meta'];
  original_stored?: boolean;
  prev_chain_hash: string;
  sha256_content: string;
  evidence_id: string;
  org_id: string;
  case_ref: string;
  evidence_tag: EvidenceTag;
  uploader_id: string;
  created_at: string;
}): string {
  const canonicalMetadata = JSON.stringify({
    evidence_id: params.evidence_id,
    org_id: params.org_id,
    case_ref: params.case_ref,
    evidence_tag: params.evidence_tag,
    uploader_id: params.uploader_id,
    created_at: params.created_at,
    ...(params.seal_version === 2 ? {
      seal_version: 2, title: params.title, source_adapter: params.source_adapter,
      access_authority: params.access_authority, attachment_meta: params.attachment_meta ? Object.fromEntries(Object.entries(params.attachment_meta).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : null,
      original_stored: params.original_stored === true,
    } : {}),
  });
  return sha256Hex(
    `${params.prev_chain_hash}|${params.sha256_content}|${canonicalMetadata}`,
  );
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

    const expectedChainHash = computeChainHash({
      seal_version: item.seal_version, title: item.title, source_adapter: item.source_adapter,
      access_authority: item.access_authority, attachment_meta: item.attachment_meta, original_stored: item.original_stored,
      prev_chain_hash: item.prev_chain_hash,
      sha256_content: item.sha256_content,
      evidence_id: item.evidence_id,
      org_id: item.org_id,
      case_ref: item.case_ref,
      evidence_tag: item.evidence_tag,
      uploader_id: item.uploader_id,
      created_at: item.created_at,
    });

    if (item.chain_hash !== expectedChainHash) {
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


/** Recover append order from sealed links, never from event timestamps or IDs. */
export function orderEvidenceChain(items: EvidenceItemRecord[]): EvidenceItemRecord[] {
  const successors = new Map<string, EvidenceItemRecord>();
  for (const item of items) {
    if (successors.has(item.prev_chain_hash)) throw new Error('Evidence chain has a fork or multiple roots');
    successors.set(item.prev_chain_hash, item);
  }
  const ordered: EvidenceItemRecord[] = [];
  let previous = GENESIS_CHAIN_HASH;
  while (successors.has(previous)) {
    const item = successors.get(previous)!;
    successors.delete(previous); ordered.push(item); previous = item.chain_hash;
  }
  if (successors.size || !verifyEvidenceChain(ordered).valid) throw new Error('Evidence chain is incomplete, cyclic or invalid');
  return ordered;
}
