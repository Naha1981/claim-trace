import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { PayoutQueue, hoursText, type CheckStatusMap } from './PayoutQueue';
import { payoutQueueSample } from '../lib/engine/funeralLeakageSample';
import { ingestCsvText } from '../lib/engine/claimsFileIngest';
import { parseCsv } from '../lib/engine/leakageEngine';
import { screenBeforePayout } from '../lib/engine/prePayout';

const NOW = new Date('2026-12-11T10:00:00+02:00');
const sample = payoutQueueSample(NOW);
const screen = screenBeforePayout(ingestCsvText(sample.csv, 'q.csv', parseCsv).rows, { now: NOW, synthetic: true });

test('hours text reads plainly', () => {
  assert.equal(hoursText({ hours_left: 14, sla: 'on_track' }), '14 h left');
  assert.equal(hoursText({ hours_left: -3, sla: 'overdue' }), '3 h over');
  assert.equal(hoursText({ hours_left: null, sla: 'no_clock' }), 'No clock');
});

test('payout queue: lights filter, a claim opens with its checks, status changes are reported, checks batch by issuer', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  try {
    const container = dom.window.document.getElementById('root')!;
    const { createRoot } = await import('react-dom/client');
    const root = createRoot(container);
    const changes: Array<[string, string]> = [];
    let status: CheckStatusMap = {};
    const render = () => act(async () => root.render(React.createElement(PayoutQueue, { screen, status, onStatus: (id, s) => { changes.push([id, s]); status = { ...status, [id]: s }; } })));
    await render();
    const click = (el: Element) => act(async () => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
    const rows = () => [...container.querySelectorAll('.pq-item')];

    assert.equal(rows().length, 24);
    assert.match(container.querySelector('[data-testid=pq-meta]')!.textContent!, /24 open claims checked against/);
    await click(container.querySelector('[data-testid=pq-light-red]')!);
    assert.equal(rows().length, screen.lights.red.claims);
    assert.ok(rows().every((r) => r.classList.contains('pq-red')));

    const phone = rows().find((r) => r.textContent!.includes(sample.planted.phone_from_old_ring[0]))!;
    await click(phone.querySelector('.pq-row')!);
    assert.match(container.textContent!, /A person checks this before any payment/);
    const select = container.querySelector<HTMLSelectElement>('select[aria-label^="Status of Claimant check"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value')!.set!.call(select, 'no_reply'); select.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
    assert.deepEqual(changes, [[`${sample.planted.phone_from_old_ring[0]}:claimant_contact`, 'no_reply']]);
    await render();
    assert.match(phone.textContent!, /Not verified: stays flagged/);

    const tabs = [...container.querySelectorAll('[role=tab]')];
    await click(tabs[1]);
    const issuers = [...container.querySelectorAll('.pq-batch h4')].map((h) => h.childNodes[0].textContent!.trim());
    assert.deepEqual(issuers, ['Home Affairs', 'Bank', 'SAPS', 'Doctor', 'Claimant', 'Own records']);
    assert.match(container.textContent!, /ClaimTrace never sends these/);
    await act(async () => root.unmount());
  } finally {
    for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k];
  }
});
