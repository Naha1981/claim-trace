import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { SYNTHETIC_LEDGER_ENTRIES } from '../../db/seeds/syntheticData';
import { ValueEvidenceWorkspace } from './ValueEvidenceWorkspace';
const entries = () => structuredClone(SYNTHETIC_LEDGER_ENTRIES.slice(0, 2));
async function setup() {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://sample.test' });
  const saved = new Map<string, PropertyDescriptor | undefined>(); let downloads = 0, urls = 0, calls = 0;
  let digest: () => Promise<ArrayBuffer> = async () => new Uint8Array(32).fill(1).buffer;
  const navigated: string[] = [];
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true,
    crypto: { subtle: { digest: () => { calls++; return digest(); } } }, URL: class extends URL { static createObjectURL() { urls++; return 'blob:SYN'; } static revokeObjectURL() {} } })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k)); Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  dom.window.HTMLAnchorElement.prototype.click = () => { downloads++; };
  const { createRoot } = await import('react-dom/client'); const container = dom.window.document.getElementById('root')!; const root = createRoot(container);
  const props = { orgId: 'SYN-org', entries: entries(), evidenceItems: [], onNavigate: (r: string) => { navigated.push(r); } };
  const render = async () => act(async () => { root.render(React.createElement(ValueEvidenceWorkspace, props)); });
  const button = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.includes(label))!;
  const click = async (label: string) => { assert(button(label), label); await act(async () => button(label).click()); };
  return { container, props, render, click, button, navigated, calls: () => calls, downloads: () => downloads, urls: () => urls, digest: (f: () => Promise<ArrayBuffer>) => { digest = f; }, close: async () => { await act(async () => root.unmount()); dom.window.close(); for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else Reflect.deleteProperty(globalThis, k); } } };
}
async function fixture(run: (f: Awaited<ReturnType<typeof setup>>) => Promise<void>) { const f = await setup(); try { await f.render(); await run(f); } finally { await f.close(); } }
test('initial page is unselected, honestly scoped and has no download or invented measured result', () => fixture(async f => {
  assert.match(f.container.textContent!, /Actual recovered or protected value: not established/); assert.match(f.container.textContent!, /Not established.*does not mean zero/i);
  assert.match(f.container.textContent!, /No case is selected automatically/); assert(!f.button('Download selected')); assert.equal(f.downloads(), 0);
}));
test('selecting an entry shows missing proof and recorded flags without promoting it to assurance', () => fixture(async f => {
  await f.click('SYN-002'); assert.match(f.container.textContent!, /Recorded yes · not authenticated bank cash/); assert.match(f.container.textContent!, /Evidence still required/); assert.match(f.container.textContent!, /Calculated net recovered amount/); assert.match(f.container.textContent!, /not a gross bank-statement receipt/);
  assert.match(f.container.textContent!, /0 related case evidence/); assert(f.button('Download selected draft dossier')); assert.equal(f.calls(), 0);
}));
test('specialist navigation preserves physical address, RICA SIM, AI agents and graph workbenches', () => fixture(async f => {
  await f.click('Investigation team'); for (const label of ['Maps & physical address', 'RICA & SIM checks', 'AI agents', 'Relationship graph']) await f.click(label);
  assert.deepEqual(f.navigated, ['/address-verification', '/sim-rica', '/ai-agents', '/network']); assert.match(f.container.textContent!, /Missing data is unknown/);
}));
test('IT assurance shows actual artifacts required, not a green compliance certification', () => fixture(async f => {
  await f.click('IT & assurance'); assert.match(f.container.textContent!, /Tenant isolation.*restore tests/); assert.equal(f.container.querySelectorAll('.ve-assurance-grid .ve-status').length, 4);
  assert.match(f.container.textContent!, /not assessed here/); assert.match(f.container.textContent!, /actual counsel review/);
}));
test('filtering away the selected entry clears the dossier and cannot export the previous selection', () => fixture(async f => {
  await f.click('SYN-002'); const select = f.container.querySelector('select')!;
  await act(async () => { select.value = 'prevention'; select.dispatchEvent(new f.container.ownerDocument.defaultView!.Event('change', { bubbles: true })); });
  assert(!f.button('Download selected')); assert.match(f.container.textContent!, /No case is selected automatically/);
}));
test('download is explicit and reports request, not verified arrival, approval or delivery', () => fixture(async f => {
  await f.click('SYN-002'); await f.click('Download selected'); assert.equal(f.downloads(), 1); assert.equal(f.urls(), 1); assert.equal(f.calls(), 1);
  assert.match(f.container.textContent!, /Draft download requested/); assert.match(f.container.textContent!, /Confirm the file arrived/); assert.match(f.container.textContent!, /not a release receipt/);
}));
test('hash denial shows a redacted failure without creating a file', () => fixture(async f => {
  f.digest(async () => { throw Error('SYN-private-failure'); }); await f.click('SYN-002'); await f.click('Download selected'); assert.equal(f.downloads(), 0);
  assert.match(f.container.textContent!, /could not be prepared/); assert.doesNotMatch(f.container.textContent!, /SYN-private-failure/);
}));
test('a late hash result after selection change cannot download the old dossier', () => fixture(async f => {
  let resolve!: (v: ArrayBuffer) => void; f.digest(() => new Promise(r => { resolve = r; }));
  await f.click('SYN-002'); await f.click('Download selected'); await f.click('SYN-001'); await act(async () => resolve(new ArrayBuffer(32)));
  assert.equal(f.downloads(), 0); assert.equal(f.urls(), 0); assert.doesNotMatch(f.container.textContent!, /Draft download requested/);
}));
test('workspace scope or source refresh clears selected dossier and invalidates an in-flight export', () => fixture(async f => {
  let resolve!: (v: ArrayBuffer) => void; f.digest(() => new Promise(r => { resolve = r; })); await f.click('SYN-002'); await f.click('Download selected');
  f.props.orgId = 'SYN-other'; f.props.entries = entries(); await f.render(); await act(async () => resolve(new ArrayBuffer(32)));
  assert.equal(f.downloads(), 0); assert(!f.button('Download selected')); assert.match(f.container.textContent!, /No case is selected automatically/);
}));
test('conflicting selected snapshots are excluded rather than first-writer chosen', () => fixture(async f => {
  f.props.entries.push({ ...f.props.entries[0], amount_at_stake: 1 }); await f.render(); assert(!f.button('SYN-001')); assert.match(f.container.textContent!, /conflicting or unidentified snapshot/);
}));
test('workspace or sample-session events hide previous data and block pending downloads until reload', () => fixture(async f => {
  let resolve!: (v: ArrayBuffer) => void; f.digest(() => new Promise(r => { resolve = r; })); await f.click('SYN-002'); await f.click('Download selected');
  await act(async () => window.dispatchEvent(new window.Event('ct-session'))); await act(async () => resolve(new ArrayBuffer(32)));
  assert.equal(f.downloads(), 0); assert(!f.button('SYN-002')); assert(!f.button('Download selected')); assert.match(f.container.textContent!, /Previous entries and draft downloads are unavailable/);
}));
test('credential drift without an event is checked again before download and is never exported', () => fixture(async f => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    await f.click('SYN-002'); Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => JSON.stringify({ token: 'SYN-private-changed', userId: 'SYN-new', expiresAt: Date.now() + 60000 }) } });
    await f.click('Download selected'); assert.equal(f.downloads(), 0); assert.equal(f.calls(), 0); assert.match(f.container.textContent!, /Reload the current workspace/); assert.doesNotMatch(f.container.textContent!, /SYN-private-changed/);
  } finally { if (old) Object.defineProperty(globalThis, 'localStorage', old); else Reflect.deleteProperty(globalThis, 'localStorage'); }
}));
