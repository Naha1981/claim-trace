// UX v2 section screens (Recoveries, Savings ledger, Consent review, Audit controls, AI workforce).
// Pure helpers: they only add up and group what the server already sent for this organisation
// (GET /api/state). They never invent a figure, never decide a route and never change a record.
// No React and no CSS, so node tests can import them.

import { summarizeLedger, evaluateLedgerEntry, partitionLedgerSnapshots } from '../../lib/engine/ledger';
import { evaluateRecoveryCase, summarizeRecoveryPortfolio } from '../../lib/engine/triage';
import { evaluateConsentPolicy, summarizeConsentAudit } from '../../lib/engine/consent';
import { executiveAttribution } from '../../lib/engine/executiveValue';
import { formatEventWhen } from '../../utils/format';
import type {
  AuditLogRecord, ClaimAgentProposalRecord, ClaimAgentRunRecord, ConsentPolicyInput, LedgerEntryInput, RecoveryCaseInput,
} from '../../lib/engine/types';

/** Rand figure as the designs write it: "R 12 345", no cents, thin grouping. Input is whole rand. */
export function zar(rands: number): string {
  if (!Number.isFinite(rands)) return 'R 0';
  const r = Math.round(rands);
  return `${r < 0 ? '−' : ''}R ${Math.abs(r).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`;
}

// ---------------------------------------------------------------- Recoveries
export interface RecoveryRow { case_id: string; claim_ref: string; paid: number; recoverable: number; route: string; write_off: boolean; status: string; deadline: string | null }
export interface RecoveriesModel {
  cases: number; paid_out: number; practically_recoverable: number; projected_legal: number; write_offs: number;
  cash_reconciled: number; awaiting_signoff: number; rows: RecoveryRow[];
}

export function recoveriesModel(cases: readonly RecoveryCaseInput[], entries: readonly LedgerEntryInput[]): RecoveriesModel {
  const list = [...cases];
  const p = summarizeRecoveryPortfolio(list);
  const s = summarizeLedger([...entries], p.total_lost);
  const rows = list.map((c) => {
    const o = evaluateRecoveryCase(c);
    return {
      case_id: c.case_id, claim_ref: c.claim_ref, paid: c.original_payout, recoverable: o.practically_recoverable,
      route: o.recommended_route, write_off: o.early_write_off, status: c.status ?? 'Open',
      deadline: c.prescription_date ?? c.s300_deadline ?? null,
    };
  }).sort((a, b) => b.recoverable - a.recoverable || a.case_id.localeCompare(b.case_id));
  return {
    cases: p.case_count, paid_out: p.total_lost, practically_recoverable: p.total_collectable, projected_legal: p.total_projected_legal_spend,
    write_offs: p.write_off_count, cash_reconciled: s.bank_reconciled_cash_received, awaiting_signoff: s.awaiting_signoff_count, rows,
  };
}

export function recoveryRouteLanguage(route: string, recoverable = 0): { plain: string; detail: string } {
  if (/emoluments attachment|s297/i.test(route)) return { plain: 'Salary deduction option', detail: route };
  if (/write.?off|halt litigation spend/i.test(route) || recoverable <= 0) {
    return { plain: 'No executable assets — stop legal spend', detail: route };
  }
  return { plain: 'Assets found — civil recovery candidate', detail: route };
}

// ---------------------------------------------------------------- Savings ledger
export interface SavingsRow { entry_id: string; case_ref: string; basis: string; event: string; amount: number; label: string; signed: string; date: string }
export interface SavingsModel {
  net: number; protected_live: number; saved: number; review_cost: number; legal: number; recovered_cash: number; backtest: number;
  awaiting_signoff: number; held_duplicates: number; live_count: number; backtest_count: number; rows: SavingsRow[];
}

