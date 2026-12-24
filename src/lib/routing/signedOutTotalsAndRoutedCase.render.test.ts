// Owner, 20 Dec 2026, two live defects:
//  1. An opted-in signed-out visitor can see fictional sample rows and route totals, but cannot act.
//  2. The twelve SYN-TL claims the claims queue lists could not be opened: the reference did
//     nothing useful and /case-workspace?claim=SYN-TL-04 said "Claim not available". The reference
//     now opens the case workspace, and the case workspace opens a claim the server routes for this
//     person from the server's own record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { reloadClaimRouting, useClaimRouting, ROUTING_SIGN_IN, type RoutingOverview } from './useClaimRouting';
import { TriageTiles } from '../../components/triage/TriageTiles';
import { ClaimRoutingPanel, RoutingTable } from '../../components/routing/ClaimRouting';
import { CaseWorkspaceView } from '../../components/CaseWorkspaceView';

const g = globalThis as Record<string, unknown>;
const mem = new Map<string, string>();
const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0 };
const signOut = () => mem.delete('nahashield-auth-session');
const signIn = (role: string) => mem.set('nahashield-auth-session', JSON.stringify({ token: 't-' + role, userId: 'u-' + role, role, expiresAt: Date.now() + 60_000 }));

const metrics = {
  total: 22,
  counts: { red: 7, amber: 7, green: 1, not_assessed: 7 },
  value_cents: { red: 29_000_000, amber: 61_200_000, green: 2_600_000, not_assessed: 32_000_000 },
  percent: { red: 31.8, amber: 31.8, green: 4.5, not_assessed: 31.8 },
  red_awaiting_review: 7, red_median_review_minutes: null, amber_outstanding: 7, amber_completed: 0,
  reviewer_outcomes: {}, red_cleared: 0, red_disposed: 0, red_cleared_rate: null, confirmed_irregularities: 0,
  paid_without_intervention: 0, suspected_exposure_cents: 0, confirmed_savings_cents: null, recovered_cents: null, money_note: '',
} as RoutingOverview['metrics'];
const base = {
  synthetic: true as const, label: 'SYNTHETIC DATA, no real people',
  catalogue: { catalogue_id: 'ct-routing-synthetic', version: 1, effective_date: '2026-12-14' },
  metrics, permissions: { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false }, note: '',
};
const scenarioRow = { claim_ref: 'SYN-TL-04', policy_ref: 'POL-TL-04', amount_cents: 4_000_000, source: 'scenario_book', light: 'red', display: {} as never, line: 'Hold and verify before paying.', completeness: 'complete', recommended_route: 'pre_payout_review', also_check_data: false, counted_hard: ['H-01'], counted_soft: [], catalogue_version: 1, assessed_at: '2026-12-19T14:00:00Z', human_review_status: 'awaiting_review', review_id: null, review_kind: null, payment_status: 'not_recorded', paid_at: null } as unknown as RoutingOverview['claims'][number];
const signedOutPreview: RoutingOverview = { ...base, claims: [scenarioRow], reviews: [], signed_in: false, signed_out_summary: true };
const signedInOverview: RoutingOverview = { ...base, claims: [scenarioRow], reviews: [], signed_in: true };

async function withServer(answer: { status: number; body: unknown }, run: () => Promise<void> | void) {
  const saved = { localStorage: g.localStorage, fetch: g.fetch, window: g.window, sessionStorage: g.sessionStorage };
  Object.assign(g, {
    localStorage: storage, sessionStorage: storage,
    fetch: async () => new Response(JSON.stringify(answer.body), { status: answer.status }),
  });
  try { await reloadClaimRouting(); await run(); } finally { Object.assign(g, saved); }
}

function Probe() {
  const r = useClaimRouting();
  return React.createElement('pre', null, JSON.stringify({ data: r.data, signIn: r.signInNeeded, totals: r.sampleTotals?.metrics.total ?? null, rows: r.byClaim.size }));
}

