import { useCurrentTime } from '../lib/useCurrentTime';
import { InfoNote } from './Note';
import {useQueueView, QueueControls} from './QueueControls';
import React from 'react';
import { Clock, ShieldAlert, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { plainClock, plainStatus } from '../lib/plainLabels';
import { evaluateClaimTimers } from '../lib/engine/timers';
import { lintOutboundMessage } from '../lib/engine/lint';
import type { ClaimPreviewRecord, ConsentPolicyInput, RoleId } from '../lib/engine/types';
import { apiFetch, formatZar, formatDate } from '../utils/format';
import { ClaimSourceInvestigation } from './ClaimSourceInvestigation';
import { ClaimsAgentSidebar } from './ClaimsAgentSidebar';
import { EvidenceReadTrail } from './EvidenceReadTrail';
import { safeErrorText } from '../lib/friendlyError';
import { RiskLight, LightStrip, PendingLight } from './RiskLight';
import type { RouteLight } from '../lib/engine/routing/types';
import { ROUTE_DISPLAY } from '../lib/engine/routing/display';
import { useClaimRouting, useRouteClaims } from '../lib/routing/useClaimRouting';
import { routeFromSearch, claimsHref, sortByRoutePriority } from '../lib/routing/triage';
import { openReviewCount } from '../lib/routing/openQueue';
import { RouteDetail, ClaimRoutingPanel, RoutingReviewList } from './routing/ClaimRouting';
import { useDataMode } from '../lib/uiSettings';
import { SampleBookCard, SampleTag, isSampleClaim } from './claims/SampleBookCard';
import { RemoveAddedClaim } from './claims/RemoveAddedClaim';
import { RemoveImportedClaimPanel } from './claims/RemoveImportedRecords';
import { ClaimsByLight, rowsOnLight, type LightRow } from './triage/ClaimsByLight';

interface ClaimsPreviewViewProps {
  claims: ClaimPreviewRecord[];
  activeRole: RoleId;
  onRefresh: () => Promise<void>;
  consentPolicies?: ConsentPolicyInput[];
  /** The URL's search string, so /claims?route=red survives a refresh and can be shared. */
  search?: string;
  onNavigate?: (route: string) => void;
}

export const ClaimsPreviewView: React.FC<ClaimsPreviewViewProps> = ({
  claims,
  consentPolicies,
  activeRole,
  onRefresh,
  search = '',
  onNavigate,
}) => {
  // The chosen light lives in the URL, and the server does the narrowing: the
  // list a tile opens is exactly the claims the server puts on that light.
  const lightFilter: RouteLight | null = routeFromSearch(search);
  const routeRead = useRouteClaims(lightFilter);
  const serverRefs = React.useMemo(() => new Set((routeRead.data?.claims ?? []).map((r) => r.claim_ref)), [routeRead.data]);
  const go = React.useCallback((route: string) => { if (onNavigate) onNavigate(route); else window.location.assign(route); }, [onNavigate]);
  // Every light on this screen is the server's route (deterministic rules, never an AI).
  const routing = useClaimRouting();
  // The insurer's own claims (insurer mode): sample-data labels are hidden.
  const own = useDataMode() === 'insurer';
  const lightOf = React.useCallback((c: ClaimPreviewRecord) => routing.byClaim.get(c.claim_id)?.light ?? null, [routing.byClaim]);
  // Step 5: ONE universe for the counts on this screen — the server's overview (the same
  // figures Daily Triage tiles show), never this book alone. The waiting figure is the open
  // reviews, the same count the sidebar badge shows.
  const waitingCount = routing.data ? openReviewCount(routing.data) : null;
  const stripCounts = React.useMemo(() => {
    const mc = routing.data?.metrics.counts;
    const vc = routing.data?.metrics.value_cents;
    if (!mc) return null;
    return {
      red: mc.red ?? 0, amber: mc.amber ?? 0, green: mc.green ?? 0, not_assessed: mc.not_assessed ?? 0,
      value: { red: vc?.red ?? 0, amber: vc?.amber ?? 0, green: vc?.green ?? 0, not_assessed: vc?.not_assessed ?? 0 },
    };
  }, [routing.data]);
  const claimKey = claims.map((c) => c.claim_id).join('|');
  const reloadRouting = routing.reload;
  React.useEffect(() => { void reloadRouting(); }, [claimKey, reloadRouting]);
  // Step 5 default order: priority (RED → AMBER → NOT ASSESSED → GREEN), then highest amount.
  // QueueControls search/reverse/page still apply on top of this order.
  const shownClaims = React.useMemo(
    () => sortByRoutePriority(lightFilter ? claims.filter((c) => serverRefs.has(c.claim_id)) : claims, lightOf),
    [claims, lightFilter, serverRefs, lightOf],
  );
  // A tapped light lists EVERY claim the server puts on it, in the server's order. The server also
  // assesses claims that are not in this screen's claim book (the made-up scenario book on a
  // sample-data server); those used to be dropped, so RED 7 on the tile opened a list of 1 and the
  // shared-account claims could not be reached. Such a row shows the server's own reference, policy
  // and amount; nothing else is filled in.
  const lightRows = React.useMemo<LightRow[]>(() => {
    if (!lightFilter) return [];
    return rowsOnLight(claims, routeRead.data?.claims ?? []);
  }, [claims, lightFilter, routeRead.data]);
  const claimQueue=useQueueView('claims',shownClaims,{pageSize: lightFilter ? 50 : 10});
  React.useEffect(() => {
    // Command-bar handoff from the Today screen: seed the queue search once.
    try {
      const seeded = sessionStorage.getItem('nahashield-cmdq');
      if (seeded) {
        sessionStorage.removeItem('nahashield-cmdq');
        claimQueue.setConfig((c) => ({ ...c, query: seeded }));
      }
    } catch {
      /* storage may be unavailable */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const referenceNowIso = useCurrentTime();
  const [selectedClaimId, setSelectedClaimId] = React.useState(
    claims[0]?.claim_id ?? '',
  );
  const [expectedCompletionDate, setExpectedCompletionDate] = React.useState('');
  const [noticeText, setNoticeText] = React.useState('');
  const [dispatchError, setDispatchError] = React.useState<string | null>(null);
  const [dispatchOk, setDispatchOk] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [tab, setTab] = React.useState<'summary' | 'sources' | 'agent' | 'audit' | 'notice'>('summary');

  const selectedClaim = React.useMemo(
    () => claims.find((c) => c.claim_id === selectedClaimId) ?? claims[0],
    [claims, selectedClaimId],
  );

  // A new claim always gets a fresh draft: no wording or deadline can leak from
  // the previously selected claim.
  React.useEffect(() => {
    setExpectedCompletionDate('');
    setNoticeText(selectedClaim
      ? `Your claim (${selectedClaim.claim_id}) is under standard documentary review to verify the submitted particulars. Expected review completion date: [select a date].`
      : '');
    setDispatchError(null);
    setDispatchOk(null);
  }, [selectedClaim?.claim_id]);

  const preparedNoticeText = React.useMemo(
    () => noticeText.replace('[select a date]', expectedCompletionDate ? formatDate(expectedCompletionDate) : '[select a date]'),
    [noticeText, expectedCompletionDate],
  );
  const lintResult = React.useMemo(
    () => lintOutboundMessage(preparedNoticeText),
    [preparedNoticeText],
  );
  const noticeReady = Boolean(
    selectedClaim &&
    expectedCompletionDate &&
    noticeText.includes(selectedClaim.claim_id) &&
    !preparedNoticeText.includes('[select a date]') &&
    lintResult.ok &&
    !busy
  );

  async function handleSendBasdeoNotice(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedClaim) return;
    if (!noticeReady) {
      setDispatchError('Choose an expected completion date and clear the wording check before recording this notice.');
      return;
    }
    setDispatchError(null);
    setDispatchOk(null);
    setBusy(true);
    try {
      await apiFetch(
        `/api/claims/${selectedClaim.claim_id}/deferment-notice`,
        activeRole,
        {
          method: 'POST',
          body: JSON.stringify({ notice_text: preparedNoticeText }),
        },
      );
      setDispatchOk(
        `Delay notice recorded for ${selectedClaim.claim_id}. The 14-working-day clock has started.`,
      );
      await onRefresh();
    } catch (err) {
      setDispatchError(
        safeErrorText(err, 'Failed to issue notice'),
      );
    } finally {
      setBusy(false);
    }
  }

  const sampleCount = claims.filter(isSampleClaim).length;
  const stageCounts = Object.entries(claims.reduce<Record<string, number>>((a, c) => { a[c.status] = (a[c.status] || 0) + 1; return a; }, {}));
  const TABS = [
    { id: 'summary', label: 'Summary' },
    { id: 'sources', label: 'Sources' },
    { id: 'agent', label: 'Agent' },
    { id: 'audit', label: 'Audit trail' },
    { id: 'notice', label: 'Delay notice' },
  ] as const;

  // A light was tapped: this screen is that light's claims and one way back, and
  // nothing else. The tiles, the counters and the sample strip belong to the
  // dashboard, not to the list they opened.
  if (lightFilter) {
    return (
      <ClaimsByLight
        light={lightFilter}
        rows={lightRows}
        loading={routeRead.loading && !routeRead.data}
        error={routeRead.error ?? ''}
        onNavigate={go}
      />
    );
  }

  return (
    <div className="ct-claims space-y-5">
      {routing.data && stripCounts && <LightStrip counts={stripCounts} label="Claims by route" active={lightFilter} onPick={(l) => go(claimsHref(lightFilter === l ? null : l))} />}
      {routing.error && <p className="pq-bad" role="alert" data-testid="routing-error">{routing.error}</p>}
      {routing.notForRole && <p className="ct-sub" role="status" data-testid="routing-not-for-role">{routing.notForRole}</p>}
      {routing.signInNeeded && <p className="ct-sub" role="status" data-testid="routing-sign-in">{routing.signInNeeded}</p>}

      {claims.length === 0 && (
        // A new organisation starts with an empty book of its own: say so and offer the next step,
        // instead of an empty table (stranger pass, 19 Dec 2026). Never filled with another
        // organisation's rows or with sample rows.
        <section className="ct-card ct-empty" aria-label="No claims yet" data-testid="claims-empty">
          <h2>No claims in your queue yet</h2>
          <p>Only your organisation's own claims appear here. Import a claims file, and each claim gets its route (red, amber, green or not fully assessed) and the reasons as soon as it lands.</p>
          <div className="ct-empty-actions">
            <button type="button" className="ct-btn ct-btn-primary" onClick={() => { window.history.pushState({}, '', '/intake'); window.dispatchEvent(new PopStateEvent('popstate')); window.scrollTo({ top: 0 }); }}>Import a claims file</button>
          </div>
          {/* A second, clearly labelled way in: fictional sample data to look around with. */}
          <SampleBookCard activeRole={activeRole} sampleCount={0} onChanged={onRefresh} onNavigate={(r) => { window.history.pushState({}, '', r); window.dispatchEvent(new PopStateEvent('popstate')); window.scrollTo({ top: 0 }); }} />
        </section>
      )}

      <section aria-label="Claims portfolio metrics" className="ct-kpis">
        <article><span>Waiting for a person</span><strong className="ct-money">{waitingCount ?? '—'}</strong><small>Open reviews — the same count as the Needs your OK badge.</small></article>
        <article><span>Selected claim</span><strong className="ct-money">{formatZar(selectedClaim?.claim_amount || 0)}</strong></article>
        <article><span>Paid out</span><strong className="ct-money">Not recorded</strong><small>No paid-out amount is supplied by this claims queue.</small></article>
      </section>
      <section className="ct-chips" aria-label="Claims by lifecycle stage" data-testid="claim-stages">
        {stageCounts.map(([st, n]) => <span key={st} className="ct-chip"><strong>{n}</strong> {plainStatus(st)}</span>)}
      </section>

      {claims.length > 0 && (
        // A mixed workspace: show the strip while sample rows are here, and the load card again
        // once they are gone, so the sample book can be put back beside an imported claim.
        <SampleBookCard
          compact={sampleCount > 0}
          activeRole={activeRole}
          sampleCount={sampleCount}
          onChanged={onRefresh}
          onNavigate={(r) => { window.history.pushState({}, '', r); window.dispatchEvent(new PopStateEvent('popstate')); window.scrollTo({ top: 0 }); }}
        />
      )}

      <section className="ct-card ct-queue-card" aria-label="Claims queue">
        <div data-testid="claims-table-container">
          <QueueControls label="Claims" queue={claimQueue} />
          <div className="overflow-x-auto">
            <table className="ct-table">
              <thead>
                <tr><th>Claim</th><th>Route and why</th><th>Deadline</th><th>Risk signals</th><th>Verification</th><th>Bank check</th><th className="text-right">Amount</th><th>Status</th></tr>
              </thead>
              <tbody>
                {claimQueue.rows.map((clm) => {
                  const timer = evaluateClaimTimers(clm, referenceNowIso);
                  const selected = selectedClaim?.claim_id === clm.claim_id;
                  const late = timer.initial_breached || timer.dispute_breached;
                  const route = routing.byClaim.get(clm.claim_id);
                  const serverSignalCount = (route?.counted_hard.length ?? 0) + (route?.counted_soft.length ?? 0);
                  const verificationState = !route
                    ? 'Unavailable'
                    : route.completeness === 'complete'
                      ? 'Assessment complete'
                      : 'Not fully assessed';
                  const signals = [
                    clm.living_person_signal && { t: 'Person may be alive', tone: 'is-warn' },
                    clm.bi1663_box24_word_of_mouth && { t: 'Death reported by word of mouth', tone: 'is-warn' },
                    clm.dha_office_outlier && { t: 'Unusual registration office', tone: 'is-warn' },
                    clm.certifier_cluster_id && { t: 'Shared certifier', tone: 'is-info' },
                    clm.agent_churn_flag && { t: 'Agent pattern', tone: 'is-warn' },
                  ].filter(Boolean) as { t: string; tone: string }[];
                  return (
                    <tr key={clm.claim_id} data-row-light={route ? (route.light === 'not_assessed' ? 'grey' : route.light) : 'grey'} data-route-row={route?.light ?? 'pending'} onClick={() => { setSelectedClaimId(clm.claim_id); }} className={selected ? 'is-selected' : undefined} aria-selected={selected}>
                      <td>
                        <button type="button" className="ct-link-strong" onClick={() => setSelectedClaimId(clm.claim_id)}>{clm.claim_id}</button>
                        <div className="ct-sub">{clm.deceased_alias}</div>
                        {isSampleClaim(clm) && <SampleTag />}
                        <a className="ct-link" href={`/claim-report?claim=${encodeURIComponent(clm.claim_id)}`} onClick={(e) => { e.preventDefault(); go(`/claim-report?claim=${encodeURIComponent(clm.claim_id)}`); }} data-testid={`claim-report-link-${clm.claim_id}`}>Evidence report</a>
                      </td>
                      <td>{route ? <RiskLight light={route.light} title={route.line} /> : <PendingLight error={routing.error} notForRole={routing.notForRole} absent={routing.absent} signInNeeded={routing.signInNeeded} />}{route && <div className="ct-sub" data-testid="route-line">{route.line}{(route.unverified_count ?? 0) > 0 && <span className="ct-muted" data-testid="route-unverified"> · +{route.unverified_count} not verified</span>}</div>}</td>
                      <td>
                        <span className={`ct-clock${late ? ' is-late' : ''}`}><Clock size={12} aria-hidden="true" />{plainClock(timer.clock_label)}</span>
                        <div className="ct-sub">Due {formatDate(timer.dispute_deadline_iso || timer.initial_deadline_iso)}</div>
                      </td>
                      <td>
                        {signals.length > 0
                          ? <div className="ct-tags">{signals.map((x) => <span key={x.t} className={`ct-tag ${x.tone}`}>{x.t}</span>)}{serverSignalCount > signals.length && <span className="ct-tag is-info">{serverSignalCount} configured signals</span>}</div>
                          : route && serverSignalCount > 0
                            ? <span className="ct-tag is-warn">{serverSignalCount} configured signals</span>
                            : route?.completeness === 'complete'
                              ? <span className="ct-sub">No configured signals</span>
                              : <span className="ct-sub">Not available</span>}
                      </td>
                      <td>
                        <span className={`ct-pill ${verificationState === 'Assessment complete' ? 'is-ok' : verificationState === 'Not fully assessed' ? 'is-warn' : 'is-muted'}`} data-testid="claim-verification-state">{verificationState}</span>
                      </td>
                      <td>
                        {/* Step 3 (D2): the bank check is simulated here, so it never reads "Matches"/"Mismatch" and never counts as a reason. */}
                        <span className="gl-pill is-grey" title="Simulated bank check: never verified and never counted in the route">Not verified</span>
                        <div className="ct-sub">Simulated, not verified</div>
                      </td>
                      <td className="text-right ct-money">{formatZar(clm.claim_amount)}</td>
                      <td>{plainStatus(clm.status)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {selectedClaim && (
        <section className="ct-card ct-claim-detail" aria-label={own ? "Selected claim summary" : "Selected sample claim summary"}>
          <header className="ct-claim-detail-head">
            <div>
              <h2>{selectedClaim.claim_id}</h2>
              <p className="ct-sub">{selectedClaim.policy_ref} · {plainStatus(selectedClaim.status)} · {formatZar(selectedClaim.claim_amount)}</p>
            </div>
            <label className="ct-inline-select"><span className="sr-only">{own ? "Choose claim" : "Choose sample claim"}</span>
              <select aria-label={own ? "Choose claim" : "Choose sample claim"} value={selectedClaimId || selectedClaim.claim_id} onChange={(e) => setSelectedClaimId(e.target.value)}>{claims.map((c) => <option key={c.claim_id}>{c.claim_id}</option>)}</select>
            </label>
          </header>
          {/* Only for a claim a person added by hand; nothing shows for any other claim. */}
          <RemoveAddedClaim claim={selectedClaim} activeRole={activeRole} ownData={own} onRemoved={async () => { setSelectedClaimId(''); await onRefresh(); }} />
          {own && <RemoveImportedClaimPanel claim={selectedClaim} activeRole={activeRole} hasPolicy={(consentPolicies ?? []).some((p) => p.policy_id === selectedClaim.policy_ref)} siblingClaimIds={claims.filter((c) => c.policy_ref === selectedClaim.policy_ref && c.claim_id !== selectedClaim.claim_id).map((c) => c.claim_id)} onRemoved={async () => { setSelectedClaimId(''); await onRefresh(); }} />}
          {(() => { const route = routing.byClaim.get(selectedClaim.claim_id); return (
            <div className={`gl-verdict gl-${route?.light ?? 'pending'}`} data-testid="claim-verdict" data-route-light={route?.light ?? 'pending'}>
              {route ? <RiskLight light={route.light} size="lg" /> : <PendingLight error={routing.error} notForRole={routing.notForRole} absent={routing.absent} signInNeeded={routing.signInNeeded} />}
              <span className="gl-verdict-why">{route ? ROUTE_DISPLAY[route.light].sentence : routing.signInNeeded || routing.error || routing.notForRole || routing.absent?.title || 'Loading the route from the server.'}</span>
            </div>
          ); })()}
          {routing.byClaim.has(selectedClaim.claim_id) && <RouteDetail key={selectedClaim.claim_id} claimRef={selectedClaim.claim_id} />}
          <div role="tablist" aria-label="Claim detail" className="ct-subtabs">
            {TABS.map((t) => <button key={t.id} type="button" role="tab" id={`claim-tab-${t.id}`} aria-controls={`claim-panel-${t.id}`} aria-selected={tab === t.id} className={tab === t.id ? 'is-on' : undefined} onClick={() => setTab(t.id)}>{t.label}</button>)}
          </div>

          <div role="tabpanel" id="claim-panel-summary" aria-labelledby="claim-tab-summary" hidden={tab !== 'summary'}>
            <dl className="ct-facts">
              <div><dt>Funeral parlour</dt><dd>{selectedClaim.parlour_name}</dd></div>
              <div><dt>Assigned to</dt><dd>Not assigned yet</dd></div>
              <div><dt>As of</dt><dd>{formatDate(referenceNowIso)}</dd></div>
              <div><dt>Who decides</dt><dd>A named person. No payment link.</dd></div>
            </dl>
            <div className="ct-inline-note ct-sub">{own ? "Indicators are leads, not findings." : "Sample indicators only."}<InfoNote title="About these indicators"><p>{own ? "Identity, bank and risk indicators come from your own records and from checks that ran. A check that did not run says so. They do not prove fraud or establish payout eligibility." : "All identity, bank and risk indicators here are sample. They do not prove fraud or establish payout eligibility."}</p><p>The bank check compares the payout account holder with the policy record. A mismatch is a reason to check, not a finding.</p></InfoNote></div>
          </div>

          <div role="tabpanel" id="claim-panel-sources" aria-labelledby="claim-tab-sources" hidden={tab !== 'sources'}>
            <ClaimSourceInvestigation claimId={selectedClaim.claim_id} role={activeRole} />
          </div>

          <div role="tabpanel" id="claim-panel-agent" aria-labelledby="claim-tab-agent" hidden={tab !== 'agent'}>
            <ClaimsAgentSidebar claim={selectedClaim} activeRole={activeRole} onCommittedChange={onRefresh} />
          </div>

          <div role="tabpanel" id="claim-panel-audit" aria-labelledby="claim-tab-audit" hidden={tab !== 'audit'}>
            {tab === 'audit' && <EvidenceReadTrail claimId={selectedClaim.claim_id} role={activeRole} />}
          </div>

          <div role="tabpanel" id="claim-panel-notice" aria-labelledby="claim-tab-notice" hidden={tab !== 'notice'}>
            <div className="ct-notice-head">
              <div className="ct-inline-note"><strong>Delay notice to the claimant</strong>
                <InfoNote title="About delay notices"><p>When a claim cannot be decided within two working days, the claimant gets a neutral notice with a reason and an expected completion date. Sending it starts a 14-working-day clock.</p><p>The wording check blocks words that could tip off a person under investigation: STR, FIC, money laundering, murder suspect and police investigation (FIC Act sections 29(4) and 53).</p></InfoNote>
              </div>
              <span className={`ct-tag ${lintResult.ok ? 'is-ok' : 'is-risk'}`}>
                {lintResult.ok ? <CheckCircle2 size={14} aria-hidden="true" /> : <ShieldAlert size={14} aria-hidden="true" />}
                {lintResult.ok ? 'Wording check: clear' : `Blocked words: ${lintResult.violations.join(', ')}`}
              </span>
            </div>
            <form onSubmit={handleSendBasdeoNotice} className="space-y-3">
              <label htmlFor="notice-expected-date" className="ct-field-label">Expected review completion date</label>
              <input
                id="notice-expected-date"
                type="date"
                min={referenceNowIso.slice(0, 10)}
                value={expectedCompletionDate}
                onChange={(e) => setExpectedCompletionDate(e.target.value)}
                className="ct-input"
                required
              />
              <label htmlFor="basdeo-notice" className="ct-field-label">Notice wording for {selectedClaim.claim_id}</label>
              <textarea id="basdeo-notice" rows={3} value={noticeText} onChange={(e) => setNoticeText(e.target.value)} className="ct-textarea" />
              <div className="ct-inline-note" aria-live="polite">
                <strong>Notice preview</strong>
                <p>{preparedNoticeText}</p>
              </div>
              {!lintResult.ok && (
                <div role="alert" className="ct-alert is-risk"><AlertTriangle size={16} aria-hidden="true" />
                  <span>Remove the blocked word(s) <strong>{lintResult.violations.join(', ')}</strong> before this notice can go to the claimant.</span>
                </div>
              )}
              {dispatchError && <div className="ct-alert is-risk">{dispatchError}</div>}
              {dispatchOk && <div className="ct-alert is-ok">{dispatchOk}</div>}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button type="button" className="ct-btn ct-btn-secondary" onClick={() => setNoticeText(`Your claim (${selectedClaim.claim_id}) is delayed because a suspicious transaction report (STR) was filed with FIC for money laundering. Expected review completion date: [select a date].`)}>Try a blocked example</button>
                <button type="submit" disabled={!noticeReady} className="ct-btn ct-btn-primary">Check and record notice</button>
              </div>
            </form>
          </div>
        </section>
      )}

      <RoutingReviewList kind="amber_post_payment" />
      <ClaimRoutingPanel source="scenario_book" />
    </div>
  );
};
