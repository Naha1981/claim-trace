// Owner view of first-party visit analytics. Aggregates only: no IPs, no
// names, no customer data. A labelled shared link (e.g. ?ref=lawrence-pilot)
// shows up as its own row so the owner can see that prospect's visit.
import React from 'react';
import { authHeader } from '../lib/auth/clientAuth';

interface VisitRow { tag: string; sessions: number; page_views: number; pages: Record<string, number>; features: Record<string, number>; seconds: number; first_seen: string; last_seen: string }

export function VisitAnalyticsView() {
  const [rows, setRows] = React.useState<VisitRow[] | null>(null);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    fetch('/api/v1/analytics/summary', { headers: authHeader() })
      .then(async (r) => {
        if (!r.ok) throw Error((await r.json().catch(() => ({})))?.error ?? `Not available (${r.status}). Sign in as the insurer admin.`);
        const j = await r.json();
        setRows(j.visits ?? []);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);
  return (
    <section className="p-6 max-w-5xl mx-auto text-sm">
      <h1 className="text-xl font-bold">Visit analytics</h1>
      <p className="mt-2 text-slate-600">First-party, aggregate only. No IP addresses, names or customer data are stored. A row labelled with a shared-link tag (for example lawrence-pilot) is a visit through that link.</p>
      {error && <p role="alert" className="mt-4 text-amber-700">{error}</p>}
      {rows && rows.length === 0 && <p className="mt-4">No visits recorded yet.</p>}
      {rows && rows.length > 0 && (
        <div className="mt-4 space-y-4">
          {rows.map((v) => (
            <article key={v.tag} className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="font-bold">{v.tag === '(direct)' ? 'Direct visits (no link label)' : `Link: ${v.tag}`}</h2>
              <p className="mt-1">{v.sessions} session(s), {v.page_views} page views, about {Math.round(v.seconds / 60)} minute(s) on site.</p>
              <p className="text-xs text-slate-500 mt-1">First seen {new Date(v.first_seen).toLocaleString()}, last seen {new Date(v.last_seen).toLocaleString()}.</p>
              <details className="mt-2"><summary>Pages viewed</summary>
                <ul className="list-disc pl-5 mt-1">{Object.entries(v.pages).map(([p, n]) => <li key={p}>{p} ({n})</li>)}</ul>
              </details>
              {Object.keys(v.features).length > 0 && (
                <details className="mt-1"><summary>Features used</summary>
                  <ul className="list-disc pl-5 mt-1">{Object.entries(v.features).map(([f, n]) => <li key={f}>{f} ({n})</li>)}</ul>
                </details>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
