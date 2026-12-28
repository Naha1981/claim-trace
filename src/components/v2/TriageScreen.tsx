import React from 'react';
import { useClaimRouting, type RoutingOverview } from '../../lib/routing/useClaimRouting';
import { openReviewQueue } from '../../lib/routing/openQueue';
import { summarizeLedger } from '../../lib/engine/ledger';
import { summarizeRecoveryPortfolio } from '../../lib/engine/triage';
import { executiveAttribution } from '../../lib/engine/executiveValue';
import { formatZar } from '../../utils/format';
import type { LedgerEntryInput, RecoveryCaseInput } from '../../lib/engine/types';
import type { RouteLight } from '../../lib/engine/routing/types';
import { HonestStatus, RouteBadge, RouteIcon } from './Status';
import { ROUTE_ORDER, ROUTE_WORDS, rand, timeLeft } from './model';
import { V2Link, scrollElementIntoView } from './bits';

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
  // The four route cards open their claim list underneath themselves: clicking a card
  // never leaves Daily Triage. Clicking the open card again closes the list.
  const [openLight, setOpenLight] = React.useState<RouteLight | null>(null);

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

      <div className="v2-route-cards" data-testid="triage-tiles">
        {ROUTE_ORDER.map((l) => <RouteCard key={l} light={l} count={m?.counts?.[l] ?? null} cents={m?.value_cents?.[l] ?? null} selected={openLight === l} onToggle={() => setOpenLight((cur) => (cur === l ? null : l))} />)}
      </div>
      {openLight && <TriageOpenList light={openLight} overview={overview} onNavigate={onNavigate} />}

      <div className="v2-triage-grid">
        <NeedsTable overview={routing.data} now={now} onNavigate={onNavigate} total={total} signedOut={!routing.data && Boolean(routing.signInNeeded)} />
        <LookBack entries={entries} recoveryCases={recoveryCases} overview={overview} demo={demo} onNavigate={onNavigate} />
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

function RouteCard({ light, count, cents, selected, onToggle }: { light: RouteLight; count: number | null; cents: number | null; selected: boolean; onToggle: () => void }) {
  const w = ROUTE_WORDS[light];
  return (
    <button type="button" onClick={onToggle} className={`v2-route-card is-${light}${selected ? ' is-selected' : ''}`} data-testid={`v2-card-${light}`} data-light={light} aria-expanded={selected} aria-pressed={selected} aria-label={`${selected ? 'Hide' : 'Show'} ${count ?? ''} ${w.word.toLowerCase()} claims listed below`}>
      <h2><RouteIcon light={light} size={34} /><span>{w.word}</span></h2>
      <p className="v2-route-action">{w.action}</p>
      <p className="v2-route-figs"><strong>{count ?? '…'}</strong><span>{cents === null ? '' : rand(cents)}</span></p>
      <span className="v2-route-link">{selected ? 'Hide these claims' : `Show ${count ?? ''} claim${count === 1 ? '' : 's'} here`}<span className="sr-only">, {w.word.toLowerCase()}</span></span>
    </button>
  );
}

const reasonOf = (line: string) => { const i = line.indexOf(': '); return i > 0 ? line.slice(i + 2) : line; };

/** The claims behind the open route card, listed on Daily Triage itself — the same rows the
 *  card counted, from the same routing answer. Opening one claim goes to its case workspace;
 *  a long list keeps a way into the full filtered list in Claims & cases. */
