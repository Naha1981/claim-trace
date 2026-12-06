import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { ClaimsAgentSidebar, type ClaimAgentContextPayload } from './ClaimsAgentSidebar';
import type { ClaimPreviewRecord, RoleId } from '../lib/engine/types';
import type { apiFetch } from '../utils/format';

function claim(id: string) { return { claim_id: id, policy_ref: 'SYN-policy', avs_r_status: 'MATCHED' } as ClaimPreviewRecord; }
function context(id: string, marker = id): ClaimAgentContextPayload {
  return { claim: claim(id), timer: {}, related_evidence: [], related_policies: [], related_recovery_cases: [], adapters: [], runs: [], claim_audit_trail: [], synthetic_only: true,
    proposals: [{ proposal_id: 'SYN-proposal', claim_id: id, agent_id: 'investigator_lead', proposal_type: 'append_evidence_finding', title: marker, rationale: 'SYN-review lead', proposed_payload: {}, status: 'pending', lint_ok: true, lint_violations: [] }] } as unknown as ClaimAgentContextPayload;
}
function deferred<T>() { let resolve!: (v: T) => void; let reject!: (e: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
async function fixture(run: (f: Awaited<ReturnType<typeof setup>>) => Promise<void>) { const f = await setup(); try { await run(f); } finally { await f.close(); } }
async function setup(strict = false) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [k,v] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, localStorage: dom.window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })) { saved.set(k, Object.getOwnPropertyDescriptor(globalThis,k)); Object.defineProperty(globalThis,k,{ configurable: true, writable: true, value: v }); }
  const container = dom.window.document.getElementById('root')!;
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(container);
  const calls: {url: string; role: RoleId; options?: RequestInit; reply: ReturnType<typeof deferred<any>>}[] = [];
  const request = ((url: string, role: RoleId, options?: RequestInit) => { const reply = deferred<any>(); calls.push({ url, role, options, reply }); return reply.promise; }) as typeof apiFetch;
  let committed = 0;
  let refreshFails = false;
  let refreshReply: Promise<void> | undefined;
  const render = async (id: string | undefined, role: RoleId = 'head_of_forensics') => { const child = React.createElement(ClaimsAgentSidebar, { claim: id ? claim(id) : undefined, activeRole: role, request, onCommittedChange: async () => { committed++; if (refreshFails) throw Error('SYN-private-refresh-detail'); await refreshReply; } }); await act(async () => root.render(strict ? React.createElement(React.StrictMode, null, child) : child)); };
  const button = (text: string) => { const b = [...container.querySelectorAll('button')].find(b => b.textContent?.includes(text)); assert(b, text); return b; };
  const click = async (text: string) => { await act(async () => button(text).click()); };
  const settle = async (i: number, value: unknown, fail = false) => { await act(async () => { if (fail) calls[i].reply.reject(value as Error); else calls[i].reply.resolve(value); }); };
  const note = async (value: string) => { const input = container.querySelector<HTMLInputElement>('[id^="reviewer-note-"]'); assert(input); await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value')!.set!.call(input,value); input.dispatchEvent(new dom.window.Event('input',{ bubbles: true })); input.dispatchEvent(new dom.window.Event('change',{ bubbles: true })); }); };
  return { container, calls, render, button, click, settle, note, committed: () => committed, failRefresh: () => { refreshFails = true; }, refreshWith: (reply: Promise<void>) => { refreshReply = reply; },
    close: async () => { await act(async () => root.unmount()); dom.window.close(); for (const [k,d] of saved) { if(d) Object.defineProperty(globalThis,k,d); else Reflect.deleteProperty(globalThis,k); } } };
}

