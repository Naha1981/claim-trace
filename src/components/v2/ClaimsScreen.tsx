import React from 'react';
import { formatEventWhen } from '../../utils/format';
import { FolderPlus, ChevronDown, ChevronRight } from 'lucide-react';
import { useClaimRouting, type RoutingRow } from '../../lib/routing/useClaimRouting';
import { ownerShortLabel } from '../../lib/routing/triage';
import { rankByDeadline } from '../../lib/engine/deadlineQueue';
import { plainStatus } from '../../lib/plainLabels';
import type { ClaimPreviewRecord, ConsentPolicyInput, RoleId } from '../../lib/engine/types';
import { RemoveImportedClaimPanel } from '../claims/RemoveImportedRecords';
import type { RouteLight } from '../../lib/engine/routing/types';
import { ClaimSourceInvestigation } from '../ClaimSourceInvestigation';
import { SourceList } from './SourceList';
import { RouteIcon } from './Status';
import { ROUTE_ORDER, ROUTE_WORDS, rand } from './model';
import { BackLink, V2Link, scrollElementIntoView } from './bits';
import { auditUi, downloadText } from './api';
import { CREATE_WORKSPACE_CTA, SYNTHETIC_WATERMARK, useDemoPreview, watermarkedCsv } from '../../lib/demoPreview';

// Screens 03 (empty queue) and 06 (one list for all four routes). Rows, counts and totals are the
// server's routing answer; the list only filters and sorts what the server sent.

const isLight = (v: string | null): v is RouteLight => v === 'red' || v === 'amber' || v === 'green' || v === 'not_assessed';

export function ClaimsScreen({ claims, search, onNavigate, activeRole = 'head_of_forensics', consentPolicies }: { claims: ClaimPreviewRecord[]; search: string; onNavigate: (r: string) => void; activeRole?: RoleId; consentPolicies?: ConsentPolicyInput[] }) {
  const routing = useClaimRouting();
  const params = new URLSearchParams(search);
  const route = isLight(params.get('route')) ? params.get('route') as RouteLight : null;
  const [filter, setFilter] = React.useState(params.get('q') ?? '');
  React.useEffect(() => { setFilter(new URLSearchParams(search).get('q') ?? ''); }, [search]);
  const data = routing.data;
  const total = data?.metrics.total ?? null;

  if (!data && !routing.loading && claims.length === 0) return <EmptyQueue onNavigate={onNavigate} note={routing.notForRole || routing.signInNeeded || routing.error} />;
  if (data && total === 0 && claims.length === 0) return <EmptyQueue onNavigate={onNavigate} />;
  return <RouteList data={data} claims={claims} route={route} filter={filter} setFilter={setFilter} onNavigate={onNavigate} activeRole={activeRole} consentPolicies={consentPolicies} initialOpen={params.get('claim')} status={routing.loading ? 'Loading the claims from the server…' : routing.notForRole || routing.signInNeeded || routing.error} />;
}

export function EmptyQueue({ onNavigate, note }: { onNavigate: (r: string) => void; note?: string }) {
  return (
    <div className="v2-page" data-testid="v2-empty-queue">
      <header className="v2-page-head">
        <h1>Claims &amp; cases</h1>
        <button type="button" className="v2-btn v2-btn-primary" onClick={() => onNavigate('/intake')}>Import claims file</button>
      </header>
      <section className="v2-card v2-empty" data-testid="claims-empty">
        <FolderPlus size={56} strokeWidth={1.6} aria-hidden="true" className="v2-empty-icon" />
        <h2>No claims in your queue yet</h2>
        <p>Your workspace is isolated and empty. No records from another organisation or a demo appear here. Import a file to start the checks.</p>
        {note && <p className="v2-muted" role="status">{note}</p>}
        <div className="v2-btn-row">
          <button type="button" className="v2-btn v2-btn-primary" onClick={() => onNavigate('/intake')}>Import a claims file</button>
          <button type="button" className="v2-btn v2-btn-ghost" onClick={() => onNavigate('/intake?view=connectors')}>Configure intake connector</button>
        </div>
      </section>
      <ol className="v2-steps">
        <li className="v2-card"><strong>1. Upload claims</strong><span>CSV, Excel export or PDF claim pack.</span></li>
        <li className="v2-card"><strong>2. Confirm column mapping</strong><span>Check each field before anything runs.</span></li>
        <li className="v2-card"><strong>3. Review triage</strong><span>Red, Amber, Green or Not Fully Assessed.</span></li>
      </ol>
    </div>
  );
}