function TriageOpenList({ light, overview, onNavigate }: { light: RouteLight; overview: RoutingOverview | null; onNavigate: (r: string) => void }) {
  const ref = React.useRef<HTMLElement | null>(null);
  // The card was clicked to see these claims: land on the list itself, not back at
  // the top of the page with the list somewhere below the fold (28 Dec live report).
  React.useEffect(() => {
    const t = window.setTimeout(() => {
      scrollElementIntoView(ref.current);
      ref.current?.querySelector<HTMLElement>('#v2-triage-open-h')?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(t);
  }, [light]);
  const w = ROUTE_WORDS[light];
  const rows = React.useMemo(
    () => (overview?.claims ?? []).filter((r) => r.light === light).sort((a, b) => b.amount_cents - a.amount_cents || a.claim_ref.localeCompare(b.claim_ref)),
    [overview, light],
  );
  const shown = rows.slice(0, 25);
  return (
    <section ref={ref} className="v2-card v2-pad v2-triage-open" aria-labelledby="v2-triage-open-h" data-testid="v2-triage-open-list" data-light={light}>
      <div className="v2-triage-open-head">
        <h2 id="v2-triage-open-h" tabIndex={-1}>{w.word} claims ({rows.length})</h2>
        <span className="v2-muted v2-small">{w.action}. Same list the card counted.</span>
      </div>
      {rows.length === 0 ? <p className="v2-muted">No {w.word.toLowerCase()} claims in the open queue right now.</p> : (
        <div className="v2-table-wrap">
          <table className="v2-table">
            <thead><tr><th scope="col">Claim</th><th scope="col">Insured</th><th scope="col" className="v2-num">Amount</th><th scope="col">Why</th><th scope="col">Payment</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.claim_ref} data-row-light={r.light}>
                  <td><strong>{r.claim_ref}</strong></td>
                  <td>{r.insured_name ?? 'Not on file'}</td>
                  <td className="v2-num">{rand(r.amount_cents)}</td>
                  <td>{reasonOf(r.line)}</td>
                  <td>{r.payment_status === 'paid' ? 'Paid' : 'Not paid yet'}</td>
                  <td><V2Link href={`/case-workspace?claim=${encodeURIComponent(r.claim_ref)}`} onNavigate={onNavigate}>Open case</V2Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > shown.length && <p className="v2-muted v2-small">Showing {shown.length} of {rows.length}. <V2Link href={`/claims?route=${light}`} onNavigate={onNavigate}>Open the full {w.word.toLowerCase()} list in Claims &amp; cases</V2Link>.</p>}
    </section>
  );
}

function NeedsTable({ overview, now, onNavigate, total, signedOut }: { overview: RoutingOverview | null; now: number; onNavigate: (r: string) => void; total: number | null; signedOut: boolean }) {
  // Step 2 (F5): THE queue — open human reviews (red before payout, amber after payment), the
  // same list the sidebar badge and the Needs your OK page count. Held (red) first, then deadline.
  const queue = React.useMemo(() => openReviewQueue(overview), [overview]);
  const rows = React.useMemo(() => queue.slice(0, 6).map((e) => ({
    ref: e.review.claim_ref, light: e.light as RouteLight, cents: e.review.amount_cents,
    due: e.review.kind === 'red_pre_payout' ? (e.review.status === 'in_progress' ? 'Paused, in review' : 'Paused, held') : timeLeft(e.review.deadline_at, now) || 'No deadline',
    owner: e.review.owner,
  })), [queue, now]);
  const all = queue.length;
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

function LookBack({ entries, recoveryCases, overview, demo, onNavigate }: { entries: LedgerEntryInput[]; recoveryCases: RecoveryCaseInput[]; overview: RoutingOverview | null; demo: boolean; onNavigate: (r: string) => void }) {
  const lost = React.useMemo(() => summarizeRecoveryPortfolio(recoveryCases).total_lost, [recoveryCases]);
  const s = React.useMemo(() => summarizeLedger(entries, lost), [entries, lost]);
  const { net } = executiveAttribution(s);
  const red = overview?.metrics.value_cents?.red; const amber = overview?.metrics.value_cents?.amber;
  const atRiskCount = overview ? overview.metrics.counts.red + overview.metrics.counts.amber : null;
  const z = (n: number) => formatZar(n).replace(/\u00a0/g, ' ');
  return (
    <section className="v2-card v2-lookback" aria-labelledby="v2-lb-h" data-testid="v2-lookback">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <h2 id="v2-lb-h">Closed 6-month look-back</h2>
        <button type="button" className="v2-link" onClick={() => onNavigate('/value-evidence')}>Open evidence &amp; value</button>
      </div>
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
