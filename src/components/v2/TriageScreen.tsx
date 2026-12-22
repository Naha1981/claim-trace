import React from 'react';
import { useClaimRouting, type RoutingOverview } from '../../lib/routing/useClaimRouting';
import { summarizeLedger } from '../../lib/engine/ledger';
import { summarizeRecoveryPortfolio } from '../../lib/engine/triage';
import { executiveAttribution } from '../../lib/engine/executiveValue';
import { formatZar } from '../../utils/format';
import type { LedgerEntryInput, RecoveryCaseInput } from '../../lib/engine/types';
import type { RouteLight } from '../../lib/engine/routing/types';
import { HonestStatus, RouteBadge, RouteIcon } from './Status';
import { ROUTE_ORDER, ROUTE_WORDS, rand, timeLeft } from './model';
import { V2Link } from './bits';

// Screen 05, Daily Triage. Every count, rand total and clock comes from the server's routing
// overview; the look-back figures come from the savings ledger. Nothing is typed in by hand.

export function TriageScreen({ entries, recoveryCases, onNavigate, demo }: { entries: LedgerEntryInput[]; recoveryCases: RecoveryCaseInput[]; onNavigate: (r: string) => void; demo: boolean }) {
  const routing = useClaimRouting();
  const overview: RoutingOverview | null = routing.data ?? routing.sampleTotals;
  const m = overview?.metrics;
  const total = m?.total ?? null;
  const totalCents = m?.value_cents ? ROUTE_ORDER.reduce((a, l) => a + (m.value_cents?.[l] ?? 0), 0) : null;
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);

  return (
    <div className="v2-page v2-triage" data-testid="v2-triage">
      <WatchfulEye />
      <header className="v2-page-head">
        <div>
          <h1>Daily Triage</h1>
          <p className="v2-sub" data-testid="v2-triage-total">
            {total === null ? (routing.loading ? 'Loading the queue from the server…' : routing.notForRole || routing.error || routing.signInNeeded || 'No routing answer yet.')
              : `${total} open claim${total === 1 ? '' : 's'}${totalCents !== null ? `, ${rand(totalCents)}` : ''}`}
          </p>
        </div>
        <button type="button" className="v2-btn v2-btn-primary" onClick={() => onNavigate('/intake')}>Import claims file</button>
      </header>

      <div className="v2-route-cards">
        {ROUTE_ORDER.map((l) => <RouteCard key={l} light={l} count={m?.counts?.[l] ?? null} cents={m?.value_cents?.[l] ?? null} onNavigate={onNavigate} />)}
      </div>

      <div className="v2-triage-grid">
        <NeedsTable overview={routing.data} now={now} onNavigate={onNavigate} total={total} signedOut={!routing.data && Boolean(routing.signInNeeded)} />
        <LookBack entries={entries} recoveryCases={recoveryCases} overview={overview} demo={demo} />
      </div>
      <p className="v2-foot-note">Decision support only. A person decides every payout and decline. Leads, not findings.</p>
    </div>
  );
}

/** Screen 05 Watchful Eye. No news, regulator, court or sanctions feed is connected, so every feed
 *  says NOT CONNECTED and there are no items. A feed would only ever add a lead; it never changes a route. */
const EYE_FEEDS: { id: string; name: string; what: string }[] = [
  { id: 'news', name: 'News', what: 'Local news about parlours, providers and agents' },
  { id: 'regulator', name: 'Regulator notices', what: 'FSCA and Prudential Authority notices' },
  { id: 'courts', name: 'Court rolls', what: 'Published court rolls and judgments' },
  { id: 'sanctions', name: 'Sanctions lists', what: 'Targeted financial sanctions lists' },
];
function WatchfulEye() {
  return (
    <details className="v2-eye" data-testid="v2-watchful-eye">
      <summary>
        <span className="v2-eye-title"><strong>Watchful Eye:</strong> <HonestStatus state="not_connected" /></span>
        <span className="v2-eye-line">No news or regulator feed is connected, so there are no items today. News never changes a claim's route.</span>
        <span className="v2-eye-more" aria-hidden="true">Show feeds</span>
      </summary>
      <ul className="v2-eye-feeds" aria-label="Watchful Eye feeds">
        {EYE_FEEDS.map((f) => (
          <li key={f.id} data-testid={`v2-eye-${f.id}`}><span><strong>{f.name}</strong><small>{f.what}</small></span><HonestStatus state="not_connected" compact /></li>
        ))}
      </ul>
      <p className="v2-muted v2-small">Connecting a feed needs the owner's approval. Until then nothing is fetched and nothing is shown as checked.</p>
    </details>
  );
}

function RouteCard({ light, count, cents, onNavigate }: { light: RouteLight; count: number | null; cents: number | null; onNavigate: (r: string) => void }) {
  const w = ROUTE_WORDS[light];
  const href = `/claims?route=${light}`;
  return (
    <V2Link href={href} onNavigate={onNavigate} className={`v2-route-card is-${light}`} data-testid={`v2-card-${light}`} data-light={light} aria-label={`View ${count ?? ''} ${w.word.toLowerCase()} claims`}>
      <h2><RouteIcon light={light} size={34} /><span>{w.word}</span></h2>
      <p className="v2-route-action">{w.action}</p>
      <p className="v2-route-figs"><strong>{count ?? '…'}</strong><span>{cents === null ? '' : rand(cents)}</span></p>
      <span className="v2-route-link">View {count ?? ''} claim{count === 1 ? '' : 's'}<span className="sr-only">, {w.word.toLowerCase()}</span></span>
    </V2Link>
  );
}

