import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import type { CheckResult, RouteLight } from '../lib/engine/routing/types';
import type { DetailWithTiming } from './ClaimEvidenceVaultDashboard';

const dom = new JSDOM('<body></body>', { url: 'https://claimtrace.example.test/case-workspace' });
const fakeFetch = async (url: string) => {
  if (String(url).includes('/api/v1/claim-routing/overview')) {
    return new Response(JSON.stringify({ synthetic: true, claims: [], reviews: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  return new Response(JSON.stringify({ error: 'not stubbed' }), {
    status: 404,
    headers: { 'content-type': 'application/json' },
  });
};

for (const [k, v] of Object.entries({
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  localStorage: dom.window.localStorage,
  sessionStorage: dom.window.sessionStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
  fetch: fakeFetch,
})) {
  Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
}

const flush = async () => {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

function makeCheck(overrides: Partial<CheckResult>): CheckResult {
  return {
    rule_id: 'S-01',
    rule_name: 'Document pack check',
    kind: 'soft',
    family: 'document',
    status: 'done_no_flag',
    counted: false,
    detail: 'All attached documents consistent.',
    evidence: [],
    related_policies: [],
    missing: [],
    simulated: false,
    exemption_applied: null,
    not_counted_reason: null,
    required_verification: null,
    ...overrides,
  };
}

function makeDetail(
  claimRef: string,
  light: RouteLight,
  checks: CheckResult[],
  opts: Partial<DetailWithTiming> = {},
): DetailWithTiming {
  const countedHard = checks.filter((c) => c.kind === 'hard' && c.counted).map((c) => c.rule_id);
  const countedSoft = checks.filter((c) => c.kind === 'soft' && c.counted).map((c) => c.rule_id);
  return {
    claim: {
      claim_ref: claimRef,
      policy_ref: `POL-${claimRef}`,
      amount_cents: 2_500_000,
      source: 'claim_book',
      insured_name: `Insured ${claimRef}`,
      light,
      display: {
        word: light.toUpperCase(),
        meaning: light,
        action: light,
      } as never,
      line: 'Test routing summary',
      completeness: light === 'not_assessed' ? 'not_fully_assessed' : 'complete',
      recommended_route:
        light === 'red'
          ? 'pre_payout_review'
          : light === 'amber'
            ? 'post_payment_review'
            : light === 'green'
              ? 'normal_process'
              : 'check_data',
      also_check_data: false,
      counted_hard: countedHard,
      counted_soft: countedSoft,
      catalogue_version: 1,
      assessed_at: '2026-11-28T10:00:00.000Z',
      human_review_status: 'none',
      review_id: null,
      review_kind: null,
      payment_status: 'not_recorded',
      paid_at: null,
    },
    assessment: {
      assessment_id: `asmt_${claimRef}`,
      assessed_at: '2026-11-28T10:00:00.000Z',
      claim_ref: claimRef,
      policy_ref: `POL-${claimRef}`,
      amount_cents: 2_500_000,
      light,
      completeness: light === 'not_assessed' ? 'not_fully_assessed' : 'complete',
      recommended_route:
        light === 'red'
          ? 'pre_payout_review'
          : light === 'amber'
            ? 'post_payment_review'
            : light === 'green'
              ? 'normal_process'
              : 'check_data',
      also_check_data: false,
      checks,
      counted_hard: countedHard,
      counted_soft: countedSoft,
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
      parlour_name: 'Ubuntu Memorial Services',
    },
    history: [],
    reviews: [],
    payment: null,
    audit: [
      {
        audit_id: 'aud_1',
        actor_id: 'sys',
        actor_role: 'system',
        action: 'routing.assessed',
        details: {},
        at: '2026-11-28T10:00:00.000Z',
      },
    ],
    ...opts,
  };
}

let mountSeq = 0;
async function renderDashboard(detail: DetailWithTiming) {
  const { ClaimEvidenceVaultDashboard } = await import('./ClaimEvidenceVaultDashboard');
  const { createRoot } = await import('react-dom/client');
  const container = dom.window.document.createElement('div');
  container.id = `cev-test-${mountSeq++}`;
  dom.window.document.body.appendChild(container);
  const root = createRoot(container);
  let dossierClicks = 0;
  await act(async () => {
    root.render(
      React.createElement(ClaimEvidenceVaultDashboard, {
        claimRef: detail.claim.claim_ref,
        detail,
        onOpenDossier: () => {
          dossierClicks += 1;
        },
      }),
    );
  });
  await flush();
  return {
    container,
    getDossierClicks: () => dossierClicks,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

test('RED claim renders Before-and-After workbench, 8 forensic pillars, cross-claim network, and dossier trigger', async () => {
  const detail = makeDetail('CLM-RED-101', 'red', [
    makeCheck({
      rule_id: 'H-01',
      rule_name: 'Shared payout bank account across unrelated policies',
      kind: 'hard',
      family: 'syndicate',
      status: 'done_flag',
      counted: true,
      detail: 'Bank account 62••••8841 appears on 3 unrelated funeral policies.',
      related_policies: ['POL-771', 'POL-882'],
      evidence: [{ ref: 'bank:628841', label: 'Payout bank account' }],
    }),
    makeCheck({
      rule_id: 'H-02',
      rule_name: 'Death within waiting period',
      kind: 'hard',
      family: 'timing',
      status: 'done_flag',
      counted: true,
      detail: 'Natural death recorded before waiting-period cover effective date.',
    }),
  ]);

  const v = await renderDashboard(detail);
  try {
    const text = v.container.textContent ?? '';
    assert.match(text, /CLM-RED-101/);
    assert.match(text, /RED/);
    assert.match(text, /Hold for human review/);
    assert.match(text, /62••••8841/);
    assert.match(text, /POL-771, POL-882/);

    for (let i = 1; i <= 8; i++) {
      assert.ok(v.container.querySelector(`[data-testid="cev-pillar-${i}"]`), `pillar ${i} button`);
      assert.ok(v.container.querySelector(`[data-testid="cev-card-${i}"]`), `forensic card ${i}`);
    }
    assert.ok(v.container.querySelector('[data-testid="cev-before-after"]'));
    assert.ok(v.container.querySelector('[data-testid="cev-check-breakdown"]'));
    assert.ok(v.container.querySelector('[data-testid="cev-bottom-row"]'));

    const dlBtn = v.container.querySelector('[data-testid="cev-final-download-btn"]') as HTMLButtonElement;
    assert.ok(dlBtn);
    await act(async () => dlBtn.click());
    assert.equal(v.getDossierClicks(), 1);
  } finally {
    await v.unmount();
  }
});

test('AMBER claim surfaces specific document discrepancy in Before-and-After and Card 2', async () => {
  const detail = makeDetail(
    'SYN-TL-02',
    'amber',
    [
      makeCheck({
        rule_id: 'S-01',
        rule_name: 'Document discrepancy on pack',
        kind: 'soft',
        family: 'document',
        status: 'done_flag',
        counted: true,
        detail: 'Date of death on the claim form differs by one day from the death notification.',
      }),
    ],
  );

  const v = await renderDashboard(detail);
  try {
    const text = v.container.textContent ?? '';
    assert.match(text, /AMBER/);
    assert.match(text, /Pay, review after/);
    assert.match(text, /Date of death on the claim form differs by one day from the death notification/);
    assert.match(text, /1 Discrepancy/);
  } finally {
    await v.unmount();
  }
});

test('GREEN imported claim renders clean internal check pass with zero synthetic literals or banned words', async () => {
  const detail = makeDetail('CR-IMP-001', 'green', [
    makeCheck({ rule_id: 'H-01', kind: 'hard', status: 'done_no_flag', counted: false }),
    makeCheck({ rule_id: 'S-07', kind: 'soft', status: 'source_unavailable', simulated: true, counted: false }),
  ]);

  const v = await renderDashboard(detail);
  try {
    const text = v.container.textContent ?? '';
    assert.match(text, /CR-IMP-001/);
    assert.match(text, /GREEN/);
    assert.match(text, /Normal processing/);
    assert.match(text, /Live DHA not connected/);
    assert.doesNotMatch(text, /SYN-|Dlamini|Ndlovu|fraud-free|\bsafe\b|auto-decline|forged/i);
  } finally {
    await v.unmount();
  }
});

test('NOT ASSESSED claim lists missing required pack items instead of guessing Green or Red', async () => {
  const detail = makeDetail('CR-IMP-005', 'not_assessed', [
    makeCheck({
      rule_id: 'S-01',
      status: 'info_missing',
      counted: false,
      missing: ['Death certificate', 'Bank confirmation letter'],
      detail: 'Cannot complete document check without death certificate and bank confirmation.',
    }),
  ]);

  const v = await renderDashboard(detail);
  try {
    const text = v.container.textContent ?? '';
    assert.match(text, /NOT ASSESSED/);
    assert.match(text, /Get missing info/);
    assert.match(text, /Death certificate/);
    assert.match(text, /Bank confirmation letter/);
  } finally {
    await v.unmount();
  }
});

test('WorkspaceScreen mounts 8-pillar strip on Case overview and opens full Evidence Vault Dashboard for all 4 lights', async () => {
  const { WorkspaceScreen } = await import('./v2/WorkspaceScreen');
  const { createRoot } = await import('react-dom/client');

  const detailsByRef: Record<string, DetailWithTiming> = {
    'WS-RED': makeDetail('WS-RED', 'red', [
      makeCheck({ rule_id: 'H-02', rule_name: 'Waiting period death', kind: 'hard', status: 'done_flag', counted: true }),
    ]),
    'WS-AMBER': makeDetail('WS-AMBER', 'amber', [
      makeCheck({ rule_id: 'S-01', rule_name: 'Document discrepancy', kind: 'soft', status: 'done_flag', counted: true }),
    ]),
    'WS-GREEN': makeDetail('WS-GREEN', 'green', [
      makeCheck({ rule_id: 'H-01', kind: 'hard', status: 'done_no_flag', counted: false }),
    ]),
    'WS-GREY': makeDetail('WS-GREY', 'not_assessed', [
      makeCheck({ rule_id: 'S-01', status: 'info_missing', missing: ['Death certificate'] }),
    ]),
  };

  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const s = String(url);
    for (const [ref, d] of Object.entries(detailsByRef)) {
      if (s.includes(`/api/v1/claim-routing/claims/${ref}`)) {
        return new Response(JSON.stringify(d), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
    }
    return prevFetch(url as never);
  }) as typeof fetch;

  try {
    for (const [ref, expectedLight] of [
      ['WS-RED', 'red'],
      ['WS-AMBER', 'amber'],
      ['WS-GREEN', 'green'],
      ['WS-GREY', 'not_assessed'],
    ] as const) {
      const container = dom.window.document.createElement('div');
      dom.window.document.body.appendChild(container);
      const root = createRoot(container);
      try {
        await act(async () => {
          root.render(
            React.createElement(WorkspaceScreen, {
              claimRef: ref,
              claims: [],
              onNavigate: () => {},
              demo: false,
            }),
          );
        });
        await flush();

        const banner = container.querySelector('[data-testid="v2-claim-banner"]');
        assert.ok(banner, `${ref} banner rendered`);
        assert.equal(banner?.getAttribute('data-light'), expectedLight);

        const strip = container.querySelector('[data-testid="v2-forensic-pillar-strip"]');
        assert.ok(strip, `${ref} 8-pillar strip visible on Case overview`);

        const openBtn = container.querySelector('[data-testid="v2-open-evidence-vault"]') as HTMLButtonElement;
        assert.ok(openBtn, `${ref} Open Evidence Vault button present`);
        await act(async () => openBtn.click());
        await flush();

        const dash = container.querySelector('[data-testid="claim-evidence-vault-dashboard"]');
        assert.ok(dash, `${ref} full Evidence Vault Dashboard opened`);
        assert.equal(dash?.getAttribute('data-light'), expectedLight);
      } finally {
        await act(async () => root.unmount());
        container.remove();
      }
    }
  } finally {
    globalThis.fetch = prevFetch;
  }
});

