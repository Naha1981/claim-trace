// Daily Triage reconciliation (20 Dec 2026 mentor-demo review). SYNTHETIC DATA, no real people.
// Every figure on Home must be explained on Home: the tiles, "Needs your OK" and "Your book today"
// name their source, the net shows its sum, "At risk now" is a real server figure (never "Not shown"),
// the traffic-light order is red, amber, green, then not fully assessed, and the money words mean
// one thing on every screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TriageTileGrid, ACTION_ORDER, TILE_CUE } from '../../components/triage/TriageTiles';
import { BookToday, atRiskFrom, netFormula, needsSourceLine, AGENTS_BADGE } from '../../components/HomeView';
import { MONEY_MEANING } from '../../components/MoneyState';
import { tilesFrom } from './triage';
import { summarizeLedger } from '../engine/ledger';
import { executiveAttribution } from '../engine/executiveValue';
import { formatZar } from '../../utils/format';
import { NAV_SECTIONS } from '../../navigation';
import { SYNTHETIC_LEDGER_ENTRIES } from '../../../db/seeds/syntheticData';
import type { RoutingOverview } from './useClaimRouting';

const read = (f: string) => fs.readFileSync(f, 'utf8');

// The four totals the server sends (the 20 Dec lights baseline: 22 open claims).
const totals = {
  metrics: {
    total: 22,
    counts: { red: 7, amber: 7, green: 1, not_assessed: 7 },
    value_cents: { red: 29_000_000, amber: 61_200_000, green: 2_600_000, not_assessed: 32_000_000 },
    percent: { red: 31.8, amber: 31.8, green: 4.5, not_assessed: 31.8 },
  },
} as unknown as RoutingOverview;

test('tiles run red, amber, green, then not fully assessed, each with its own cue word', () => {
  assert.deepEqual([...ACTION_ORDER], ['red', 'amber', 'green', 'not_assessed']);
  const html = renderToStaticMarkup(React.createElement(TriageTileGrid, { tiles: tilesFrom(totals)!, total: 22, onNavigate: () => {} }));
  const at = (l: string) => html.indexOf(`data-testid="triage-tile-${l}"`);
  assert.ok(at('red') < at('amber') && at('amber') < at('green') && at('green') < at('not_assessed'), 'traffic-light order, fourth state last');
  for (const l of ACTION_ORDER) assert.ok(html.includes(TILE_CUE[l]), `${l} carries its cue word`);
  assert.deepEqual(TILE_CUE, { red: 'Protect', amber: 'Investigate', green: 'Clean', not_assessed: 'Verify' });
  // "Protected" is a money word (stopped and signed off); undecided red claims are never called protected.
  assert.doesNotMatch(html, /Protected/);
});

test('"At risk now" is the server\'s open red + amber, signed in or signed out; never "Not shown"', () => {
  const r = atRiskFrom(totals)!;
  assert.deepEqual(r, { cents: 90_200_000, claims: 14, total: 22, red: { count: 7, cents: 29_000_000 }, amber: { count: 7, cents: 61_200_000 } });
  assert.equal(atRiskFrom(null), null);
  const summary = summarizeLedger(SYNTHETIC_LEDGER_ENTRIES, 0);
  const html = renderToStaticMarkup(React.createElement(BookToday, { summary, atRisk: r, sample: true, onNavigate: () => {} }));
  assert.match(html, /data-testid="home-at-risk">R 902\u00a0000</);
  assert.match(html, /14 of the 22 open claims above/);
  assert.match(html, /href="\/claims\?route=red"[^>]*>Red 7 · R 290\u00a0000/);
  assert.match(html, /href="\/claims\?route=amber"[^>]*>Amber 7 · R 612\u00a0000/);
  assert.doesNotMatch(html, /Not shown/);
  // While the server answer loads, a calm placeholder, still not "Not shown".
  const loading = renderToStaticMarkup(React.createElement(BookToday, { summary, atRisk: null, sample: true, onNavigate: () => {} }));
  assert.doesNotMatch(loading, /Not shown/);
});

test('the net shows its own sum: protected + saved − review costs − legal costs, recovered kept apart', () => {
  const summary = summarizeLedger(SYNTHETIC_LEDGER_ENTRIES, 0);
  const { net, deductions } = executiveAttribution(summary);
  assert.equal(summary.incremental_protected_live + summary.futile_spend_avoided - summary.fp_review_cost_total - summary.legal_costs_spent, net);
  assert.equal(summary.fp_review_cost_total + summary.legal_costs_spent, deductions);
  const line = netFormula(summary);
  for (const v of [net, summary.incremental_protected_live, summary.futile_spend_avoided, summary.fp_review_cost_total, summary.legal_costs_spent, summary.bank_reconciled_cash_received]) {
    assert.ok(line.includes(formatZar(v)), `${formatZar(v)} is in the sum`);
  }
  assert.match(line, /review costs .* legal costs/);
  assert.match(line, /Recovered .* not added/);
  const html = renderToStaticMarkup(React.createElement(BookToday, { summary, atRisk: atRiskFrom(totals), sample: true, onNavigate: () => {} }));
  assert.match(html, /data-testid="home-net-formula"/);
});

