import React from 'react';
import { isOrgAccount } from '../lib/auth/roleAccess';
import { AlertOctagon, ArrowRight, CircleCheck, HandCoins, History, ListChecks, MessagesSquare, PiggyBank, SearchCheck, ShieldCheck } from 'lucide-react';
import type { ClaimPreviewRecord, LedgerEntryInput, LedgerSummary, RecoveryCaseInput, RoleId } from '../lib/engine/types';
import { summarizeLedger } from '../lib/engine/ledger';
import { summarizeRecoveryPortfolio } from '../lib/engine/triage';
import { executiveAttribution } from '../lib/engine/executiveValue';
import { openReviewQueue } from '../lib/routing/openQueue';
import { useCurrentTime } from '../lib/useCurrentTime';
import { useAgentsMenu } from '../lib/uiSettings';
import { formatDate, formatEventWhen, formatZar, timeRemainingLabel } from '../utils/format';
import { useClaimRouting, type RoutingOverview, type RoutingRow } from '../lib/routing/useClaimRouting';
import { claimsHref, ownerShortLabel } from '../lib/routing/triage';
import { ClaimRouteLight, rowLightAttr } from './routing/ClaimRouting';
import { TriageTiles } from './triage/TriageTiles';
import { MONEY_MEANING } from './MoneyState';
import type { NavRoute } from '../routes';
import { AgentIcon } from './agents/AgentIcon';
import { agentById } from '../lib/agent/agentIdentity';
import { cents, fromRandInput } from '../lib/money';

const HOME_AGENTS = ['investigator', 'identity', 'fraud', 'evidence', 'chief'] as const;

/** The badge on "Your agents": the agents suggest, a person decides, and no live outside feed is wired in. */
export const AGENTS_BADGE = 'Advisory only · Simulated (no live external feeds)';

interface Props {
  claims: ClaimPreviewRecord[];
  entries: LedgerEntryInput[];
  recoveryCases: RecoveryCaseInput[];
  activeRole: RoleId;
  onNavigate: (route: NavRoute) => void;
  /** Shown right under the four tiles (the first-run checklist), never above them. */
  afterTiles?: React.ReactNode;
}

const rand = (v: number) => formatZar(cents(v));

/** Open red + amber exposure, read from the server's overview (signed in) or its four totals (signed out). */
export interface AtRisk { cents: number; claims: number; total: number; red: { count: number; cents: number }; amber: { count: number; cents: number } }

export function atRiskFrom(overview: Pick<RoutingOverview, 'metrics'> | null | undefined): AtRisk | null {
  const v = overview?.metrics.value_cents;
  const c = overview?.metrics.counts;
  if (!v || !c) return null;
  return {
    cents: v.red + v.amber,
    claims: c.red + c.amber,
    total: overview!.metrics.total,
    red: { count: c.red, cents: v.red },
    amber: { count: c.amber, cents: v.amber },
  };
}

/**
 * The sum behind "Net value to date", in words, so a gap between the cards and
 * the net is never left unexplained. The same split executiveAttribution uses.
 */
export function netFormula(summary: LedgerSummary): string {
  const { net } = executiveAttribution(summary);
  return `Net ${formatZar(fromRandInput(net))} = Protected ${formatZar(fromRandInput(summary.incremental_protected_live))} + Saved ${formatZar(fromRandInput(summary.futile_spend_avoided))}`
    + ` − review costs ${formatZar(fromRandInput(summary.fp_review_cost_total))} − legal costs ${formatZar(fromRandInput(summary.legal_costs_spent))}.`
    + ` Recovered ${formatZar(fromRandInput(summary.bank_reconciled_cash_received))} is shown on its own and not added.`;
}

/** Where the "Needs your OK" rows come from, said once above them. */
export function needsSourceLine(queueRefs: readonly string[], routing: { signedIn: boolean; byClaim: ReadonlyMap<string, unknown>; total: number | null }): string {
  const n = queueRefs.length;
  if (!routing.signedIn) return 'Open claims from your claims queue, not the look-back. Sign in to see each claim’s route badge.';
  const counted = queueRefs.filter((r) => routing.byClaim.has(r)).length;
  const totalText = routing.total === null ? 'the tiles above' : `the ${routing.total} open claims in the tiles above`;
  if (counted === n) return `All ${n} are open claims, already counted in ${totalText}. None comes from the look-back.`;
  return `${counted} of ${n} are counted in ${totalText}; the other ${n - counted} have no route yet. None comes from the look-back.`;
}

