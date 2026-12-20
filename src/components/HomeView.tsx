import React from 'react';
import { isOrgAccount } from '../lib/auth/roleAccess';
import { AlertOctagon, ArrowRight, CircleCheck, HandCoins, History, ListChecks, MessagesSquare, PiggyBank, SearchCheck, ShieldCheck } from 'lucide-react';
import type { ClaimPreviewRecord, LedgerEntryInput, RecoveryCaseInput, RoleId } from '../lib/engine/types';
import { summarizeLedger } from '../lib/engine/ledger';
import { summarizeRecoveryPortfolio } from '../lib/engine/triage';
import { executiveAttribution } from '../lib/engine/executiveValue';
import { rankByDeadline } from '../lib/engine/deadlineQueue';
import { useCurrentTime } from '../lib/useCurrentTime';
import { useAgentsMenu } from '../lib/uiSettings';
import { formatZar } from '../utils/format';
import { claimLight } from '../lib/engine/claimLight';
import { useClaimRouting } from '../lib/routing/useClaimRouting';
import { ClaimRouteLight, rowLightAttr } from './routing/ClaimRouting';
import { TriageTiles } from './triage/TriageTiles';
import type { NavRoute } from '../routes';
import { AgentIcon } from './agents/AgentIcon';
import { agentById } from '../lib/agent/agentIdentity';

const HOME_AGENTS = ['investigator', 'identity', 'fraud', 'evidence', 'chief'] as const;

interface Props {
  claims: ClaimPreviewRecord[];
  entries: LedgerEntryInput[];
  recoveryCases: RecoveryCaseInput[];
  activeRole: RoleId;
  onNavigate: (route: NavRoute) => void;
}

function reason(c: ClaimPreviewRecord): string {
  const r = claimLight(c).reasons;
  if (r.length === 0) return 'No indicator on its own fields';
  return r.length > 1 ? `${r[0]} +${r.length - 1}` : r[0];
}

/**
 * Home: the triage screen. Four tiles (red, amber, green, not fully assessed),
 * each a link to the exact claims behind its number; then what needs a person;
 * then the money. The tiles and their figures come from the server's overview,
 * never from a rate calculated here.
 */
