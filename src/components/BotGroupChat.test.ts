// AI room speed (14 Dec): two bots by default, the first answer shown as it is written, and a progress
// state per bot (waiting / writing / done / failed). Fictional data only; the network is a local fake.
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

type Pending = { agent: string; push: (s: string) => void; end: () => void };
const lookCalls: Array<Record<string, unknown>> = [];
const LOOKED = { check_id: 'adc_synthetic01', property: { outcome: 'no_building', sentence: 'No building within 25 m of the address point in Google Open Buildings v3. Looks like open land: a person should look before paying.', radius_m: 25, nearest_m: null, landuse: ['grass'], run_by: 'syn@example.invalid', run_at: '2026-12-14T10:00:00.000Z', person: null,
  sources: [{ id: 'open_buildings', label: 'Google Open Buildings v3', coverage: 'complete', ran: true, gap: null, found: 0 }],
  agent: { browser: 'ran', browser_note: 'The agent finished 3 of 3 steps in a real browser.', osm_search: null, blocked_hosts: [], steps: [1, 2, 3].map((n) => ({ n, action: `Step ${n}`, result: `Result ${n}.`, site: 'www.openstreetmap.org', ok: true, at: '2026-12-14T10:00:00.000Z', shot: { file: `step-${n}.jpg`, sha256: 'a'.repeat(64), bytes: 4 }, screen_url: `/api/v1/address-checks/adc_synthetic01/screens/${n}` })) } } };

async function mount() {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://claimtrace.example.test/ai-chat' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const streams: Pending[] = [];
  const fakeFetch = async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u === '/api/insurance-team') return new Response(JSON.stringify({ agents: [
      { id: 'a-assistant', name: 'ClaimTrace assistant' }, { id: 'a-sla', name: 'Claims SLA & Completeness Coordinator' }, { id: 'a-doc', name: 'Document Evidence Analyst' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u === '/api/state') return new Response(JSON.stringify({ claims_preview: [{ claim_id: 'SYN-CLM-001', deceased_alias: 'Fictional A', status: 'IN_REVIEW' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    if (u === '/api/insurance-team/chat/stream') {
      const agent = JSON.parse(String(init?.body)).agent_id as string;
      let ctl!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({ start(c) { ctl = c; } });
      const enc = new TextEncoder();
      streams.push({ agent, push: (s) => ctl.enqueue(enc.encode(s)), end: () => ctl.close() });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    if (u === '/api/v1/address-checks' && init?.method === 'POST') { lookCalls.push(JSON.parse(String(init.body))); return new Response(JSON.stringify(LOOKED), { status: 201, headers: { 'content-type': 'application/json' } }); }
    if (u.includes('/screens/')) return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
  };
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true, fetch: fakeFetch })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  dom.window.localStorage.setItem('nahashield-auth-session', JSON.stringify({ token: 'Synthetic-session-token', userId: 'usr_syn', email: 'syn@example.invalid', role: 'claims_manager', expiresAt: Date.now() + 3_600_000 }));
  const { createRoot } = await import('react-dom/client');
  const { BotGroupChat } = await import('./BotGroupChat');
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(BotGroupChat)));
  const tick = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); };
  await tick();
  const ask = async (q: string) => {
    const box = container.querySelector('textarea')!;
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(box, q); box.dispatchEvent(new dom.window.Event('input', { bubbles: true })); });
    const tickBox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => { tickBox.click(); });
    await act(async () => { container.querySelector('form')!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); });
    await tick();
  };
  const states = () => [...container.querySelectorAll('[data-testid="bot-progress-item"]')].map((li) => `${li.textContent}|${li.getAttribute('data-state')}`);
  return { container, streams, ask, tick, states, text: () => container.textContent ?? '', close: async () => { await act(async () => root.unmount()); dom.window.close(); for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else Reflect.deleteProperty(globalThis, k); } } };
}

const ev = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
const done = (text: string) => ev('done', { text, provider: 'Your AI provider (ai.example.invalid) · draft', model: 'synthetic-model-1', label: 'AI draft for human review' });

test('the room starts with two bots picked', async () => {
  const f = await mount();
  try {
    const picked = [...f.container.querySelectorAll('[aria-label="Pick the specialists"] button')].filter((b) => b.className.includes('bg-emerald-800')).map((b) => b.textContent);
    assert.deepEqual(picked, ['ClaimTrace assistant', 'Claims SLA & Completeness Coordinator']);
    assert.equal((f.container.querySelector('textarea') as HTMLTextAreaElement).value, '', 'no pre-filled placeholder question');
    assert.doesNotMatch(f.text(), /sample|seed data/i, 'no sample or placeholder wording in the room');
  } finally { await f.close(); }
});