export function savingsModel(entries: readonly LedgerEntryInput[], cases: readonly RecoveryCaseInput[]): SavingsModel {
  const lost = summarizeRecoveryPortfolio([...cases]).total_lost;
  const s = summarizeLedger([...entries], lost);
  const { net } = executiveAttribution(s);
  const unique = partitionLedgerSnapshots(entries).accepted;
  const rows = unique.map((e) => {
    const out = evaluateLedgerEntry(e);
    const signed = e.forensics_signoff && e.finance_signoff ? 'Both signed' : e.forensics_signoff || e.finance_signoff ? 'One of two signed' : 'Not signed';
    return { entry_id: e.entry_id, case_ref: e.case_ref, basis: e.basis, event: e.event_type, amount: e.amount_at_stake, label: String(out.language_label), signed, date: e.event_date };
  }).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.entry_id.localeCompare(b.entry_id)));
  return {
    net, protected_live: s.incremental_protected_live, saved: s.futile_spend_avoided, review_cost: s.fp_review_cost_total, legal: s.legal_costs_spent,
    recovered_cash: s.bank_reconciled_cash_received, backtest: s.would_have_protected_backtest, awaiting_signoff: s.awaiting_signoff_count,
    held_duplicates: s.integrity?.duplicate_snapshot_count ?? 0,
    live_count: unique.filter((e) => e.basis === 'Live').length, backtest_count: unique.filter((e) => e.basis === 'Backtest').length, rows,
  };
}

// ---------------------------------------------------------------- Class A / B / C attribution
// 22 Dec 2026 walkthrough (P0 #5). Each ledger line's class is read from fields the line already
// carries; nothing is typed in or guessed:
//   Class C (0%):   the insurer's existing control flagged it first (existing_controls_flagged).
//   Class A (100%): value protected or legal spend saved before payout that ClaimTrace alone surfaced.
//   Class B (50%):  bank-matched cash recovered after payout, where ClaimTrace's evidence supported
//                   the recovery (an evidence uplift, credited at half).
// Lines that count for nothing yet (awaiting both sign-offs, backtests, judgments, promises, review
// friction) get no class. The pilot fee is illustrative only and is never charged by ClaimTrace.
export type AttributionClass = 'A' | 'B' | 'C';
export const CLASS_RATE: Record<AttributionClass, number> = { A: 1, B: 0.5, C: 0 };
export const CLASS_LABEL: Record<AttributionClass, string> = {
  A: 'Class A · 100% sole-source', B: 'Class B · 50% evidence uplift', C: "Class C · 0% already flagged by the insurer's existing control",
};
export const PILOT_FEE_RATE = 0.15;
export const PILOT_FEE_LABEL = 'Illustrative — payable only after Finance sign-off';
export interface AttributionRow {
  entry_id: string; case_ref: string; event: string; date: string; amount: number;
  cls: AttributionClass | null; rate: number; counted: number; creditable: number; why: string; signed: string;
}
export interface AttributionModel {
  rows: AttributionRow[];
  totals: Record<AttributionClass, { count: number; counted: number; creditable: number }>;
  unclassed: number; creditable: number; fee: number;
}
const cents = (n: number) => Math.round(n * 100);

