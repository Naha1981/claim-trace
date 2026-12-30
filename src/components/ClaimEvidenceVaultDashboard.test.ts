import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import type { CheckResult, RouteLight } from '../lib/engine/routing/types';
import { buildQualificationChecklist, type DetailWithTiming } from './ClaimEvidenceVaultDashboard';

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
async function renderDashboard(detail: DetailWithTiming, vaultItems: unknown[] = []) {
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
        vaultItems: vaultItems as never,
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
    assert.ok(v.container.querySelector('[data-testid="cev-doc-proof-delta"]'));
    assert.ok(v.container.querySelector('[data-testid="cev-qualification-checklist"]'));
    for (let i = 1; i <= 16; i++) {
      assert.ok(v.container.querySelector(`[data-testid="cev-checklist-item-${i}"]`), `checklist item ${i}`);
      assert.ok(v.container.querySelector(`[data-testid="cev-checklist-before-${i}"]`), `checklist before ${i}`);
      assert.ok(v.container.querySelector(`[data-testid="cev-checklist-after-${i}"]`), `checklist after ${i}`);
    }
    assert.ok(v.container.querySelector('[data-testid="cev-check-breakdown"]'));
    assert.ok(v.container.querySelector('[data-testid="cev-bottom-row"]'));

    // Clicking Inspect Proof on checklist #5 (H-01) focuses its Before/After proof in the top Document Proof viewer
    const focus5 = v.container.querySelector('[data-testid="cev-checklist-focus-5"]') as HTMLButtonElement;
    assert.ok(focus5);
    await act(async () => focus5.click());
    await flush();
    const focusedBanner = v.container.querySelector('[data-testid="cev-focused-check-banner"]');
    assert.ok(focusedBanner);
    assert.match(focusedBanner?.textContent ?? '', /H-01/);
    assert.match(focusedBanner?.textContent ?? '', /62••••8841/);

    // Filter to Flagged / Inconsistent only, then restore All Checks (16)
    const flaggedFilter = v.container.querySelector('[data-testid="cev-checklist-filter-flagged"]') as HTMLButtonElement;
    await act(async () => flaggedFilter.click());
    await flush();
    assert.ok(v.container.querySelector('[data-testid="cev-checklist-item-4"]'), 'H-02 flagged visible');
    assert.ok(v.container.querySelector('[data-testid="cev-checklist-item-5"]'), 'H-01 flagged visible');
    assert.equal(v.container.querySelector('[data-testid="cev-checklist-item-16"]'), null, 'consistent item hidden when filtered');

    const allFilter = v.container.querySelector('[data-testid="cev-checklist-filter-all"]') as HTMLButtonElement;
    await act(async () => allFilter.click());
    await flush();
    assert.ok(v.container.querySelector('[data-testid="cev-checklist-item-16"]'), 'all 16 restored');

    const dlBtn = v.container.querySelector('[data-testid="cev-final-download-btn"]') as HTMLButtonElement;
    assert.ok(dlBtn);
    await act(async () => dlBtn.click());
    assert.equal(v.getDossierClicks(), 1);
  } finally {
    await v.unmount();
  }
});

