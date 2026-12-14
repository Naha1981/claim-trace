import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import express from 'express';
import { addressCheckRoutes, resetAddressChecks } from '../../server/googleAddressCheck';
import type { PropertyAgent } from '../../server/propertyAgent';
import { GoogleAddressCheck } from './GoogleAddressCheck';
import { PropertyResult, type PropertyData } from './PropertyLook';

// The property look on screen, against the real address-check router. A fake browser agent writes the
// three step pictures; the map and OpenStreetMap answers are faked. Synthetic places only.
const geo = (async (input: string | URL | Request) => {
  const url = String(input);
  if (url.includes('/geocode')) return Response.json({ precision: 'rooftop', lat: -26.2465, lng: 27.874, types: ['premise'] });
  if (url.includes('/overpass')) return Response.json({ elements: [{ type: 'area', tags: { landuse: 'grass' } }] });
  return new Response('', { status: 404 });
}) as typeof fetch;
const agent: PropertyAgent = async (input) => {
  fs.mkdirSync(input.dir, { recursive: true });
  const steps = [1, 2, 3].map((n) => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, n]);
    fs.writeFileSync(path.join(input.dir, `step-${n}.jpg`), bytes);
    return { n, action: `Synthetic step ${n}`, result: `Synthetic result ${n}.`, site: 'www.openstreetmap.org', ok: true, at: '2026-12-14T10:00:00.000Z', shot: { file: `step-${n}.jpg`, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length } };
  });
  return { browser: 'ran', browser_note: 'The agent finished 3 of 3 steps in a real browser.', steps, osm_search: { found: true, results: 1, name: '3 Koma Road', distance_m: 4 }, blocked_hosts: [] };
};

async function withScreen(fn: (h: { el: HTMLElement; q: (id: string) => Element | null; click: (t: string) => Promise<void>; type: (label: string, v: string) => Promise<void>; waitFor: (id: string) => Promise<void>; shots: () => string[] }) => Promise<void>, render?: React.ReactElement) {
  resetAddressChecks();
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role: 'claims_manager', tenant_id: 'ten_a', user_id: 'usr_lerato', email: 'lerato@synthetic-insurer.test' } }; next(); });
  const env = { CLAIMTRACE_GEOCODER: 'http', CLAIMTRACE_GEOCODER_URL: 'http://127.0.0.1:9/geocode', CLAIMTRACE_OVERPASS_URL: 'http://127.0.0.1:9/overpass' } as NodeJS.ProcessEnv;
  app.use('/api/v1', addressCheckRoutes(env, geo, { sleep: async () => undefined, agent, screensRoot: fs.mkdtempSync(path.join(os.tmpdir(), 'pl-')) }));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const realFetch = globalThis.fetch;
  const shots: string[] = [];
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test' });
  const shim = (async (u: string | URL | Request, init?: RequestInit) => { if (String(u).includes('/screens/')) shots.push(String(u)); return realFetch(`${base}${String(u)}`, init); }) as typeof fetch;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true, fetch: shim })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  const urlSaved = { c: URL.createObjectURL, r: URL.revokeObjectURL };
  URL.createObjectURL = () => 'blob:agent-screenshot'; URL.revokeObjectURL = () => undefined;
  const settle = () => new Promise((r) => setTimeout(r, 120));
  try {
    const el = dom.window.document.getElementById('root')!;
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(el);
    await act(async () => { root.render(render ?? React.createElement(GoogleAddressCheck)); await settle(); });
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
    await fn({
      el, q: (id) => el.querySelector(`[data-testid="${id}"]`), shots: () => shots,
      waitFor: async (id) => { for (let i = 0; i < 40 && !el.querySelector(`[data-testid="${id}"]`); i++) await act(async () => { await settle(); }); },
      type: async (label, v) => { const input = [...el.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input')!; await act(async () => { setter.call(input, v); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); }); },
      click: async (t) => { const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim() === t)!; assert.ok(b, `button ${t}`); await act(async () => { b.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); await settle(); }); },
    });
    await act(async () => root.unmount());
  } finally {
    URL.createObjectURL = urlSaved.c; URL.revokeObjectURL = urlSaved.r;
    for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; }
    srv.close(); resetAddressChecks();
  }
}

test('address screen: send the agent, see its answer, three screenshots with fingerprints, then record what you saw', () => withScreen(async (h) => {
  await h.type('Policy address', '3 Koma Road, Jabavu, Soweto');
  await h.type('Claim', 'SYN-CLM-P1');
  const run = [...h.el.querySelectorAll('button')].find((b) => /Check address|Run the checks|Check/.test(b.textContent ?? '') && (b as HTMLButtonElement).type === 'submit')!;
  assert.ok(run, 'the check button');
  await act(async () => { run.closest('form')!.dispatchEvent(new (globalThis as unknown as { window: { Event: typeof Event } }).window.Event('submit', { bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 200)); });
  await h.waitFor('property-look');
  assert.match(h.q('property-look')!.textContent ?? '', /Send the agent to look/);
  assert.match(h.q('report-property')!.textContent ?? '', /Building on the spot.*Check/, 'before anyone looks the line is Check, never Clear');
  await h.click('Send the agent to look');
  await h.waitFor('property-result');
  assert.equal(h.q('property-outcome')!.textContent, 'Cannot tell');
  assert.match(h.q('property-sentence')!.textContent ?? '', /OpenStreetMap marks this spot as grass/);
  assert.match(h.q('property-browser-note')!.textContent ?? '', /3 of 3 steps in a real browser/);
  await h.waitFor('property-shot-3');
  for (const n of [1, 2, 3]) assert.ok(h.q(`property-shot-${n}`), `screenshot ${n}`);
  assert.ok(h.shots().length >= 3, 'each picture is fetched from the server with sign-in, not linked openly');
  assert.match(h.q('property-steps')!.textContent ?? '', /SHA-256 [0-9a-f]{12}/);
  await h.click('Open land');
  await h.waitFor('property-person');
  assert.match(h.q('property-person')!.textContent ?? '', /lerato@synthetic-insurer\.test/);
  assert.match(h.q('property-person')!.textContent ?? '', /open land/i);
  const text = h.el.textContent ?? '';
  assert.doesNotMatch(text, /verified|fraud proven|fraudster|\bproof\b/i);
}));

test('a result with no browser says so plainly and still shows the building data answer', () => {
  const property: PropertyData = { outcome: 'no_building', sentence: 'No building within 25 m of the address point in Google Open Buildings v3. Looks like open land: a person should look before paying.', radius_m: 25, nearest_m: null, landuse: [], run_by: 'lerato@synthetic-insurer.test', run_at: '2026-12-14T10:00:00.000Z', person: null,
    sources: [{ id: 'open_buildings', label: 'Google Open Buildings v3', coverage: 'complete', ran: true, gap: null, found: 0 }],
    agent: { browser: 'unavailable', browser_note: 'No screenshots: no browser is installed on this server.', steps: [], osm_search: null, blocked_hosts: [] } };
  return withScreen(async (h) => {
    assert.equal(h.q('property-outcome')!.textContent, 'No building found');
    assert.match(h.q('property-browser-note')!.textContent ?? '', /No screenshots: no browser is installed/);
    assert.equal(h.q('property-shot-1'), null, 'no pictures are claimed when none were taken');
    assert.match(h.q('property-sources')!.textContent ?? '', /Google Open Buildings v3/);
  }, React.createElement(PropertyResult, { property }));
});