test('claim switch immediately removes previous proposals and notes while new context is pending', async () => fixture(async f => {
  await f.render('SYN-A'); await f.settle(0, context('SYN-A', 'SYN-old-finding')); await f.click('Approvals');
  assert(f.container.textContent!.includes('SYN-old-finding'));
  await f.render('SYN-B'); await f.click('Approvals');
  assert(!f.container.textContent!.includes('SYN-old-finding'));
  assert.equal(f.container.querySelector('[id^="reviewer-note-"]'), null);
}));
test('late prior-claim context cannot replace current claim context', async () => fixture(async f => {
  await f.render('SYN-A'); await f.render('SYN-B'); await f.settle(1, context('SYN-B','SYN-current-finding')); await f.settle(0, context('SYN-A','SYN-stale-finding')); await f.click('Approvals');
  assert(f.container.textContent!.includes('SYN-current-finding')); assert(!f.container.textContent!.includes('SYN-stale-finding'));
}));
test('late prior-claim load error does not appear on new claim', async () => fixture(async f => {
  await f.render('SYN-A'); await f.render('SYN-B'); await f.settle(1, context('SYN-B')); await f.settle(0, Error('SYN-old-private-error'), true);
  assert(!f.container.textContent!.includes('SYN-old-private-error')); assert.equal(f.button('Sync Context').disabled, false);
}));
test('same-claim role switch clears old context and ignores old role response', async () => fixture(async f => {
  await f.render('SYN-A'); await f.render('SYN-A','finance_cfo'); await f.settle(1, context('SYN-A','SYN-new-role')); await f.settle(0, context('SYN-A','SYN-old-role')); await f.click('Approvals');
  assert(f.container.textContent!.includes('SYN-new-role')); assert(!f.container.textContent!.includes('SYN-old-role')); assert.equal(f.calls[1].role,'finance_cfo');
}));
test('deselecting a claim removes its findings and starts no empty-claim read', async () => fixture(async f => {
  await f.render('SYN-A'); await f.settle(0,context('SYN-A','SYN-selected-only')); await f.render(undefined); await f.click('Approvals');
  assert(!f.container.textContent!.includes('SYN-selected-only')); assert.equal(f.calls.length,1); assert.equal(f.button('Sync Context').disabled,true);
}));
test('healthy same-selection read and manual refresh retain transport path and selected role', async () => fixture(async f => {
  await f.render('SYN-A'); assert.equal(f.calls[0].url,'/api/claims/SYN-A/agent-context'); await f.settle(0,context('SYN-A','SYN-first')); await f.click('Sync Context'); assert.equal(f.calls[1].url,'/api/claims/SYN-A/agent-context?audit=1'); await f.settle(1,context('SYN-A','SYN-refreshed')); await f.click('Approvals'); assert(f.container.textContent!.includes('SYN-refreshed')); assert(!f.container.textContent!.includes('SYN-first'));
}));

async function readyReview(f: Awaited<ReturnType<typeof setup>>, id = 'SYN-A') {
  await f.render(id); await f.settle(0,context(id,'SYN-review-me')); await f.click('Approvals'); await f.note('SYN verified original source');
}
function reviewed(id: string) { const c = context(id,'SYN-recorded-finding'); c.proposals[0] = { ...c.proposals[0], status: 'approved', reviewer_note: 'SYN reason', reviewed_at: '2026-11-29T12:00:00Z', reviewed_by_id: 'SYN-reviewer', reviewed_by_name: 'SYN Reviewer', reviewed_by_role: 'head_of_forensics', committed_ref: 'SYN-evidence' }; return { ok: true, proposal: structuredClone(c.proposals[0]), context: c }; }
function analysed(id: string) { return { ok: true, run: { agent_name: 'SYN-agent' }, created_proposals: [], context: context(id,'SYN-analysis-result') }; }

