// Stranger pass, 19 Dec 2026 (live build 1e8f824): a brand-new organisation's creator opened the Claims
// queue and every row said "Not shown for your role". The server now gives the creator a view-only grant,
// routing_viewer, on top of insurer_admin at sign-up (owner decision: viewing only); the browser must honour
// it for reading routes and offer no action the server would refuse.
// FICTIONAL claims only.
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { rolesOfSession } from '../auth/roleAccess';
import { EXTRA_ROLE_ACCESS } from '../../../server/rbacMatrix';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../../../db/seeds/syntheticData';
import { ROUTE_DISPLAY } from '../engine/routing/display';

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

type Session = { role: string; extraRoles?: string[] } | null;
async function mountQueue(session: Session, claimCount: number, permissions = { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false }) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://claimtrace.example.test/claims' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const asked: string[] = [];
  const claims = structuredClone(SYNTHETIC_CLAIMS_PREVIEW.slice(0, claimCount));
  const overview = {
    synthetic: true, label: 'x', catalogue: { catalogue_id: 'c', version: 1, effective_date: '2026-12-01' },
    metrics: { total: claims.length, red: claims.length, amber: 0, green: 0, not_assessed: 0 },
    claims: claims.map((c) => ({ claim_ref: c.claim_id, policy_ref: 'POL', amount_cents: 1, source: 'book', light: 'red', display: ROUTE_DISPLAY.red, line: 'A person reviews this claim before payout.', completeness: 'complete', recommended_route: 'pre_payout_review', also_check_data: false, counted_hard: [], counted_soft: [], catalogue_version: 1, assessed_at: '2026-12-19T09:00:00Z', human_review_status: 'none', review_id: null, review_kind: null, payment_status: 'not_recorded', paid_at: null })),
    reviews: [], permissions, signed_in: true, decides: false,
  };
  const fakeFetch = async (url: string) => {
    asked.push(String(url));
    if (String(url).startsWith('/api/v1/claim-routing/overview')) return json(overview);
    // The selected claim's detail panel: not what this test is about.
    if (String(url).startsWith('/api/v1/claim-routing/claims/')) return json({ error: { message: 'Detail not part of this test.' } }, 404);
    return json({});
  };
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true, fetch: fakeFetch })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  if (session) dom.window.localStorage.setItem('nahashield-auth-session', JSON.stringify({ token: `Fictional-${Math.random()}`, userId: 'usr_x', email: 'x@fictional.test', name: 'x', expiresAt: Date.now() + 3_600_000, ...session }));
  const { createRoot } = await import('react-dom/client');
  const { ClaimsPreviewView } = await import('../../components/ClaimsPreviewView');
  const { reloadClaimRouting } = await import('./useClaimRouting');
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  await act(async () => { root.render(React.createElement(ClaimsPreviewView, { claims, activeRole: 'claims_manager' as never, onRefresh: async () => {} })); });
  await act(async () => { await reloadClaimRouting(); await new Promise((r) => setTimeout(r, 20)); });
  const text = container.textContent ?? '';
  const empty = !!container.querySelector('[data-testid="claims-empty"]');
  const hidden = container.querySelectorAll('[data-testid="risk-light-hidden"]').length;
  await act(async () => { root.unmount(); });
  for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; }
  return { text, empty, hidden, asked };
}

test('the browser list of extra grants that see routing equals the server\'s, and the grant is view-only', async () => {
  const { ROUTING_VIEW_EXTRA_ROLES, sessionCanSeeRouting } = await import('./useClaimRouting');
  const server = (Object.keys(EXTRA_ROLE_ACCESS) as Array<keyof typeof EXTRA_ROLE_ACCESS>).filter((x) => (['view_claim_indicators', 'record_payment_status'] as const).some((c) => (EXTRA_ROLE_ACCESS[x][c] ?? 'no') !== 'no'));
  assert.deepEqual([...ROUTING_VIEW_EXTRA_ROLES].sort(), [...server].sort());
  assert.deepEqual(EXTRA_ROLE_ACCESS.routing_viewer, { view_claim_indicators: 'yes' }, 'reading routes only');
  assert.equal(sessionCanSeeRouting({ role: 'insurer_admin', extraRoles: ['routing_viewer'] }), true);
  assert.equal(sessionCanSeeRouting({ role: 'insurer_admin' }), false, 'an invited admin: unchanged');
  assert.equal(sessionCanSeeRouting({ role: 'insurer_admin', extraRoles: ['something_else'] }), false);
  assert.equal(sessionCanSeeRouting(null), false);
});