const goLink = (onNavigate: (route: NavRoute) => void, href: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  onNavigate(href as NavRoute);
};

export interface BoardProps {
  summary: LedgerSummary;
  atRisk: AtRisk | null;
  sample: boolean;
  onNavigate: (route: NavRoute) => void;
}

/**
 * "Your book today". Two sources, each labelled on its card: the savings ledger
 * (results to date) and the open queue (the tiles above, right now). Every card
 * opens the list behind its figure. Pure: every figure is a prop.
 */
export function BookToday({ summary, atRisk, sample, onNavigate }: BoardProps) {
  const { net } = executiveAttribution(summary);
  const ledger = '/savings-ledger';
  const kpiRow = (
    <div className="gl-kpis" aria-label="Key figures">
      <a className="gl-kpi gl-kpi-net gl-kpi-link" href={ledger} onClick={goLink(onNavigate, ledger)} title="Open the savings ledger">
        <span className="gl-kpi-src">Savings ledger · to date</span>
        <span className="gl-kpi-k">Net value to date</span>
        <strong className="ct-money" data-testid="executive-net">{formatZar(fromRandInput(net))}</strong>
        <small>After review and legal costs.{sample ? ' Sample figures.' : ''}</small>
      </a>
      <a className="gl-kpi is-protected gl-kpi-link" href={ledger} onClick={goLink(onNavigate, ledger)} title="Open the savings ledger">
        <span className="gl-kpi-src">Savings ledger · to date</span>
        <span className="gl-kpi-k"><ShieldCheck size={14} aria-hidden="true" />Protected</span>
        <strong className="ct-money">{formatZar(fromRandInput(summary.incremental_protected_live))}</strong>
        <small>{MONEY_MEANING.protected}</small>
      </a>
      <a className="gl-kpi is-saved gl-kpi-link" href={ledger} onClick={goLink(onNavigate, ledger)} title="Open the savings ledger">
        <span className="gl-kpi-src">Savings ledger · to date</span>
        <span className="gl-kpi-k"><PiggyBank size={14} aria-hidden="true" />Saved</span>
        <strong className="ct-money">{formatZar(fromRandInput(summary.futile_spend_avoided))}</strong>
        <small>{MONEY_MEANING.saved}</small>
      </a>
      <a className="gl-kpi is-recovered gl-kpi-link" href="/recovery" onClick={goLink(onNavigate, '/recovery')} title="Open the recovery cases">
        <span className="gl-kpi-src">Recovery cases · to date</span>
        <span className="gl-kpi-k"><HandCoins size={14} aria-hidden="true" />Recovered</span>
        <strong className="ct-money" data-testid="executive-cash">{formatZar(fromRandInput(summary.bank_reconciled_cash_received))}</strong>
        <small>{MONEY_MEANING.recovered}.</small>
        <small>Not added to net attributable value</small>
      </a>
      <article className="gl-kpi is-risk">
        <span className="gl-kpi-src">Open queue · now</span>
        <span className="gl-kpi-k"><AlertOctagon size={14} aria-hidden="true" />At risk now</span>
        {atRisk ? (
          <>
            <strong className="ct-money" data-testid="home-at-risk">{rand(atRisk.cents)}</strong>
            <small>{MONEY_MEANING.atRisk}: {atRisk.claims} of the {atRisk.total} open claims above.</small>
            <span className="gl-kpi-split">
              <a className="ct-link" href={claimsHref('red')} onClick={goLink(onNavigate, claimsHref('red'))} data-testid="home-at-risk-red">Red {atRisk.red.count} · {rand(atRisk.red.cents)} <ArrowRight size={12} aria-hidden="true" /></a>
              <a className="ct-link" href={claimsHref('amber')} onClick={goLink(onNavigate, claimsHref('amber'))} data-testid="home-at-risk-amber">Amber {atRisk.amber.count} · {rand(atRisk.amber.cents)} <ArrowRight size={12} aria-hidden="true" /></a>
            </span>
          </>
        ) : (
          <>
            <strong className="ct-money" data-testid="home-at-risk">…</strong>
            <small>Loading the open red and amber totals from the server.</small>
          </>
        )}
      </article>
    </div>
  );

  return (
    <section aria-label="Money on your book" className="executive-board ct-home-board gl-board">
      <header className="gl-board-head">
        <h2>Your book today</h2>
        {sample && <span className="gl-pill is-amber">Sample figures</span>}
      </header>
      {kpiRow}
      <p className="gl-board-formula" data-testid="home-net-formula">{netFormula(summary)}</p>
      <p className="gl-board-foot">
        <span data-testid="home-lookback"><SearchCheck size={14} aria-hidden="true" /> Look-back <b>{formatZar(fromRandInput(summary.would_have_protected_backtest))}</b> found in closed, already-paid claims. Separate from the {atRisk ? `${atRisk.total} ` : ''}open claims above and not in net.</span>
        <span><CircleCheck size={14} aria-hidden="true" /> Cleared as genuine <b>{summary.cleared_fp_count}</b></span>
        <button type="button" className="ct-link" onClick={() => onNavigate('/value-evidence')}>Open evidence &amp; value <ArrowRight size={14} aria-hidden="true" /></button>
      </p>
    </section>
  );
}