test('old read after analysis completes cannot restore stale proposals', async () => fixture(async f => {
  await f.render('SYN-A'); await f.click('Run Agent Analysis'); assert.equal(f.calls[1].url,'/api/claims/SYN-A/agent-analyze'); assert.equal(f.calls[1].options?.method,'POST');
  await f.settle(1,analysed('SYN-A')); await f.settle(0,context('SYN-A','SYN-before-analysis')); await f.click('Approvals');
  assert(f.container.textContent!.includes('SYN-analysis-result')); assert(!f.container.textContent!.includes('SYN-before-analysis')); assert.equal(f.committed(),1);
}));
test('old read errors and finalizers cannot change loading or errors after a mutation', async () => fixture(async f => {
  await f.render('SYN-A'); await f.click('Run Agent Analysis'); await f.settle(0,Error('SYN-pre-action-load-error'),true);
  assert(!f.container.textContent!.includes('SYN-pre-action-load-error')); assert.equal(f.button('Sync Context').disabled,true); await f.settle(1,analysed('SYN-A')); assert.equal(f.button('Sync Context').disabled,false);
}));
test('late analysis result on another claim neither shows findings nor invokes parent refresh', async () => fixture(async f => {
  await f.render('SYN-A'); await f.click('Run Agent Analysis'); await f.render('SYN-B'); await f.settle(2,context('SYN-B','SYN-current-only')); await f.settle(1,analysed('SYN-A')); await f.settle(0,context('SYN-A','SYN-old-read')); await f.click('Approvals');
  assert(f.container.textContent!.includes('SYN-current-only')); assert(!f.container.textContent!.includes('SYN-analysis-result')); assert.equal(f.committed(),0);
}));
test('healthy review uses current selection and note, exposes recorded response, and refreshes parent once', async () => fixture(async f => {
  await readyReview(f); await f.click('Record reviewed test action');
  assert.equal(f.calls.length,2); assert.equal(f.calls[1].url,'/api/claims/SYN-A/agent-proposals/SYN-proposal/review'); assert.equal(f.calls[1].role,'head_of_forensics'); assert.deepEqual(JSON.parse(f.calls[1].options!.body as string),{ decision: 'approve', reviewer_note: 'SYN verified original source' });
  await f.settle(1,reviewed('SYN-A')); assert(f.container.textContent!.includes('SYN-recorded-finding')); assert.equal(f.committed(),1); assert.equal(f.container.querySelector('[id^="reviewer-note-"]'),null);
}));
test('late review success after claim switch cannot overwrite context or announce old decision', async () => fixture(async f => {
  await readyReview(f); await f.click('Record reviewed test action'); await f.render('SYN-B'); await f.settle(2,context('SYN-B','SYN-current-only')); await f.settle(1,reviewed('SYN-A')); await f.click('Approvals');
  assert(f.container.textContent!.includes('SYN-current-only')); assert(!f.container.textContent!.includes('SYN-recorded-finding')); assert(!f.container.textContent!.includes('Decision recorded for sample action')); assert.equal(f.committed(),0);
}));
test('late review error after role switch stays off the new role view', async () => fixture(async f => {
  await readyReview(f); await f.click('Return for revision'); assert.equal(JSON.parse(f.calls[1].options!.body as string).decision,'reject'); await f.render('SYN-A','finance_cfo'); await f.settle(2,context('SYN-A','SYN-finance-view')); await f.settle(1,Error('SYN-old-review-error'),true); await f.click('Approvals');
  assert(!f.container.textContent!.includes('SYN-old-review-error')); assert(f.container.textContent!.includes('SYN-finance-view')); assert.equal(f.button('Record reviewed test action').disabled,true); assert.equal(f.button('Return for revision').disabled,true); assert.equal(f.committed(),0);
}));
test('in-flight review blocks other mutations and refresh until settled, without retrying', async () => fixture(async f => {
  await readyReview(f); await f.click('Record reviewed test action'); assert.equal(f.button('Return for revision').disabled,true); assert.equal(f.button('Run Agent Analysis').disabled,true); assert.equal(f.button('Sync Context').disabled,true);
  await f.click('Return for revision'); await f.click('Run Agent Analysis'); await f.click('Sync Context'); assert.equal(f.calls.length,2);
  await f.settle(1,Error('Review response unavailable. Do not retry or submit again until reconciled.'),true); assert(f.container.textContent!.includes('Do not retry')); assert.equal(f.calls.length,2); assert.equal(f.committed(),0);
}));
test('notes, prompts and pending review state do not carry into another selection', async () => fixture(async f => {
  await readyReview(f); await f.render('SYN-B'); await f.settle(1,context('SYN-B','SYN-new-proposal')); await f.click('Approvals');
  assert.equal(f.container.querySelector<HTMLInputElement>('[id^="reviewer-note-"]')!.value,''); await f.click('Record reviewed test action'); assert.equal(f.calls.length,2); assert(f.container.textContent!.includes('Record your review reason'));
}));
test('wrong-claim context is refused instead of presenting actionable proposals', async () => fixture(async f => {
  await f.render('SYN-A'); await f.settle(0,context('SYN-B','SYN-wrong-claim')); await f.click('Approvals');
  assert(!f.container.textContent!.includes('SYN-wrong-claim')); assert(f.container.textContent!.includes('did not match the selected claim')); assert.equal(f.calls.length,1);
}));
test('wrong-claim review response cannot report success or invoke parent callback', async () => fixture(async f => {
  await readyReview(f); await f.click('Record reviewed test action'); await f.settle(1,reviewed('SYN-B'));
  assert(f.container.textContent!.includes('did not confirm the submitted claim')); assert(f.container.textContent!.includes('Do not submit again')); assert.equal(f.container.querySelector('[id^="reviewer-note-"]'),null); assert(!f.container.textContent!.includes('Decision recorded for sample action')); assert.equal(f.committed(),0);
}));
test('same-tick repeated review events dispatch only one mutation', async () => fixture(async f => {
  await readyReview(f);
  await act(async () => { f.button('Record reviewed test action').click(); f.button('Return for revision').click(); f.button('Run Agent Analysis').click(); });
  assert.equal(f.calls.length,2); await f.settle(1,reviewed('SYN-A')); assert.equal(f.committed(),1);
}));
test('pending refresh cannot overwrite a completed review with pre-review state', async () => fixture(async f => {
  await readyReview(f); await f.click('Sync Context'); await f.click('Record reviewed test action'); assert.equal(f.calls.length,3);
  await f.settle(2,reviewed('SYN-A')); await f.settle(1,context('SYN-A','SYN-old-pending-refresh'));
  assert(f.container.textContent!.includes('SYN-recorded-finding')); assert(!f.container.textContent!.includes('SYN-old-pending-refresh')); assert.equal(f.container.querySelector('[id^="reviewer-note-"]'),null);
}));
test('new selection retains its loading state when old selection finishes first', async () => fixture(async f => {
  await f.render('SYN-A'); await f.render('SYN-B'); await f.settle(0,context('SYN-A','SYN-old-first'));
  assert.equal(f.button('Sync Context').disabled,true); await f.click('Approvals'); assert(!f.container.textContent!.includes('SYN-old-first')); await f.settle(1,context('SYN-B')); assert.equal(f.button('Sync Context').disabled,false);
}));
test('StrictMode effect replay ignores obsolete read without leaving loading stuck', async () => {
  const f = await setup(true); try {
    await f.render('SYN-A'); assert.equal(f.calls.length,2); await f.settle(1,context('SYN-A','SYN-replay-current')); await f.settle(0,context('SYN-A','SYN-replay-old')); await f.click('Approvals');
    assert(f.container.textContent!.includes('SYN-replay-current')); assert(!f.container.textContent!.includes('SYN-replay-old')); assert.equal(f.button('Sync Context').disabled,false);
  } finally { await f.close(); }
});