test('rolesOfSession: main role plus extra roles; a visitor has none', () => {
  assert.deepEqual(rolesOfSession({ role: 'insurer_admin', extraRoles: ['routing_viewer'] }), ['insurer_admin', 'routing_viewer']);
  assert.deepEqual(rolesOfSession({ role: 'insurer_admin' }), ['insurer_admin']);
  assert.deepEqual(rolesOfSession(null), []);
});

test('the organisation creator (insurer_admin + view-only routing_viewer) sees real route text on every queue row', async () => {
  const r = await mountQueue({ role: 'insurer_admin', extraRoles: ['routing_viewer'] }, 3);
  assert.ok(r.asked.some((u) => u.startsWith('/api/v1/claim-routing/overview')), 'the queue asks the server for routes');
  assert.equal(r.hidden, 0, 'no "Not shown for your role" cell');
  assert.doesNotMatch(r.text, /Not shown for your role/);
  assert.doesNotMatch(r.text, /add yourself a second login/);
  assert.match(r.text, /RED/);
});

test('an invited admin without the extra role still gets the calm note and no refused request (unchanged)', async () => {
  const r = await mountQueue({ role: 'insurer_admin' }, 3);
  assert.equal(r.asked.some((u) => u.startsWith('/api/v1/claim-routing/')), false, 'no request the server would refuse');
  assert.ok(r.hidden >= 3, 'every row keeps the calm "Not shown for your role" note');
  assert.match(r.text, /add yourself a second login/);
});

test('an empty book says so and offers the import, instead of an empty table', async () => {
  const r = await mountQueue({ role: 'insurer_admin', extraRoles: ['routing_viewer'] }, 0);
  assert.equal(r.empty, true);
  assert.match(r.text, /No claims in your queue yet/);
  assert.match(r.text, /Import a claims file/);
  const full = await mountQueue({ role: 'insurer_admin', extraRoles: ['routing_viewer'] }, 2);
  assert.equal(full.empty, false, 'no empty-state once claims exist');
});

test('sign-up keeps the server\'s extra role in the browser session; other roles are never invented', async () => {
  const mem = new Map<string, string>();
  const g = globalThis as Record<string, unknown>;
  const saved = { localStorage: g.localStorage, fetch: g.fetch };
  const bundle = (extra?: string[]) => ({ access_token: 'a', refresh_token: 'r', expires_in: 600, token_type: 'Bearer', tenant: { tenant_id: 't', name: 'n', created_at: 'c' }, user: { user_id: 'u', tenant_id: 't', email: 'e@fictional.test', role: 'insurer_admin', ...(extra ? { extra_roles: extra } : {}), mfa_enabled: false, status: 'active', created_at: 'c' } });
  let reply = bundle(['routing_viewer']);
  Object.assign(g, {
    localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } },
    fetch: async () => json(reply, 201),
  });
  try {
    const { tenantSignup, tenantLogin } = await import('../auth/tenantAuth');
    const s = await tenantSignup('e@fictional.test', 'Fictional-pass-1', 'Fictional Mutual');
    assert.deepEqual(s.extraRoles, ['routing_viewer']);
    assert.deepEqual(JSON.parse(mem.get('nahashield-auth-session')!).extraRoles, ['routing_viewer']);
    reply = bundle();
    const l = await tenantLogin('e@fictional.test', 'Fictional-pass-1');
    assert.equal('session' in l ? 'extraRoles' in l.session : true, false, 'no extra role when the server sends none');
  } finally { Object.assign(g, saved); }
});

test('a background renewal keeps the creator\'s extra role (and never invents one)', async () => {
  const { renewIfDue } = await import('../auth/sessionKeeper');
  const { saveAuth, storedAuth } = await import('../auth/clientAuth');
  const { saveRefreshToken } = await import('../auth/tenantAuth');
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
  const T0 = 1_800_000_000_000;
  const renew = async (extra?: string[]) => {
    const s = mem();
    saveAuth({ token: 'old', userId: 'usr_c', email: 'c@fictional.test', name: 'C', role: 'insurer_admin', extraRoles: ['routing_viewer'], expiresAt: T0 + 1000 }, s);
    saveRefreshToken('old-refresh', s);
    const body = { access_token: 'new', refresh_token: 'new-refresh', expires_in: 3600, user: { user_id: 'usr_c', email: 'c@fictional.test', role: 'insurer_admin', ...(extra ? { extra_roles: extra } : {}) } };
    await renewIfDue({ storage: s, now: () => T0, fetch: (async () => json(body)) as unknown as typeof fetch });
    return storedAuth(s);
  };
  assert.deepEqual((await renew(['routing_viewer']))?.extraRoles, ['routing_viewer'], 'kept after renewal');
  assert.equal((await renew())?.extraRoles, undefined, 'the server decides: none sent, none kept');
});
