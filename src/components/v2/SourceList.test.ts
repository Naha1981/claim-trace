import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { SourceList } from './SourceList';
import type { RoutingDetail } from '../../lib/routing/useClaimRouting';

const detail = (): RoutingDetail => ({
  claim: {
    claim_ref: 'CLM-1', policy_ref: 'POL-9', amount_cents: 900_000, source: 'claim_book', light: 'red',
    display: {} as never, line: '', completeness: 'not_fully_assessed', recommended_route: 'pre_payout_review',
    also_check_data: true, counted_hard: ['H-01'], counted_soft: [], catalogue_version: 1,
    assessed_at: '2026-12-19T14:00:00Z', human_review_status: 'none', review_id: null, review_kind: null,
    payment_status: 'not_recorded', paid_at: null,
  },
  assessment: {
    claim_ref: 'CLM-1', policy_ref: 'POL-9', amount_cents: 900_000, light: 'red', completeness: 'not_fully_assessed',
    recommended_route: 'pre_payout_review', also_check_data: true,
    checks: [
      {
        rule_id: 'H-01', rule_name: 'Shared bank account, phone or beneficiary across policies', kind: 'hard',
        family: 'shared_details', status: 'done_flag', counted: true,
        detail: 'Bank account SYN-ACC-9201 is on policy POL-BOOK-201 with no verified relationship.',
        evidence: [
          { ref: 'claim:CLM-1/bank-details', label: 'Bank details on the claim' },
          { ref: 'policy-book:POL-BOOK-201', label: 'Policy book entry' },
        ],
        related_policies: ['POL-BOOK-201'], missing: [], simulated: false, exemption_applied: null,
        not_counted_reason: null, required_verification: 'Ask the claimant for the relationship.',
      },
      {
        rule_id: 'S-09', rule_name: 'Bank account holder check (AVS-R)', kind: 'soft', family: 'bank_verification',
        status: 'source_unavailable', counted: false,
        detail: 'The bank check is simulated on this server, so its result is not counted.',
        evidence: [], related_policies: [], missing: ['Bank account holder result'], simulated: true,
        exemption_applied: null, not_counted_reason: 'Simulated result never counts.', required_verification: null,
      },
      {
        rule_id: 'S-01', rule_name: 'Document inconsistency', kind: 'soft', family: 'documents', status: 'done_no_flag',
        counted: false, detail: 'No two documents disagree.', evidence: [], related_policies: [], missing: [],
        simulated: false, exemption_applied: null, not_counted_reason: null, required_verification: null,
      },
    ],
    counted_hard: ['H-01'], counted_soft: [], catalogue_id: 'ct-routing-synthetic', catalogue_version: 1,
    inputs_sha256: 'f'.repeat(64), engine: 'deterministic_rules', synthetic: true,
    assessment_id: 'asmt-1', assessed_at: '2026-12-19T14:00:00Z',
  },
  sample: true,
  documents: [
    {
      doc_id: 'DOC-1', title: 'Bank statement less than 3 months old', kind: 'bank_stmt', discrepancy: null,
      evidence_ref: 'claim-documents:CLM-1#documents/DOC-1',
    },
    {
      doc_id: 'DOC-2', title: 'Safrican TR4716 claim form, completed and signed', kind: 'tr4716',
      discrepancy: 'Date of death differs by one day', evidence_ref: 'claim-documents:CLM-1#documents/DOC-2',
    },
  ],
  evidence_index: [], history: [], reviews: [], payment: null, audit: [],
});

async function setup(loadDetail: (ref: string) => Promise<RoutingDetail>, onNavigate: (route: string) => void = () => {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://example.test' });
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const [k, v] of Object.entries({
    window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
    localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  const { createRoot } = await import('react-dom/client');
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(SourceList, { claimId: 'CLM-1', onNavigate, loadDetail }));
  });
  await act(async () => {});
  return {
    dom, container, text: () => container.textContent ?? '',
    close: async () => {
      await act(async () => root.unmount());
      dom.window.close();
      for (const [k, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, k, descriptor);
        else Reflect.deleteProperty(globalThis, k);
      }
    },
  };
}

test('preview source list shows documents, checks, evidence, missing items and the assessment fingerprint', async () => {
  const routes: string[] = [];
  const f = await setup(async () => detail(), (r) => routes.push(r));
  try {
    const text = f.text();
    assert.match(text, /Sources for CLM-1/);
    assert.match(text, /Documents on file \(2\)/);
    assert.match(text, /Bank statement less than 3 months old/);
    assert.match(text, /source check not connected/);
    assert.match(text, /Discrepancy: Date of death differs by one day/);
    assert.match(text, /Checks and cited evidence \(3\)/);
    assert.match(text, /H-01 · Shared bank account/);
    assert.match(text, /Evidence cited: Bank details on the claim \(claim:CLM-1\/bank-details\)/);
    assert.match(text, /Simulated source — not verified against a live source/);
    assert.match(text, /Still missing: Bank account holder result/);
    assert.match(text, /Assessment record/);
    assert.match(text, new RegExp('f'.repeat(64)));
    assert.match(text, /Nothing in this list was verified against a live external source/);

    const button = [...f.container.querySelectorAll('button')].find((b) => b.textContent?.includes('Open the full claim workspace'));
    assert.ok(button);
    await act(async () => { button.dispatchEvent(new f.dom.window.MouseEvent('click', { bubbles: true })); });
    assert.deepEqual(routes, ['/case-workspace?claim=CLM-1']);
  } finally { await f.close(); }
});

test('a failed detail load is explicit and retry can recover the list', async () => {
  let calls = 0;
  const f = await setup(async () => {
    calls++;
    if (calls === 1) throw Error('Sign in to see claim routing.');
    return detail();
  });
  try {
    assert.match(f.text(), /could not be loaded yet\. Sign in to see claim routing\./);
    const button = [...f.container.querySelectorAll('button')].find((b) => b.textContent?.includes('Try again'));
    assert.ok(button);
    await act(async () => { button.dispatchEvent(new f.dom.window.MouseEvent('click', { bubbles: true })); });
    await act(async () => {});
    assert.equal(calls, 2);
    assert.match(f.text(), /Documents on file \(2\)/);
  } finally { await f.close(); }
});

test('a detail for another claim is refused rather than listed under this claim', async () => {
  const other = detail();
  other.assessment = { ...other.assessment, claim_ref: 'CLM-OTHER' };
  const f = await setup(async () => other);
  try {
    assert.match(f.text(), /returned was for CLM-OTHER, not CLM-1/);
    assert.doesNotMatch(f.text(), /Documents on file/);
  } finally { await f.close(); }
});
