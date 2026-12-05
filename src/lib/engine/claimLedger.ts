// Event ledger for flagged claims. A person records each money event with proof.
// Nothing is estimated and nothing is inferred: totals are sums of accepted events.
// Rules keep one rand from being counted twice across stages.
import type { Decisions, SixMonthReview } from './sixMonthReview';
import { ledgerIdentity, ledgerTransactionIdentity, stableLedgerValue, uniqueLedgerRecords } from './ledgerIntegrity';

export type LedgerEventType = 'prevented' | 'recovery_initiated' | 'cash_received' | 'bank_reconciled';
export const EVENT_LABELS: Record<LedgerEventType, string> = {
  prevented: 'Payment prevented',
  recovery_initiated: 'Recovery initiated',
  cash_received: 'Cash received',
  bank_reconciled: 'Bank reconciled',
};

export type LedgerEvent = {
  id: string;
  claim_ref: string;
  type: LedgerEventType;
  amount_zar: number;
  /** Source-namespaced receipt/bank-transaction identity, not event ID or proof prose. Required for cash/bank stages. */
  transaction_ref?: string;
  evidence: string; // what proves it: letter, receipt number, bank line reference
  recorded_by: string;
  at: string; // ISO timestamp
};

export type RejectedEvent = { event: LedgerEvent; reason: string };

export type LedgerTotals = {
  prevented_zar: number;
  recovery_initiated_zar: number;
  cash_received_zar: number;
  bank_reconciled_zar: number;
  /** Counts only money with proof it is real: prevented payments plus bank-reconciled cash. */
  creditable_zar: number;
  /** Every recorded stage added together. Shown only to explain why it is not the saving. */
  gross_recorded_zar: number;
};