/**
 * Home: the triage screen. Four tiles (red, amber, green, then not fully
 * assessed), each a link to the exact claims behind its number; then what needs
 * a person; then the money. The tiles and their figures come from the server's
 * overview, never from a rate calculated here.
 */
export function HomeView({ claims, entries, recoveryCases, onNavigate, afterTiles }: Props) {
  const nowIso = useCurrentTime();
  // The AI agents switch (CLAIMTRACE_AI_AGENTS_MENU) also hides the "Your agents" card.
  const agentsMenu = useAgentsMenu();
  const lost = React.useMemo(() => summarizeRecoveryPortfolio(recoveryCases).total_lost, [recoveryCases]);
  const summary = React.useMemo(() => summarizeLedger(entries, lost), [entries, lost]);
  const routing = useClaimRouting();
  // Step 2 (F5): THE queue — open human reviews, the same list the sidebar badge and the
  // Needs your OK page count. While the server answer is loading, say so; never a stale count.
  const queue = React.useMemo(() => openReviewQueue(routing.data), [routing.data]);
  const top = queue.slice(0, 5);
  const queueLoading = !routing.data && !routing.error && !routing.signInNeeded && !routing.notForRole && claims.length > 0;
  // Red plus amber exposure, read straight from the server: the full overview when signed
  // in, the four sample totals when signed out. The same figures the tiles above show.
  const overview = routing.data ?? routing.sampleTotals;
  const atRisk = atRiskFrom(overview);
  const signedIn = Boolean(routing.data);
  const sourceLine = needsSourceLine(queue.map((e) => e.review.claim_ref), { signedIn, byClaim: routing.byClaim, total: overview?.metrics.total ?? null });

  // What needs a person, and what is waiting on data. One panel, on Home, so
  // "Needs your OK" no longer needs its own place in the menu.
  const needs = (
    <section className="ct-card" aria-labelledby="home-needs">
      <header className="ct-card-head">
        <h2 id="home-needs">Needs your OK</h2>
        <span className="ct-muted">{queue.length} waiting</span>
      </header>
      <p className="ct-needs-source" data-testid="home-needs-source"><span className="gl-pill is-grey">Open queue</span> {sourceLine}</p>
      {top.length === 0 ? <p className="ct-empty">{queueLoading ? 'Loading the queue…' : 'Nothing is waiting for a decision.'}</p> : (
        <ul className="ct-rows">
          {top.map((e) => {
            const c = { claim_id: e.review.claim_ref, policy_ref: e.row?.policy_ref ?? '', claim_amount: Math.round(e.review.amount_cents / 100) };
            const route: RoutingRow | undefined = e.row;
            const due = Number.isFinite(e.deadline) ? formatEventWhen(new Date(e.deadline)) : '';
            // Step 5: short owner label + the actual remaining time (Step 4 helper), SAST deadline below.
            const owner = ownerShortLabel(e.review.kind);
            const remaining = timeRemainingLabel(e.deadline, nowIso);
            const overdue = Number.isFinite(e.deadline) && e.deadline < Date.parse(nowIso);
            const soon = Number.isFinite(e.deadline) && !overdue && e.deadline - Date.parse(nowIso) <= 172_800_000;
            const why = e.row?.line ?? e.review.reasons.map((r) => r.rule_name).join('; ');
            return (
              <li key={c.claim_id}>
                <button type="button" className="ct-row ct-needs-row" data-row-light={route ? rowLightAttr(route) : 'none'} onClick={() => onNavigate(`/case-workspace?claim=${encodeURIComponent(c.claim_id)}` as NavRoute)}>
                  <span className="ct-row-main">
                    <strong>{c.claim_id}</strong>
                    <small>{c.policy_ref} · {why}</small>
                    {owner && <small>Owner: {owner}</small>}
                  </span>
                  {signedIn || !routing.signInNeeded
                    ? <ClaimRouteLight claimRef={c.claim_id} />
                    : <span className="gl-light gl-pending gl-sm" data-testid="home-route-sign-in" title="Each claim's route needs sign-in">Route after sign-in</span>}
                  <span className="ct-needs-sla">
                    <span className={`ct-chip ${overdue ? 'ct-chip-red' : soon ? 'ct-chip-amber' : ''}`}>{remaining}</span>
                    {due && <small>Due {due}</small>}
                  </span>
                  <span className="ct-num ct-row-amount">{formatZar(fromRandInput(c.claim_amount))}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" className="ct-link" onClick={() => onNavigate('/needs-ok')}>See all that need you <ArrowRight size={14} aria-hidden="true" /></button>
    </section>
  );

  const team = (
    <section className="ct-card" aria-labelledby="home-agents">
      <header className="ct-card-head">
        <h2 id="home-agents">Your agents</h2>
        <span className="gl-pill is-grey" data-testid="agents-advisory-badge">{AGENTS_BADGE}</span>
        <button type="button" className="ct-link" onClick={() => onNavigate('/ai-agents' as NavRoute)}>Open <ArrowRight size={14} aria-hidden="true" /></button>
      </header>
      <ul className="ct-agent-list">
        {HOME_AGENTS.map((id) => { const a = agentById(id)!; return (
          <li key={id}><AgentIcon agent={a} size={36} /><span><strong>{a.name}</strong><small>{a.job}</small></span></li>
        ); })}
      </ul>
      <p className="ct-muted ct-agents-note">They suggest; a person decides. No live Home Affairs (DHA), SIM-swap or RICA lookup is connected: the agents work only from records already in ClaimTrace.</p>
    </section>
  );

  return (
    <div className="ct-home">
      <TriageTiles onNavigate={(r) => onNavigate(r as NavRoute)} />
      {afterTiles}
      {needs}
      <BookToday summary={summary} atRisk={atRisk} sample={!isOrgAccount()} onNavigate={onNavigate} />
      {agentsMenu === 'on' && team}
      <section className="ct-start" aria-label="Start something">
        <button type="button" className="ct-start-card" onClick={() => onNavigate('/leakage')}><History size={20} aria-hidden="true" /><strong>Run a look-back</strong><small>Check claims you already paid.</small></button>
        <button type="button" className="ct-start-card" onClick={() => onNavigate('/rooms' as NavRoute)}><MessagesSquare size={20} aria-hidden="true" /><strong>Open a team room</strong><small>People and agents, live.</small></button>
        <button type="button" className="ct-start-card" onClick={() => onNavigate('/claims')}><ListChecks size={20} aria-hidden="true" /><strong>Open the claims queue</strong><small>Ranked by deadline and amount.</small></button>
      </section>
    </div>
  );
}
