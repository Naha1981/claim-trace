import { evaluateLedgerEntry, partitionLedgerSnapshots } from './ledger';
import { ledgerIdentity, stableLedgerValue, uniqueLedgerRecords } from './ledgerIntegrity';
import { DEFAULT_ORG_RULES } from './rules';
import type { EvidenceItemRecord, LedgerEntryInput } from './types';

export type ValuePath = 'recovery' | 'prevention' | 'avoided_cost' | 'not_an_outcome';
export const VALUE_PROOF_LIMIT = 'Fictional sample review only. Related case metadata is not outcome substantiation. No authenticated bank cash, validated counterfactual, independent assurance or report-release authority is established.';
export const VALUE_REQUIREMENTS: Record<ValuePath, readonly string[]> = {
  recovery: [
    'Original settled incorrect payment and loss classification, with claim, insurer and currency binding.',
    'Unique incoming bank transaction, receipt-to-loss allocation and independent bank-statement reconciliation; resolve aliases.',
    'Refunds, reversals and corrections netted against the same principal; promises, judgments and demands excluded from cash.',
    'Distinct authorised Finance and investigation approvals bound to the exact outcome, evidence, amount and version.',
    'Released as-of snapshot, costs, attribution and correction history; no duplicate credit across outcomes or periods.',
  ],
  prevention: [
    'Timestamped intervention before payment, with the original payable amount and payment-system evidence.',
    'Final lawful outcome and evidence that the payment did not occur; a temporary hold or open review is not a saving.',
    'Independent counterfactual and existing-control comparison showing incremental impact attributable to this intervention.',
    'Distinct authorised Finance and investigation approvals; false positives, appeals and later payments accounted for.',
    'Non-overlapping principal, costs, period and attribution policy frozen in a reviewed release snapshot.',
  ],
  avoided_cost: [
    'Approved baseline spend that would otherwise have occurred, not a speculative asset or recovery estimate.',
    'Evidence that the spend was actually avoided and not merely deferred or transferred.',
    'Independent incremental attribution, actual review/legal costs and no overlap with prevented principal or recovery.',
    'Distinct authorised Finance and investigation approvals and a released versioned evidence snapshot.',
  ],
  not_an_outcome: [
    'This record does not confirm recovered or protected revenue. Backtests, exposure, orders, promises and review friction remain separate.',
    'Use the appropriate confirmed outcome and its original source chain before making a financial claim.',
  ],
};
const PREVENTION = new Set(['Policy cancelled (unauthorised)', 'Claim repudiated', 'Claim withdrawn', 'Commission held/clawed back']);
const EVENTS = new Set([...PREVENTION, 'Cash recovered', 'Futile spend avoided', 'Judgment / order obtained', 'Criminal arrest / conviction', 'Repayment promise', 'False positive review']);
export function valuePath(entry: LedgerEntryInput): ValuePath {
  if (entry.basis === 'Backtest') return 'not_an_outcome';
  if (entry.event_type === 'Cash recovered') return 'recovery';
  if (PREVENTION.has(entry.event_type)) return 'prevention';
  return entry.event_type === 'Futile spend avoided' ? 'avoided_cost' : 'not_an_outcome';
}
function validEntry(e: LedgerEntryInput) {
  return ledgerIdentity(e.entry_id) !== null && ledgerIdentity(e.case_ref) !== null && EVENTS.has(e.event_type)
    && ['Live', 'Backtest'].includes(e.basis) && typeof e.description === 'string' && typeof e.event_date === 'string' && Number.isFinite(Date.parse(e.event_date))
    && [e.amount_at_stake, e.legal_costs, e.review_hours].every(v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && /^\d+(?:\.\d{1,2})?$/.test(String(v)) && Number.isSafeInteger(Math.round(v * 100)) && Math.round(v * 100) / 100 === v)
    && ['flagged_before_payout', 'existing_controls_flagged', 'human_confirmed', 'bank_reconciled', 'forensics_signoff', 'finance_signoff', 'cleared_fp'].every(k => typeof e[k as keyof LedgerEntryInput] === 'boolean');
}

/** Scoped sample metadata dossier. No new truth, joins to independent recovery
 * API records, command approval, money movement, or production readiness. */
