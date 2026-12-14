// Before payout (14 Dec): "Load today's sample" and "Choose claims file" called /api/leakage/screen without the
// sign-in token, so a signed-in person got 401, and the page then replaced the server's sentence with
// "The check could not run. Refresh the page and try again." These tests fail on that code.
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

type Call = { url: string; headers: Record<string, string> };

async function mount(reply: (call: Call) => Response | Promise<Response>, signedIn = true) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://claimtrace.example.test/before-payout' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const calls: Call[] = [];
  const fakeFetch = async (url: string, init?: RequestInit) => { const call = { url: String(url), headers: { ...(init?.headers as Record<string, string>) } }; calls.push(call); return reply(call); };
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true, fetch: fakeFetch })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  if (signedIn) dom.window.localStorage.setItem('nahashield-auth-session', JSON.stringify({ token: 'Synthetic-session-token', userId: 'usr_syn', email: 'syn@example.invalid', role: 'claims_manager', expiresAt: Date.now() + 3_600_000 }));
  const { createRoot } = await import('react-dom/client');
  const { BeforePayoutView } = await import('./BeforePayoutView');
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(BeforePayoutView)));
  const clickSample = async () => { await act(async () => { (container.querySelector('[data-testid="bp-sample"]') as HTMLButtonElement).click(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
  return { calls, clickSample, text: () => container.textContent ?? '', close: async () => { await act(async () => root.unmount()); dom.window.close(); for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else Reflect.deleteProperty(globalThis, k); } } };
}
const json = (v: unknown, status: number) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

test("Load today's sample sends the signed-in token, like other signed-in calls", async () => {
  const f = await mount(() => json({ error: 'Synthetic refusal for the test.' }, 403));
  try {
    await f.clickSample();
    const screen = f.calls.find((c) => c.url === '/api/leakage/screen');
    assert.ok(screen, 'the check was called');
    assert.equal(screen!.headers.authorization, 'Bearer Synthetic-session-token');
  } finally { await f.close(); }
});

test("the server's own sentence is shown, not a generic 'Refresh the page' line", async () => {
  const sentence = 'Your role can read the queue but cannot run the payout check. A claims manager can.';
  const f = await mount(() => json({ error: sentence, code: 'ROLE_NOT_ALLOWED' }, 403));
  try {
    await f.clickSample();
    assert.ok(f.text().includes(sentence), f.text());
    assert.ok(!f.text().includes('Refresh the page and try again'));
  } finally { await f.close(); }
});

test('signed out with no reason from the server: says the check did not run because you are signed out', async () => {
  const f = await mount(() => new Response('', { status: 401 }), false);
  try {
    await f.clickSample();
    assert.ok(f.text().includes('You are signed out, so the check did not run'), f.text());
  } finally { await f.close(); }
});

test('server unreachable: says the server could not be reached and the check did not run', async () => {
  const f = await mount(() => { throw new TypeError('Failed to fetch'); });
  try {
    await f.clickSample();
    assert.ok(f.text().includes('could not be reached, so the check did not run'), f.text());
  } finally { await f.close(); }
});
