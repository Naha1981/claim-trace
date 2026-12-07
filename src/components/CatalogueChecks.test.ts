import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { CatalogueChecks } from './CatalogueChecks';

const BANNED = /\b(fraudster|scammer|criminal|guilty|fake|forged|forgery|liar|deceiver)\b/i;

test('catalogue checks render every family, the timeline and separate agent scores, with neutral wording', () => {
  const html = renderToStaticMarkup(React.createElement(CatalogueChecks));
  for (const id of ['estate-checks', 'identity-checks', 'unnatural-checks', 'payment-checks', 'withdrawal-checks', 'application-checks', 'premium-checks', 'timeline-panel', 'agent-dimensions']) {
    assert.ok(html.includes(`data-testid="${id}`), id);
  }
  assert.match(html, /Lead for review/);
  assert.match(html, /Not applicable/);
  assert.match(html, /Nothing is held, declined or paid/);
  assert.match(html, /never compares faces/);
  assert.doesNotMatch(html.replace(/<[^>]+>/g, ' '), BANNED);
});

test('switching scenario changes the results; the agent-level case says it has no claim timeline', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  const { createRoot } = await import('react-dom/client');
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  try {
    await act(async () => root.render(React.createElement(CatalogueChecks)));
    const estateLeads = container.querySelector('[data-testid="estate-checks-summary"]')!.textContent!;
    assert.match(estateLeads, /^\d+ lead/);
    assert.notEqual(estateLeads.startsWith('0 lead'), true);
    const buttons = [...container.querySelectorAll('button')];
    const clean = buttons.find((b) => b.textContent!.includes('straightforward'))!;
    await act(async () => clean.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
    assert.equal(clean.getAttribute('aria-pressed'), 'true');
    assert.match(container.querySelector('[data-testid="estate-checks-summary"]')!.textContent!, /^0 lead/);
    const premium = buttons.find((b) => b.textContent!.includes('AGT-0517'))!;
    await act(async () => premium.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
    assert.ok(container.querySelector('[data-testid="timeline-empty"]'));
    assert.match(container.querySelector('[data-testid="premium-checks-summary"]')!.textContent!, /^[1-9]/);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else Reflect.deleteProperty(globalThis, k); }
  }
});