export type LedgerResult = {
  accepted: LedgerEvent[];
  rejected: RejectedEvent[];
  totals: LedgerTotals;
  per_claim: Record<string, { prevented: number; recovery_initiated: number; cash_received: number; bank_reconciled: number }>;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const EPS = 0.005;
const ORDER: LedgerEventType[] = ['prevented', 'recovery_initiated', 'cash_received', 'bank_reconciled'];

/**
 * Replays events in time order. An event that breaks a rule is rejected with a reason and never
 * counted. The same input always gives the same result.
 */
export function replayLedger(review: SixMonthReview, decisions: Decisions, events: LedgerEvent[]): LedgerResult {
  const claims = new Map(review.suspicious.map((s) => [s.claim_ref, s]));
  // First hold conflicting snapshots of one event ID; do not choose an inflated/approved version by order.
  const byId = uniqueLedgerRecords(events, e => ledgerIdentity(e.id), stableLedgerValue);
  const receiptKey = (e: LedgerEvent) => {
    const ref = ledgerTransactionIdentity(e.transaction_ref);
    return ref === null ? null : JSON.stringify([e.type, ref]);
  };
  const isReceiptStage = (e: LedgerEvent) => e.type === 'cash_received' || e.type === 'bank_reconciled';
  // A new event ID must not launder a source reference hidden in conflicting event-ID versions.
  const poisonedRefs = new Set(byId.rejected.filter(r => r.reason === 'conflicting_identity' && isReceiptStage(r.record))
    .map(r => receiptKey(r.record)).filter((key): key is string => key !== null));
  const receiptStages = byId.accepted.filter(isReceiptStage);
  const heldReceipts = receiptStages.filter(e => poisonedRefs.has(receiptKey(e)!));
  const byReceipt = uniqueLedgerRecords(receiptStages.filter(e => !poisonedRefs.has(receiptKey(e)!)), receiptKey,
    e => stableLedgerValue([e.claim_ref, e.amount_zar]));
  for (const record of heldReceipts) byReceipt.rejected.push({ record, reason: 'conflicting_identity' });
  // The same reference in another claim within this scoped book is a conflict, not new cash.
  // Same reference across different stages is allowed; full source/receipt-to-bank allocation is not solved here.
  const sorted = [...byId.accepted.filter(e => !isReceiptStage(e)), ...byReceipt.accepted]
    .sort((a, b) => a.at.localeCompare(b.at) || ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.id.localeCompare(b.id));
  const accepted: LedgerEvent[] = [];
  const rejected: RejectedEvent[] = [];
  const per: LedgerResult['per_claim'] = {};
  const reject = (event: LedgerEvent, reason: string) => rejected.push({ event, reason });
  for (const r of byId.rejected) reject(r.record, r.reason === 'duplicate_identity'
    ? 'This event was already recorded (same id). Counted once.'
    : 'Missing or conflicting event identity. All conflicting versions are held for review.');
  for (const r of byReceipt.rejected) reject(r.record, r.reason === 'missing_identity'
    ? 'A source-namespaced transaction reference is required for cash or bank reconciliation. Existing proof text is not an identity; retained legacy events need review.'
    : r.reason === 'duplicate_identity'
      ? 'This transaction reference was already recorded for this stage. Counted once, even with a new event id.'
      : 'Conflicting claim or amount for this transaction reference. All conflicting versions are held for review.');

  for (const e of sorted) {
    if (!ORDER.includes(e.type)) { reject(e, 'Unknown money-event stage.'); continue; }
    const claim = claims.get(e.claim_ref);
    if (!claim) { reject(e, 'This claim is not in the flagged list.'); continue; }
    const decision = decisions[e.claim_ref];
    if (!decision) { reject(e, 'A person must record a decision on this claim first.'); continue; }
    if (decision.outcome === 'unsubstantiated' || decision.action === 'accept') { reject(e, 'The recorded decision accepted the claim or found the alert not substantiated, so no money event applies.'); continue; }
    if (!Number.isFinite(e.amount_zar) || e.amount_zar <= 0) { reject(e, 'The amount must be more than zero.'); continue; }
    if (!e.evidence || e.evidence.trim().length < 3) { reject(e, 'Proof is required: add the letter, receipt or bank line reference.'); continue; }
    if (!e.recorded_by || e.recorded_by.trim().length < 2) { reject(e, 'Say who recorded this event.'); continue; }
    const p = (per[e.claim_ref] ??= { prevented: 0, recovery_initiated: 0, cash_received: 0, bank_reconciled: 0 });
    const amount = claim.amount_zar;
    if (e.type === 'prevented') {
      if (claim.status !== 'pending') { reject(e, 'Only a claim that was not yet paid can have its payment prevented.'); continue; }
      if (p.prevented + e.amount_zar > amount + EPS) { reject(e, 'Prevented value would go above the claim amount.'); continue; }
    } else if (e.type === 'recovery_initiated') {
      if (claim.status !== 'paid') { reject(e, 'Recovery applies to money that was paid out.'); continue; }
      if (p.recovery_initiated + e.amount_zar > amount + EPS) { reject(e, 'Recovery would go above the amount paid on this claim.'); continue; }
    } else if (e.type === 'cash_received') {
      if (p.cash_received + e.amount_zar > p.recovery_initiated + EPS) { reject(e, 'Cash received cannot be more than the recovery initiated on this claim.'); continue; }
    } else {
      if (p.bank_reconciled + e.amount_zar > p.cash_received + EPS) { reject(e, 'Bank-reconciled cannot be more than the cash received on this claim.'); continue; }
    }
    p[e.type] = r2(p[e.type] + e.amount_zar);
    accepted.push(e);
  }

  let prevented = 0, init = 0, cash = 0, bank = 0;
  for (const p of Object.values(per)) { prevented += p.prevented; init += p.recovery_initiated; cash += p.cash_received; bank += p.bank_reconciled; }
  const totals: LedgerTotals = {
    prevented_zar: r2(prevented), recovery_initiated_zar: r2(init), cash_received_zar: r2(cash), bank_reconciled_zar: r2(bank),
    creditable_zar: r2(prevented + bank), gross_recorded_zar: r2(prevented + init + cash + bank),
  };
  return { accepted, rejected, totals, per_claim: per };
}

/** Puts ledger totals into the review. Stages with no accepted event stay null, shown as "Not recorded yet". */
export function applyLedger(review: SixMonthReview, result: LedgerResult): SixMonthReview {
  const has = (t: LedgerEventType) => result.accepted.some((e) => e.type === t);
  return {
    ...review,
    financial: {
      ...review.financial,
      payment_prevented_zar: has('prevented') ? result.totals.prevented_zar : null,
      recovery_initiated_zar: has('recovery_initiated') ? result.totals.recovery_initiated_zar : null,
      cash_received_zar: has('cash_received') ? result.totals.cash_received_zar : null,
      bank_reconciled_zar: has('bank_reconciled') ? result.totals.bank_reconciled_zar : null,
    },
  };
}

/** Labelled sample events for the synthetic book, so the ledger can be seen working. Marked SAMPLE by the screen. */
export function sampleLedgerEvents(review: SixMonthReview, existing: Decisions = {}): { decisions: Decisions; events: LedgerEvent[]; skipped_own_decisions: number } {
  const decisions: Decisions = {};
  const events: LedgerEvent[] = [];
  // A person's own decision is never replaced: sample steps only use claims that have no decision, or only a SAMPLE one.
  const free = review.suspicious.filter((s) => !existing[s.claim_ref] || existing[s.claim_ref].rationale.startsWith('SAMPLE'));
  const skipped = review.suspicious.length - free.length;
  const paid = free.filter((s) => s.status === 'paid' && s.risk_tier === 'High').slice(0, 3);
  const pending = free.filter((s) => s.status === 'pending').slice(0, 1);
  const at = (n: number) => `2026-11-${String(10 + n).padStart(2, '0')}T09:00:00.000Z`;
  let n = 0;
  const when = () => at(n++);
  paid.forEach((s, i) => {
    decisions[s.claim_ref] = { outcome: 'duplicate_payment', action: 'reject', rationale: 'SAMPLE: repeat payment confirmed against the first payment', decided_at: when() };
    events.push({ id: `S-${i}-init`, claim_ref: s.claim_ref, type: 'recovery_initiated', amount_zar: s.amount_zar, evidence: 'SAMPLE letter of demand', recorded_by: 'Sample reviewer', at: when() });
    if (i < 2) events.push({ id: `S-${i}-cash`, claim_ref: s.claim_ref, type: 'cash_received', transaction_ref: `SAMPLE-RECEIPT:${i}`, amount_zar: s.amount_zar, evidence: 'SAMPLE receipt', recorded_by: 'Sample finance', at: when() });
    if (i < 1) events.push({ id: `S-${i}-bank`, claim_ref: s.claim_ref, type: 'bank_reconciled', transaction_ref: `SAMPLE-BANK:${i}`, amount_zar: s.amount_zar, evidence: 'SAMPLE bank line', recorded_by: 'Sample finance', at: when() });
  });
  pending.forEach((s, i) => {
    decisions[s.claim_ref] = { outcome: 'possible_fraud_open', action: 'reject', rationale: 'SAMPLE: payment held after review', decided_at: when() };
    events.push({ id: `S-p${i}`, claim_ref: s.claim_ref, type: 'prevented', amount_zar: s.amount_zar, evidence: 'SAMPLE hold notice', recorded_by: 'Sample reviewer', at: when() });
  });
  return { decisions, events, skipped_own_decisions: skipped };
}

export type MonthlyLedgerRow = { month: string; prevented_zar: number; recovery_initiated_zar: number; cash_received_zar: number; bank_reconciled_zar: number; creditable_zar: number };

/** Accepted events grouped by the month they were recorded (YYYY-MM, UTC). Oldest first. */
export function ledgerByMonth(accepted: LedgerEvent[]): MonthlyLedgerRow[] {
  const m = new Map<string, MonthlyLedgerRow>();
  for (const e of accepted) {
    const key = e.at.slice(0, 7);
    const row = m.get(key) ?? { month: key, prevented_zar: 0, recovery_initiated_zar: 0, cash_received_zar: 0, bank_reconciled_zar: 0, creditable_zar: 0 };
    if (e.type === 'prevented') row.prevented_zar += e.amount_zar;
    else if (e.type === 'recovery_initiated') row.recovery_initiated_zar += e.amount_zar;
    else if (e.type === 'cash_received') row.cash_received_zar += e.amount_zar;
    else row.bank_reconciled_zar += e.amount_zar;
    m.set(key, row);
  }
  return [...m.values()].sort((a, b) => a.month.localeCompare(b.month)).map((x) => ({
    ...x,
    prevented_zar: r2(x.prevented_zar), recovery_initiated_zar: r2(x.recovery_initiated_zar), cash_received_zar: r2(x.cash_received_zar), bank_reconciled_zar: r2(x.bank_reconciled_zar),
    creditable_zar: r2(x.prevented_zar + x.bank_reconciled_zar),
  }));
}

export type InsurerKpis = {
  flagged: number;
  decided: number;
  decision_rate: number | null; // decided / flagged
  not_substantiated: number;
  false_positive_rate: number | null; // not substantiated / decided; null until a person has decided
  recovery_rate: number | null; // cash received / recovery initiated
  reconciliation_rate: number | null; // bank reconciled / cash received
  review_cost_zar: number | null; // entered by the user, never estimated
  cost_per_rand_saved: number | null; // review cost / counted as saved
  net_value_zar: number | null; // counted as saved minus review cost
  roi_ratio: number | null; // net value / review cost
};

const ratio = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 10000) / 10000 : null);