const contradictoryReviews: [string, (r: ReturnType<typeof reviewed>) => void][] = [
  ['duplicate context projection', r => { r.context.proposals.push(structuredClone(r.context.proposals[0])); }],
  ['missing reviewer identity', r => { r.proposal.reviewed_by_id = r.context.proposals[0].reviewed_by_id = null; }],
  ['invalid recorded timestamp', r => { r.proposal.reviewed_at = r.context.proposals[0].reviewed_at = 'not-a-date'; }],
  ['non-reviewer recorded role', r => { r.proposal.reviewed_by_role = r.context.proposals[0].reviewed_by_role = 'finance_cfo'; }],
  ['conflicting recorded actor', r => { r.context.proposals[0].reviewed_by_id = 'SYN-other-reviewer'; }],
  ['missing committed-reference field', r => { delete (r.proposal as any).committed_ref; delete (r.context.proposals[0] as any).committed_ref; }],
  ['missing context proposals container', r => { delete (r.context as any).proposals; }],
  ['explicit unsuccessful envelope', r => { r.ok = false; }],
  ['missing success marker', r => { delete (r as any).ok; }],
  ['different proposal ID', r => { r.proposal.proposal_id = 'SYN-other'; }],
  ['different proposal claim', r => { r.proposal.claim_id = 'SYN-other'; }],
  ['pending proposal result', r => { r.proposal.status = 'pending'; }],
  ['opposite decision result', r => { r.proposal.status = 'rejected'; }],
  ['pending context projection', r => { r.context.proposals[0].status = 'pending'; }],
  ['missing context projection', r => { r.context.proposals = []; }],
  ['other-claim context proposal', r => { r.context.proposals[0].claim_id = 'SYN-other'; }],
  ['conflicting committed reference', r => { r.context.proposals[0].committed_ref = 'SYN-conflicting-ref'; }],
  ['conflicting recorded note', r => { r.context.proposals[0].reviewer_note = 'SYN-conflicting-note'; }],
];
for (const [label, change] of contradictoryReviews) test(`review success is not announced for ${label}`, async () => fixture(async f => {
  await readyReview(f); await f.click('Record reviewed test action'); const response = reviewed('SYN-A'); change(response); await f.settle(1,response);
  assert(!f.container.textContent!.includes('Decision recorded for sample action'));
  assert(f.container.textContent!.includes('Do not submit again'));
  assert.equal(f.committed(),0); assert.equal(f.calls.length,2);
  assert.equal(f.container.querySelector('[id^="reviewer-note-"]'),null,'unconfirmed action must not retain actionable pending projection');
}));
test('confirmed rejection preserves revision feedback and calls parent once', async () => fixture(async f => {
  await readyReview(f); await f.click('Return for revision'); const response = reviewed('SYN-A');
  response.proposal.status = response.context.proposals[0].status = 'rejected'; response.proposal.committed_ref = response.context.proposals[0].committed_ref = null;
  await f.settle(1,response); assert(f.container.textContent!.includes('Returned for revision "')); assert.equal(f.committed(),1); assert.equal(f.calls.length,2);
}));
test('parent refresh failure does not turn a confirmed review into a failed or retryable action', async () => fixture(async f => {
  await readyReview(f); f.failRefresh(); await f.click('Record reviewed test action'); await f.settle(1,reviewed('SYN-A'));
  assert(f.container.textContent!.includes('Decision recorded for sample action'));
  assert(f.container.textContent!.includes('Review recorded; the wider dashboard could not be refreshed. Do not resubmit the review.'));
  assert(!f.container.textContent!.includes('SYN-private-refresh-detail')); assert.equal(f.committed(),1); assert.equal(f.calls.length,2);
  assert.equal(f.container.querySelector('[id^="reviewer-note-"]'),null);
}));

