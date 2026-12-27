// Lifecycle stages for the Savings ledger, and the parts of "Rand found". Pure, so the screen and the tests share it.
import { evaluateLedgerEntry, partitionLedgerSnapshots, summarizeLedger } from './ledger';
import type { LedgerEntryInput } from './types';
import { formatZar } from '../../utils/format';
import { fromRandInput } from '../money';

export type LedgerSummary = ReturnType<typeof summarizeLedger>;
export type LifecycleStage = { n: number; label: string; meaning: string; amount: number; isCost?: boolean };

const NON_MONEY = new Set(['Criminal arrest / conviction', 'False positive review']);
const r2 = (n: number) => Math.round(n * 100) / 100;

export function lifecycleStages(entries: LedgerEntryInput[], summary: LedgerSummary): LifecycleStage[] {
  let potential = 0;
  let cashReceivedTotal = 0;
  for (const e of partitionLedgerSnapshots(entries).accepted) {
    if (e.cleared_fp || NON_MONEY.has(e.event_type)) continue;
    const dualSigned = e.forensics_signoff && e.finance_signoff;
    if (!dualSigned) {
      potential += e.amount_at_stake;
      continue;
    }
    // Cash received is every dual-signed live cash receipt. Stage 5 is the part of it that is bank-reconciled.
    if (e.event_type === 'Cash recovered' && e.basis === 'Live') cashReceivedTotal += e.amount_at_stake;
  }
  const reconciled = summary.bank_reconciled_cash_received;
  // A reconciled receipt is always also a received one, so the received total can never sit below it.
  const received = Math.max(r2(cashReceivedTotal), reconciled);
  return [
    { n: 1, label: 'Potentially protected', meaning: 'Estimated opportunity, awaiting dual sign-off', amount: r2(potential) },
    { n: 2, label: 'Human-confirmed protected', meaning: 'Verified against the attribution rules', amount: summary.incremental_protected_live },
    { n: 3, label: 'Recovery initiated', meaning: 'Judgment, order or repayment plan under way', amount: r2(summary.judgment_order_value + summary.agreed_repayment_plans) },
    { n: 4, label: 'Cash received', meaning: `All cash received with transaction evidence. Of this, ${formatZar(fromRandInput(reconciled))} is already bank-reconciled (state 5).`, amount: received },
    { n: 5, label: 'Bank reconciled', meaning: `The part of cash received matched against banking evidence. "Net of legal costs" means the cost of recovering it is already taken off: ${formatZar(fromRandInput(summary.legal_costs_spent))} of legal costs and fees (stage 6) in this ledger.`, amount: reconciled },
    { n: 6, label: 'Fees settled', meaning: 'Legal costs and fees paid (a cost, never a saving)', amount: summary.legal_costs_spent, isCost: true },
  ];
}

export type RandFoundParts = { protected_live: number; bank_reconciled_cash: number; futile_spend_avoided: number; total: number };

/** What "Rand found" is made of, from the same entries the statement lists. */
export function randFoundParts(entries: LedgerEntryInput[]): RandFoundParts {
  let p = 0, c = 0, f = 0;
  for (const entry of partitionLedgerSnapshots(entries).accepted) {
    const out = evaluateLedgerEntry(entry);
    if (!out.is_counted_rand_value) continue;
    p += out.live_protected;
    c += out.net_cash_recovered;
    f += out.futile_spend_avoided;
  }
  return { protected_live: r2(p), bank_reconciled_cash: r2(c), futile_spend_avoided: r2(f), total: r2(p + c + f) };
}
