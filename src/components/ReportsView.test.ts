// Step 9 (Reports, F21/F27): the landing is ONLY a clean 2x3 grid of six cards, each with its own
// working button; opening a card shows a dedicated full-width view with "← Back to Reports" and no
// hidden below-the-fold snapshot swap; the value-evidence detour is gone; Board Slide 2 is numbered
// and reads derived counts ("10 in Needs your OK of 22 open claims · 1 decision recorded" on the
// fixture, "0 … of 0 … · 0 decisions" for an empty organisation, singular/plural clean); Slide 5 is
// plain readable text (never the print-hidden "i" note); print CSS emits only the open view at A4;
// the Attribution Certificate still carries the D7 figures (creditable R789 750, fee 15%).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import type { ClaimPreviewRecord, HumanDecisionRecord } from '../lib/engine/types';
import { SYNTHETIC_LEDGER_ENTRIES, SYNTHETIC_RECOVERY_CASES } from '../../db/seeds/syntheticData';

// ---- Shared DOM + routing stub (set before the component module is imported) ----
let overviewBody: unknown;
const overview = (waiting: number, total: number) => ({
  synthetic: true,
  label: 'Synthetic routing test double',
  catalogue: { catalogue_id: 'cat-test', version: 1, effective_date: '2026-12-01' },
  metrics: {
    total,
    counts: { red: 0, amber: 0, green: 0, not_assessed: 0 },
    percent: { red: null, amber: null, green: null, not_assessed: null },
    red_awaiting_review: 0, red_median_review_minutes: null, amber_outstanding: 0, amber_completed: 0,
    reviewer_outcomes: {}, red_cleared: 0, red_disposed: 0, red_cleared_rate: null,
    confirmed_irregularities: 0, paid_without_intervention: 0, suspected_exposure_cents: 0,
    confirmed_savings_cents: null, recovered_cents: null, money_note: 'test',
  },
  claims: [],
  reviews: Array.from({ length: waiting }, (_, i) => ({
    review_id: `rev-${i}`, claim_ref: `SYN-RT-${i}`, kind: i % 2 ? 'amber_post_payment' : 'red_pre_payout',
    status: 'awaiting_review', owner: 'test', created_at: '2026-12-01T00:00:00.000Z',
    deadline_at: '2027-01-01T00:00:00.000Z', amount_cents: 100_000, reasons: [], rules: [],
    evidence_refs: [], confirmed_irregularity: null, at: '2026-12-01T00:00:00.000Z',
  })),
  permissions: { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false },
  signed_in: false,
  note: 'test double',
});
overviewBody = overview(10, 22);

const dom = new JSDOM('<div id="root"></div>', { url: 'https://claimtrace.example.test/reports' });
const saved = new Map<string, PropertyDescriptor | undefined>();
const fakeFetch = async (url: string) => {
  const ok = String(url).includes('/api/v1/claim-routing/overview');
  return new Response(JSON.stringify(ok ? overviewBody : { error: 'not found in test' }), {
    status: ok ? 200 : 404, headers: { 'content-type': 'application/json' },
  });
};
for (const [k, v] of Object.entries({
  window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
  localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage,
  IS_REACT_ACT_ENVIRONMENT: true, fetch: fakeFetch,
})) {
  saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
  Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
}

const flush = async () => { for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const claims10 = Array.from({ length: 10 }, (_, i) => ({ claim_id: `SYN-C-${i}`, claim_amount: 50_000 })) as unknown as ClaimPreviewRecord[];
const decision = { decision_id: 'dec-1' } as unknown as HumanDecisionRecord;

async function mount(decisions: HumanDecisionRecord[]) {
  const { ReportsView } = await import('./ReportsView');
  const { createRoot } = await import('react-dom/client');
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(ReportsView, {
    claims: claims10, entries: SYNTHETIC_LEDGER_ENTRIES, recoveryCases: SYNTHETIC_RECOVERY_CASES,
    decisions, agentRuns: [], activeRole: 'head_of_forensics', onNavigate: () => {},
  })));
  await flush();
  const click = async (testid: string) => {
    const el = container.querySelector(`[data-testid="${testid}"]`) as HTMLButtonElement | null;
    assert.ok(el, `button ${testid} present`);
    await act(async () => { el.click(); });
    await flush();
  };
  return {
    container, click,
    text: () => (container.textContent ?? '').replace(/ /g, ' '),
    close: async () => { await act(async () => root.unmount()); },
  };
}

test('boardReviewActivity derives every count and keeps singular/plural clean', async () => {
  const { boardReviewActivity } = await import('./ReportsView');
  assert.equal(boardReviewActivity(10, 22, 1, 10), '10 in Needs your OK of 22 open claims · 1 decision recorded');
  assert.equal(boardReviewActivity(0, 0, 0, 0), '0 in Needs your OK of 0 open claims · 0 decisions recorded');
  assert.equal(boardReviewActivity(3, 3, 2, 3), '3 in Needs your OK of 3 open claims · 2 decisions recorded');
  assert.equal(boardReviewActivity(null, null, 1, 10), '10 claims currently loaded · 1 decision recorded', 'before routing loads, the loaded book is shown — never an invented queue');
});

