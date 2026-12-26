import React from 'react';
import { randsFromCents, type ApiSavingsSummary } from '../lib/savings/apiSavingsSummary';

/**
 * F-20: savings Finance confirmed through the claims system. Presentational — the
 * SavingsLedgerView fetches GET /api/v1/savings-ledger once, summarises it, drives
 * the "Human-confirmed protected" figure from the same summary, and passes it here,
 * so the screen and the ledger can never diverge.
 */
export function ApiSavingsPanel({ summary, note }: { summary: ApiSavingsSummary | null; note: string }) {
  return (
    <section className="mt-4 rounded-xl border border-slate-700 bg-slate-900 p-4" aria-label="Savings confirmed through the claims system" data-testid="api-savings-panel">
      <h2 className="text-sm font-semibold text-slate-100">Confirmed through the claims system</h2>
      <p className="text-xs text-slate-400 mt-1">Savings proposed on a claim and confirmed by a second person in Finance, from the claims-system ledger. The Human-confirmed protected figure above is this ledger&apos;s confirmed total, so the screen and the ledger always agree.</p>
      {summary ? (
        <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4 text-sm">
          <div><dt className="text-slate-400">Confirmed</dt><dd className="font-semibold text-slate-100" data-testid="api-savings-confirmed">{randsFromCents(summary.confirmed_cents)}</dd><dd className="text-xs text-slate-400">{summary.confirmed_count} {summary.confirmed_count === 1 ? 'entry' : 'entries'}</dd></div>
          <div><dt className="text-slate-400">Waiting for Finance</dt><dd className="font-semibold text-slate-100">{randsFromCents(summary.awaiting_cents)}</dd><dd className="text-xs text-slate-400">{summary.awaiting_count} {summary.awaiting_count === 1 ? 'entry' : 'entries'}</dd></div>
          <div><dt className="text-slate-400">Reversed</dt><dd className="font-semibold text-slate-100">{summary.reversed_count}</dd></div>
          <div><dt className="text-slate-400">Fee on confirmed</dt><dd className="font-semibold text-slate-100">{randsFromCents(summary.fee_cents)}</dd></div>
        </dl>
      ) : <p className="text-sm text-slate-300 mt-3" role="status">{note}</p>}
    </section>
  );
}
