// Gate (PR #93 review, 15 Dec 2026). Practice screens run on built-in made-up data. They stay on the
// sample site so prospects see the whole product, but an insurer must never meet made-up claims inside
// their own workspace: no menu entry, tab, tile, search or voice result, and a direct address shows the
// calm "not for your role" page (never a 404 or an error). One flag decides: the existing data mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { __setDataModeForTest } from '../../src/lib/uiSettings';
import {
  PRACTICE_ROUTES, PRACTICE_OLD_ADDRESSES, PRACTICE_HUB_AREAS, isPracticeRoute, routeShown, practiceHidden,
  PracticeNotForRole, ShownIf,
} from '../../src/lib/practiceScreens';
import { ROUTE_REGISTRY } from '../../src/routes';
import { ALL_PAGES } from '../../src/navigation';
import { readFileSync } from 'node:fs';
import { LayoutShell } from '../../src/components/LayoutShell';
import { RoleViewTabs } from '../../src/components/Fold';

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const noop = () => undefined;
const shell = (route: string) => renderToStaticMarkup(React.createElement(LayoutShell, {
  activeRoute: route as never, onNavigate: noop, activeRole: 'claims_manager' as never, onChangeRole: noop, orgName: 'Insurer One',
  vaultValid: false, anomalyAlerts: [], anomalyThresholdPct: 75, onAcknowledgeAlert: async () => undefined, onOpenReadout: noop,
  children: React.createElement('p', null, 'body'),
} as never));
const menuLabelsOf = (route: string) => ALL_PAGES.filter((p) => p.route === route).map((p) => p.label);
/** Menu buttons carry aria-label={page label}. */
const inMenu = (html: string, label: string) => html.includes(`aria-label="${label.replace(/&/g, '&amp;')}"`);

const STAYS = ['/', '/claims', '/needs-ok', '/leakage', '/six-month-check', '/finding-reviews', '/data-sources', '/tools',
  '/ai-agents', '/ai-agents/orchestrator', '/ai-agents/execution', '/ai-agents/hub', '/ai-chat', '/browser-agent', '/executive',
  '/case-workspace', '/settings', '/recovery', '/savings-ledger', '/compliance'];

test('the hidden list is pinned (15 whole screens plus 2 old addresses) and every entry is a real route', () => {
  assert.deepEqual([...PRACTICE_ROUTES], ['/retro-audit', '/network', '/checks', '/rule-checks', '/case-desk', '/bank-reconciliation', '/value-evidence',
    '/verification-costs', '/tenant', '/document-intelligence', '/forensic-desk', '/external-research', '/annotate', '/acceptance']);
  assert.deepEqual([...PRACTICE_OLD_ADDRESSES], ['/workforce', '/manager']);
  assert.deepEqual([...PRACTICE_HUB_AREAS], ['workforce']);
  const registered = new Set(ROUTE_REGISTRY.map((r) => r.route as string));
  for (const r of [...PRACTICE_ROUTES, ...PRACTICE_OLD_ADDRESSES, '/see-worked-case-example']) assert.ok(registered.has(r), `${r} is not a route`);
  const hub = readFileSync('src/components/AIAgentsView.tsx', 'utf8'); // the view imports CSS, so read its tab list as text
  for (const id of PRACTICE_HUB_AREAS) assert.ok(hub.includes(`{ id: '${id}', group:`), `${id} is not an AI agents area`);
  assert.match(hub, /practice && PRACTICE_HUB_AREAS\.includes\(area\)\) return <PracticeNotForRole/);
});

test('one flag: the data mode. Sample data shows everything; insurer data hides only practice screens', () => {
  assert.equal(practiceHidden('synthetic'), false);
  assert.equal(practiceHidden('insurer'), true);
  for (const r of [...PRACTICE_ROUTES, ...PRACTICE_OLD_ADDRESSES, '/ai-agents/team', '/see-worked-case-example/case-1', '/network/', '/checks?x=1']) {
    assert.equal(isPracticeRoute(r), true, r);
    assert.equal(routeShown('synthetic', r), true, `sample data must keep ${r}`);
    assert.equal(routeShown('insurer', r), false, `insurer data must hide ${r}`);
  }
  for (const r of STAYS) assert.equal(routeShown('insurer', r), true, `insurer data must keep the real screen ${r}`);
});

