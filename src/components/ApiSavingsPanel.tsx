import React from 'react';
import { authHeader, storedAuth } from '../lib/auth/clientAuth';
import { summariseApiSavings, randsFromCents, type ApiSavingsItem, type ApiSavingsSummary } from '../lib/savings/apiSavingsSummary';

/** F-20: savings Finance confirmed through the claims system, shown with their own label. */
export function ApiSavingsPanel() {
  const [state, setState] = React.useState<{ s: ApiSavingsSummary | null; note: string }>({ s: null, note: 'Loading confirmed savings…' });
  React.useEffect(() => {
    let live = true;
    // Signed-out Demo Preview (22 Dec walkthrough): never fire a request that can only answer 401 —
    // say what is missing instead. Signed-in users still load their own confirmed savings.
    if (!storedAuth()) { setState({ s: null, note: 'Sign in to see savings confirmed through the claims system.' }); return () => { live = false; }; }
    fetch('/api/v1/savings-ledger', { headers: { ...authHeader() } })
      .then(async (r) => {
        if (!live) return;
        if (r.status === 401) return setState({ s: null, note: 'Sign in to see savings confirmed through the claims system.' });
        if (r.status === 403) return setState({ s: null, note: 'Your role does not see the confirmed savings ledger.' });
        if (!r.ok) return setState({ s: null, note: `Confirmed savings did not load (status ${r.status}).` });
        const j = await r.json() as { items?: ApiSavingsItem[] };
        setState({ s: summariseApiSavings(j.items ?? []), note: '' });
      })
      .catch(() => { if (live) setState({ s: null, note: 'Confirmed savings did not load: the server could not be reached.' }); });
    return () => { live = false; };
  }, []);
  return (
    <section className="mt-4 rounded-xl border border-slate-700 bg-slate-900 p-4" aria-label="Savings confirmed through the claims system" data-testid="api-savings-panel">
      <h2 className="text-sm font-semibold text-slate-100">Confirmed through the claims system</h2>
      <p className="text-xs text-slate-400 mt-1">A separate record from the states above: savings proposed on a claim and confirmed by a second person in Finance. Not added to the totals above, so nothing is counted twice.</p>
      {state.s ? (
        <dl className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4 text-sm">
          <div><dt className="text-slate-400">Confirmed</dt><dd className="font-semibold text-slate-100" data-testid="api-savings-confirmed">{randsFromCents(state.s.confirmed_cents)}</dd><dd className="text-xs text-slate-400">{state.s.confirmed_count} {state.s.confirmed_count === 1 ? 'entry' : 'entries'}</dd></div>
          <div><dt className="text-slate-400">Waiting for Finance</dt><dd className="font-semibold text-slate-100">{randsFromCents(state.s.awaiting_cents)}</dd><dd className="text-xs text-slate-400">{state.s.awaiting_count} {state.s.awaiting_count === 1 ? 'entry' : 'entries'}</dd></div>
          <div><dt className="text-slate-400">Reversed</dt><dd className="font-semibold text-slate-100">{state.s.reversed_count}</dd></div>
          <div><dt className="text-slate-400">Fee on confirmed</dt><dd className="font-semibold text-slate-100">{randsFromCents(state.s.fee_cents)}</dd></div>
        </dl>
      ) : <p className="text-sm text-slate-300 mt-3" role="status">{state.note}</p>}
    </section>
  );
}
