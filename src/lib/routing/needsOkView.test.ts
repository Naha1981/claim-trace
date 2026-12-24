// Step 4 (P-NeedsOK, D4): Needs Your OK in JSDOM (no browser in this sandbox).
// List mode is a grid of closed cards only; opening one shows ONLY that claim — Back +
// Previous/Next ("X of Y"), ONE verdict banner, and no competing review box in the evidence.
// SYNTHETIC DATA, no real people: every fixture below is fictional sample content.
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import type { ClaimPreviewRecord } from '../engine/types';

const HOUR = 3_600_000;
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
// Red held first even though the amber deadline is sooner (D4 order); 26.5h → "Due in 1d 2h".
const redDeadline = iso(now + 26.5 * HOUR);
const amberDeadline = iso(now + 2.5 * HOUR);

const redReview = {
  review_id: 'rev-red-002', claim_ref: 'SYN-CLM-002', policy_ref: 'SYN-FUN-STD-1', kind: 'red_pre_payout',
  status: 'awaiting_review', owner: 'Claims review team (pre-payout)', created_at: iso(now - 33 * 86400000),
  deadline_at: redDeadline, amount_cents: 9_500_000,
  reasons: [{ rule_id: 'H-02', rule_name: 'Natural death inside waiting period', detail: 'Death 92 days after cover started.' }],
  rules: ['H-02'], evidence: [{ ref: 'claim:SYN-CLM-002/policy', label: 'Policy record' }], related_policies: [],
  required_verification: ['Confirm the registration record with the issuing office.'], payment: null, actions: [],
  outcome: null, disposed_at: null, elapsed_minutes: null, assessment_changed: null, catalogue_version: 1,
};
const amberReview = {
  ...redReview, review_id: 'rev-amber-011', claim_ref: 'SYN-TL-11', kind: 'amber_post_payment',
  deadline_at: amberDeadline, amount_cents: 3_600_000,
  reasons: [{ rule_id: 'H-01', rule_name: 'Shared bank account', detail: 'Shared across policies.' }],
};

const overview = {
  synthetic: true, label: 'SYNTHETIC DATA, no real people',
  catalogue: { catalogue_id: 'ct-routing-synthetic', version: 1, effective_date: '2026-12-14' },
  metrics: { total: 2 },
  claims: [
    { claim_ref: 'SYN-CLM-002', policy_ref: 'SYN-FUN-STD-1', source: 'claim_book', light: 'red', amount_cents: 9_500_000, line: 'Human review required: waiting period', also_check_data: false },
    { claim_ref: 'SYN-TL-11', policy_ref: 'SYN-FUN-STD-2', source: 'scenario_book', light: 'amber', amount_cents: 3_600_000, line: 'Shared bank account across policies', also_check_data: false },
  ],
  reviews: [amberReview, redReview], // deliberately unordered: the queue must sort held-first
  permissions: { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false },
  signed_in: false, note: '',
};

const redDetail = {
  claim: { claim_ref: 'SYN-CLM-002', human_review_status: 'awaiting_review' },
  assessment: {
    claim_ref: 'SYN-CLM-002', light: 'red', completeness: 'not_fully_assessed', recommended_route: 'pre_payout_review',
    catalogue_id: 'ct-routing-synthetic', catalogue_version: 1, inputs_sha256: 'a'.repeat(64),
    checks: [
      { rule_id: 'H-02', rule_name: 'Natural death inside waiting period', kind: 'hard', family: 'waiting_period', status: 'done_flag', counted: true, detail: 'Death 92 days after cover started.', evidence: [{ ref: 'claim:SYN-CLM-002/policy', label: 'Policy record' }], related_policies: [], missing: [], simulated: false, exemption_applied: null, not_counted_reason: null, required_verification: 'Confirm the registration record.' },
      { rule_id: 'S-09', rule_name: 'Bank account holder check (AVS-R)', kind: 'soft', family: 'bank_verification', status: 'source_unavailable', counted: false, detail: 'The bank check is simulated on this server.', evidence: [], related_policies: [], missing: ['bank_verification'], simulated: true, exemption_applied: null, not_counted_reason: 'Simulated result never counts.', required_verification: null },
    ],
  },
  reviews: [redReview], payment: null, documents: [], evidence_index: [], history: [], audit: [],
};
const amberDetail = {
  ...redDetail,
  claim: { claim_ref: 'SYN-TL-11', human_review_status: 'awaiting_review' },
  assessment: { ...redDetail.assessment, claim_ref: 'SYN-TL-11', light: 'amber', completeness: 'complete', recommended_route: 'post_payment_review', checks: [redDetail.assessment.checks[0]] },
  reviews: [amberReview],
};
const detailByRef: Record<string, unknown> = { 'SYN-CLM-002': redDetail, 'SYN-TL-11': amberDetail };