export function attributionModel(entries: readonly LedgerEntryInput[]): AttributionModel {
  const unique = partitionLedgerSnapshots(entries).accepted;
  const rows: AttributionRow[] = unique.map((e) => {
    const out = evaluateLedgerEntry(e);
    const signed = e.forensics_signoff && e.finance_signoff ? 'Both signed' : e.forensics_signoff || e.finance_signoff ? 'One of two signed' : 'Not signed';
    const base = { entry_id: e.entry_id, case_ref: e.case_ref, event: e.event_type, date: e.event_date, amount: e.amount_at_stake, signed };
    if (e.existing_controls_flagged) return { ...base, cls: 'C' as const, rate: 0, counted: e.amount_at_stake, creditable: 0, why: "Flagged first by the insurer's existing control, so no credit." };
    const before = out.live_protected + out.futile_spend_avoided;
    if (e.basis === 'Live' && before > 0) return { ...base, cls: 'A' as const, rate: 1, counted: before, creditable: before, why: 'Protected or saved before payout; ClaimTrace was the only source.' };
    if (e.basis === 'Live' && out.net_cash_recovered > 0) return { ...base, cls: 'B' as const, rate: 0.5, counted: out.net_cash_recovered, creditable: cents(out.net_cash_recovered) / 200, why: 'Bank-matched recovery after payout, supported by ClaimTrace evidence: credited at half.' };
    return { ...base, cls: null, rate: 0, counted: 0, creditable: 0, why: out.why_not_counted ?? String(out.language_label) };
  }).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.entry_id.localeCompare(b.entry_id)));
  const totals = { A: { count: 0, counted: 0, creditable: 0 }, B: { count: 0, counted: 0, creditable: 0 }, C: { count: 0, counted: 0, creditable: 0 } };
  for (const r of rows) if (r.cls) { const t = totals[r.cls]; t.count += 1; t.counted = (cents(t.counted) + cents(r.counted)) / 100; t.creditable = (cents(t.creditable) + cents(r.creditable)) / 100; }
  const creditable = (cents(totals.A.creditable) + cents(totals.B.creditable)) / 100;
  return { rows, totals, unclassed: rows.filter((r) => !r.cls).length, creditable, fee: Math.round(cents(creditable) * PILOT_FEE_RATE) / 100 };
}

// ---------------------------------------------------------------- Consent review
export interface ConsentRow { policy_id: string; product: string; tier: string; gap: string; contact: string; exposure: number; duress: boolean; reasons: string[] }
export interface ConsentModel {
  total: number; third_party: number; gaps: number; channel_not_independent: number; contact_unverified: number; escalated: number; duress: number;
  exposure: number; rows: ConsentRow[];
}

export function consentModel(policies: readonly ConsentPolicyInput[]): ConsentModel {
  const list = [...policies];
  const s = summarizeConsentAudit(list);
  const rank = (r: ConsentRow) => (r.duress ? 0 : r.tier === 'Escalated' ? 1 : r.gap === 'CONSENT GAP' ? 2 : r.gap === 'CHANNEL NOT INDEPENDENT' ? 3 : 4);
  const rows = list.map((p) => {
    const o = evaluateConsentPolicy(p);
    return { policy_id: p.policy_id, product: p.product_type, tier: String(o.consent_tier), gap: String(o.consent_gap_status), contact: String(o.contact_independence_status), exposure: o.exposure_at_gap, duress: p.duress_alert === true, reasons: [...o.escalation_reasons] };
  }).sort((a, b) => rank(a) - rank(b) || b.exposure - a.exposure || a.policy_id.localeCompare(b.policy_id));
  return {
    total: s.total_policies, third_party: s.third_party_count, gaps: s.consent_gap_count, channel_not_independent: s.unverified_channel_count,
    contact_unverified: s.unverified_contact_count, escalated: s.escalated_count, duress: s.duress_count, exposure: s.total_exposure_at_gap, rows,
  };
}

// ---------------------------------------------------------------- Audit controls
export type AuditFamily = 'decision' | 'verification' | 'export' | 'access' | 'evidence' | 'agent' | 'other';
export const AUDIT_FAMILY_LABEL: Record<AuditFamily, string> = {
  decision: 'Decisions', verification: 'Manual verifications', export: 'Exports and prints', access: 'Sign-in and roles',
  evidence: 'Evidence', agent: 'AI assistant reviews', other: 'Other actions',
};

export function auditFamily(action: string): AuditFamily {
  const a = action.toLowerCase();
  if (/decision|disposition|repudiat|defer|hold|release/.test(a)) return 'decision';
  if (/conflict/.test(a)) return 'decision'; // a recorded conflict decision is a decision
  if (/manual_verif|verification/.test(a)) return 'verification';
  if (/export|print|pdf|download|csv|dossier/.test(a)) return 'export';
  if (/login|logout|sign|role|identity|session|mfa|user/.test(a)) return 'access';
  if (/evidence|vault|upload|attachment|custody|removed/.test(a)) return 'evidence'; // removals are records-custody events
  if (/agent|proposal/.test(a)) return 'agent';
  return 'other';
}

