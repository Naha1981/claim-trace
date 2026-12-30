// Regression guard (30 Dec 2026 live report): the imported-record withdrawal control exists
// in the v2 claims table (expanded row) and in the case workspace — the surfaces insurers
// actually work on — for the roles the route allows, and nowhere it should be hidden from.
// If either mount disappears, this test fails. SYNTHETIC DATA only.
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { createRoot } from 'react-dom/client';
import type { ClaimPreviewRecord, ConsentPolicyInput, RoleId } from '../engine/types';

const dom = new JSDOM('<body></body>', { url: 'https://claimtrace.example.test/claims' });
for (const [k, v] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  localStorage: dom.window.localStorage,
  sessionStorage: dom.window.sessionStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
}

const importedClaim = (o: Partial<ClaimPreviewRecord> = {}): ClaimPreviewRecord => ({
  claim_id: 'QA-REM-1',
  policy_ref: 'POL-REM-1',
  deceased_alias: 'Fictional Life A',
  parlour_name: 'Fictional Parlour',
  claim_amount: 45000,
  claim_date: '2026-12-01',
  status: 'UPLOADED_SAMPLE',
  sample_book: false,
  submitted_at: '2026-12-01T08:00:00.000Z',
  routing_source: { source_file: 'bad-cover.csv' },
  ...o,
} as ClaimPreviewRecord);

const sampleClaim = (): ClaimPreviewRecord =>
  importedClaim({ claim_id: 'QA-SAMPLE-1', policy_ref: 'POL-SAMPLE-1', status: 'SAMPLE_BOOK', sample_book: true, routing_source: undefined });

const consentPolicies: ConsentPolicyInput[] = [
  { policy_id: 'POL-REM-1', contact_source: 'Claims file import' } as ConsentPolicyInput,
];

function sessionAs(role: string) {
  dom.window.localStorage.clear();
  dom.window.localStorage.setItem('nahashield-auth-session', JSON.stringify({
    token: 'test-token', userId: 'usr_test', email: 't@example.test', name: 'Test Person', role,
    expiresAt: Date.now() + 3_600_000,
  }));
}

const flush = async () => {
  for (let i = 0; i < 5; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  }
};

const routingRow = (claimRef: string, policyRef: string) => ({
  claim_ref: claimRef,
  policy_ref: policyRef,
  amount_cents: 4_500_000,
  source: 'claim_book',
  light: 'amber',
  display: { word: 'AMBER', meaning: 'amber', action: 'amber' },
  line: 'Test routing summary',
  completeness: 'complete',
  recommended_route: 'post_payment_review',
  also_check_data: false,
  counted_hard: [],
  counted_soft: ['S-01'],
  catalogue_version: 1,
  assessed_at: '2026-12-01T09:00:00.000Z',
  human_review_status: 'none',
  review_id: null,
  review_kind: null,
  payment_status: 'not_recorded',
  paid_at: null,
  insured_name: 'Fictional Life A',
});

const overview = (claims: ClaimPreviewRecord[]) => ({
  synthetic: true,
  label: 'sample',
  catalogue: { catalogue_id: 'sa-funeral-v1', version: 1, effective_date: '2026-01-01' },
  metrics: {
    total: claims.length,
    counts: { red: 0, amber: claims.length, green: 0, not_assessed: 0 },
    value_cents: { red: 0, amber: claims.length * 4_500_000, green: 0, not_assessed: 0 },
    percent: { red: 0, amber: 100, green: 0, not_assessed: 0 },
    red_awaiting_review: 0, red_median_review_minutes: null, amber_outstanding: 0, amber_completed: 0,
    reviewer_outcomes: {}, red_cleared: 0, red_disposed: 0, red_cleared_rate: null,
    confirmed_irregularities: 0, irregularities: 0,
    paid_without_intervention: 0, suspected_exposure_cents: 0,
    confirmed_savings_cents: null, money_note: 'test',
  },
  claims: claims.map((c) => routingRow(c.claim_id, c.policy_ref)),
  reviews: [],
  permissions: { red_clear: false, red_act: false, amber_act: false, record_payment: false, change_rules: false },
});

const detail = (claimRef: string, policyRef: string) => ({
  claim: {
    ...routingRow(claimRef, policyRef),
    human_review_status: 'none',
    review_id: null,
    review_kind: null,
  },
  assessment: {
    assessment_id: `asmt_${claimRef}`,
    assessed_at: '2026-12-01T09:00:00.000Z',
    claim_ref: claimRef,
    policy_ref: policyRef,
    amount_cents: 4_500_000,
    light: 'amber',
    completeness: 'complete',
    recommended_route: 'post_payment_review',
    also_check_data: false,
    checks: [],
    counted_hard: [],
    counted_soft: [],
    catalogue_id: 'sa-funeral-v1',
    catalogue_version: 1,
    inputs_sha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    engine: 'deterministic_rules',
    synthetic: true,
  },
  timing: {
    commencement_date: { value: '2026-06-01', source: 'insurer_record' },
    cover_effective_date: { value: '2026-12-01', source: 'insurer_record' },
    death_date: { value: '2026-10-15', source: 'insurer_record' },
    death_type: { value: 'natural', source: 'insurer_record' },
  },
  subject_summary: {
    bank_account_masked: '62••••8841',
    phone_masked: '08••••2290',
    beneficiary_masked: 'BE••••0192',
    certifier_ref: 'PRAC-441',
    parlour_name: 'Fictional Parlour',
  },
  history: [],
  reviews: [],
  payment: null,
  audit: [],
});