const reasonOf = (row: RoutingRow) => { const i = row.line.indexOf(': '); return i > 0 ? row.line.slice(i + 2) : row.line; };
const paymentOf = (row: RoutingRow) => {
  const paid = row.payment_status === 'paid';
  if (row.light === 'red') return paid ? 'Paid, recovery review' : row.human_review_status === 'disposed' ? 'Not paid, decided' : 'Not paid, held for review';
  if (row.light === 'amber') return paid ? 'Paid, check after payment' : 'Not paid yet';
  if (row.light === 'not_assessed') return 'Not paid, waiting for information';
  return paid ? 'Paid' : 'Not paid yet';
};

function ClaimsRouteCard({ light, count, cents, active, onNavigate }: { light: RouteLight; count: number | null; cents: number | null; active: boolean; onNavigate: (r: string) => void }) {
  const w = ROUTE_WORDS[light];
  const href = active ? '/claims' : `/claims?route=${light}`;
  return (
    <V2Link
      href={href}
      onNavigate={onNavigate}
      className={`v2-route-card is-${light}${active ? ' is-selected' : ''}`}
      data-testid={`v2-claims-card-${light}`}
      data-light={light}
      aria-current={active ? 'page' : undefined}
      aria-label={active ? `${w.word} selected (${count ?? 0} claims) — click to show all claims` : `View ${count ?? ''} ${w.word.toLowerCase()} claims`}
    >
      <h2><RouteIcon light={light} size={34} /><span>{w.word}</span></h2>
      <p className="v2-route-action">{w.action}</p>
      <p className="v2-route-figs"><strong data-testid={`light-count-${light}`}>{count ?? '…'}</strong><span>{cents === null ? '' : rand(cents)}</span></p>
      <span className="v2-route-link">{active ? 'Selected · Show all claims' : <>View {count ?? ''} claim{count === 1 ? '' : 's'}<span className="sr-only">, {w.word.toLowerCase()}</span></>}</span>
    </V2Link>
  );
}