export function HomeView({ claims, entries, recoveryCases, onNavigate }: Props) {
  const nowIso = useCurrentTime();
  // The AI agents switch (CLAIMTRACE_AI_AGENTS_MENU) also hides the "Your agents" card.
  const agentsMenu = useAgentsMenu();
  const lost = React.useMemo(() => summarizeRecoveryPortfolio(recoveryCases).total_lost, [recoveryCases]);
  const summary = React.useMemo(() => summarizeLedger(entries, lost), [entries, lost]);
  const { net } = executiveAttribution(summary);
  // Each claim's clock once, then sorted (a large book froze this page when the sort recomputed it).
  const queue = React.useMemo(() => rankByDeadline(claims, nowIso), [claims, nowIso]);
  const top = queue.slice(0, 5);
  const routing = useClaimRouting();
  // Red plus amber exposure, read straight from the server's overview: the same
  // figures the two tiles above show, never a rate worked out on this screen.
  const riskValues = routing.data?.metrics.value_cents;
  const atRiskCents = riskValues ? riskValues.red + riskValues.amber : null;
  const atRiskClaims = routing.data ? routing.data.metrics.counts.red + routing.data.metrics.counts.amber : null;

  // What needs a person, and what is waiting on data. One panel, on Home, so
  // "Needs your OK" no longer needs its own place in the menu.
  const needs = (
    <section className="ct-card" aria-labelledby="home-needs">
      <header className="ct-card-head">
        <h2 id="home-needs">Needs your OK</h2>
        <span className="ct-muted">{queue.length} waiting</span>
      </header>
      {top.length === 0 ? <p className="ct-empty">Nothing is waiting for a decision.</p> : (
        <ul className="ct-rows">
          {top.map(({ claim: c, daysLeft: d }) => {
            return (
              <li key={c.claim_id}>
                <button type="button" className="ct-row" data-row-light={rowLightAttr(routing.byClaim.get(c.claim_id))} onClick={() => onNavigate(`/case-workspace?claim=${encodeURIComponent(c.claim_id)}` as NavRoute)}>
                  <span className="ct-row-main"><strong>{c.policy_ref}</strong><small>{reason(c)}</small></span>
                  <ClaimRouteLight claimRef={c.claim_id} />
                  <span className={`ct-chip ${d <= 0 ? 'ct-chip-red' : d <= 2 ? 'ct-chip-amber' : ''}`}>{d <= 0 ? 'Overdue' : `${d} day${d === 1 ? '' : 's'} left`}</span>
                  <span className="ct-num ct-row-amount">{formatZar(c.claim_amount)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" className="ct-link" onClick={() => onNavigate('/needs-ok')}>See all that need you <ArrowRight size={14} aria-hidden="true" /></button>
    </section>
  );

  // Top KPIs: one row, each money meaning in its own colour, never added together.
  const kpiRow = (
    <div className="gl-kpis" aria-label="Key figures">
      <article className="gl-kpi gl-kpi-net">
        <span className="gl-kpi-k">Net value to date</span>
        <strong className="ct-money" data-testid="executive-net">{formatZar(net)}</strong>
        <small>After review and legal costs.{isOrgAccount() ? '' : ' Sample figures.'}</small>
      </article>
      <article className="gl-kpi is-protected">
        <span className="gl-kpi-k"><ShieldCheck size={14} aria-hidden="true" />Protected</span>
        <strong className="ct-money">{formatZar(summary.incremental_protected_live)}</strong>
        <small>Stopped before payout</small>
      </article>
      <article className="gl-kpi is-saved">
        <span className="gl-kpi-k"><PiggyBank size={14} aria-hidden="true" />Saved</span>
        <strong className="ct-money">{formatZar(summary.futile_spend_avoided)}</strong>
        <small>Legal spend avoided</small>
      </article>
      <article className="gl-kpi is-recovered">
        <span className="gl-kpi-k"><HandCoins size={14} aria-hidden="true" />Recovered</span>
        <strong className="ct-money" data-testid="executive-cash">{formatZar(summary.bank_reconciled_cash_received)}</strong>
        <small>Not added to net attributable value</small>
      </article>
      <article className="gl-kpi is-risk">
        <span className="gl-kpi-k"><AlertOctagon size={14} aria-hidden="true" />At risk now</span>
        <strong className="ct-money" data-testid="home-at-risk">{atRiskCents === null ? 'Not shown' : formatZar(Math.round(atRiskCents / 100))}</strong>
        <small>{atRiskClaims === null ? 'Open the red and amber tiles above' : `${atRiskClaims} open claim${atRiskClaims === 1 ? '' : 's'} on red or amber. The tiles above list them.`}</small>
      </article>
    </div>
  );

  const extra = (
    <p className="gl-board-foot">
      <span><SearchCheck size={14} aria-hidden="true" /> Found in look-back <b>{formatZar(summary.would_have_protected_backtest)}</b> (not in net)</span>
      <span><CircleCheck size={14} aria-hidden="true" /> Cleared as genuine <b>{summary.cleared_fp_count}</b></span>
      <button type="button" className="ct-link" onClick={() => onNavigate('/value-evidence')}>Open evidence &amp; value <ArrowRight size={14} aria-hidden="true" /></button>
    </p>
  );

  const team = (
    <section className="ct-card" aria-labelledby="home-agents">
      <header className="ct-card-head"><h2 id="home-agents">Your agents</h2><button type="button" className="ct-link" onClick={() => onNavigate('/ai-agents' as NavRoute)}>Open <ArrowRight size={14} aria-hidden="true" /></button></header>
      <ul className="ct-agent-list">
        {HOME_AGENTS.map((id) => { const a = agentById(id)!; return (
          <li key={id}><AgentIcon agent={a} size={36} /><span><strong>{a.name}</strong><small>{a.job}</small></span></li>
        ); })}
      </ul>
    </section>
  );

  const board = (
    <section aria-label="Money on your book" className="executive-board ct-home-board gl-board">
      <header className="gl-board-head">
        <h2>Your book today</h2>
        {!isOrgAccount() && <span className="gl-pill is-amber">Sample figures</span>}
      </header>
      {kpiRow}
      {extra}
    </section>
  );

  return (
    <div className="ct-home">
      <TriageTiles onNavigate={(r) => onNavigate(r as NavRoute)} />
      {needs}
      {board}
      {agentsMenu === 'on' && team}
      <section className="ct-start" aria-label="Start something">
        <button type="button" className="ct-start-card" onClick={() => onNavigate('/leakage')}><History size={20} aria-hidden="true" /><strong>Run a look-back</strong><small>Check claims you already paid.</small></button>
        <button type="button" className="ct-start-card" onClick={() => onNavigate('/rooms' as NavRoute)}><MessagesSquare size={20} aria-hidden="true" /><strong>Open a team room</strong><small>People and agents, live.</small></button>
        <button type="button" className="ct-start-card" onClick={() => onNavigate('/claims')}><ListChecks size={20} aria-hidden="true" /><strong>Open the claims queue</strong><small>Ranked by deadline and amount.</small></button>
      </section>
    </div>
  );
}
