import React from 'react';
import type { LedgerSummary } from '../lib/engine/types';
import { executiveAttribution } from '../lib/engine/executiveValue';
import { formatZar } from '../utils/format';
import { MONEY_MEANING } from './MoneyState';
import { fromRandInput } from '../lib/money';

export const ExecutiveBoard: React.FC<{ summary: LedgerSummary }> = ({ summary }) => {
  const { gross, deductions, net } = executiveAttribution(summary);
  return <section aria-label="Executive intelligence board" className="executive-board ct-ov">
    <h2 className="ct-ov-title">Overview</h2>
    <p className="ct-foot">Sample calculations only — not independently proven outcomes. Bank flags and recorded sign-offs are not authenticated bank evidence. Inspect Evidence &amp; value before relying on a figure.</p>
    <div className="ct-kpis">
      <article className="ct-kpi ct-kpi-main"><span>Net attributable value</span><strong className="ct-num" data-testid="executive-net">{formatZar(fromRandInput(net))}</strong><small>Sample attribution, not proven benefit or cash</small></article>
      <article className="ct-kpi"><span>Recovered · Recorded bank-reconciled cash</span><strong className="ct-num" data-testid="executive-cash">{formatZar(fromRandInput(summary.bank_reconciled_cash_received))}</strong><small>Not added to net attributable value</small></article>
      <article className="ct-kpi"><span>Agreed repayment plans</span><strong className="ct-num">{formatZar(fromRandInput(summary.agreed_repayment_plans))}</strong><small>Recorded, not cash received</small></article>
      <article className="ct-kpi"><span>Awaiting dual sign-off</span><strong className="ct-num">{summary.awaiting_signoff_count}</strong><small>Two different people must approve</small></article>
    </div>
    <table className="ct-table ct-attr"><caption>Financial attribution</caption><tbody>
      <tr><th scope="row">Protected: {MONEY_MEANING.protected.toLowerCase()} (incremental)</th><td className="ct-num">{formatZar(fromRandInput(summary.incremental_protected_live))}</td></tr>
      <tr><th scope="row">Saved: {MONEY_MEANING.saved.toLowerCase()}</th><td className="ct-num">{formatZar(fromRandInput(summary.futile_spend_avoided))}</td></tr>
      <tr><th scope="row">Gross attributable value</th><td className="ct-num">{formatZar(fromRandInput(gross))}</td></tr>
      <tr><th scope="row">Review and legal costs</th><td className="ct-num">− {formatZar(fromRandInput(deductions))}</td></tr>
      <tr className="ct-total"><th scope="row">Net attributable value</th><td className="ct-num">{formatZar(fromRandInput(net))}</td></tr>
    </tbody></table>
    <p className="ct-foot">Excluded from net: backtest opportunity {formatZar(fromRandInput(summary.would_have_protected_backtest))} and judgment or order value {formatZar(fromRandInput(summary.judgment_order_value))}. Orders, plans and cash are reported separately and are not summed.</p>
  </section>;
};