test('insurer data: no menu entry or tab for any practice screen, and the empty Help group is gone', () => {
  __setDataModeForTest('insurer');
  const html = shell('/claims');
  for (const r of PRACTICE_ROUTES) for (const label of menuLabelsOf(r)) assert.equal(inMenu(html, label), false, `menu still lists ${label} (${r})`);
  assert.equal(html.includes('data-section="help"'), false, 'Help group should not be shown when all its pages are practice');
  for (const label of ['Claims queue', 'Look-back scan', 'Six-month check', 'Finding reviews', 'Data sources', 'Connected accounts']) assert.equal(inMenu(html, label), true, `${label} must stay`);
  assert.equal(inMenu(shell('/recovery'), 'Bank reconciliation'), false);
  assert.equal(inMenu(shell('/recovery'), 'Recovery desk'), true);
  const investigate = shell('/case-workspace');
  for (const label of ['Relationship map', 'Risk scores & forensics', 'SIM, RICA, mule rules']) assert.equal(inMenu(investigate, label), false, label);
  assert.equal(inMenu(investigate, 'Case workspace'), true);
});

test('sample data: the menu is exactly as before, practice screens included', () => {
  __setDataModeForTest('synthetic');
  const html = shell('/case-workspace');
  for (const label of ['Relationship map', 'Risk scores & forensics', 'SIM, RICA, mule rules', 'Six-month audit', 'Case and recovery desk',
    'Bank reconciliation', 'Evidence & value', 'Verification costs', 'Example', 'Acceptance map', 'Sample sign-in']) assert.equal(inMenu(html, label), true, label);
  assert.equal(html.includes('data-section="help"'), true);
});

test('tiles and links to practice screens disappear on insurer data and stay on sample data', () => {
  const tile = () => text(renderToStaticMarkup(React.createElement(ShownIf, { route: '/value-evidence', children: 'Open evidence & value' })));
  __setDataModeForTest('insurer');
  assert.equal(tile().trim(), '');
  assert.equal(text(renderToStaticMarkup(React.createElement(ShownIf, { route: '/claims', children: 'Claims' }))).trim(), 'Claims');
  const tabs = text(renderToStaticMarkup(React.createElement(RoleViewTabs, { value: 'executive', onChange: noop, hidden: ['claims'] })));
  assert.doesNotMatch(tabs, /Claims manager|Six-month/i);
  __setDataModeForTest('synthetic');
  assert.equal(tile().trim(), 'Open evidence & value');
});

test('a direct address on insurer data gets the calm "not for your role" page, not a 404 or an error', () => {
  const page = text(renderToStaticMarkup(React.createElement(PracticeNotForRole, { onHome: noop })));
  assert.match(page, /Not for your role/);
  assert.match(page, /not part of your organisation’s workspace/);
  assert.match(page, /Go to Home/);
  assert.doesNotMatch(page, /404|not found|error|went wrong|fictional|synthetic/i);
});

test('practice parts inside real screens: six-month demonstrations, the sample browser lab, large-file wording', async () => {
  const { PRACTICE_LAB_TABS } = await import('../../src/lib/practiceScreens');
  const { LAB_TABS } = await import('../../src/components/lookback/SixMonthCheckView');
  const ids = LAB_TABS.map(([k]) => k as string);
  for (const k of PRACTICE_LAB_TABS) assert.ok(ids.includes(k), `${k} is not a six-month tab`);
  assert.deepEqual(ids.filter((k) => !PRACTICE_LAB_TABS.includes(k)), ['upload', 'results', 'lane', 'savings'], 'insurer keeps upload, results, lane and savings');
  const six = readFileSync('src/components/lookback/SixMonthCheckView.tsx', 'utf8');
  assert.match(six, /\{!practice && <div className="ct-lab-banner"/);
  assert.match(six, /LAB_TABS\.filter\(\(\[k\]\) => shownTab\(k\)\)/);
  assert.match(readFileSync('src/components/agentOps/ExecutionPanel.tsx', 'utf8'), /\{!practice && <BrowserAgentLab \/>\}/);
  const { HistoricalAuditUpload } = await import('../../src/components/HistoricalAuditUpload');
  const big = () => text(renderToStaticMarkup(React.createElement(HistoricalAuditUpload, { onResult: noop })));
  __setDataModeForTest('insurer');
  assert.match(big(), /your own claims/);
  assert.doesNotMatch(big(), /fictional|synthetic/i);
  __setDataModeForTest('synthetic');
  assert.match(big(), /Fictional data only/);
  assert.match(big(), /Synthetic historical source/);
});
