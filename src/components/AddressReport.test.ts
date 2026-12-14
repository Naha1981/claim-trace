import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { CaseAddressReport } from './AddressReport';

// The address report in the case file: the latest check for this claim, or a plain "not run yet".

const REPORT = { overall: 'high', seen_on: ['CLM-7', 'CLM-8'], lines: [
  { key: 'address_match', label: 'Address match', severity: 'high', sentence: 'Found only as a suburb or town; no street or house at this address could be found.' },
  { key: 'seen_on', label: 'Seen on', severity: 'high', sentence: 'Also on 2 other claims in your organisation: CLM-7 and CLM-8.' },
  { key: 'address_type', label: 'Address type', severity: 'check', sentence: 'A suburb or town, not a property: it names only a suburb or town.' },
  { key: 'parlour_distance', label: 'Distance from parlour', severity: 'clear', sentence: '2.1 km in a straight line from Thandeka Funeral Home.' },
  { key: 'documents', label: 'Documents', severity: 'check', sentence: 'No address from a document has been added yet, so nothing was compared.' },
  { key: 'reviewed_by', label: 'Reviewed by', severity: 'check', sentence: 'Not reviewed yet. A person must compare the property with the policy schedule.' },
] };

async function render(claimRef: string, items: unknown[]) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test/cases' });
  const seen: string[] = [];
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const fake = (async (u: string) => { seen.push(String(u)); return Response.json({ items }); }) as unknown as typeof fetch;
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true, fetch: fake })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  try {
    const el = dom.window.document.getElementById('root')!;
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(el);
    await act(async () => { root.render(React.createElement(CaseAddressReport, { claimRef })); await new Promise((r) => setTimeout(r, 50)); });
    const out = { text: el.textContent ?? '', rows: el.querySelectorAll('[data-testid^="report-"]').length, links: [...el.querySelectorAll('a')].map((a) => a.getAttribute('href')), seen };
    await act(async () => root.unmount());
    return out;
  } finally {
    for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k];
  }
}

test('case file shows the latest address report for the claim, six lines, and links to the check', async () => {
  const r = await render('CLM-9', [{ check_id: 'adc_1', claim_ref: 'CLM-9', address: 'Orlando West', run_by: 'lerato@insurer.test', run_at: '2026-12-14T08:00:00.000Z', report: REPORT }, { check_id: 'adc_0', claim_ref: 'CLM-9', address: 'Orlando West', run_by: 'x', run_at: '2026-12-13T08:00:00.000Z', report: REPORT }]);
  assert.deepEqual(r.seen, ['/api/v1/address-checks?claim_ref=CLM-9']);
  assert.equal(r.rows, 6);
  assert.match(r.text, /Overall: High/);
  assert.match(r.text, /Also on 2 other claims in your organisation: CLM-7 and CLM-8\./);
  assert.match(r.text, /1 earlier check for this claim\./);
  assert.match(r.text, /The same report is in the evidence pack\./);
  assert.ok(r.links.includes('/address-verification?claim=CLM-9'));
  assert.doesNotMatch(r.text, /verified/i);
});

test('case file with no address check says so plainly and offers to run one', async () => {
  const r = await render('CLM-10', []);
  assert.equal(r.rows, 0);
  assert.match(r.text, /No address check has been run for CLM-10 yet\./);
  assert.ok(r.links.includes('/address-verification?claim=CLM-10'));
});