export function isWorkspacePageView(action: string): boolean {
  return /view[_\s.-]*sensitive[_\s.-]*workspace/i.test(action);
}

export function auditActionRows(log: readonly AuditLogRecord[], includePageViews = false, query = ''): AuditLogRecord[] {
  const needle = query.trim().toLowerCase();
  return [...log]
    .filter((row) => {
      const pageView = isWorkspacePageView(row.action);
      const meaningful = ['decision', 'verification', 'export', 'access', 'evidence', 'agent'].includes(auditFamily(row.action));
      if (!(meaningful || (includePageViews && pageView))) return false;
      if (pageView && !includePageViews) return false;
      if (!needle) return true;
      return [row.actor_id, row.actor_role, row.action, row.object_type, row.object_id, JSON.stringify(row.details)]
        .some((value) => String(value ?? '').toLowerCase().includes(needle));
    })
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
}

export interface AuditModel {
  total: number; last_24h: number; actors: number; families: Array<{ family: AuditFamily; label: string; count: number }>;
  latest: AuditLogRecord[]; first_at: string | null; last_at: string | null;
}

export function auditModel(log: readonly AuditLogRecord[], now: number = Date.now()): AuditModel {
  const sorted = [...log].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const counts = new Map<AuditFamily, number>();
  for (const r of sorted) { const f = auditFamily(r.action); counts.set(f, (counts.get(f) ?? 0) + 1); }
  const order: AuditFamily[] = ['decision', 'verification', 'export', 'access', 'evidence', 'agent', 'other'];
  return {
    total: sorted.length,
    last_24h: sorted.filter((r) => { const t = Date.parse(r.created_at); return Number.isFinite(t) && now - t <= 86_400_000 && t <= now + 60_000; }).length,
    actors: new Set(sorted.map((r) => r.actor_id).filter(Boolean)).size,
    families: order.map((f) => ({ family: f, label: AUDIT_FAMILY_LABEL[f], count: counts.get(f) ?? 0 })),
    latest: sorted.slice(0, 10),
    first_at: sorted.length ? sorted[sorted.length - 1]!.created_at : null,
    last_at: sorted.length ? sorted[0]!.created_at : null,
  };
}