test('landing is only the 2x3 grid: six cards, six working buttons, no detour, no snapshot panel', async () => {
  const f = await mount([decision]);
  try {
    const grid = f.container.querySelector('[data-testid="reports-grid"]');
    assert.ok(grid, 'grid present');
    assert.match(grid!.className, /sm:grid-cols-2/, 'two columns on small screens');
    assert.match(grid!.className, /lg:grid-cols-3/, 'three columns (2 rows of 3) on desktop');
    for (const id of ['lookback', 'board', 'dossier', 'finance', 'rag', 'certificate']) {
      assert.ok(f.container.querySelector(`[data-testid="report-card-${id}"]`), `card ${id}`);
      const btn = f.container.querySelector(`[data-testid="report-open-${id}"]`) as HTMLButtonElement | null;
      assert.ok(btn, `button on card ${id}`);
      assert.ok(btn!.textContent!.trim().length > 0, `button ${id} has a label`);
    }
    assert.equal(f.container.querySelectorAll('[data-testid^="report-card-"]').length, 6, 'exactly six cards');
    const text = f.text();
    assert.doesNotMatch(text, /Inspect value evidence/, 'no detour to the old value-evidence page');
    assert.doesNotMatch(text, /· snapshot/, 'no hidden below-the-fold snapshot panel');
    assert.doesNotMatch(text, /Slide 2/, 'no report content on the landing');
    assert.equal(f.container.querySelector('[data-testid="reports-back"]'), null, 'no back button on the landing');
  } finally { await f.close(); }
});

test('board view: back link, Slide 2 derived counts, Slide 5 plain text, print gate on <html>', async () => {
  const f = await mount([decision]);
  try {
    await f.click('report-open-board');
    assert.ok(f.container.querySelector('[data-testid="report-view-board"]'), 'dedicated board view open');
    assert.equal(f.container.querySelector('[data-testid="reports-grid"]'), null, 'grid replaced, not stacked above a hidden panel');
    const back = f.container.querySelector('[data-testid="reports-back"]') as HTMLButtonElement;
    assert.match(back.textContent ?? '', /← Back to Reports/);
    const text = f.text();
    assert.match(text, /Slide 2 · Review activity/);
    assert.match(text, /10 in Needs your OK of 22 open claims · 1 decision recorded/);
    assert.match(text, /Slide 5 · Assurance and boundaries/);
    assert.match(text, /Internally generated; not a regulator certification or independent assurance\./, 'Slide 5 assurance is readable text, not a blank "i"');
    assert.ok(dom.window.document.documentElement.classList.contains('ct-report-printing'), 'print gate engaged while the view is open');

    await f.click('reports-back');
    assert.ok(f.container.querySelector('[data-testid="reports-grid"]'), 'back returns to the grid');
    assert.ok(!dom.window.document.documentElement.classList.contains('ct-report-printing'), 'print gate released on the landing');
  } finally { await f.close(); }
});

test('certificate view keeps the D7 figures on the seed (creditable R789 750, 15% fee)', async () => {
  const f = await mount([decision]);
  try {
    await f.click('report-open-certificate');
    const text = f.text();
    assert.match(text, /Creditable value \(Class A \+ B\)/);
    assert.match(text, /R 789 750/, 'seed creditable value');
    assert.match(text, /R 118 46[23]/, 'seed fee at 15% of creditable (display rounds to whole rand)');
    assert.match(text, /15% Illustrative Pilot Fee/);
  } finally { await f.close(); }
});

test('an empty organisation renders honest zeroes on Slide 2', async () => {
  overviewBody = overview(0, 0);
  const { reloadClaimRouting } = await import('../lib/routing/useClaimRouting');
  await act(async () => { await reloadClaimRouting(); });
  const f = await mount([]);
  try {
    await f.click('report-open-board');
    assert.match(f.text(), /0 in Needs your OK of 0 open claims · 0 decisions recorded/);
  } finally { await f.close(); }
});

test('print CSS emits only the open report view at A4, tables fit (no 620px clipping)', () => {
  const css = fs.readFileSync(new URL('./v2/v2.css', import.meta.url), 'utf8');
  const block = css.slice(css.indexOf('Step 9: Reports'));
  assert.match(block, /@page \{ size: A4 portrait/, 'A4 portrait page');
  assert.match(block, /html\.ct-report-printing \.ct-report-view/, 'only the open view is visible in print');
  assert.match(block, /\.ct-report-view table \{ min-width: 0 !important/, 'on-screen table minimum widths dropped in print');
  assert.match(block, /\.ct-report-view \.ct-no-print/, 'buttons/actions hidden in print');
  assert.match(block, /\.ct-report-slide \{ break-inside: avoid/, 'slides are not split or duplicated across pages');
  const src = fs.readFileSync(new URL('./ReportsView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Inspect value evidence/);
  assert.doesNotMatch(src, /InfoNote/, 'Slide 5 no longer hides its text behind the "i" note print removes');
});
