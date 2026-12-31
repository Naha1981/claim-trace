import type { EvidenceBindingKind } from './types';

/**
 * Which namespace an evidence record's case reference belongs to (CT-UX-006c):
 * a claim in the workspace book, a consent policy, or synthetic test
 * evidence. Prefer the kind sealed onto the record at append time; older
 * records are classified from the workspace books the caller passes in.
 * Anything in neither book is synthetic reference material by construction
 * (seeded sample records and explicitly authorised synthetic seals).
 */
export function evidenceBindingKind(
  item: { case_ref: string; binding_kind?: EvidenceBindingKind },
  claimRefs: Iterable<string>,
  policyRefs: Iterable<string>,
): EvidenceBindingKind {
  if (item.binding_kind === 'claim' || item.binding_kind === 'policy' || item.binding_kind === 'synthetic') {
    return item.binding_kind;
  }
  if ([...claimRefs].includes(item.case_ref)) return 'claim';
  if ([...policyRefs].includes(item.case_ref)) return 'policy';
  return 'synthetic';
}

export function evidenceBindingLabel(kind: EvidenceBindingKind): string {
  if (kind === 'claim') return 'Claim-linked';
  if (kind === 'policy') return 'Policy-linked (consent)';
  return 'Synthetic test evidence';
}

/** What an evidence row is allowed to say on screen. A simulated source can never read as a verified fact. */
export function isSimulatedSource(sourceAdapter: string | undefined | null): boolean {
  return /simulated|fictional|\bsample\b/i.test(sourceAdapter ?? '');
}

export function displayEvidenceTag(tag: string, sourceAdapter: string | undefined | null): string {
  if (tag === 'Verified Fact' && isSimulatedSource(sourceAdapter)) return 'Sample record (simulated source), not verified';
  return tag;
}
