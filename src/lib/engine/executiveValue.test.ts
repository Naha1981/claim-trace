import { test } from 'node:test';
import assert from 'node:assert/strict';
import { executiveAttribution } from './executiveValue';
import type { LedgerSummary } from './types';

const empty: LedgerSummary = {
  confirmed_fraudulent_loss: 0, judgment_order_value: 0, agreed_repayment_plans: 0,
  legal_costs_spent: 0, futile_spend_avoided: 0, bank_reconciled_cash_received: 0,
  incremental_protected_live: 0, would_have_protected_backtest: 0,
  fp_review_cost_total: 0, cleared_fp_count: 0, awaiting_signoff_count: 0,
};
test('executive attribution ties protected and avoided value less both cost categories', () => {
  assert.deepEqual(executiveAttribution({ ...empty, incremental_protected_live: 10000, futile_spend_avoided: 2000, fp_review_cost_total: 300, legal_costs_spent: 700 }), { gross: 12000, deductions: 1000, net: 11000 });
});
test('executive attribution does not count overlapping recovery states or backtests', () => {
  assert.deepEqual(executiveAttribution({ ...empty, bank_reconciled_cash_received: 5000, agreed_repayment_plans: 9000, judgment_order_value: 12000, would_have_protected_backtest: 99999, confirmed_fraudulent_loss: 4000 }), { gross: 0, deductions: 0, net: 0 });
});
test('executive attribution shows negative net value without clamping losses to zero', () => {
  assert.equal(executiveAttribution({ ...empty, incremental_protected_live: 20, legal_costs_spent: 80, fp_review_cost_total: 10 }).net, -70);
});