test('every money card names its source and opens the list behind it; existing hooks kept', () => {
  const summary = summarizeLedger(SYNTHETIC_LEDGER_ENTRIES, 0);
  const html = renderToStaticMarkup(React.createElement(BookToday, { summary, atRisk: atRiskFrom(totals), sample: true, onNavigate: () => {} }));
  for (const k of ['Net value to date', 'Protected', 'Saved', 'Recovered', 'At risk now']) assert.ok(html.includes(k), k);
  assert.equal((html.match(/Savings ledger · to date/g) ?? []).length, 3);
  assert.match(html, /Recovery cases · to date/);
  assert.match(html, /Open queue · now/);
  assert.equal((html.match(/<a class="gl-kpi[^"]*gl-kpi-link" href="\/savings-ledger"/g) ?? []).length, 3, 'net, protected and saved open the ledger');
  assert.match(html, /<a class="gl-kpi is-recovered gl-kpi-link" href="\/recovery"/);
  assert.match(html, /data-testid="executive-net"/);
  assert.match(html, /data-testid="executive-cash"/);
  assert.match(html, />Not added to net attributable value</);
  // The look-back is labelled as closed, already-paid claims, apart from the open queue.
  assert.match(html, /found in closed, already-paid claims\. Separate from the 22 open claims above and not in net/);
});

test('"Needs your OK" says where its rows come from', () => {
  const refs = ['SYN-CLM-001', 'SYN-CLM-002'];
  assert.match(needsSourceLine(refs, { signedIn: false, byClaim: new Map(), total: 22 }), /not the look-back\. Sign in to see each claim’s route badge/);
  assert.equal(needsSourceLine(refs, { signedIn: true, byClaim: new Map(refs.map((r) => [r, {}])), total: 22 }),
    'All 2 are open claims, already counted in the 22 open claims in the tiles above. None comes from the look-back.');
  assert.match(needsSourceLine(refs, { signedIn: true, byClaim: new Map([['SYN-CLM-001', {}]]), total: 22 }), /^1 of 2 are counted .* the other 1 have no route yet/);
  const home = read('src/components/HomeView.tsx');
  // Rows lead with the claim reference, carry the server route light and the due date.
  assert.match(home, /<strong>\{c\.claim_id\}<\/strong>/);
  assert.match(home, /<ClaimRouteLight claimRef=\{c\.claim_id\} \/>/);
  assert.match(home, /Due \{due\}/);
  assert.match(home, /Route after sign-in/);
});

test('the agents card says advisory and simulated only in synthetic preview', () => {
  assert.equal(AGENTS_BADGE, 'Advisory only · Simulated (no live external feeds)');
  const home = read('src/components/HomeView.tsx');
  assert.match(home, /data-testid="agents-advisory-badge">\{AGENTS_BADGE\}/);
  assert.match(home, /No live Home Affairs \(DHA\), SIM-swap or RICA lookup is connected/);
  assert.match(home, /const team = dataMode === 'synthetic'/);
  assert.match(home, /dataMode === 'synthetic' && team/);
  assert.match(home, /Advisory only · Simulated/);
  const roster = read('src/components/agentOps/AgentRoster.tsx');
  assert.match(roster, /useDataMode/);
  assert.match(roster, /dataMode === 'synthetic'.*Advisory only · Simulated/);
  const signup = read('src/components/OrgAccountAuth.tsx');
  assert.match(signup, /Northstar Mutual \(Demo\)/);
  assert.doesNotMatch(signup, /Pride Life \(pilot\)/);
});

test('money words mean one thing on Daily Triage, the Overview and the savings ledger', () => {
  assert.equal(MONEY_MEANING.protected, 'Stopped before payout');
  assert.equal(MONEY_MEANING.saved, 'Futile legal spend avoided');
  for (const f of ['src/components/HomeView.tsx', 'src/components/TodayHero.tsx', 'src/components/ExecutiveBoard.tsx', 'src/components/SavingsLedgerView.tsx']) {
    const src = read(f);
    assert.match(src, /MONEY_MEANING\.protected/, `${f} uses the shared Protected meaning`);
    assert.match(src, /MONEY_MEANING\.saved/, `${f} uses the shared Saved meaning`);
    assert.doesNotMatch(src, />Legal spend avoided</, `${f}: no loose second wording`);
  }
});

test('Protected is red everywhere; not fully assessed rows are slate, not the info blue', () => {
  const tokens = read('src/tokens.css');
  assert.match(tokens, /--ct-money-protected: #B42318; --ct-money-protected-bg: #FBE7E5;/);
  assert.match(tokens, /--ct-red: #B42318;/);
  const glance = read('src/glance.css');
  assert.match(glance, /\[data-row-light="grey"\]\{border-left-color:var\(--ct-muted\)!important\}/);
  assert.doesNotMatch(glance, /\[data-row-light="grey"\]\{border-left-color:var\(--ct-info\)/);
  assert.match(glance, /\.gl-kpi\.is-risk\{background:var\(--ct-amber-bg\)/);
});

test('the sidebar shows "Claims & cases"; the section keeps its full name for tooltips and contracts', () => {
  const s = NAV_SECTIONS.find((x) => x.id === 'case')!;
  assert.equal(s.label, 'Claims & Case Workspace');
  assert.equal(s.railLabel, 'Claims & cases');
  const shell = read('src/components/LayoutShell.tsx');
  assert.equal((shell.match(/<span className="ct-nav-text">\{s\.railLabel \?\? s\.label\}<\/span>/g) ?? []).length, 2);
  assert.match(shell, /title=\{s\.label\}/);
});

test('nothing renders above the four tiles on Home except the page intro; the welcome card sits under them', () => {
  const app = read('src/App.tsx');
  assert.doesNotMatch(app, /\{route === '\/' && storedAuth\(\) && <FirstRunChecklist/);
  assert.match(app, /afterTiles=\{storedAuth\(\) \? <FirstRunChecklist onNavigate=\{navigate\} claimsLoaded=\{data\.claims_preview\?\.length \?\? 0\}\/> : null\}/);
  const home = read('src/components/HomeView.tsx');
  assert.match(home, /<TriageTiles onNavigate=\{\(r\) => onNavigate\(r as NavRoute\)\} \/>\n\s*\{afterTiles\}\n\s*\{needs\}/);
});
