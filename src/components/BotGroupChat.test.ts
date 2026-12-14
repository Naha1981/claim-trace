// AI room speed (14 Dec): two bots by default, the first answer shown as it is written, and a progress
// state per bot (waiting / writing / done / failed). Fictional data only; the network is a local fake.
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';

type Pending = { agent: string; push: (s: string) => void; end: () => void };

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