test('AMBER claim surfaces specific document discrepancy in Before-and-After,Checklist #2, and strips internal form codes', async () => {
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
      makeCheck({
        rule_id: 'S-09',
        rule_name: 'Bank account holder check (AVS-R)',
        kind: 'soft',
        family: 'bank',
        status: 'source_unavailable',
        simulated: true,
        counted: false,
        detail: 'Bank account verification (AVS-R) is simulated in ClaimTrace.',
      }),
    ],
  );

  const v = await renderDashboard(detail);
  try {
    const text = v.container.textContent ?? '';
    assert.match(text, /AMBER/);
    assert.match(text, /Pay, review after/);
    assert.match(text, /Date of death on the claim form differs by one day from the death notification/);
    assert.match(text, /Before \(Original\):/);
    assert.match(text, /After \(Proof\):/);
    assert.match(text, /1 Discrepancy/);
    const check2After = v.container.querySelector('[data-testid="cev-checklist-after-2"]')?.textContent ?? '';
    assert.match(check2After, /Date of death on the claim form differs by one day/);
    assert.doesNotMatch(text, /\bAVS-R\b|\bBI-1663\b/, 'internal codes stripped from rendered Evidence Vault copy');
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


test('no sealed original: dashboard never claims SHA-256 file custody or an inspection that did not happen', async () => {
  const detail = makeDetail('SYN-TL-02', 'amber', [
    makeCheck({
      rule_id: 'S-01',
      rule_name: 'Document discrepancy on pack',
      kind: 'soft',
      family: 'document',
      status: 'done_flag',
      counted: true,
      detail: 'Date of death on the claim form differs by one day from the death notification.',
    }),
  ]);

  const v = await renderDashboard(detail);
  try {
    const text = v.container.textContent ?? '';
    assert.doesNotMatch(text, /Original bytes preserved with SHA-256 custody/, 'no unproven custody claim without sealed bytes');
    assert.match(text, /No sealed original is on file for this claim/, 'honest no-bytes banner');
    assert.doesNotMatch(text, /record\(s\) hashed/, 'records are not described as hashed files');
    assert.match(text, /Reference fingerprint:/, 'record documents show a reference fingerprint, not a file hash');
    assert.match(text, /hash of the evidence reference, not file bytes; fictional sample pack/, 'fictional pack labelled on the sheet');
    assert.match(text, /No original file bytes are held for this claim, so no PDF or EXIF inspection has been performed/, 'DF-01 after-proof does not invent an inspection');
    const pillar3 = v.container.querySelector('[data-testid="cev-pillar-3"]')?.textContent ?? '';
    assert.match(pillar3, /1 Flag/, 'Authenticity pillar flags the recorded discrepancy, without claiming a byte inspection');
    const item3 = v.container.querySelector('[data-testid="cev-checklist-item-3"]')?.textContent ?? '';
    assert.match(item3, /MISSING INFORMATION/, 'DF-01 is unverified, not passed, when no bytes were inspected');
  } finally {
    await v.unmount();
  }
});

test('sealed original on file: SHA-256 custody is claimed only for the sealed vault record', async () => {
  const detail = makeDetail('CLM-SEALED-1', 'amber', [
    makeCheck({
      rule_id: 'S-01',
      rule_name: 'Document discrepancy on pack',
      kind: 'soft',
      family: 'document',
      status: 'done_flag',
      counted: true,
      detail: 'Date of death on the claim form differs by one day from the death notification.',
    }),
  ]);
  const sealedItem = {
    evidence_id: 'EVD-SEALED-1',
    org_id: 'org-t',
    case_ref: 'CLM-SEALED-1',
    title: 'TR4716 claim form scan',
    content_summary: 'Sealed scan.',
    evidence_tag: 'Verified Fact',
    source_adapter: 'Manual Investigator Upload',
    uploader_id: 'usr_t',
    access_authority: 'Test authority',
    created_at: '2026-12-01T08:00:00.000Z',
    sha256_content: 'a'.repeat(64),
    prev_chain_hash: 'b'.repeat(64),
    chain_hash: 'c'.repeat(64),
    custody_log: [],
    attachment_meta: {
      filename: 'tr4716-scan.pdf',
      byte_size: 20480,
      binary_sha256: 'a'.repeat(64),
      mime_type: 'application/pdf',
      original_filename: 'tr4716-scan.pdf',
      stored_at: '2026-12-01T08:00:00.000Z',
    },
  };

  const v = await renderDashboard(detail, [sealedItem]);
  try {
    const text = v.container.textContent ?? '';
    assert.match(text, /Sealed originals on file for this claim \(1\)/, 'sealed banner when vault holds bytes');
    assert.match(text, /Sealed SHA-256:/, 'sealed document sheet shows the vault file hash');
    assert.match(text, /1 sealed original\(s\) SHA-256 hashed/, 'journey step counts sealed originals only');
    assert.match(text, /Preserved original document SHA-256 custody without modifying source bytes/, 'custody claim backed by a sealed record');
    const pillar3 = v.container.querySelector('[data-testid="cev-pillar-3"]')?.textContent ?? '';
    assert.match(pillar3, /Not inspected/, 'no byte inspection is claimed until the server inspection payload for the sealed file is loaded');
  } finally {
    await v.unmount();
  }
});

test('no recorded investigator finding: Panels 3-4 show NOT SUPPLIED / NOT COMPARED, never invented findings', async () => {
  const detail = makeDetail('CLM-LIVE-9', 'amber', [
    makeCheck({
      rule_id: 'S-01',
      rule_name: 'Document discrepancy on pack',
      kind: 'soft',
      family: 'document',
      status: 'done_flag',
      counted: true,
      detail: 'Date of death on the claim form differs by one day from the death notification.',
    }),
  ]);
  const v = await renderDashboard(detail);
  try {
    const text = v.container.textContent ?? '';
    assert.match(text, /INVESTIGATOR FINDINGS NOT SUPPLIED – COMPARISON NOT AVAILABLE/, 'honest not-supplied banner');
    assert.ok(v.container.querySelector('[data-testid="cev-investigator-not-supplied"]'), 'banner testid present');
    assert.ok(v.container.querySelector('[data-testid="cev-reconcile-not-compared"]'), 'not-compared state present');
    assert.doesNotMatch(text, /Found by both/, 'no fabricated both-found counts');
    assert.doesNotMatch(text, /fictional demo record/, 'demo findings never appear on a live claim');
  } finally {
    await v.unmount();
  }
});

test('synthetic worked example: preloaded demo investigator finding reconciles as BOTH FOUND on S-01', async () => {
  const detail = makeDetail('SYN-TL-02', 'amber', [
    makeCheck({
      rule_id: 'S-01',
      rule_name: 'Document discrepancy on pack',
      kind: 'soft',
      family: 'document',
      status: 'done_flag',
      counted: true,
      detail: 'Date of death on the claim form differs by one day from the death notification.',
    }),
  ], { sample: true });
  const v = await renderDashboard(detail);
  try {
    const text = v.container.textContent ?? '';
    assert.ok(v.container.querySelector('[data-testid="cev-synthetic-banner"]'), 'synthetic worked-example banner shown');
    assert.match(text, /SYNTHETIC DATA – WORKED EXAMPLE/, 'labelled synthetic');
    assert.match(text, /\[fictional demo record\]/, 'demo investigator finding labelled');
    assert.match(text, /BOTH FOUND/, 'reconciles S-01 as found by both');
    assert.ok(v.container.querySelector('[data-testid="cev-reconcile-totals"]'), 'reconciliation totals present');
  } finally {
    await v.unmount();
  }
});

test('PK-01 requires employer Sections G/H only for employer-group policies', () => {
  const base = {
    claimRef: 'SYN-X', light: 'amber' as const, insuredName: 'Test Person', policyRef: 'POL-X',
    commencementDate: null, coverEffective: null, deathDate: '2026-11-20', deathType: 'natural',
    bankMasked: '•••• 1234', phoneMasked: '•••• 5678', beneficiaryLabel: 'Beneficiary',
    parlourLabel: null, certifierLabel: null,
    checks: [], docs: [], vaultForClaim: [], missingItems: [], relatedPolicies: [],
    forensicAlertCount: 0, forensicSummaryLine: '', inspectedFileCount: 0,
    fuzzyCount: 0, narrativeCount: 0, inputsSha256: null,
  };
  const summary = (employer_policy: boolean | null) => ({
    bank_account_masked: null, phone_masked: null, beneficiary_masked: null,
    certifier_ref: null, parlour_name: null, employer_policy,
  });
  const employer = buildQualificationChecklist({ ...base, subjectSummary: summary(true) })[0];
  assert.equal(employer.code, 'PK-01');
  assert.equal(employer.verdictLabel, 'MISSING INFORMATION');
  assert.match(employer.afterProof, /Sections G\/H/);

  const individual = buildQualificationChecklist({ ...base, subjectSummary: summary(false) })[0];
  assert.doesNotMatch(individual.afterProof, /Sections G\/H/);

  const unknown = buildQualificationChecklist({ ...base, subjectSummary: summary(null) })[0];
  assert.doesNotMatch(unknown.afterProof, /Sections G\/H/);
});

test('PK-01 treats interim DHA-1577 proof as a missing final death certificate', () => {
  const items = buildQualificationChecklist({
    claimRef: 'SYN-Y', light: 'amber' as const, insuredName: 'Test Person', policyRef: 'POL-Y',
    commencementDate: null, coverEffective: null, deathDate: '2026-11-20', deathType: 'natural',
    bankMasked: '•••• 1234', phoneMasked: '•••• 5678', beneficiaryLabel: 'Beneficiary',
    parlourLabel: null, certifierLabel: null,
    subjectSummary: {
      bank_account_masked: null, phone_masked: null, beneficiary_masked: null,
      certifier_ref: null, parlour_name: null, employer_policy: false, interim_death_certificate: true,
    },
    checks: [], docs: [], vaultForClaim: [], missingItems: [], relatedPolicies: [],
    forensicAlertCount: 0, forensicSummaryLine: '', inspectedFileCount: 0,
    fuzzyCount: 0, narrativeCount: 0, inputsSha256: null,
  });
  assert.equal(items[0].code, 'PK-01');
  assert.match(items[0].afterProof, /interim DHA-1577/);
});
