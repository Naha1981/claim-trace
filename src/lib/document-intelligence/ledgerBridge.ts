import { evaluateLedgerEntry } from '../engine/ledger';
import type { LedgerEntryInput } from '../engine/types';
import type { Lead, Doc } from './rules';

/** Map a lead to the EXISTING ledger engine as a Backtest, unconfirmed entry. It can never count as money. */
export function leadToLedgerInput(lead: Lead, eventDate: string): LedgerEntryInput {
  return {
    entry_id: `DOCINT-${lead.id}`, case_ref: lead.claim_ref ?? 'UNKNOWN', basis: 'Backtest', event_type: 'Cash recovered',
    description: `${lead.title} (lead only, pending human review)`,
    amount_at_stake: lead.amount_at_stake_cents / 100, legal_costs: 0,
    flagged_before_payout: false, existing_controls_flagged: false, human_confirmed: false,
    bank_reconciled: false, forensics_signoff: false, finance_signoff: false, cleared_fp: false, review_hours: 0, event_date: eventDate,
  };
}

export function ledgerView(leads: Lead[], eventDate: string) {
  return leads.map((l) => {
    const input = leadToLedgerInput(l, eventDate);
    const ev = evaluateLedgerEntry(input);
    return { lead_id: l.id, input, evaluation: ev, display_label: ev.is_counted_rand_value ? ev.language_label : 'lead only, not counted as money', counted_cents: ev.is_counted_rand_value ? Math.round((ev.live_protected + ev.net_cash_recovered) * 100) : 0 };
  });
}

/** Evidence-vault drafts: hash and provenance only. Nothing is written to the live vault from here. */
export function evidenceDrafts(docs: Doc[], caseRef: string) {
  return docs.map((d) => ({
    case_ref: caseRef, title: d.name, evidence_tag: 'Hypothesis' as const, source_adapter: 'document-intelligence-docling-local',
    sha256_content: d.sha256, content_summary: `${d.fields.length} extracted fields, pending human review`, original_stored: false,
  }));
}

/** Fee: 15% of cents the existing engine counts as verified. A single dual-signed, bank-reconciled Live cash entry is required. */
export function feeFromVerified(entry: LedgerEntryInput, receiptRef: string) {
  const ev = evaluateLedgerEntry(entry);
  const ok = entry.basis === 'Live' && ev.is_counted_rand_value && receiptRef.trim().length > 0 && entry.bank_reconciled;
  const verified = ok ? Math.round(ev.net_cash_recovered * 100) : 0;
  return { verified_cents: verified, fee_cents: Math.round((verified * 15) / 100), rate: 0.15, label: ev.language_label, why_not_counted: ev.why_not_counted };
}
