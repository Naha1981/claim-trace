// Small display helpers shared by the claims agent sidebar panels.
import type { ClaimAgentProposalRecord } from '../../lib/engine/types';

export function formatShortIso(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function proposalTypeLabel(
  t: ClaimAgentProposalRecord['proposal_type'],
): string {
  switch (t) {
    case 'append_evidence_finding':
      return 'Evidence Vault Write-Back';
    case 'draft_basdeo_notice':
      return 'Basdeo Deferment Notice';
    case 'flag_human_review_hold':
      return 'Human Review Hold';
  }
}
