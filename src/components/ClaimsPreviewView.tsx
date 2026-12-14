import { useCurrentTime } from '../lib/useCurrentTime';
import { InfoNote } from './Note';
import {useQueueView, QueueControls} from './QueueControls';
import React from 'react';
import { Clock, ShieldAlert, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { plainBankCheck, plainClock, plainStatus } from '../lib/plainLabels';
import { evaluateClaimTimers } from '../lib/engine/timers';
import { lintOutboundMessage } from '../lib/engine/lint';
import type { ClaimPreviewRecord, RoleId } from '../lib/engine/types';
import { apiFetch, formatZar, formatDate } from '../utils/format';
import { ClaimSourceInvestigation } from './ClaimSourceInvestigation';
import { ClaimsAgentSidebar } from './ClaimsAgentSidebar';
import { EvidenceReadTrail } from './EvidenceReadTrail';
import { safeErrorText } from '../lib/friendlyError';
import { RiskLight, LightStrip } from './RiskLight';
import { claimLight, countLights, scoreWhy } from '../lib/engine/claimLight';
import type { Light } from '../lib/engine/trafficLight';

interface ClaimsPreviewViewProps {
  claims: ClaimPreviewRecord[];
  activeRole: RoleId;
  onRefresh: () => Promise<void>;
}

export const ClaimsPreviewView: React.FC<ClaimsPreviewViewProps> = ({
  claims,
  activeRole,
  onRefresh,
}) => {
  const [lightFilter, setLightFilter] = React.useState<Light | null>(() => {
    // Handoff from the Home matrix: open on one colour, once.
    try {
      const v = sessionStorage.getItem('claimtrace-light-filter');
      sessionStorage.removeItem('claimtrace-light-filter');
      return v === 'red' || v === 'amber' || v === 'green' ? v : null;
    } catch { return null; }
  });
  const lights = React.useMemo(() => countLights(claims), [claims]);
  const shownClaims = React.useMemo(() => (lightFilter ? claims.filter((c) => claimLight(c).light === lightFilter) : claims), [claims, lightFilter]);
  const claimQueue=useQueueView('claims',shownClaims,{pageSize:5});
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
  const [noticeText, setNoticeText] = React.useState(
    'Your claim is under standard documentary review to verify death registration particulars. Expected investigation completion date: 15 December 2026.',
  );
  const [dispatchError, setDispatchError] = React.useState<string | null>(null);
  const [dispatchOk, setDispatchOk] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [tab, setTab] = React.useState<'summary' | 'sources' | 'agent' | 'audit' | 'notice'>('summary');

  const lintResult = React.useMemo(
    () => lintOutboundMessage(noticeText),
    [noticeText],
  );

  const selectedClaim = React.useMemo(
    () => claims.find((c) => c.claim_id === selectedClaimId) ?? claims[0],
    [claims, selectedClaimId],
  );

  async function handleSendBasdeoNotice(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedClaim) return;
    setDispatchError(null);
    setDispatchOk(null);
    setBusy(true);
    try {
      await apiFetch(
        `/api/claims/${selectedClaim.claim_id}/deferment-notice`,
        activeRole,
        {
          method: 'POST',
          body: JSON.stringify({ notice_text: noticeText }),
        },
      );
      setDispatchOk(
        `Sample delay notice recorded for ${selectedClaim.claim_id}. The 14-working-day clock has started.`,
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

  const stageCounts = Object.entries(claims.reduce<Record<string, number>>((a, c) => { a[c.status] = (a[c.status] || 0) + 1; return a; }, {}));
  const TABS = [
    { id: 'summary', label: 'Summary' },
    { id: 'sources', label: 'Sources' },
    { id: 'agent', label: 'Agent' },
    { id: 'audit', label: 'Audit trail' },
    { id: 'notice', label: 'Delay notice' },
  ] as const;

  return (
    <div className="ct-claims space-y-5">
      <LightStrip counts={lights} label="Claims by colour" active={lightFilter} onPick={(l) => setLightFilter((cur) => (cur === l ? null : l))} />
      {lightFilter && <p className="ct-sub" role="status" data-testid="light-filter-note">Showing {lights[lightFilter]} {lightFilter} claim{lights[lightFilter] === 1 ? '' : 's'}. <button type="button" className="ct-link-strong" onClick={() => setLightFilter(null)}>Show all</button></p>}

      <section aria-label="Claims portfolio metrics" className="ct-kpis">
        <article><span>In review</span><strong className="ct-money">{claims.length}</strong></article>
        <article><span>Selected claim</span><strong className="ct-money">{formatZar(selectedClaim?.claim_amount || 0)}</strong></article>
        <article><span>Paid out</span><strong className="ct-money">R 0</strong><small>Needs sign-off</small></article>
      </section>
      <section className="ct-chips" aria-label="Claims by lifecycle stage" data-testid="claim-stages">
        {stageCounts.map(([st, n]) => <span key={st} className="ct-chip"><strong>{n}</strong> {plainStatus(st)}</span>)}
      </section>

      <section className="ct-card ct-queue-card" aria-label="Claims queue">
        <div data-testid="claims-table-container">
          <QueueControls label="Claims" queue={claimQueue} />
          <div className="overflow-x-auto">
            <table className="ct-table">
              <thead>
                <tr><th>Claim</th><th>Colour and why</th><th>Deadline</th><th>Signals</th><th>Bank check</th><th className="text-right">Amount</th><th>Status</th></tr>
              </thead>
              <tbody>
                {claimQueue.rows.map((clm) => {
                  const timer = evaluateClaimTimers(clm, referenceNowIso);
                  const selected = selectedClaim?.claim_id === clm.claim_id;
                  const late = timer.initial_breached || timer.dispute_breached;
                  const cl = claimLight(clm);
                  const signals = [
                    clm.living_person_signal && { t: 'Person may be alive', tone: 'is-risk' },
                    clm.bi1663_box24_word_of_mouth && { t: 'Death reported by word of mouth', tone: 'is-warn' },
                    clm.dha_office_outlier && { t: 'Unusual registration office', tone: 'is-warn' },
                    clm.certifier_cluster_id && { t: 'Shared certifier', tone: 'is-info' },
                    clm.agent_churn_flag && { t: 'Agent pattern', tone: 'is-warn' },
                  ].filter(Boolean) as { t: string; tone: string }[];
                  return (
                    <tr key={clm.claim_id} data-row-light={cl.light} onClick={() => { setSelectedClaimId(clm.claim_id); }} className={selected ? 'is-selected' : undefined} aria-selected={selected}>
                      <td>
                        <button type="button" className="ct-link-strong" onClick={() => setSelectedClaimId(clm.claim_id)}>{clm.claim_id}</button>
                        <div className="ct-sub">{clm.deceased_alias.replace(/\s*\([^)]*\)\s*$/, '')}</div>
                      </td>
                      <td><RiskLight light={cl.light} title={cl.reasons.join(' · ') || 'No check found anything'} /><div className="ct-sub ct-score-why" data-testid="score-why">{scoreWhy(clm)}</div></td>
                      <td>
                        <span className={`ct-clock${late ? ' is-late' : ''}`}><Clock size={12} aria-hidden="true" />{plainClock(timer.clock_label)}</span>
                        <div className="ct-sub">Due {formatDate(timer.dispute_deadline_iso || timer.initial_deadline_iso)}</div>
                      </td>
                      <td>
                        {signals.length ? <div className="ct-tags">{signals.map((x) => <span key={x.t} className={`ct-tag ${x.tone}`}>{x.t}</span>)}</div> : <span className="ct-sub">None</span>}
                      </td>
                      <td>
                        <span className={`gl-pill ${clm.avs_r_status === 'MISMATCH' ? 'is-red' : clm.avs_r_status === 'MATCHED' ? 'is-green' : 'is-amber'}`}>{plainBankCheck(clm.avs_r_status)}</span>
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
        <section className="ct-card ct-claim-detail" aria-label="Selected sample claim summary">
          <header className="ct-claim-detail-head">
            <div>
              <h2>{selectedClaim.claim_id}</h2>
              <p className="ct-sub">{selectedClaim.policy_ref} · {plainStatus(selectedClaim.status)} · {formatZar(selectedClaim.claim_amount)}</p>
            </div>
            <label className="ct-inline-select"><span className="sr-only">Choose sample claim</span>
              <select aria-label="Choose sample claim" value={selectedClaimId || selectedClaim.claim_id} onChange={(e) => setSelectedClaimId(e.target.value)}>{claims.map((c) => <option key={c.claim_id}>{c.claim_id}</option>)}</select>
            </label>
          </header>
          {(() => { const v = claimLight(selectedClaim); return (
            <div className={`gl-verdict gl-${v.light}`} data-testid="claim-verdict">
              <RiskLight light={v.light} size="lg" />
              <span className="gl-verdict-why">{v.reasons.join(' · ') || 'No check found anything'}</span>
            </div>
          ); })()}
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
            <div className="ct-inline-note ct-sub">Sample indicators only.<InfoNote title="About these indicators"><p>All identity, bank and risk indicators here are sample. They do not prove fraud or establish payout eligibility.</p><p>The bank check compares the payout account holder with the policy record. A mismatch is a reason to check, not a finding.</p></InfoNote></div>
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
              <label htmlFor="basdeo-notice" className="ct-field-label">Reason and expected completion date</label>
              <textarea id="basdeo-notice" rows={3} value={noticeText} onChange={(e) => setNoticeText(e.target.value)} className="ct-textarea" />
              {!lintResult.ok && (
                <div role="alert" className="ct-alert is-risk"><AlertTriangle size={16} aria-hidden="true" />
                  <span>Remove the blocked word(s) <strong>{lintResult.violations.join(', ')}</strong> before this notice can go to the claimant.</span>
                </div>
              )}
              {dispatchError && <div className="ct-alert is-risk">{dispatchError}</div>}
              {dispatchOk && <div className="ct-alert is-ok">{dispatchOk}</div>}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button type="button" className="ct-btn ct-btn-secondary" onClick={() => setNoticeText('Claim suspended due to suspicious transaction report (STR) filed with FIC for money laundering.')}>Try a blocked example</button>
                <button type="submit" disabled={busy} className="ct-btn ct-btn-primary">Check and record notice</button>
              </div>
            </form>
          </div>
        </section>
      )}
    </div>
  );
};