/** Insurer KPIs. A KPI with no data behind it is null, never zero. Review cost is only what the user typed. */
export function insurerKpis(review: SixMonthReview, result: LedgerResult, reviewCostZar: number | null): InsurerKpis {
  const flagged = review.suspicious.length;
  const decided = review.suspicious.filter((s) => s.decision).length;
  const notSub = review.suspicious.filter((s) => s.decision?.outcome === 'unsubstantiated').length;
  const t = result.totals;
  const cost = reviewCostZar != null && Number.isFinite(reviewCostZar) && reviewCostZar > 0 ? reviewCostZar : null;
  const saved = t.creditable_zar;
  const counted = result.accepted.some((e) => e.type === 'prevented' || e.type === 'bank_reconciled'); // net value needs a counted step
  return {
    flagged, decided,
    decision_rate: ratio(decided, flagged),
    not_substantiated: notSub,
    false_positive_rate: ratio(notSub, decided),
    recovery_rate: ratio(t.cash_received_zar, t.recovery_initiated_zar),
    reconciliation_rate: ratio(t.bank_reconciled_zar, t.cash_received_zar),
    review_cost_zar: cost,
    cost_per_rand_saved: cost != null && saved > 0 ? Math.round((cost / saved) * 10000) / 10000 : null,
    net_value_zar: cost != null && counted ? r2(saved - cost) : null,
    roi_ratio: cost != null && counted ? Math.round(((saved - cost) / cost) * 10000) / 10000 : null,
  };
}