function NeedsTable({ overview, now, onNavigate, total, signedOut }: { overview: RoutingOverview | null; now: number; onNavigate: (r: string) => void; total: number | null; signedOut: boolean }) {
  // Open reviews (red before payout, amber after payment) plus claims still waiting for missing information.
  const rows = React.useMemo(() => {
    if (!overview) return [];
    const byRef = new Map(overview.claims.map((c) => [c.claim_ref, c]));
    const open = overview.reviews.filter((r) => r.status !== 'disposed' && r.status !== 'closed').map((r) => ({
      ref: r.claim_ref, light: (r.kind === 'red_pre_payout' ? 'red' : 'amber') as RouteLight, cents: r.amount_cents,
      due: r.kind === 'red_pre_payout' ? (r.status === 'in_progress' ? 'Paused, in review' : 'Paused, held') : timeLeft(r.deadline_at, now) || 'No deadline',
      sort: r.kind === 'red_pre_payout' ? 0 : Date.parse(r.deadline_at) || Infinity, owner: r.owner,
    }));
    const grey = overview.claims.filter((c) => c.light === 'not_assessed').map((c) => ({ ref: c.claim_ref, light: 'not_assessed' as RouteLight, cents: c.amount_cents, due: 'Paused, awaiting info', sort: Infinity, owner: 'Unassigned' }));
    return [...open, ...grey].filter((r) => byRef.has(r.ref)).sort((a, b) => a.sort - b.sort || b.cents - a.cents).slice(0, 6);
  }, [overview, now]);
  const all = overview ? overview.reviews.filter((r) => r.status !== 'disposed' && r.status !== 'closed').length + overview.claims.filter((c) => c.light === 'not_assessed').length : 0;
  return (
    <section className="v2-card v2-needs" aria-labelledby="v2-needs-h">
      <h2 id="v2-needs-h">Needs your OK</h2>
      {signedOut ? <p className="v2-muted">Sign in to see the claims waiting for you.</p>
        : rows.length === 0 ? <p className="v2-muted">{overview ? 'Nothing is waiting for a decision.' : 'Loading…'}</p> : (
          <table className="v2-table">
            <thead><tr><th scope="col">Claim</th><th scope="col">Route</th><th scope="col">Amount</th><th scope="col">Due</th><th scope="col">Owner</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.ref}>
                  <td><V2Link href={`/case-workspace?claim=${encodeURIComponent(r.ref)}`} onNavigate={onNavigate}>{r.ref}</V2Link></td>
                  <td><RouteBadge light={r.light} /></td>
                  <td className="v2-num">{rand(r.cents)}</td>
                  <td>{r.due}</td>
                  <td>{r.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {rows.length > 0 && <p className="v2-muted v2-small">{all > rows.length ? `${rows.length} of ${all} shown. ` : ''}{all === 1 ? 'It is one' : `All ${all} are`} of the {total ?? ''} open claims above. <V2Link href="/needs-ok" onNavigate={onNavigate}>See all that need you</V2Link></p>}
    </section>
  );
}

function LookBack({ entries, recoveryCases, overview, demo }: { entries: LedgerEntryInput[]; recoveryCases: RecoveryCaseInput[]; overview: RoutingOverview | null; demo: boolean }) {
  const lost = React.useMemo(() => summarizeRecoveryPortfolio(recoveryCases).total_lost, [recoveryCases]);
  const s = React.useMemo(() => summarizeLedger(entries, lost), [entries, lost]);
  const { net } = executiveAttribution(s);
  const red = overview?.metrics.value_cents?.red; const amber = overview?.metrics.value_cents?.amber;
  const atRiskCount = overview ? overview.metrics.counts.red + overview.metrics.counts.amber : null;
  const z = (n: number) => formatZar(n).replace(/\u00a0/g, ' ');
  return (
    <section className="v2-card v2-lookback" aria-labelledby="v2-lb-h" data-testid="v2-lookback">
      <h2 id="v2-lb-h">Closed 6-month look-back</h2>
      <p className="v2-net"><span>Net value</span> <strong data-testid="v2-net">{z(net)}</strong></p>
      <p className="v2-muted v2-small" data-testid="v2-net-formula">Protected {z(s.incremental_protected_live)} + saved {z(s.futile_spend_avoided)} − review {z(s.fp_review_cost_total)} − legal {z(s.legal_costs_spent)}{demo ? '. Sample figures.' : ''}</p>
      <div className="v2-tiles">
        <div className="v2-tile is-protected"><span>Protected <em>closed look-back</em></span><strong>{z(s.incremental_protected_live)}</strong></div>
        <div className="v2-tile is-saved"><span>Saved <em>closed look-back</em></span><strong>{z(s.futile_spend_avoided)}</strong></div>
        <div className="v2-tile is-recovered"><span>Recovered (not in net)</span><strong>{z(s.bank_reconciled_cash_received)}</strong></div>
        <div className="v2-tile is-risk"><span>Open at risk{atRiskCount !== null ? `, ${atRiskCount} claims` : ''} <em>open queue</em></span><strong>{red !== undefined && amber !== undefined ? rand(red + amber) : '…'}</strong></div>
      </div>
    </section>
  );
}