const preview: ClaimPreviewRecord = {
  claim_id: 'SYN-CLM-002', policy_ref: 'SYN-FUN-STD-1', deceased_alias: 'Sample deceased',
  submitted_at: iso(now - 33 * 86400000), death_to_reg_days: 5, inception_to_death_days: 92,
  bi1663_box24_word_of_mouth: false, living_person_signal: false, dha_office_outlier: true,
  certifier_cluster_id: null, parlour_name: 'Thandeka Funeral Home', voluntary_parlour_elected: false,
  avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: 95000, has_dispute_notice: false,
  dispute_opened_at: null, dispute_reason: null, status: 'submitted',
};

test('Needs Your OK: closed-card grid first, then one claim only with Back/Previous/Next and a single verdict banner', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://example.test/needs-ok' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const fakeFetch = (async (input: unknown) => {
    const url = String(input);
    if (url.includes('/claims/')) {
      const ref = decodeURIComponent(url.split('/claims/')[1].split(/[?/]/)[0]);
      return Response.json(detailByRef[ref] ?? {});
    }
    if (url.includes('claim-routing/overview')) return Response.json(overview);
    return Response.json({});
  }) as unknown as typeof fetch;
  const globals: Record<string, unknown> = {
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement, SVGElement: (dom.window as unknown as { SVGElement: unknown }).SVGElement,
    Element: dom.window.Element, Node: dom.window.Node,
    localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage,
    IS_REACT_ACT_ENVIRONMENT: true, fetch: fakeFetch,
  };
  for (const [k, v] of Object.entries(globals)) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  const el = dom.window.document.getElementById('root')!;
  const flush = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };
  const click = async (sel: string) => {
    const b = el.querySelector(sel);
    assert.ok(b, `element ${sel} should exist`);
    await act(async () => { (b as HTMLElement).click(); });
    await flush(); await flush();
  };
  let rootToUnmount: { unmount: (cb?: () => void) => void } | null = null;
  try {
    const { createRoot } = await import('react-dom/client');
    const { NeedsOkView } = await import('../../components/NeedsOkView');
    const root = createRoot(el);
    rootToUnmount = root;
    await act(async () => { root.render(React.createElement(NeedsOkView, { claims: [preview], activeRole: 'head_of_forensics' })); });
    await flush(); await flush();

    // --- List mode: closed cards only, no evidence/decision split. ---
    const grid = el.querySelector('[data-testid="needs-ok-grid"]');
    assert.ok(grid, 'list mode shows the card grid');
    const cards = [...el.querySelectorAll('button[aria-label^="Open SYN-"]')];
    assert.equal(cards.length, 2, 'one closed card per waiting claim');
    assert.equal(cards[0].getAttribute('aria-label'), 'Open SYN-CLM-002', 'held (red) first, whatever the server order');
    assert.equal(cards[1].getAttribute('aria-label'), 'Open SYN-TL-11');
    assert.match(el.textContent ?? '', /2 waiting · held first, then nearest deadline/, 'one count on the page');
    assert.equal(el.querySelector('[aria-label="Decision panel"]'), null, 'no decision panel in list mode');
    assert.equal(el.querySelector('[aria-label="Evidence"]'), null, 'no evidence panel in list mode');
    const amountSpan = [...cards[0].querySelectorAll('span')].find((s) => (s.textContent ?? '').includes('95'));
    assert.ok(amountSpan, 'the card shows the Rand amount');
    assert.match(amountSpan.className, /whitespace-nowrap/, 'the amount never wraps (R stays with its number)');
    assert.match(cards[0].textContent ?? '', /Due in 1d 2h/, 'the badge shows the actual time remaining');
    assert.match(cards[1].textContent ?? '', /Due in 2h/, 'the amber badge shows its own remaining time');

    // --- Single-claim mode: open SYN-CLM-002. ---
    await click('button[aria-label="Open SYN-CLM-002"]');
    assert.equal(el.querySelector('[data-testid="needs-ok-grid"]'), null, 'the grid hides when a claim is open');
    const back = el.querySelector('[data-testid="needs-ok-back"]');
    assert.ok(back, 'Back control present');
    assert.match(back.textContent ?? '', /Back to Needs Your OK/);
    assert.match(el.textContent ?? '', /1 of 2 waiting/, 'position in the one queue');
    const prev = el.querySelector<HTMLButtonElement>('[data-testid="needs-ok-prev"]');
    const next = el.querySelector<HTMLButtonElement>('[data-testid="needs-ok-next"]');
    assert.ok(prev && next, 'Previous/Next present');
    assert.equal(prev.disabled, true, 'Previous disabled at the head of the queue');
    assert.equal(next.disabled, false);
    assert.ok(el.querySelector('[aria-label="Decision panel"]'), 'the one decision panel shows');
    const banners = el.querySelectorAll('[data-testid="route-verdict"]');
    assert.equal(banners.length, 1, 'exactly ONE verdict banner (no duplicate red boxes)');
    assert.equal(el.querySelector('[data-testid="needs-ok-verdict"]'), null, 'the second banner is gone');
    assert.equal(el.querySelector('[data-testid="red-review"]'), null, 'no competing review box inside the evidence');
    const incomplete = el.querySelector('[data-testid="route-incomplete"]');
    assert.ok(incomplete, 'the not-fully-assessed note is shown');
    assert.equal(banners[0].contains(incomplete), false, '…below the banner, not glued inside it');
    assert.match(incomplete.textContent ?? '', /NOT FULLY ASSESSED/);
    assert.doesNotMatch(el.textContent ?? '', /What happened/, 'the repeated reason block is collapsed');
    assert.match(el.textContent ?? '', /Review deadline .*SAST/, 'the deadline is shown in SAST in the timeline');
    assert.doesNotMatch(el.textContent ?? '', /Decision history/, 'no decision-history table on this screen');
    assert.equal(el.querySelector('.ct-history'), null, 'no decision-history table at the foot of the screen');

    // --- Next: SYN-TL-11 (amber) — still one banner, no review box, no record-payment form. ---
    await click('[data-testid="needs-ok-next"]');
    assert.match(el.textContent ?? '', /2 of 2 waiting/);
    assert.equal(el.querySelectorAll('[data-testid="route-verdict"]').length, 1, 'still exactly one banner');
    assert.equal(el.querySelector('[data-testid="amber-review"]'), null, 'no review box inside the evidence');
    assert.doesNotMatch(el.textContent ?? '', /Record payment/, 'no payment form inside the evidence either');
    const next2 = el.querySelector<HTMLButtonElement>('[data-testid="needs-ok-next"]');
    assert.equal(next2?.disabled, true, 'Next disabled at the end of the queue');

    // --- Back: the grid returns, nothing stays open. ---
    await click('[data-testid="needs-ok-back"]');
    assert.ok(el.querySelector('[data-testid="needs-ok-grid"]'), 'Back returns to the closed-card grid');
    assert.equal(el.querySelector('[aria-label="Decision panel"]'), null, 'no claim stays open');
  } finally {
    // Unmount BEFORE restoring globals: the screen's 30s clock must stop while window exists.
    if (rootToUnmount) { try { await act(async () => rootToUnmount!.unmount()); } catch { /* already unmounted */ } }
    for (const [k, d] of saved) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k];
  }
});
