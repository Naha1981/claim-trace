import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import express from 'express';
import { addressCheckRoutes, resetAddressChecks } from '../../server/googleAddressCheck';
import { GoogleAddressCheck } from './GoogleAddressCheck';

// The screen against the real server router, with Google's documented response shapes behind it.
// Both states: imagery exists (image shown, never stored) and no imagery. Never the word "verified".

const KEY = 'Synthetic-google-maps-key-0000000000';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const google = (async (input: string | URL | Request) => {
  const url = String(input);
  if (url.includes('/v4/geocode/address/')) {
    const none = decodeURIComponent(url).includes('Farm');
    return Response.json({ results: [{ placeId: 'ChIJsynthetic', location: { latitude: none ? -32.38 : -26.23842, longitude: none ? 20.81 : 27.90795 }, granularity: none ? 'APPROXIMATE' : 'ROOFTOP', formattedAddress: none ? 'Sutherland, 6920, South Africa' : '8115 Vilakazi St, Orlando West, Soweto, 1804, South Africa' }] });
  }
  if (url.includes('/streetview/metadata')) return Response.json(url.includes('-32.38') ? { status: 'ZERO_RESULTS' } : { status: 'OK', pano_id: 'SyntheticPano1', date: '2019-03' });
  if (url.includes('/maps/api/streetview?')) return new Response(JPEG, { headers: { 'content-type': 'image/jpeg' } });
  return new Response('', { status: 404 });
}) as typeof fetch;

async function withScreen(fn: (h: { el: HTMLElement; type: (label: string, v: string) => Promise<void>; click: (text: string) => Promise<void>; text: () => string; q: (id: string) => Element | null; imageCalls: () => number; waitFor: (id: string) => Promise<void> }) => Promise<void>) {
  resetAddressChecks();
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role: 'claims_manager', tenant_id: 'ten_a', user_id: 'usr_lerato', email: 'lerato@insurer.test' } }; next(); });
  let imageCalls = 0;
  const counted = (async (u: string | URL | Request, i?: RequestInit) => { if (String(u).includes('/maps/api/streetview?')) imageCalls += 1; return google(u, i); }) as typeof fetch;
  app.use('/api/v1', addressCheckRoutes({ GOOGLE_MAPS_API_KEY: KEY, CLAIMTRACE_STREETVIEW_ENABLED: 'true' } as NodeJS.ProcessEnv, counted));
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const realFetch = globalThis.fetch;
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const headers = {};
  const shim = (async (u: string | URL | Request, init?: RequestInit) => realFetch(`${base}${String(u)}`, { ...init, headers: { ...(init?.headers as Record<string, string> ?? {}), ...headers } })) as typeof fetch;
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true, fetch: shim })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  const urlSaved = { c: URL.createObjectURL, r: URL.revokeObjectURL };
  URL.createObjectURL = () => 'blob:street-view-in-memory'; URL.revokeObjectURL = () => undefined;
  const settle = () => new Promise((r) => setTimeout(r, 120));
  try {
    const el = dom.window.document.getElementById('root')!;
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(el);
    await act(async () => { root.render(React.createElement(GoogleAddressCheck)); await settle(); });
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
    await fn({
      waitFor: async (id) => { for (let i = 0; i < 40 && !el.querySelector(`[data-testid="${id}"]`); i++) await act(async () => { await settle(); }); },
      el, q: (id) => el.querySelector(`[data-testid="${id}"]`), text: () => el.textContent ?? '', imageCalls: () => imageCalls,
      type: async (label, v) => { const input = [...el.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input')!; await act(async () => { setter.call(input, v); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); }); },
      click: async (t) => { const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim() === t)!; assert.ok(b, `button ${t}`); await act(async () => { b.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); await settle(); await settle(); }); },
    });
    await act(async () => root.unmount());
  } finally {
    URL.createObjectURL = urlSaved.c; URL.revokeObjectURL = urlSaved.r;
    for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k];
    srv.close(); resetAddressChecks();
  }
}