test('the first answer shows while it is written, each bot shows waiting / writing / done, and the final draft is labelled', async () => {
  const f = await mount();
  try {
    await f.ask('What should a reviewer check on this fictional claim?');
    assert.equal(f.streams.length, 1, 'the first bot starts alone');
    assert.deepEqual(f.states(), ['ClaimTrace assistant: Waiting|waiting', 'Claims SLA & Completeness Coordinator: Waiting|waiting']);
    const first = f.streams[0];
    first.push(ev('start', { stub: false }) + ev('delta', { text: 'Start with the ' }));
    await f.tick();
    assert.ok(f.text().includes('Start with the '), 'partial text is on screen before the answer is finished');
    assert.ok(f.text().includes('AI draft for human review · still being written'));
    assert.deepEqual(f.states()[0], 'ClaimTrace assistant: Writing…|writing');
    first.push(ev('delta', { text: 'death notice.' }) + done('Start with the death notice.'));
    first.end();
    await f.tick(); await f.tick();
    assert.deepEqual(f.states()[0], 'ClaimTrace assistant: Done|done');
    assert.ok(f.text().includes('AI draft for human review · Your AI provider'));
    assert.equal(f.streams.length, 2, 'the second bot starts once the first is done');
    f.streams[1].push(ev('start', { stub: false }) + ev('error', { error: 'The AI took longer than 25 seconds. (code CLOUD_MODEL_TIMEOUT)', code: 'CLOUD_MODEL_TIMEOUT', status: 503 }));
    f.streams[1].end();
    await f.tick(); await f.tick();
    assert.deepEqual(f.states()[1], 'Claims SLA & Completeness Coordinator: Failed|failed');
    assert.ok(f.text().includes('No AI draft from me this time. The AI took longer than 25 seconds.'));
    assert.ok(!f.text().includes('Sample reply'), 'no sample text');
  } finally { await f.close(); }
});

test('"go to Google Earth and confirm address …" proposes the property agent; nothing runs until Approve; the answer comes back with pictures', async () => {
  const f = await mount();
  lookCalls.length = 0;
  try {
    await f.ask('Go to Google Earth and confirm address 3 Koma Road, Jabavu, Soweto for claim SYN-CLM-E31 and confirm there is an actual property or its an open space');
    const card = f.container.querySelector('[data-testid="property-look-proposal"]');
    assert.ok(card, 'the proposal card is shown');
    assert.match(card!.textContent ?? '', /Look at 3 Koma Road, Jabavu, Soweto: is there a building, or open land\?/);
    assert.match(card!.textContent ?? '', /SYN-CLM-E31/);
    assert.equal(f.streams.length, 0, 'no AI bot is asked: this is the property agent\'s job');
    assert.equal(lookCalls.length, 0, 'nothing runs before a person approves');
    assert.match(f.text(), /not the Google Earth website/);
    assert.ok(!f.text().includes('Sample reply'), 'the proposal is labelled as ClaimTrace rules, not sample text');
    const approve = f.container.querySelector('[data-testid="property-look-approve"]') as HTMLButtonElement;
    await act(async () => { approve.click(); });
    await f.tick(); await f.tick(); await f.tick();
    assert.deepEqual(lookCalls, [{ address: '3 Koma Road, Jabavu, Soweto', claim_ref: 'SYN-CLM-E31', look: true }]);
    assert.equal(f.container.querySelector('[data-testid="property-outcome"]')?.textContent, 'No building found');
    await f.tick(); await f.tick();
    for (const n of [1, 2, 3]) assert.ok(f.container.querySelector(`[data-testid="property-shot-${n}"]`), `screenshot ${n} is shown in the chat`);
    const link = [...f.container.querySelectorAll('a')].find((a) => a.textContent?.startsWith('Open the full result'));
    assert.equal(link?.getAttribute('href'), '/address-verification?check=adc_synthetic01');
  } finally { await f.close(); }
});

test('Decline drops the proposal and runs nothing', async () => {
  const f = await mount();
  lookCalls.length = 0;
  try {
    await f.ask('check if there is a house at 14 Mabaso St, Soweto');
    const decline = [...f.container.querySelectorAll('[data-testid="property-look-proposal"] button')].find((b) => b.textContent?.trim() === 'Decline') as HTMLButtonElement;
    assert.ok(decline);
    await act(async () => { decline.click(); });
    await f.tick();
    assert.equal(f.container.querySelector('[data-testid="property-look-proposal"]'), null);
    assert.equal(lookCalls.length, 0);
  } finally { await f.close(); }
});
