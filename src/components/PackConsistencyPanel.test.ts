import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { PackConsistencyPanel, editedPackSample, factsFromForm } from './PackConsistencyPanel';
import { checkPack } from '../lib/engine/documentConsistency';

test('edited sample: statement, holder and ID gender do not agree', () => {
  const v = checkPack(factsFromForm(editedPackSample()));
  assert.equal(v.verdict, 'inconsistent');
  const bad = v.checks.filter((c) => c.result === 'inconsistent').map((c) => c.id).sort();
  assert.deepEqual(bad, ['account_holder', 'id_gender', 'running_balance', 'statement_total']);
});

test('pack panel renders the verdict, and clearing leaves "not verified", never approved', async () => {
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
    await act(async () => root.render(React.createElement(PackConsistencyPanel)));
    assert.match(container.querySelector('[data-testid=pack-verdict]')!.textContent!, /Does not agree/);
    assert.match(container.querySelector('[data-testid=pc-running_balance]')!.textContent!, /Line 3/);
    const clear = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Clear')!;
    await act(async () => { clear.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
    assert.match(container.querySelector('[data-testid=pack-verdict]')!.textContent!, /Not verified/);
    assert.doesNotMatch(container.textContent!, /\bApproved\b/);
    await act(async () => root.unmount());
  } finally {
    for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k];
  }
});
