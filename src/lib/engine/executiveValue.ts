import type { LedgerSummary } from './types';

/** Attribution only: recovery states may overlap and are deliberately excluded. */
export function executiveAttribution(summary: LedgerSummary) {
  const gross = summary.incremental_protected_live + summary.futile_spend_avoided;
  const deductions = summary.fp_review_cost_total + summary.legal_costs_spent;
  return { gross, deductions, net: gross - deductions };
}