test('opted-in signed out visitor: Daily Triage shows sample totals and claim rows, not the sign-in line', async () => {
  signOut();
  await withServer({ status: 200, body: signedOutPreview }, () => {
    const html = renderToStaticMarkup(React.createElement(TriageTiles, { onNavigate: () => {} }));
    assert.doesNotMatch(html, /data-testid="triage-sign-in"/);
    assert.ok(!html.includes(ROUTING_SIGN_IN), 'the sign-in line no longer replaces the tiles');
    for (const [light, n] of [['red', 7], ['not_assessed', 7], ['amber', 7], ['green', 1]] as const) {
      assert.match(html, new RegExp(`data-testid="triage-count-${light}">${n}<`), `${light} count`);
    }
    assert.match(html, /22 routed claims/, 'the four counts add up to the sample book (Step 5 headline wording)');
    assert.match(html, /data-testid="triage-value-red">[^<]*290[\s\u00a0,]?000/);
    assert.match(html, /data-testid="triage-value-green">[^<]*26[\s\u00a0,]?000/);
    const state = JSON.parse(renderToStaticMarkup(React.createElement(Probe)).replace(/^<pre>|<\/pre>$/g, '').replace(/&quot;/g, '"'));
    assert.equal(state.rows, 1, 'sample preview rows are available to visitor-only screens');
  });
});

test('signed out sample preview: rows are visible but no decision actions become available', async () => {
  signOut();
  await withServer({ status: 200, body: signedOutPreview }, () => {
    const state = JSON.parse(renderToStaticMarkup(React.createElement(Probe)).replace(/^<pre>|<\/pre>$/g, '').replace(/&quot;/g, '"'));
    assert.ok(state.data, 'the opted-in visitor has the fictional preview data');
    assert.equal(state.signIn, '');
    assert.equal(state.totals, 22);
    assert.equal(state.rows, 1);
    const panel = renderToStaticMarkup(React.createElement(ClaimRoutingPanel, { source: 'scenario_book' }));
    assert.match(panel, /route-open-case-SYN-TL-04/);
    assert.doesNotMatch(panel, /Clear for normal processing|Record payment/);
  });
});

test('signed out on a server that still refuses (insurer data): the sign-in line, as before', async () => {
  signOut();
  await withServer({ status: 401, body: { error: { code: 'SIGN_IN_REQUIRED', message: 'Sign in to see claim routing.' } } }, () => {
    const html = renderToStaticMarkup(React.createElement(TriageTiles, { onNavigate: () => {} }));
    assert.match(html, /data-testid="triage-sign-in"/);
    assert.doesNotMatch(html, /triage-tile-red/);
  });
});

test('a summary answer is never shown to a signed-in person as totals-only tiles from another session', async () => {
  signIn('claims_manager');
  await withServer({ status: 200, body: signedInOverview }, () => {
    const state = JSON.parse(renderToStaticMarkup(React.createElement(Probe)).replace(/^<pre>|<\/pre>$/g, '').replace(/&quot;/g, '"'));
    assert.equal(state.totals, null);
    assert.equal(state.signIn, '');
    assert.equal(state.rows, 1);
  });
  signOut();
});

test('the claim reference in a routing table opens that claim in the case workspace', () => {
  const html = renderToStaticMarkup(React.createElement(RoutingTable, { rows: [scenarioRow], onPick: () => {} }));
  assert.match(html, /<a[^>]*href="\/case-workspace\?claim=SYN-TL-04"[^>]*>SYN-TL-04<\/a>/);
});

function renderCase(ref: string) {
  const saved = g.window;
  g.window = { location: { search: `?claim=${ref}`, pathname: '/case-workspace' }, addEventListener: () => {}, removeEventListener: () => {} };
  try {
    return renderToStaticMarkup(React.createElement(CaseWorkspaceView, { claims: [], decisions: [], auditLog: [], evidenceItems: [], activeRole: 'claims_manager' as never, onNavigate: () => {} }));
  } finally { g.window = saved; }
}

test('the case workspace opens a SYN-TL claim the server routes for this person, and still refuses one it does not', async () => {
  signIn('claims_manager');
  await withServer({ status: 200, body: signedInOverview }, () => {
    const listed = renderCase('SYN-TL-04');
    assert.doesNotMatch(listed, /Claim not available/);
    assert.match(listed, /Loading claim SYN-TL-04/, 'opened from the server\'s own record for this claim');
    const unknown = renderCase('SYN-TL-99');
    assert.match(unknown, /Claim not available/);
    assert.match(unknown, /Claim SYN-TL-99 is not available in this workspace/);
  });
  signOut();
});
