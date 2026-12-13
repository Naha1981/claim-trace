import React from 'react';
import { isOrgAccount } from '../lib/auth/roleAccess';
import { ArrowRight, History, ListChecks, MessagesSquare } from 'lucide-react';
import type { ClaimPreviewRecord, LedgerEntryInput, RecoveryCaseInput, RoleId } from '../lib/engine/types';
import { summarizeLedger } from '../lib/engine/ledger';
import { summarizeRecoveryPortfolio } from '../lib/engine/triage';
import { executiveAttribution } from '../lib/engine/executiveValue';
import { evaluateClaimTimers } from '../lib/engine/timers';
import { useCurrentTime } from '../lib/useCurrentTime';
import { useAgentsMenu } from '../lib/uiSettings';
import { formatZar } from '../utils/format';
import { MoneyTile } from './MoneyState';
import { RiskLight, LightStrip } from './RiskLight';
import { claimLight, countLights } from '../lib/engine/claimLight';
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
  if (r.length === 0) return 'Review lead';
  return r.length > 1 ? `${r[0]} +${r.length - 1}` : r[0];
}

function daysLeft(c: ClaimPreviewRecord, nowIso: string): number {
  const t = evaluateClaimTimers(c, nowIso);
  return t.dispute_business_days_remaining ?? t.initial_business_days_remaining ?? 99;
}

/** Home: what needs you, then the money. Same figures as the ledger; nothing is recalculated here. */
export function HomeView({ claims, entries, recoveryCases, activeRole, onNavigate }: Props) {
  const nowIso = useCurrentTime();
  // The AI agents switch (CLAIMTRACE_AI_AGENTS_MENU) also hides the "Your agents" card.
  const agentsMenu = useAgentsMenu();
  const lost = React.useMemo(() => summarizeRecoveryPortfolio(recoveryCases).total_lost, [recoveryCases]);
  const summary = React.useMemo(() => summarizeLedger(entries, lost), [entries, lost]);
  const { net } = executiveAttribution(summary);
  const queue = React.useMemo(
    () => [...claims].sort((a, b) => (daysLeft(a, nowIso) - daysLeft(b, nowIso)) || (b.claim_amount - a.claim_amount)),
    [claims, nowIso],
  );
  const top = queue.slice(0, 5);
  const lights = React.useMemo(() => countLights(claims), [claims]);
  const claimsFirst = activeRole === 'head_of_forensics' || activeRole === 'legal_recoveries';

  const needs = (
    <section className="ct-card" aria-labelledby="home-needs">
      <header className="ct-card-head">
        <h2 id="home-needs">Needs you</h2>
        <span className="ct-muted">{queue.length} waiting</span>
      </header>
      {top.length === 0 ? <p className="ct-empty">Nothing is waiting for a decision.</p> : (
        <ul className="ct-rows">
          {top.map((c) => {
            const d = daysLeft(c, nowIso);
            const l = claimLight(c).light;
            return (
              <li key={c.claim_id}>
                <button type="button" className="ct-row" data-row-light={l} onClick={() => onNavigate('/needs-ok')}>
                  <span className="ct-row-main"><strong>{c.policy_ref}</strong><small>{reason(c)}</small></span>
                  <RiskLight light={l} />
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

  const overdue = queue.filter((c) => daysLeft(c, nowIso) <= 0).length;
  const hero = (
    <section aria-label="Net value" className="ct-card is-hero ct-hero">
      <p className="ct-eyebrow">Net value to date</p>
      <strong className="ct-money ct-hero-figure" data-testid="executive-net">{formatZar(net)}</strong>
      <p className="ct-hero-note">After review and legal costs.{isOrgAccount() ? '' : ' Sample figures.'}</p>
      <button type="button" className="ct-btn ct-btn-light ct-btn-block" onClick={() => onNavigate('/needs-ok')}>Review what needs you <ArrowRight size={16} aria-hidden="true" /></button>
    </section>
  );

  const kpis = (
    <div className="ct-home-kpis" aria-label="Today">
      <div className="ct-card ct-kpi"><span>Waiting</span><strong>{queue.length}</strong></div>
      <div className={`ct-card ct-kpi${overdue > 0 ? ' gl-kpi-red' : ''}`}><span>Overdue</span><strong className={overdue > 0 ? 'is-red' : 'is-amber'}>{overdue}</strong></div>
      <div className="ct-card ct-kpi gl-kpi-green"><span>Cleared</span><strong className="is-green">{summary.cleared_fp_count}</strong></div>
    </div>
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

  const money = (
    <section aria-label="Money to date" className="ct-card">
      <header className="ct-card-head">
        <div>
          <h2>Money to date</h2>
          <p className="ct-muted">Inspect the evidence before relying on a figure.</p>
        </div>
        <button type="button" className="ct-btn ct-btn-outline" onClick={() => onNavigate('/value-evidence')}>Open evidence &amp; value</button>
      </header>
      <div className="ct-money-grid">
        <MoneyTile state="protected" value={formatZar(summary.incremental_protected_live)} note="Stopped before payout" />
        <MoneyTile state="saved" value={formatZar(summary.futile_spend_avoided)} note="Legal spend avoided" />
        <MoneyTile state="found" value={formatZar(summary.would_have_protected_backtest)} note="Look-back, not in net" />
        <MoneyTile state="recovered" value={formatZar(summary.bank_reconciled_cash_received)} note="Not added to net attributable value" testId="executive-cash" />
        <MoneyTile state="cleared" value={String(summary.cleared_fp_count)} note="Claims cleared as genuine" />
      </div>
    </section>
  );

  // One "Executive intelligence board" region holds the net value and the money tiles.
  const glance = claims.length > 0 ? <LightStrip counts={lights} label="Open claims at a glance" onPick={() => onNavigate('/claims')} /> : null;
  const board = <section aria-label="Executive intelligence board" className="executive-board ct-home-board">{hero}{kpis}{money}</section>;
  return (
    <div className="ct-home">
      {glance}
      {claimsFirst ? <>{needs}{board}</> : <>{board}{needs}</>}
      {agentsMenu === 'on' && team}
      <section className="ct-start" aria-label="Start something">
        <button type="button" className="ct-start-card" onClick={() => onNavigate('/leakage')}><History size={20} aria-hidden="true" /><strong>Run a look-back</strong><small>Check claims you already paid.</small></button>
        <button type="button" className="ct-start-card" onClick={() => onNavigate('/rooms' as NavRoute)}><MessagesSquare size={20} aria-hidden="true" /><strong>Open a team room</strong><small>People and agents, live.</small></button>
        <button type="button" className="ct-start-card" onClick={() => onNavigate('/claims')}><ListChecks size={20} aria-hidden="true" /><strong>Open the claims queue</strong><small>Ranked by deadline and amount.</small></button>
      </section>
    </div>
  );
}