async function withFetchStub(claims: ClaimPreviewRecord[], fn: () => Promise<void>) {
  const prev = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const s = String(url);
    if (s.includes('/api/v1/claim-routing/overview')) {
      return new Response(JSON.stringify(overview(claims)), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const m = s.match(/\/api\/v1\/claim-routing\/claims\/([^/?#]+)/);
    if (m) {
      const ref = decodeURIComponent(m[1]!);
      const claim = claims.find((c) => c.claim_id === ref);
      if (claim) return new Response(JSON.stringify(detail(ref, claim.policy_ref)), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: 'not stubbed' }), { status: 404, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try { await fn(); } finally { globalThis.fetch = prev; }
}

async function render(el: React.ReactNode) {
  const container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(el); });
  await flush();
  return {
    container,
    unmount: async () => { await act(async () => root.unmount()); container.remove(); },
  };
}

test('v2 claims table: the withdrawal control renders for an imported claim in the expanded row (deep-link opens it)', async () => {
  const { ClaimsScreen } = await import('../../components/v2/ClaimsScreen');
  sessionAs('investigator');
  await withFetchStub([importedClaim()], async () => {
    const v = await render(React.createElement(ClaimsScreen, {
      claims: [importedClaim()], search: '?claim=QA-REM-1', onNavigate: () => {}, activeRole: 'investigator' as RoleId, consentPolicies,
    }));
    try {
      const btn = v.container.querySelector('[data-testid="remove-imported-claim-btn"]');
      assert.ok(btn, 'Remove this imported claim button must be in the v2 claims table');
      assert.match(btn!.textContent ?? '', /Remove this imported claim/);
    } finally { await v.unmount(); }
  });
});

test('v2 claims table: no withdrawal control for a sample-book claim, and none for a refused role', async () => {
  const { ClaimsScreen } = await import('../../components/v2/ClaimsScreen');
  sessionAs('investigator');
  await withFetchStub([sampleClaim()], async () => {
    const v = await render(React.createElement(ClaimsScreen, {
      claims: [sampleClaim()], search: '?claim=QA-SAMPLE-1', onNavigate: () => {}, activeRole: 'investigator' as RoleId, consentPolicies,
    }));
    try {
      assert.equal(v.container.querySelector('[data-testid="remove-imported-claim"]'), null, 'sample-book claim offers no withdrawal');
    } finally { await v.unmount(); }
  });
  sessionAs('assessor');
  await withFetchStub([importedClaim()], async () => {
    const v = await render(React.createElement(ClaimsScreen, {
      claims: [importedClaim()], search: '?claim=QA-REM-1', onNavigate: () => {}, activeRole: 'assessor' as RoleId, consentPolicies,
    }));
    try {
      assert.equal(v.container.querySelector('[data-testid="remove-imported-claim"]'), null, 'assessor (refused by the route) sees no withdrawal control');
    } finally { await v.unmount(); }
  });
});

test('case workspace: the withdrawal control renders for the open imported claim, and not for a sample claim', async () => {
  const { WorkspaceScreen } = await import('../../components/v2/WorkspaceScreen');
  sessionAs('investigator');
  await withFetchStub([importedClaim()], async () => {
    const v = await render(React.createElement(WorkspaceScreen, {
      claimRef: 'QA-REM-1', claims: [importedClaim()], onNavigate: () => {}, demo: false, activeRole: 'investigator' as RoleId, consentPolicies,
    }));
    try {
      assert.ok(v.container.querySelector('[data-testid="v2-claim-banner"]'), 'workspace loaded');
      assert.ok(v.container.querySelector('[data-testid="remove-imported-claim-btn"]'), 'Remove this imported claim must be in the case workspace');
    } finally { await v.unmount(); }
  });
  await withFetchStub([sampleClaim()], async () => {
    const v = await render(React.createElement(WorkspaceScreen, {
      claimRef: 'QA-SAMPLE-1', claims: [sampleClaim()], onNavigate: () => {}, demo: false, activeRole: 'investigator' as RoleId, consentPolicies,
    }));
    try {
      assert.ok(v.container.querySelector('[data-testid="v2-claim-banner"]'), 'workspace loaded for sample claim');
      assert.equal(v.container.querySelector('[data-testid="remove-imported-claim"]'), null, 'sample-book claim offers no withdrawal in the workspace');
    } finally { await v.unmount(); }
  });
});