function RouteList({ data, claims, route, filter, setFilter, onNavigate, activeRole, status, consentPolicies, initialOpen }: { data: ReturnType<typeof useClaimRouting>['data']; claims: ClaimPreviewRecord[]; route: RouteLight | null; filter: string; setFilter: (v: string) => void; onNavigate: (r: string) => void; activeRole: RoleId; status: string; consentPolicies?: ConsentPolicyInput[]; initialOpen?: string | null }) {
  const [open, setOpen] = React.useState<string | null>(initialOpen ?? null);
  const [statusFilter, setStatusFilter] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState<'claims' | 'sources'>('claims');
  const [sourceClaimId, setSourceClaimId] = React.useState<string>(claims[0]?.claim_id ?? '');
  React.useEffect(() => {
    if ((!sourceClaimId || !claims.some((c) => c.claim_id === sourceClaimId)) && claims[0]?.claim_id) {
      setSourceClaimId(claims[0].claim_id);
    }
  }, [claims, sourceClaimId]);
  const [msg, setMsg] = React.useState('');
  const nowIso = React.useMemo(() => new Date().toISOString(), []);
  const byClaim = React.useMemo(() => new Map(claims.map((c) => [c.claim_id, c])), [claims]);
  const stageCounts = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const c of claims) map.set(c.status, (map.get(c.status) ?? 0) + 1);
    return [...map.entries()];
  }, [claims]);
  const clocks = React.useMemo(() => new Map(rankByDeadline(claims, nowIso).map((q) => [q.claim.claim_id, q.daysLeft])), [claims, nowIso]);
  const owners = React.useMemo(() => new Map((data?.reviews ?? []).map((r) => [r.claim_ref, ownerShortLabel(r.kind)])), [data]);
  const reviewDeadlines = React.useMemo(() => new Map((data?.reviews ?? []).filter((r) => r.deadline_at).map((r) => [r.claim_ref, r.deadline_at])), [data]);
  const rows = React.useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (data?.claims ?? [])
      .filter((r) => !route || r.light === route)
      .filter((r) => !statusFilter || byClaim.get(r.claim_ref)?.status === statusFilter)
      .filter((r) => !f || [r.claim_ref, r.policy_ref, r.line, r.insured_name ?? '', byClaim.get(r.claim_ref)?.deceased_alias ?? '', byClaim.get(r.claim_ref)?.parlour_name ?? ''].some((x) => x.toLowerCase().includes(f)))
      .sort((a, b) => b.amount_cents - a.amount_cents || a.claim_ref.localeCompare(b.claim_ref));
  }, [data, route, filter, byClaim, statusFilter]);
  const m = data?.metrics;
  const allTotal = m?.value_cents ? ROUTE_ORDER.reduce((a, l) => a + (m.value_cents?.[l] ?? 0), 0) : null;
  const bannerLight: RouteLight | null = route;
  const preview = useDemoPreview();
  // A traffic-light card was clicked to see its claims: land on the filtered table,
  // not at the top of the page above the cards (28 Dec live report). The short delay
  // lets the router's scroll-to-top for the new route settle first.
  const prevRouteRef = React.useRef<RouteLight | null | undefined>(undefined);
  const prevTabRef = React.useRef<'claims' | 'sources' | undefined>(undefined);
  React.useEffect(() => {
    const prevRoute = prevRouteRef.current;
    const prevTab = prevTabRef.current;
    prevRouteRef.current = route;
    prevTabRef.current = tab;
    const routeChanged = prevRoute === undefined ? route !== null : prevRoute !== route;
    const returnedToClaims = prevTab === 'sources' && tab === 'claims' && route !== null;
    if (tab !== 'claims' || (!routeChanged && !returnedToClaims)) return;
    const t = window.setTimeout(() => {
      scrollElementIntoView(document.querySelector('[data-testid="claims-table-container"]'));
    }, 80);
    return () => window.clearTimeout(t);
  }, [route, tab]);
  const exportCsv = async () => {
    setMsg('');
    const head = ['no', 'claim_ref', 'policy_ref', 'insured', 'amount_zar', 'route', 'reason', 'payment', 'owner'];
    const body = rows.map((r, i) => [i + 1, r.claim_ref, r.policy_ref, byClaim.get(r.claim_ref)?.deceased_alias ?? '', Math.round(r.amount_cents / 100), r.light, reasonOf(r), paymentOf(r), owners.get(r.claim_ref) ?? '']);
    if (preview) {
      // 22 Dec walkthrough: signed out means no audit trail, so the preview downloads a fictional
      // watermarked CSV instead of a dead error, and points at sign-up for the real export.
      downloadText(`SYNTHETIC-SAMPLE-${route ?? 'all'}-claims.csv`, watermarkedCsv(head, body), 'text/csv');
      setMsg(`Downloaded a fictional CSV marked “${SYNTHETIC_WATERMARK}”. ${CREATE_WORKSPACE_CTA}`);
      return;
    }
    try {
      await auditUi('export_csv', { route: route ?? 'all', rows: rows.length });
      const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
      downloadText(`claimtrace-${route ?? 'all'}-claims.csv`, [head.map(q).join(','), ...body.map((b) => b.map(q).join(','))].join('\n'));
      setMsg(`Downloaded ${rows.length} rows. The export is on the audit record. Each reason is a lead, not a finding.`);
    } catch (e) { setMsg(`Not exported: ${(e as Error).message}`); }
  };

  return (
    <div className="v2-page" data-testid="v2-route-list">
      <BackLink onNavigate={onNavigate} />
      {bannerLight ? (
        <section className={`v2-banner is-${bannerLight}`} data-testid="v2-route-banner">
          <RouteIcon light={bannerLight} size={44} />
          <div>
            <h1>{({ red: 'Red claims: hold for human review', amber: 'Amber claims: pay, review after', green: 'Green claims: normal processing', not_assessed: 'Not fully assessed: get missing info' } as const)[bannerLight]}</h1>
            <p data-testid="light-filter-note">{m ? `Showing ${rows.length} of ${m.counts[bannerLight]} ${bannerLight === 'not_assessed' ? 'not assessed' : bannerLight} claim${m.counts[bannerLight] === 1 ? '' : 's'}${rows.length === m.counts[bannerLight] ? '' : ' (search or stage filter is narrowing the list)'}${m.value_cents ? `, ${rand(rows.reduce((a, r) => a + r.amount_cents, 0))} shown` : ''}` : status}</p></div>
          <div className="v2-btn-row">
            <V2Link href="/claims" onNavigate={onNavigate} className="v2-btn v2-btn-onbanner">Show all{m ? ` (${m.total})` : ''}</V2Link>
            <button type="button" className="v2-btn v2-btn-onbanner" onClick={() => void exportCsv()} disabled={!data}>Export CSV</button>
          </div>
        </section>
      ) : (
        <header className="v2-page-head">
          <div><h1>Claims &amp; cases</h1><p className="v2-sub">{m ? `${m.total} claims${allTotal !== null ? `, ${rand(allTotal)}` : ''}` : status}</p></div>
          <div className="v2-btn-row">
            <button type="button" className="v2-btn v2-btn-ghost" onClick={() => void exportCsv()} disabled={!data}>Export CSV</button>
            <button type="button" className="v2-btn v2-btn-primary" onClick={() => onNavigate('/intake')}>Import claims file</button>
          </div>
        </header>
      )}
      {msg && <p role="status" className="v2-note">{msg}</p>}

      <div className="v2-route-cards" data-testid="light-strip" aria-label="Filter claims by traffic light">
        {ROUTE_ORDER.map((l) => (
          <ClaimsRouteCard
            key={l}
            light={l}
            count={m?.counts?.[l] ?? null}
            cents={m?.value_cents?.[l] ?? null}
            active={route === l}
            onNavigate={onNavigate}
          />
        ))}
      </div>

      {stageCounts.length > 0 && (
        <div className="v2-pills" aria-label="Filter claims by lifecycle stage" data-testid="claim-stages">
          {stageCounts.map(([st, n]) => (
            <button key={st} type="button" className={`v2-pill${statusFilter === st ? ' is-on' : ''}`} aria-pressed={statusFilter === st}
              onClick={() => setStatusFilter((cur) => (cur === st ? null : st))}>
              <strong>{n}</strong> {plainStatus(st)}
            </button>
          ))}
          {statusFilter && <button type="button" className="v2-pill" onClick={() => setStatusFilter(null)}>Show all stages</button>}
        </div>
      )}

      <div className="v2-list-tools">
        <div className="v2-pills" role="tablist" aria-label="Claims view">
          <button type="button" role="tab" aria-selected={tab === 'claims'} className={`v2-pill${tab === 'claims' ? ' is-on' : ''}`} onClick={() => setTab('claims')}>Claims</button>
          {claims.length > 0 && (
            <button type="button" role="tab" aria-selected={tab === 'sources'} className={`v2-pill${tab === 'sources' ? ' is-on' : ''}`} onClick={() => setTab('sources')}>Sources</button>
          )}
        </div>
        {tab === 'claims' && (
          <input className="v2-input v2-filter" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by ref, name or reason" aria-label="Filter by ref, name or reason" />
        )}
      </div>
      {tab === 'sources' && claims.length > 0 ? (
        <div className="v2-card v2-pad" style={{ display: 'grid', gap: 14 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontWeight: 600 }}>
            <span>Choose sample claim</span>
            <select aria-label="Choose sample claim" className="v2-input" value={sourceClaimId} onChange={(e) => setSourceClaimId(e.target.value)}>
              {claims.map((c) => <option key={c.claim_id} value={c.claim_id}>{c.claim_id}{c.deceased_alias ? ` · ${c.deceased_alias}` : ''}</option>)}
            </select>
          </label>
          {preview ? (
            <SourceList claimId={sourceClaimId || claims[0].claim_id} onNavigate={onNavigate} />
          ) : (
            <ClaimSourceInvestigation claimId={sourceClaimId || claims[0].claim_id} role={activeRole} />
          )}
        </div>
      ) : (<>
      <div className="v2-card v2-table-card" data-testid="claims-table-container">
        {!data ? <p className="v2-muted v2-pad" role="status">{status || 'No routing answer yet.'}</p>
          : rows.length === 0 ? <p className="v2-muted v2-pad">No claims match.</p> : (
            <table className="v2-table v2-route-table">
              <thead><tr><th scope="col">No.</th><th scope="col">Claim</th><th scope="col">Policy</th><th scope="col">Insured</th><th scope="col">Amount</th><th scope="col">{route ? ROUTE_WORDS[route].why : 'Why'}</th><th scope="col">Payment</th><th scope="col">SLA clock</th><th scope="col">Owner</th><th scope="col"><span className="sr-only">Open case</span></th></tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const c = byClaim.get(r.claim_ref);
                  const d = clocks.get(r.claim_ref);
                  const expanded = open === r.claim_ref;
                  return (
                    <React.Fragment key={r.claim_ref}>
                      <tr className={`v2-row is-${r.light}`} data-light={r.light} data-route-row={r.light} data-row-light={r.light}>
                        <td><button type="button" className="v2-expand" aria-expanded={expanded} aria-label={`More about ${r.claim_ref}`} onClick={() => setOpen(expanded ? null : r.claim_ref)}>{expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}{i + 1}</button></td>
                        <td><strong>{r.claim_ref}</strong></td>
                        <td>{r.policy_ref}</td>
                        <td>{r.insured_name ?? c?.deceased_alias ?? 'Not on file'}</td>
                        <td className="v2-num"><strong>{rand(r.amount_cents)}</strong></td>
                        <td><span className={`v2-why is-${r.light}`}><RouteIcon light={r.light} size={18} /><span>{reasonOf(r)}</span></span></td>
                        <td>{paymentOf(r)}</td>
                        <td>{d === undefined ? (reviewDeadlines.get(r.claim_ref) ? formatEventWhen(reviewDeadlines.get(r.claim_ref)) : 'Not on file') : d <= 0 ? 'Overdue' : `${d} business day${d === 1 ? '' : 's'} left`}</td>
                        <td>{owners.get(r.claim_ref) ?? 'Unassigned'}</td>
                        <td><V2Link href={`/case-workspace?claim=${encodeURIComponent(r.claim_ref)}`} onNavigate={onNavigate}>Open case</V2Link></td>
                      </tr>
                      {expanded && (
                        <tr className="v2-row-more"><td colSpan={10}>
                          <dl className="v2-dl">
                            <div><dt>Route</dt><dd>{ROUTE_WORDS[r.light].action}</dd></div>
                            <div><dt>Hard rules that counted</dt><dd>{r.counted_hard.join(', ') || 'None'}</dd></div>
                            <div><dt>Soft rules that counted</dt><dd>{r.counted_soft.join(', ') || 'None'}</dd></div>
                            <div><dt>Completeness</dt><dd>{r.completeness === 'complete' ? 'Every required check ran' : 'Not fully assessed'}</dd></div>
                            <div><dt>Parlour</dt><dd>{c?.parlour_name || 'Not on file'}</dd></div>
                            <div><dt>Assessed</dt><dd>{formatEventWhen(r.assessed_at)} (rules v{r.catalogue_version})</dd></div>
                          </dl>
                          {c && <RemoveImportedClaimPanel claim={c} activeRole={activeRole} hasPolicy={(consentPolicies ?? []).some((p) => p.policy_id === c.policy_ref)} siblingClaimIds={claims.filter((x) => x.policy_ref === c.policy_ref && x.claim_id !== c.claim_id).map((x) => x.claim_id)} onRemoved={() => setOpen(null)} />}
                        </td></tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
      </div>
      <p className="v2-foot-note">{route ? `Showing only ${ROUTE_WORDS[route].word} claims, numbered from 1. ` : 'Sorted by highest amount. '}Each reason is a lead for a person to check, not a finding.</p>
      </>)}
    </div>
  );
}
