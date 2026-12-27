// Gate (PR #93 review, 15 Dec 2026). Only three screens are practice-only: the acceptance map, the sample
// sign-in and the worked case example. Inside an insurer's workspace they are unreachable (no menu entry,
// tile or search result; a direct address shows the calm "not for your role" page, never a 404 or an
// error). On the sample site they stay exactly as they are. Everything else stays visible.
// AI tools stay reachable inside lower Admin & Connections; the practice-screen gate remains the data mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { __setDataModeForTest } from '../../src/lib/uiSettings';
import { V2_NAV } from '../../src/components/v2/nav';
import { PRACTICE_ROUTES, isPracticeRoute, routeShown, practiceHidden, PracticeNotForRole, ShownIf } from '../../src/lib/practiceScreens';
import { ROUTE_REGISTRY } from '../../src/routes';
import { ALL_PAGES, MENU_PAGES } from '../../src/navigation';
import { LayoutShell } from '../../src/components/LayoutShell';

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const noop = () => undefined;
const shell = (route: string, activeRole = 'claims_manager') => renderToStaticMarkup(React.createElement(LayoutShell, {
  activeRoute: route as never, onNavigate: noop, activeRole: activeRole as never, onChangeRole: noop, orgName: 'Insurer One',
  vaultValid: false, anomalyAlerts: [], anomalyThresholdPct: 75, onAcknowledgeAlert: async () => undefined, onOpenReadout: noop,
  children: React.createElement('p', null, 'body'),
} as never));
/** Menu buttons carry aria-label={page label}. */
const inMenu = (html: string, label: string) => html.includes(`aria-label="${label.replace(/&/g, '&amp;')}"`);
const PRACTICE_LABELS = ['Acceptance map', 'Sample sign-in'];
const hub = readFileSync('src/components/AIAgentsView.tsx', 'utf8'); // the view imports CSS, so read it as text
const HUB_PATHS = [...hub.matchAll(/path: '(\/ai-agents\/[a-z-]+)'/g)].map((m) => m[1]);

test('exactly three practice-only screens are hidden, and each is a real route', () => {
  assert.deepEqual([...PRACTICE_ROUTES], ['/acceptance', '/tenant', '/see-worked-case-example']);
  const registered = new Set(ROUTE_REGISTRY.map((r) => r.route as string));
  for (const r of PRACTICE_ROUTES) assert.ok(registered.has(r), `${r} is not a route`);
});

test('one flag: the data mode. Sample data shows everything; insurer data hides only the three', () => {
  assert.equal(practiceHidden('synthetic'), false);
  assert.equal(practiceHidden('insurer'), true);
  for (const r of [...PRACTICE_ROUTES, '/see-worked-case-example/case-1', '/tenant/', '/acceptance?x=1']) {
    assert.equal(isPracticeRoute(r), true, r);
    assert.equal(routeShown('synthetic', r), true, `sample data must keep ${r}`);
    assert.equal(routeShown('insurer', r), false, `insurer data must hide ${r}`);
  }
  // Every other screen in the app stays reachable on insurer data: all registered routes and menu pages.
  const others = [...new Set([...ROUTE_REGISTRY.map((r) => r.route as string), ...ALL_PAGES.map((p) => p.route as string)])].filter((r) => !PRACTICE_ROUTES.includes(r));
  assert.ok(others.length > 50, 'expected the full product route list');
  for (const r of others) assert.equal(routeShown('insurer', r), true, `insurer data must keep ${r}`);
});

test('AI tools remain routable within Admin & Connections on insurer data', () => {
  assert.ok(HUB_PATHS.length >= 12, 'expected the AI agents tab list');
  for (const p of [...HUB_PATHS, '/ai-agents', '/ai-agents/team', '/workforce', '/ai-chat', '/browser-agent', '/ops', '/connected-agents']) {
    assert.equal(routeShown('insurer', p), true, `AI tool route must stay valid: ${p}`);
  }
  assert.doesNotMatch(hub, /practiceScreens|usePracticeHidden|PracticeNotForRole/, 'AI agents view must not hide anything');
});

test('ONE DESIGN: the unified sidebar shows the ten primary destinations on insurer data and no practice screen is a menu item', () => {
  __setDataModeForTest('insurer');
  const html = shell('/ai-agents');
  // The unified (v2) sidebar: every primary destination renders as a menu item.
  for (const item of V2_NAV) assert.ok(html.includes(`data-testid="v2-nav-${item.id}"`), `menu must list ${item.label}`);
  // The three practice-only screens are reachable by URL on sample data only, never menu items.
  for (const label of PRACTICE_LABELS) assert.equal(inMenu(html, label), false, `menu must not list ${label}`);
  // Admin & Connections stays visible for authorised staff (gating asserted below).
  assert.ok(html.includes('data-testid="v2-nav-triage"'), 'Daily Triage is the landing destination');
});

test('ONE DESIGN on sample data: the same unified menu, practice pages still reachable by URL', () => {
  __setDataModeForTest('synthetic');
  const html = shell('/');
  for (const item of V2_NAV) assert.ok(html.includes(`data-testid="v2-nav-${item.id}"`), `menu must list ${item.label}`);
  for (const label of PRACTICE_LABELS) assert.equal(inMenu(html, label), false, `menu must not list ${label}`);
  const registered = new Set(ROUTE_REGISTRY.map((r) => r.route as string));
  for (const r of PRACTICE_ROUTES) assert.ok(registered.has(r), 'practice pages stay registered for sample visitors');
});

test('tiles to a practice-only screen disappear on insurer data and stay on sample data', () => {
  const tile = () => text(renderToStaticMarkup(React.createElement(ShownIf, { route: '/see-worked-case-example', children: 'See a worked example' }))).trim();
  __setDataModeForTest('insurer');
  assert.equal(tile(), '');
  assert.equal(text(renderToStaticMarkup(React.createElement(ShownIf, { route: '/ai-agents', children: 'AI agents' }))).trim(), 'AI agents');
  __setDataModeForTest('synthetic');
  assert.equal(tile(), 'See a worked example');
});

test('a direct address on insurer data gets the calm "not for your role" page, not a 404 or an error', () => {
  const page = text(renderToStaticMarkup(React.createElement(PracticeNotForRole, { onHome: noop })));
  assert.match(page, /Not for your role/);
  assert.match(page, /Go to Home/);
  assert.doesNotMatch(page, /404|not found|error|went wrong/i);
});

test('Admin gating survives the unified shell: authorised staff in, claimant-facing roles get a notice', () => {
  __setDataModeForTest('insurer');
  const authorised = shell('/settings', 'compliance_dpo');
  assert.equal(authorised.includes('data-testid="admin-restricted"'), false, 'compliance must open settings');
  const restricted = shell('/settings', 'underwriter');
  assert.ok(restricted.includes('data-testid="admin-restricted"'), 'claimant-facing underwriter role must see the role notice');
  // Sign out lives in the top-right user area of the unified shell (ruling: where everyone looks).
  // It renders for signed-in users; the SSR harness has no stored session, so assert the contract at source.
  const shellSrc = readFileSync('src/components/v2/Shell.tsx', 'utf8');
  assert.ok(shellSrc.includes('aria-label="Sign out"'), 'Sign out must be in the header user area');
});