export function buildValueEvidenceReview(input: { orgId: string; entryId: string; entries: readonly LedgerEntryInput[]; evidenceItems: readonly EvidenceItemRecord[] }) {
  if (!ledgerIdentity(input.orgId) || !ledgerIdentity(input.entryId)) throw Error('Choose a scoped ledger entry before preparing a review dossier.');
  const partition = partitionLedgerSnapshots(input.entries);
  const selected = partition.accepted.find(e => e.entry_id === input.entryId);
  if (!selected || !validEntry(selected)) throw Error('The selected ledger entry is missing, conflicted or incomplete. Resolve its source before export.');
  // Explicit allowlist: do not copy unknown server fields into a downloadable pack.
  const entry: LedgerEntryInput = Object.fromEntries(['entry_id', 'case_ref', 'basis', 'event_type', 'description', 'amount_at_stake', 'legal_costs', 'flagged_before_payout', 'existing_controls_flagged', 'human_confirmed', 'bank_reconciled', 'forensics_signoff', 'finance_signoff', 'cleared_fp', 'review_hours', 'event_date'].map(k => [k, selected[k as keyof LedgerEntryInput]])) as unknown as LedgerEntryInput;
  entry.forensics_signoff_by = typeof selected.forensics_signoff_by === 'string' ? selected.forensics_signoff_by : null;
  entry.finance_signoff_by = typeof selected.finance_signoff_by === 'string' ? selected.finance_signoff_by : null;
  const scopedEvidence = input.evidenceItems.filter(e => e.org_id === input.orgId && e.case_ref === entry.case_ref);
  const evidence = uniqueLedgerRecords(scopedEvidence, e => ledgerIdentity(e.evidence_id), stableLedgerValue);
  const path = valuePath(entry);
  const related = evidence.accepted.map(e => ({ evidence_id: e.evidence_id, case_ref: e.case_ref, org_id: e.org_id, title: e.title,
    source_adapter: e.source_adapter, evidence_tag: e.evidence_tag, sha256_content: e.sha256_content, original_stored_recorded: e.original_stored === true,
    relation: 'same_case_metadata_only_not_outcome_binding' as const,
  }));
  const f = ledgerIdentity(entry.forensics_signoff_by), c = ledgerIdentity(entry.finance_signoff_by);
  // Detached copy: changing a live projection cannot rewrite an already built dossier.
  return JSON.parse(JSON.stringify({
    schema_version: 1, kind: 'sample_value_evidence_review', classification: 'SYNTHETIC_DRAFT_NOT_RELEASED', org_id: input.orgId,
    financial_convention: 'Existing sample ledger ZAR values; no currency inference for independent API records.',
    real_outcome_proven: false, release_authorised: false, limitation: VALUE_PROOF_LIMIT, path,
    source: { entry, evaluation: evaluateLedgerEntry(entry), rules: DEFAULT_ORG_RULES },
    recorded_indicators: { human_confirmed: entry.human_confirmed, bank_reconciled: entry.bank_reconciled,
      forensics_signoff: entry.forensics_signoff, finance_signoff: entry.finance_signoff,
      distinct_named_reviewers_recorded: Boolean(entry.forensics_signoff && entry.finance_signoff && f && c && f !== c),
      warning: 'Recorded flags and names are not authenticated command receipts, bank evidence or independent approvals.' },
    related_case_evidence: related,
    evidence_diagnostics: { duplicate_metadata_rows: evidence.rejected.filter(e => e.reason === 'duplicate_identity').length,
      held_metadata_rows: evidence.rejected.filter(e => e.reason !== 'duplicate_identity').length },
    required_outcome_evidence: VALUE_REQUIREMENTS[path].map(requirement => ({ requirement, verification: 'NOT_ESTABLISHED' })),
  })) as ValueEvidenceReview;
}
export interface ValueEvidenceReview {
  schema_version: 1; kind: 'sample_value_evidence_review'; classification: 'SYNTHETIC_DRAFT_NOT_RELEASED'; org_id: string;
  financial_convention: string; real_outcome_proven: false; release_authorised: false; limitation: string; path: ValuePath;
  source: { entry: LedgerEntryInput; evaluation: ReturnType<typeof evaluateLedgerEntry>; rules: typeof DEFAULT_ORG_RULES };
  recorded_indicators: { human_confirmed: boolean; bank_reconciled: boolean; forensics_signoff: boolean; finance_signoff: boolean; distinct_named_reviewers_recorded: boolean; warning: string };
  related_case_evidence: Array<{ evidence_id: string; case_ref: string; org_id: string; title: string; source_adapter: string; evidence_tag: string; sha256_content: string; original_stored_recorded: boolean; relation: 'same_case_metadata_only_not_outcome_binding' }>;
  evidence_diagnostics: { duplicate_metadata_rows: number; held_metadata_rows: number };
  required_outcome_evidence: Array<{ requirement: string; verification: 'NOT_ESTABLISHED' }>;
}

/** Hash binds these exact UTF-8 payload bytes, not the envelope or authenticity. */
export async function fingerprintValueReview(dossier: ValueEvidenceReview, digest: (bytes: Uint8Array) => Promise<ArrayBuffer> = bytes => crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)) {
  const payload_json = JSON.stringify(dossier, null, 2);
  const hash = await digest(new TextEncoder().encode(payload_json));
  const payload_sha256 = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  if (!/^[a-f0-9]{64}$/.test(payload_sha256)) throw Error('Could not fingerprint the draft dossier.');
  return { format: 'claimtrace-value-review-envelope-v1', payload_json, payload_sha256, hash_scope: 'SHA-256 of exact UTF-8 payload_json string; not a signature, trusted timestamp or release approval.' };
}