/** Plain words for an audit action code ("claim.decision_recorded" -> "Claim decision recorded"). */
export function auditWords(action: string): string {
  const t = action.replace(/[._:-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : 'Action';
}

/** Plain-words detail line for audit rows that carry a person's reason and the figures that stood before
 * (conflict decisions, imported-record removals). Ordinary rows read '' — the table shows '—'. */
export function auditDetailText(row: AuditLogRecord): string {
  const d = (row.details ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  const fmtValue = (v: unknown): string => {
    if (v === true) return 'Yes';
    if (v === false) return 'No';
    if (typeof v === 'number') return zar(v);
    return String(v);
  };
  if (row.action === 'IMPORTED_RECORD_REMOVED') {
    if (typeof d.reason === 'string' && d.reason.trim()) parts.push(`Reason: ${d.reason.trim()}`);
    if (typeof d.policy_ref === 'string' && d.policy_ref) parts.push(`Policy ${d.policy_ref} ${d.policy_removed === true ? 'removed' : 'kept'}`);
    const refs = Array.isArray(d.claim_refs) ? d.claim_refs.map(String) : [];
    if (refs.length) parts.push(`Claim(s) ${refs.join(', ')}`);
    const sf = typeof d.source_file === 'string' && d.source_file
      ? d.source_file
      : (Array.isArray(d.source_files) && d.source_files.length ? String(d.source_files[0]) : '');
    if (sf) parts.push(`Source file: ${sf}`);
    const fig = (d.policy_figures_on_screen ?? null) as { consent_tier?: string; consent_gap_status?: string; assessment_status?: string; exposure_at_gap?: number } | null;
    if (fig) {
      const bits = [fig.consent_tier, fig.consent_gap_status, fig.assessment_status].filter(Boolean).join(' · ');
      if (bits) parts.push(`Before removal: ${bits}`);
      if (typeof fig.exposure_at_gap === 'number' && fig.exposure_at_gap > 0) parts.push(`Exposure then ${zar(fig.exposure_at_gap)}`);
    }
    if (Array.isArray(d.claims_removed)) {
      for (const c of d.claims_removed as Array<Record<string, unknown>>) {
        if (typeof c.claim_id === 'string' && typeof c.claim_amount === 'number') parts.push(`${c.claim_id} ${zar(c.claim_amount)}`);
      }
    }
    if (typeof d.policy_kept_note === 'string' && d.policy_kept_note) parts.push(d.policy_kept_note);
    return parts.join(' — ');
  }
  if (row.action === 'CONSENT_CONFLICT_RESOLVED') {
    const values = (d.values ?? {}) as Record<string, unknown>;
    const chosen = Object.entries(values)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${fmtValue(v)}`);
    if (chosen.length) parts.push(`Decided ${chosen.join(', ')}`);
    if (typeof d.reason === 'string' && d.reason.trim()) parts.push(`Reason: ${d.reason.trim()}`);
    return parts.join(' — ');
  }
  return '';
}


// Step 12 (P-Audit, F25/F26/F45/F73): the four clickable KPI cards on Audit controls.
// Counts are always taken from the same row set the table can show (meaningful actions,
// page views only when the toggle is on), so a card's number matches its filtered table.
export type AuditFilter = 'all' | 'decision' | 'export' | 'role';

export function auditIsRoleChange(action: string): boolean {
  return /role/.test(action.toLowerCase());
}

export function auditFilterRows(rows: readonly AuditLogRecord[], filter: AuditFilter): AuditLogRecord[] {
  if (filter === 'decision') return rows.filter((r) => auditFamily(r.action) === 'decision');
  if (filter === 'export') return rows.filter((r) => auditFamily(r.action) === 'export');
  if (filter === 'role') return rows.filter((r) => auditIsRoleChange(r.action));
  return [...rows];
}

export interface AuditKpiCounts {
  total: number;
  decisions: number;
  exports: number;
  roleChanges: number;
}

export function auditKpiCounts(baseRows: readonly AuditLogRecord[]): AuditKpiCounts {
  return {
    total: baseRows.length,
    decisions: auditFilterRows(baseRows, 'decision').length,
    exports: auditFilterRows(baseRows, 'export').length,
    roleChanges: auditFilterRows(baseRows, 'role').length,
  };
}

// ---------------------------------------------------------------- AI workforce
export interface AiModel { runs: number; proposals: number; waiting: number; approved: number; refused: number; lint_blocked: number; agents: number; last_run_at: string | null }

export function aiModel(runs: readonly ClaimAgentRunRecord[], proposals: readonly ClaimAgentProposalRecord[]): AiModel {
  const last = runs.map((r) => r.created_at).sort().pop() ?? null;
  return {
    runs: runs.length, proposals: proposals.length,
    waiting: proposals.filter((p) => p.status === 'pending').length,
    approved: proposals.filter((p) => p.status === 'approved').length,
    refused: proposals.filter((p) => p.status === 'rejected').length,
    lint_blocked: proposals.filter((p) => !p.lint_ok).length,
    agents: new Set(runs.map((r) => r.agent_id)).size,
    last_run_at: last,
  };
}

/** Date and time for South African readers; one time zone (SAST) for every event time. */
export function whenZa(iso: string | null | undefined): string {
  return formatEventWhen(iso);
}
