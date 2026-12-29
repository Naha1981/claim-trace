// Lazy page loader guard (Evidence Vault crash, Dec 2026): a stale/mixed deploy can make a
// dynamic import resolve without the expected named export. The loader must surface that as a
// chunk-load failure the error boundary can recover from (fresh-shell reload), never as
// "Cannot read properties of undefined (reading '<name>')" on the workspace recovery screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { lazyNamed } from '../lazyRoute';
import { isChunkLoadError } from '../chunkReload';

const dom = new JSDOM('<body></body>', { url: 'https://claimtrace.example.test/vault' });
for (const [k, v] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  localStorage: dom.window.localStorage,
  sessionStorage: dom.window.sessionStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
})) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });

const flush = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

class Catcher extends React.Component<{ children: React.ReactNode }, { message: string }> {
  state = { message: '' };
  static getDerivedStateFromError(error: Error) { return { message: error?.message ?? '' }; }
  override render() { return this.state.message ? React.createElement('div', { 'data-testid': 'caught' }, this.state.message) : this.props.children; }
}

async function mount(node: React.ReactNode) {
  const { createRoot } = await import('react-dom/client');
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(React.createElement(React.Suspense, { fallback: React.createElement('div', null, 'loading') }, node)); });
  await flush();
  const text = container.textContent ?? '';
  await act(async () => root.unmount());
  container.remove();
  return text;
}

test('lazyNamed renders the named export when the module resolves correctly', async () => {
  const Page = lazyNamed(async () => ({ EvidenceVaultView: () => React.createElement('div', null, 'vault page') }), 'EvidenceVaultView');
  const text = await mount(React.createElement(Catcher, null, React.createElement(Page)));
  assert.match(text, /vault page/);
});

test('lazyNamed turns an undefined module into a recoverable chunk-load error, not a TypeError', async () => {
  const Page = lazyNamed(async () => undefined as never, 'EvidenceVaultView') as unknown as React.ComponentType<Record<string, never>>;
  const text = await mount(React.createElement(Catcher, null, React.createElement(Page)));
  assert.doesNotMatch(text, /Cannot read properties of undefined/);
  assert.match(text, /Failed to fetch dynamically imported module: EvidenceVaultView/);
  assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: EvidenceVaultView')), true);
});

test('lazyNamed turns a missing named export into a recoverable chunk-load error', async () => {
  const Page = lazyNamed(async () => ({}) as never, 'EvidenceVaultView') as unknown as React.ComponentType<Record<string, never>>;
  const text = await mount(React.createElement(Catcher, null, React.createElement(Page)));
  assert.doesNotMatch(text, /Cannot read properties of undefined/);
  assert.match(text, /Failed to fetch dynamically imported module: EvidenceVaultView/);
});