for (const response of [null, { ok: true }]) test(`incomplete resolved review response stays unconfirmed: ${JSON.stringify(response)}`, async () => fixture(async f => {
  await readyReview(f); await f.click('Record reviewed test action'); await f.settle(1,response);
  assert(f.container.textContent!.includes('Do not submit again')); assert(!f.container.textContent!.includes('Decision recorded for sample action')); assert.equal(f.committed(),0); assert.equal(f.calls.length,2);
  assert.equal(f.container.querySelector('[id^="reviewer-note-"]'),null);
}));
test('late parent refresh rejection after claim switch does not contaminate the new selection', async () => fixture(async f => {
  await readyReview(f); const refresh = deferred<void>(); f.refreshWith(refresh.promise); await f.click('Record reviewed test action'); await f.settle(1,reviewed('SYN-A'));
  assert.equal(f.committed(),1,'callback already invoked, not cancelled by navigation');
  await f.render('SYN-B'); await f.settle(2,context('SYN-B','SYN-new-claim')); await act(async () => refresh.reject(Error('SYN-old-refresh-detail'))); await f.click('Approvals');
  assert(f.container.textContent!.includes('SYN-new-claim')); assert(!f.container.textContent!.includes('SYN-old-refresh-detail')); assert(!f.container.textContent!.includes('wider dashboard could not be refreshed')); assert.equal(f.committed(),1);
}));