test('imagery exists: rooftop, capture date, Street View shown from memory, a person confirms and is named', () => withScreen(async (h) => {
  await h.type('Claim reference', 'CLM-2026-00421');
  await h.type('Policy address', '8115 Vilakazi Street, Orlando West, Soweto');
  await h.click('Check address');
  assert.match(h.q('report-address_match')!.textContent!, /Address match.*Clear.*Found as a single property \(rooftop match\)\./);
  assert.equal(h.q('report-address_match')!.closest('[data-testid="address-report"]')!.querySelectorAll('tbody tr').length, 7, 'all seven report lines');
  assert.match(h.q('verdict-imagery')!.textContent!, /Street View imagery exists at that point, captured in March 2019\./);
  assert.match(h.q('verdict-person')!.textContent!, /Needs a person.*Not yet confirmed/);
  await h.waitFor('street-view-image');
  const img = h.q('street-view-image') as HTMLImageElement;
  assert.equal(img.getAttribute('src'), 'blob:street-view-in-memory');
  assert.equal(h.imageCalls(), 1);
  assert.match(h.text(), /Imagery © Google\. Fetched live for this view and not stored\. Panorama SyntheticPano1\./);
  const reopen = [...h.el.querySelectorAll('a')].find((a) => a.textContent?.includes('Open this same view'))!;
  assert.equal(reopen.getAttribute('href'), 'https://www.google.com/maps/@?api=1&map_action=pano&pano=SyntheticPano1');
  await h.type('Note (optional)', 'Face brick, single storey, as on the schedule.');
  await h.click('Matches the schedule');
  assert.match(h.q('verdict-person')!.textContent!, /Matches schedule.*lerato@insurer\.test confirmed the property matches the policy schedule on \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC\./);
  assert.doesNotMatch(h.text(), /verified/i);
}));

test('no imagery: suburb only, no image requested, no picture on screen', () => withScreen(async (h) => {
  await h.type('Policy address', 'Farm Kareekloof 112, Sutherland');
  await h.click('Check address');
  assert.match(h.q('report-address_match')!.textContent!, /High.*Found only as a suburb or town/);
  assert.match(h.q('address-report-overall')!.textContent!, /Overall: High/);
  assert.match(h.q('verdict-imagery')!.textContent!, /No imagery.*There is no Street View imagery within 50 m of that point\./);
  assert.equal(h.q('street-view-image'), null);
  assert.equal(h.imageCalls(), 0);
  await h.click('Cannot tell');
  assert.match(h.q('verdict-person')!.textContent!, /Cannot tell.*recorded that the imagery is not enough to tell/);
  assert.doesNotMatch(h.text(), /verified/i);
  assert.match(h.text(), /Earlier checks in your organisation/);
}));

test('address report on screen: seen on two other claims, a document with a different address, six lines with severities', () => withScreen(async (h) => {
  for (const ref of ['CLM-2026-00101', 'CLM-2026-00102']) {
    const r = await fetch('/api/v1/address-checks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: '8115 Vilakazi St, Orlando West, Soweto', claim_ref: ref }) });
    assert.equal(r.status, 201);
  }
  await h.type('Claim reference', 'CLM-2026-00103');
  await h.type('Policy address', '8115 Vilakazi Street, Orlando West, Soweto');
  await h.click('Add a document address');
  await h.type('Document', 'Death certificate');
  await h.type('Address on the document', '22 Mampuru Street, Atteridgeville');
  await h.click('Check address');
  await h.waitFor('address-report');
  assert.match(h.q('report-seen_on')!.textContent!, /High.*Also on 2 other claims in your organisation: CLM-2026-00101 and CLM-2026-00102\./);
  assert.match(h.q('report-documents')!.textContent!, /High.*Death certificate shows a different address from the policy\./);
  assert.match(h.q('report-parlour_distance')!.textContent!, /Check.*No funeral parlour is linked/);
  assert.match(h.q('report-reviewed_by')!.textContent!, /Check.*Not reviewed yet/);
  assert.match(h.q('document-matches')!.textContent!, /Different.*Death certificate/);
  await h.click('Does not match');
  assert.match(h.q('report-reviewed_by')!.textContent!, /High.*lerato@insurer\.test on .*does not match the policy schedule\./);
  assert.doesNotMatch(h.text(), /verified/i);
}));
