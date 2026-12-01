import React from 'react';
import { ArrowDownRight, ArrowUpRight, Wallet, ShieldCheck, Scale, ClipboardCheck } from 'lucide-react';
import type { LedgerSummary } from '../lib/engine/types';
import { executiveAttribution } from '../lib/engine/executiveValue';
import { formatZar } from '../utils/format';

export const ExecutiveBoard: React.FC<{ summary: LedgerSummary }> = ({ summary }) => {
  const { gross, deductions, net } = executiveAttribution(summary);
  return <section aria-label="Executive intelligence board" className="executive-board">
    <div className="executive-board-intro"><div><p className="enterprise-eyebrow">Executive intelligence</p><h2>Value, with the evidence attached.</h2><p className="board-note">Computed from the sample ledger. Prevention, recovery and cash are separate measurements.</p><details className="phone-info board-note-fold"><summary aria-label="About these numbers">ⓘ About these numbers</summary><p>Computed from the sample ledger. Prevention, recovery and cash are separate measurements.</p></details></div><span className="enterprise-chip">SAMPLE · Not a financial statement</span></div>
    <div className="executive-kpis">
      <article className="executive-kpi executive-kpi-primary"><div><span>Net attributable value</span><ShieldCheck size={20} aria-hidden="true" /></div><strong data-testid="executive-net">{formatZar(net)}</strong><p>Protected + avoided spend − review and legal costs</p><small>Calculated value · not cash or an invoice</small></article>
      <article className="executive-kpi"><div><span>Bank-reconciled cash</span><Wallet size={20} aria-hidden="true" /></div><strong data-testid="executive-cash">{formatZar(summary.bank_reconciled_cash_received)}</strong><p>Reconciled entries in this sample ledger</p><small>Not added to net attributable value</small></article>
      <article className="executive-kpi"><div><span>Agreed repayment plans</span><Scale size={20} aria-hidden="true" /></div><strong>{formatZar(summary.agreed_repayment_plans)}</strong><p>Recorded plans · not cash received</p><small>Realisation is not guaranteed</small></article>
      <article className="executive-kpi"><div><span>Awaiting dual sign-off</span><ClipboardCheck size={20} aria-hidden="true" /></div><strong>{summary.awaiting_signoff_count}<em>ledger rows</em></strong><p>Human review remains required</p><small>No decision or payment triggered here</small></article>
    </div>
    <div className="executive-detail-grid">
      <article className="executive-attribution"><div className="executive-panel-heading"><h3>Financial attribution</h3><span>Ledger calculation</span></div><dl>
        <div><dt><ArrowUpRight size={17} aria-hidden="true" />Incremental protected value</dt><dd>{formatZar(summary.incremental_protected_live)}</dd></div>
        <div><dt><ArrowUpRight size={17} aria-hidden="true" />Futile spend avoided</dt><dd>{formatZar(summary.futile_spend_avoided)}</dd></div>
        <div className="executive-subtotal"><dt>Gross attributable value</dt><dd>{formatZar(gross)}</dd></div>
        <div><dt><ArrowDownRight size={17} aria-hidden="true" />Review and legal costs</dt><dd>− {formatZar(deductions)}</dd></div>
        <div className="executive-total"><dt>Net attributable value</dt><dd>{formatZar(net)}</dd></div>
      </dl><p>Costs can exceed prevention value; a negative result is shown rather than hidden.</p></article>
      <article className="executive-boundaries"><div className="executive-panel-heading"><h3>What is—and isn’t—counted</h3><span className="enterprise-chip">No inferred outcomes</span></div><dl>
        <div><dt>Backtest opportunity</dt><dd>{formatZar(summary.would_have_protected_backtest)}</dd></div>
        <div><dt>Judgment / order value</dt><dd>{formatZar(summary.judgment_order_value)}</dd></div>
      </dl><p>Backtests are excluded from the net calculation. Orders, repayment plans and reconciled cash are reported independently; they must not be summed as distinct recovery pools.</p><p>No escrow balance, performance fee, invoice or compliance score is inferred. Commercial terms and live provider evidence require separate verification.</p></article>
    </div>
  </section>;
};
