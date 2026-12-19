// Walkthrough, 18 Dec 2026: an administrator opened claim SYN-2007 and the evidence panel said
// "Loading the route from the server" for good, while the Needs-you rows on the public Home page said
// "Route did not load" and "Sign-in is required for this action". Loading is never the final answer,
// a role that may not read routes is told so plainly, and a signed-out visitor sees no server message.
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

type Reply = (url: string) => Response | Promise<Response>;
const json = (v: unknown, status: number) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

async function mountRows(rows: number, reply: Reply, role: string | null) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://claimtrace.example.test/' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const asked: string[] = [];
  const fakeFetch = async (url: string) => { asked.push(String(url)); return reply(String(url)); };
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true, fetch: fakeFetch })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  if (role) dom.window.localStorage.setItem('nahashield-auth-session', JSON.stringify({ token: `Synthetic-${role}-${Math.random()}`, userId: 'usr_' + role, email: role + '@example.invalid', role, expiresAt: Date.now() + 3_600_000 }));
  const { createRoot } = await import('react-dom/client');
  const { useClaimRouting } = await import('./useClaimRouting');
  function Row({ n }: { n: number }) {
    const s = useClaimRouting();
    const state = s.notForRole ? 'refused' : s.signInNeeded ? 'quiet' : s.error ? 'error' : s.data ? 'loaded' : 'loading';
    return React.createElement('p', { 'data-row': n }, state);
  }
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  await act(async () => root.render(React.createElement('div', null, Array.from({ length: rows }, (_, n) => React.createElement(Row, { key: n, n })))));
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  const states = () => [...container.querySelectorAll('[data-row]')].map((e) => e.textContent);
  return { asked, states, close: async () => { await act(async () => root.unmount()); dom.window.close(); for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else Reflect.deleteProperty(globalThis, k); } } };
}

test('an administrator: every row settles on the plain role refusal, none stays on loading, nothing is asked', async () => {
  const m = await mountRows(8, () => json({}, 200), 'insurer_admin');
  try {
    assert.deepEqual(m.states(), Array(8).fill('refused'));
    assert.deepEqual(m.asked, [], 'no request the server would refuse');
  } finally { await m.close(); }
});

test('a claims manager: every row gets the loaded routes', async () => {
  const m = await mountRows(8, () => json({ claims: [], reviews: [], metrics: { total: 0 } }, 200), 'claims_manager');
  try { assert.deepEqual(m.states(), Array(8).fill('loaded')); } finally { await m.close(); }
});

test('signed out on the public Home: a 401 is a quiet state, never an error string on the page', async () => {
  const m = await mountRows(10, () => json({ error: { message: 'Sign-in is required for this action.' } }, 401), null);
  try { assert.deepEqual(m.states(), Array(10).fill('quiet')); } finally { await m.close(); }
});

test('the claim detail refuses plainly by role and turns a silent server into a message', async () => {
  const { fetchRoutingDetail, ROUTING_NOT_FOR_ROLE, ROUTING_SIGN_IN } = await import('./useClaimRouting');
  const m = await mountRows(1, (url) => (url.includes('SYN-403') ? json({ error: 'nope' }, 403) : json({ error: { message: 'Sign-in is required for this action.' } }, 401)), 'claims_manager');
  try {
    await assert.rejects(fetchRoutingDetail('SYN-403'), (e: Error) => e.message === ROUTING_NOT_FOR_ROLE);
  } finally { await m.close(); }
  const out = await mountRows(1, () => json({ error: { message: 'Sign-in is required for this action.' } }, 401), null);
  try {
    await assert.rejects(fetchRoutingDetail('SYN-2007'), (e: Error) => e.message === ROUTING_SIGN_IN);
  } finally { await out.close(); }
  const admin = await mountRows(1, () => json({}, 200), 'insurer_admin');
  try {
    await assert.rejects(fetchRoutingDetail('SYN-2007'), (e: Error) => e.message === ROUTING_NOT_FOR_ROLE);
    assert.equal(admin.asked.length, 0);
  } finally { await admin.close(); }
  assert.match(ROUTING_NOT_FOR_ROLE, /Administrators/);
});
