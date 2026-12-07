import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { SYNTHETIC_LEDGER_ENTRIES } from '../../db/seeds/syntheticData';
import type { RoleId } from '../lib/engine/types';
import { ValueEvidencePage } from './ValueEvidencePage';
const snapshot = (role: RoleId = 'finance_cfo', org = 'SYN-org') => ({ org_id: org, active_actor: { role }, ledger_entries: structuredClone(SYNTHETIC_LEDGER_ENTRIES.slice(0, 2)), evidence_items: [] });
async function setup() {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://sample.test' }); const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [k, v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true })) { saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k)); Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v }); }
  const requests: Array<{ role: RoleId; signal: AbortSignal; resolve: (v: unknown) => void; reject: (e: Error) => void }> = [];
  const props = { role: 'head_of_forensics' as RoleId, onNavigate: () => {}, loadSnapshot: (role: RoleId, signal: AbortSignal) => new Promise<unknown>((resolve, reject) => requests.push({ role, signal, resolve, reject })) };
  const { createRoot } = await import('react-dom/client'); const container = dom.window.document.getElementById('root')!; const root = createRoot(container);
  const render = async () => act(async () => root.render(React.createElement(ValueEvidencePage, props)));
  return { props, requests, container, render, resolve: async (index: number, v: unknown = snapshot()) => act(async () => requests[index].resolve(v)), event: async () => act(async () => window.dispatchEvent(new window.Event('workspace-changed'))), close: async () => { await act(async () => root.unmount()); dom.window.close(); for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else Reflect.deleteProperty(globalThis, k); } } };
}
async function fixture(run: (f: Awaited<ReturnType<typeof setup>>) => Promise<void>) { const f = await setup(); try { await f.render(); await run(f); } finally { await f.close(); } }
for (const actor of ['finance_cfo', 'legal_recoveries', 'underwriter', 'compliance_dpo'] as const) test(`authenticated ${actor} snapshot is accepted without impersonating the forensics display role`, () => fixture(async f => {
  assert.match(f.container.textContent!, /Reading the current server-authorised workspace/); assert.equal(f.requests[0].role, 'head_of_forensics');
  await f.resolve(0, snapshot(actor)); assert.match(f.container.textContent!, /Inspect an outcome/); assert.match(f.container.textContent!, /Server actor role:/);
  assert.match(f.container.textContent!, /SYN-002/); assert.doesNotMatch(f.container.textContent!, /Reading the current/);
}));
test('role-specific pending request has no previous-role rows and aborts obsolete reads', () => fixture(async f => {
  await f.resolve(0); f.props.role = 'legal_recoveries'; await f.render(); assert.equal(f.requests[0].signal.aborted, true);
  assert.match(f.container.textContent!, /Reading the current/); assert.doesNotMatch(f.container.textContent!, /SYN-002/);
  await f.resolve(1, snapshot('legal_recoveries')); assert.match(f.container.textContent!, /SYN-002/);
}));
test('late response for an obsolete role cannot replace the current scoped snapshot', () => fixture(async f => {
  f.props.role = 'finance_cfo'; await f.render(); await f.resolve(1, snapshot('finance_cfo', 'SYN-new'));
  const current = f.container.textContent; await f.resolve(0, { ...snapshot(), ledger_entries: [{ ...SYNTHETIC_LEDGER_ENTRIES[0], entry_id: 'SYN-stale-record' }] });
  assert.equal(f.container.textContent, current); assert.doesNotMatch(f.container.textContent!, /SYN-stale-record/);
}));
test('workspace refresh hides prior rows until a new scoped response arrives', () => fixture(async f => {
  await f.resolve(0); await f.event(); assert.match(f.container.textContent!, /Previous dossiers are unavailable/); assert.doesNotMatch(f.container.textContent!, /SYN-002/);
  await f.resolve(1, snapshot()); assert.match(f.container.textContent!, /No case is selected automatically/);
  await act(async () => window.dispatchEvent(new window.Event('claimtrace-auth-changed'))); assert.match(f.container.textContent!, /Previous dossiers are unavailable/); await f.resolve(2, snapshot()); assert.match(f.container.textContent!, /No case is selected automatically/);
}));
test('error and malformed snapshots are withheld without bootstrap fallback, exception details or fake success', () => fixture(async f => {
  await act(async () => f.requests[0].reject(Error('SYN-private-error'))); assert.match(f.container.textContent!, /could not be read completely/); assert.doesNotMatch(f.container.textContent!, /SYN-private-error|SYN-002/);
  const retry = f.container.querySelector<HTMLButtonElement>('button')!; await act(async () => retry.click()); await f.resolve(1, { ...snapshot(), ledger_entries: [null] });
  assert.match(f.container.textContent!, /could not be read completely/); assert.doesNotMatch(f.container.textContent!, /SYN-002/);
}));
test('token drift during a server read cannot render that response as the new session', () => fixture(async f => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => JSON.stringify({ token: 'SYN-changed-token', userId: 'SYN-new', expiresAt: Date.now() + 60000 }) } });
    await f.resolve(0); assert.match(f.container.textContent!, /Reading the current/); assert.doesNotMatch(f.container.textContent!, /SYN-002|SYN-changed-token/);
  } finally { if (old) Object.defineProperty(globalThis, 'localStorage', old); else Reflect.deleteProperty(globalThis, 'localStorage'); }
}));
