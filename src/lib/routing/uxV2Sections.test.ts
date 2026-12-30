// SYNTHETIC DATA, no real people. UX v2 section screens (Recoveries, Savings ledger, Consent review,
// Audit controls, AI workforce), the Watchful Eye strip and dark mode. The figures must be added up
// from the organisation's own records, an empty organisation must show zeros and plain empty states,
// and no sample figure may appear for a real organisation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AuditLogRecord, ClaimAgentProposalRecord, ClaimAgentRunRecord, ConsentPolicyInput, LedgerEntryInput, RecoveryCaseInput } from '../engine/types';
import { aiModel, auditActionRows, auditDetailText, auditFamily, auditFilterRows, auditModel, auditWords, consentModel, recoveriesModel, savingsModel, zar } from '../../components/v2/sectionModel';
import { AiWorkforceLead, AttributionPanel, AuditLead, ConsentLead, RecoveriesLead, SavingsLead } from '../../components/v2/SectionScreens';
import { DEMO_ONLY_LITERALS, demoLiteralsIn } from '../../components/v2/model';
import { SYNTHETIC_LEDGER_ENTRIES } from '../../../db/seeds/syntheticData';
import { applyTheme, readTheme } from '../../components/v2/theme';
import { V2_NAV } from '../../components/v2/nav';

const recovery = (o: Partial<RecoveryCaseInput>): RecoveryCaseInput => ({
  case_id: 'RC-T-1', policy_ref: 'POL-T-1', claim_ref: 'SYN-T-1', defendant_alias: 'Person A', payout_date: '2026-06-01', original_payout: 40_000,
  fraud_basis: 'Test basis', title_type: 'Full title', primary_residence: false, est_sale_proceeds: 100_000, senior_bonds: 10_000,
  municipal_arrears: 0, legal_costs: 5_000, employment: 'Formal', ring_flag: false, ...o,
} as RecoveryCaseInput);
const ledger = (o: Partial<LedgerEntryInput>): LedgerEntryInput => ({
  entry_id: 'LE-T-1', case_ref: 'SYN-T-1', basis: 'Live', event_type: 'Claim repudiated', description: 'Test line', amount_at_stake: 30_000,
  legal_costs: 1_000, flagged_before_payout: true, existing_controls_flagged: false, human_confirmed: true, bank_reconciled: false,
  forensics_signoff: true, finance_signoff: true, cleared_fp: false, review_hours: 2, event_date: '2026-11-01', ...o,
} as LedgerEntryInput);
const policy = (o: Partial<ConsentPolicyInput>): ConsentPolicyInput => ({
  policy_id: 'POL-C-1', product_type: 'Funeral', proposer_alias: 'Person B', assured_alias: 'Person C', payer_alias: 'Person B',
  proposer_ne_assured: true, payer_ne_assured: true, cover_amount: 50_000, accidental_multiplier: 1, cover_increase_12m: false,
  unrelated_lives_same_payer: 0, beneficiary_relationship: 'Non-immediate', independent_contact_on_file: false, contact_source: 'Proposer',
  consent_record_exists: false, consent_via_independent_channel: false, preferred_language: 'English', duress_alert: false, ...o,
} as ConsentPolicyInput);
const audit = (o: Partial<AuditLogRecord>): AuditLogRecord => ({
  audit_id: 'a1', org_id: 'org-t', actor_role: 'claims_manager', actor_id: 'usr_t1', action: 'decision.recorded', object_type: 'claim', object_id: 'SYN-T-1', details: {}, created_at: '2026-11-28T10:00:00.000Z', ...o,
} as AuditLogRecord);
const go = () => {};

test('the rand format matches the designs and never prints NaN', () => {
  assert.equal(zar(1_248_000), 'R 1 248 000');
  assert.equal(zar(-2500.4), '−R 2 500');
  assert.equal(zar(Number.NaN), 'R 0');
});

test('an empty organisation shows zeros and plain empty states on every section screen, with no sample figures', () => {
  const html = [
    renderToStaticMarkup(React.createElement(RecoveriesLead, { cases: [], entries: [], demo: false, onNavigate: go })),
    renderToStaticMarkup(React.createElement(SavingsLead, { cases: [], entries: [], demo: false, onNavigate: go })),
    renderToStaticMarkup(React.createElement(ConsentLead, { policies: [], demo: false })),
    renderToStaticMarkup(React.createElement(AuditLead, { log: [] })),
    renderToStaticMarkup(React.createElement(AiWorkforceLead, { runs: [], proposals: [], onNavigate: go })),
  ].join('\n');
  for (const id of ['v2-rec-empty', 'v2-sav-empty', 'v2-con-empty', 'v2-aud-empty']) assert.match(html, new RegExp(`data-testid="${id}"`), id);
  assert.deepEqual(demoLiteralsIn(html), []);
  assert.doesNotMatch(html, /Synthetic Preview/, 'the sample label is only for demo workspaces');
  assert.doesNotMatch(html, /NaN|undefined/);
});

test('insurer-mode Savings and Attribution screens never show the demo book figures (A 689 000, B 100 750, C 185 000, fee 118 463)', () => {
  // P2-4: the app feeds these screens from /api/state's ledger_entries (App.tsx);
  // in insurer mode that list is the insurer's own — empty until it imports one —
  // and the demo preview gate is off, so an empty organisation must render zeros
  // with none of the locked demo figures anywhere in the markup.
  const html = [
    renderToStaticMarkup(React.createElement(SavingsLead, { cases: [], entries: [], demo: false, onNavigate: go })),
    renderToStaticMarkup(React.createElement(AttributionPanel, { entries: [], net: 0 })),
  ].join('\n');
  for (const figure of ['R 689 000', 'R 100 750', 'R 185 000', 'R 118 463']) {
    assert.ok((DEMO_ONLY_LITERALS as readonly string[]).includes(figure), `${figure} must be in the demo-literal guard list`);
    assert.ok(!html.includes(figure), `the insurer screen must never print the demo figure ${figure}`);
  }
  assert.deepEqual(demoLiteralsIn(html), []);
  assert.match(html, /R 0/, 'an empty organisation sees zeros, not a sample total');

  // Calibration: the guard does fire when the synthetic book reaches these
  // screens, so any future wiring regression is caught by a render assertion.
  const leaked = renderToStaticMarkup(React.createElement(AttributionPanel, { entries: SYNTHETIC_LEDGER_ENTRIES, net: 0 }));
  const found = demoLiteralsIn(leaked);
  for (const figure of ['R 689 000', 'R 100 750', 'R 185 000', 'R 118 463']) {
    assert.ok(found.includes(figure), `the guard must detect ${figure} in the demo book`);
  }
});

test('the sample label appears only when the workspace is the demo', () => {
  const html = renderToStaticMarkup(React.createElement(SavingsLead, { cases: [], entries: [ledger({})], demo: true, onNavigate: go }));
  assert.match(html, /Synthetic Preview/);
});

test('recoveries add up the organisation’s own cases and count cash only when bank-matched', () => {
  const m = recoveriesModel([recovery({}), recovery({ case_id: 'RC-T-2', original_payout: 10_000, title_type: 'None' as RecoveryCaseInput['title_type'] })], [ledger({ bank_reconciled: false })]);
  assert.equal(m.cases, 2);
  assert.equal(m.paid_out, 50_000);
  assert.equal(m.rows[0]!.case_id, 'RC-T-1', 'largest realistic recovery first');
  assert.equal(m.cash_reconciled, 0, 'an unmatched line is never cash');
});

test('the savings net equals protected + saved − review cost − legal cost, and backtest lines never count as cash', () => {
  const m = savingsModel([ledger({}), ledger({ entry_id: 'LE-T-2', basis: 'Backtest', event_date: '2026-10-01' })], []);
  assert.equal(m.live_count, 1);
  assert.equal(m.backtest_count, 1);
  assert.ok(Math.abs(m.net - (m.protected_live + m.saved - m.review_cost - m.legal)) < 0.01);
  assert.equal(m.rows[0]!.entry_id, 'LE-T-1', 'newest line first');
});

test('consent review puts duress and gaps first and says so in words, not colour alone', () => {
  const m = consentModel([
    policy({ policy_id: 'POL-OK', proposer_ne_assured: false, payer_ne_assured: false, consent_record_exists: true, consent_via_independent_channel: true, independent_contact_on_file: true, beneficiary_relationship: 'Spouse / Child' }),
    policy({ policy_id: 'POL-DURESS', duress_alert: true }),
    policy({ policy_id: 'POL-GAP' }),
  ]);
  assert.equal(m.total, 3);
  assert.equal(m.rows[0]!.policy_id, 'POL-DURESS');
  const html = renderToStaticMarkup(React.createElement(ConsentLead, { policies: [policy({ policy_id: 'POL-DURESS', duress_alert: true })], demo: false }));
  assert.match(html, /Duress alert/);
  assert.match(html, /data-state="/);
});

test('audit records are grouped by plain type, newest first, and future-dated rows are not counted as recent', () => {
  const now = Date.parse('2026-11-29T10:00:00.000Z');
  const m = auditModel([
    audit({ audit_id: 'a1', action: 'decision.recorded', created_at: '2026-11-29T09:00:00.000Z' }),
    audit({ audit_id: 'a2', action: 'claim_routing.manual_verification', created_at: '2026-11-20T09:00:00.000Z', actor_id: 'usr_t2' }),
    audit({ audit_id: 'a3', action: 'ui.export_csv', created_at: '2026-11-29T08:00:00.000Z' }),
    audit({ audit_id: 'a4', action: 'identity.role_requested', created_at: '2027-01-01T00:00:00.000Z' }),
  ], now);
  assert.equal(m.total, 4);
  assert.equal(m.last_24h, 2);
  assert.equal(m.actors, 2);
  assert.equal(m.latest[0]!.audit_id, 'a4');
  const fam = Object.fromEntries(m.families.map((f) => [f.family, f.count]));
  assert.deepEqual([fam.decision, fam.verification, fam.export, fam.access], [1, 1, 1, 1]);
  assert.equal(auditFamily('evidence.upload'), 'evidence');
  assert.equal(auditWords('claim.decision_recorded'), 'Claim decision recorded');
});

test('audit actions hide workspace page views by default and searchable toggle includes them', () => {
  const records = [
    audit({ audit_id: 'decision', action: 'claim.decision_recorded', created_at: '2026-11-29T10:00:00.000Z' }),
    audit({ audit_id: 'view', action: 'VIEW SENSITIVE WORKSPACE', object_id: '/recovery', created_at: '2026-11-29T09:00:00.000Z' }),
    audit({ audit_id: 'unknown', action: 'background_refresh', created_at: '2026-11-29T08:00:00.000Z' }),
  ];
  assert.deepEqual(auditActionRows(records).map((row) => row.audit_id), ['decision']);
  assert.deepEqual(auditActionRows(records, true).map((row) => row.audit_id), ['decision', 'view']);
  assert.deepEqual(auditActionRows(records, true, '/recovery').map((row) => row.audit_id), ['view']);
  const html = renderToStaticMarkup(React.createElement(AuditLead, { log: records }));
  assert.match(html, /Include workspace page views \(1\)/);
  // Step 12: the single table heading follows the active KPI card (Total = "Actions logged").
  assert.match(html, /Actions logged \(1\)/);
  assert.doesNotMatch(html, /VIEW SENSITIVE WORKSPACE/);
});

test('Reports follows Savings ledger; Integrations lives in Settings, not the sidebar', () => {
  const savingsIndex = V2_NAV.findIndex((item) => item.id === 'savings');
  assert.equal(V2_NAV[savingsIndex + 1]?.id, 'reports');
  assert.equal(V2_NAV.length, 10);
  assert.equal(V2_NAV.some((item) => item.id === 'integrations'), false);
});

test('the AI workforce counts only what a person approved or refused, and says assistants never decide', () => {
  const run = { run_id: 'r1', agent_id: 'triage', created_at: '2026-11-28T10:00:00.000Z' } as unknown as ClaimAgentRunRecord;
  const prop = (status: string, lint_ok = true) => ({ proposal_id: status, status, lint_ok } as unknown as ClaimAgentProposalRecord);
  const m = aiModel([run], [prop('pending'), prop('approved'), prop('rejected', false)]);
  assert.deepEqual([m.runs, m.waiting, m.approved, m.refused, m.lint_blocked, m.agents], [1, 1, 1, 1, 1, 1]);
  const html = renderToStaticMarkup(React.createElement(AiWorkforceLead, { runs: [], proposals: [], onNavigate: go }));
  assert.match(html, /never sends, pays, declines or changes a claim/);
});

test('the section screens avoid banned wording', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src/components/v2/SectionScreens.tsx'), 'utf8')
    + fs.readFileSync(path.join(process.cwd(), 'src/components/v2/TriageScreen.tsx'), 'utf8');
  for (const bad of [/fraud-free/i, /\bsafe\b/i, /fraudster/i, /\bproof\b/i, /declined by claimtrace/i, /auto-decline/i, /verified/i]) assert.doesNotMatch(src, bad, String(bad));
});

test('dark mode: light by default, follows the shared switch, and every route colour keeps its word and icon', () => {
  assert.equal(readTheme(null), 'light');
  assert.equal(readTheme({ getItem: () => 'dark' }), 'dark');
  assert.equal(readTheme({ getItem: () => 'blue' }), 'light');
  assert.equal(readTheme({ getItem: () => { throw new Error('blocked'); } }), 'light');
  const classes = new Set<string>(); const root = { classList: { toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); } }, dataset: {} as Record<string, string> };
  applyTheme('dark', root as unknown as HTMLElement);
  assert.equal(root.dataset.theme, 'dark'); assert.ok(classes.has('dark'));
  applyTheme('light', root as unknown as HTMLElement);
  assert.equal(root.dataset.theme, 'light'); assert.ok(!classes.has('dark'));
  const css = fs.readFileSync(path.join(process.cwd(), 'src/components/v2/v2.css'), 'utf8');
  assert.match(css, /html\[data-theme='dark'\] \.v2 \{/);
  assert.doesNotMatch(css.slice(css.indexOf("html[data-theme='dark'] .v2 {")), /emerald|#10b981|#059669/i);
  assert.match(css, /@media print \{\s*html\[data-theme='dark'\] \.v2/, 'print always uses the light palette');
});

test('owner portal: search finds an organisation by name, id or person, and sorting never drops a row', async () => {
  const { ownerRows } = await import('../../components/v2/ownerModel');
  const data = { generated_at: '2026-11-29T10:00:00.000Z', totals: { organisations: 3, users: 3, claims_loaded: 12 }, note: 'Counts only.', organisations: [
    { tenant_id: 't-a', name: 'Org A (sample)', signed_up_at: '2026-11-01T00:00:00Z', last_active_at: '2026-11-28T00:00:00Z', claims_loaded: 2, users: [{ email: 'a@sample.test', role: 'insurer_admin', status: 'active', created_at: '', last_active_at: null }] },
    { tenant_id: 't-b', name: 'Org B (sample)', signed_up_at: '2026-11-02T00:00:00Z', last_active_at: null, claims_loaded: 10, users: [{ email: 'b@sample.test', role: 'finance', status: 'disabled', created_at: '', last_active_at: null, awaiting_second_admin: true }] },
    { tenant_id: 't-c', name: 'Cee (sample)', signed_up_at: '2026-11-03T00:00:00Z', last_active_at: '2026-11-29T00:00:00Z', claims_loaded: 0, users: [{ email: 'c@sample.test', role: 'insurer_admin', status: 'active', created_at: '', last_active_at: null }] },
  ] };
  assert.deepEqual(ownerRows(data, '', 'active').map((o) => o.tenant_id), ['t-c', 't-a', 't-b']);
  assert.deepEqual(ownerRows(data, '', 'claims').map((o) => o.tenant_id), ['t-b', 't-a', 't-c']);
  assert.deepEqual(ownerRows(data, '', 'name').map((o) => o.tenant_id), ['t-c', 't-a', 't-b']);
  assert.deepEqual(ownerRows(data, 'B@SAMPLE', 'name').map((o) => o.tenant_id), ['t-b']);
  assert.deepEqual(ownerRows(data, 't-a', 'name').map((o) => o.tenant_id), ['t-a']);
  const { OwnerPortal } = await import('../../components/v2/OwnerPortal');
  const html = renderToStaticMarkup(React.createElement(OwnerPortal));
  assert.match(html, /data-testid="v2-owner"/);
  assert.doesNotMatch(html, /Org A|t-a/, 'nothing about any organisation renders before the server says this is the owner');
});

// ---------------------------------------------------------------- Slice 9: PDF dossier
const dossierFixture = (light: 'red' | 'amber' | 'green' | 'not_assessed', over: Record<string, unknown> = {}) => {
  const checks = [
    { rule_id: 'H-01', rule_name: 'Death inside the waiting period', kind: 'hard', family: 'waiting_period', status: light === 'red' ? 'done_flag' : 'done_no_flag', counted: light === 'red', detail: 'Death 20 days after cover started.', evidence: [{ ref: 'claims_preview:SYN-D-1#death-notification', label: 'Death notification' }], related_policies: [], missing: [], simulated: false, exemption_applied: null, not_counted_reason: null, required_verification: 'Check the cover start date with the policy file.' },
    { rule_id: 'S-09', rule_name: 'Home Affairs status', kind: 'soft', family: 'identity', status: 'done_no_flag', counted: false, detail: 'Simulated source; nothing was checked.', evidence: [], related_policies: [], missing: [], simulated: true, exemption_applied: null, not_counted_reason: 'Simulated source', required_verification: null },
    ...(light === 'not_assessed' ? [{ rule_id: 'D-02', rule_name: 'Death certificate', kind: 'hard', family: 'documents', status: 'info_missing', counted: false, detail: 'No death certificate on the claim.', evidence: [], related_policies: [], missing: ['death certificate'], simulated: false, exemption_applied: null, not_counted_reason: null, required_verification: null }] : []),
  ];
  return {
    claim: { claim_ref: 'SYN-D-1', policy_ref: 'POL-D-1', amount_cents: 2_500_000, light },
    assessment: { claim_ref: 'SYN-D-1', policy_ref: 'POL-D-1', amount_cents: 2_500_000, light, completeness: light === 'not_assessed' ? 'not_fully_assessed' : 'complete', recommended_route: light === 'red' ? 'pre_payout_review' : light === 'amber' ? 'post_payment_review' : light === 'green' ? 'normal_process' : 'check_data', also_check_data: false, checks, counted_hard: light === 'red' ? ['H-01'] : [], counted_soft: [], catalogue_id: 'za-funeral', catalogue_version: 3, inputs_sha256: 'a'.repeat(64), engine: 'deterministic_rules', synthetic: true, assessment_id: 'as1', assessed_at: '2026-11-28T08:00:00.000Z' },
    history: [{ assessment_id: 'as1', assessed_at: '2026-11-28T08:00:00.000Z', light, completeness: 'complete', catalogue_version: 3, inputs_sha256: 'a'.repeat(64) }],
    reviews: [], payment: null, audit: [{ audit_id: 'au1', actor_id: 'usr_1', actor_role: 'claims_manager', action: 'claim_routing.assessed', details: {}, at: '2026-11-28T08:00:00.000Z' }],
    manual_records: [{ kind: 'verification', record_id: 'mr1', check: 'dha', outcome: 'confirmed', reference: 'DHA-REF-77', verifier_name: 'Thandi Test', verified_on: '2026-11-27', proof_name: 'dha-letter.pdf', proof_sha256: 'b'.repeat(64), note: null, rule_id: null, recorded_at: '2026-11-27T09:00:00.000Z' }],
    ...over,
  };
};
const meta = (sample: boolean) => ({ orgName: 'Org Q (sample)', preparedBy: 'Claims Manager Q', preparedRole: 'claims_manager', generatedAt: '2026-11-29T09:00:00.000Z', sample });

test('the dossier prints the same route, reasons and manual records as the workspace, in words and icons', async () => {
  const { DossierDocument } = await import('../../components/v2/DossierPrint');
  const html = renderToStaticMarkup(React.createElement(DossierDocument, { d: dossierFixture('red') as never, meta: meta(false) }));
  assert.match(html, /data-light="red"/);
  assert.match(html, /Red: hold for human review/);
  assert.match(html, /SYN-D-1/);
  assert.match(html, /Death inside the waiting period/);
  assert.match(html, /Possible innocent reason/);
  assert.match(html, /DHA-REF-77/); assert.match(html, /Thandi Test/); assert.match(html, /2026-11-27/); assert.match(html, /dha-letter\.pdf/);
  assert.match(html, /Prepared by Claims Manager Q \(claims manager\)/);
  assert.match(html, /a{64}/, 'the full inputs fingerprint is printed');
  assert.match(html, /Decision support only/);
  assert.doesNotMatch(html, /Synthetic Preview/, 'no sample watermark on a real organisation’s dossier');
  assert.deepEqual(demoLiteralsIn(html), []);
});

test('the dossier never shows a simulated check as passed, and a not-assessed claim lists what is missing', async () => {
  const { DossierDocument } = await import('../../components/v2/DossierPrint');
  const html = renderToStaticMarkup(React.createElement(DossierDocument, { d: dossierFixture('not_assessed', { manual_records: [] }) as never, meta: meta(true) }));
  const row = html.slice(html.indexOf('S-09'), html.indexOf('</tr>', html.indexOf('S-09')));
  assert.match(row, /data-state="unavailable"/);
  assert.doesNotMatch(row, /data-state="pass"/);
  assert.match(row, /Simulated, not verified/);
  assert.match(html, /Still missing/); assert.match(html, /Death certificate/);
  assert.match(html, /can never show as clear/);
  assert.match(html, /No manual verification has been recorded/);
  assert.match(html, /Synthetic Preview/, 'sample dossiers carry the watermark');
  assert.doesNotMatch(html, /\bVerified\b/, 'the word Verified never appears with a capital as a status');
});

test('opening and printing the dossier are audited before the dialog opens', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src/components/v2/WorkspaceScreen.tsx'), 'utf8');
  assert.match(src, /audited\('download_pdf'\)/);
  assert.match(src, /onPrint=\{\(\) => audited\('print'\)\}/);
  const view = fs.readFileSync(path.join(process.cwd(), 'src/components/v2/DossierPrint.tsx'), 'utf8');
  assert.match(view, /await onPrint\(\); window\.print\(\);/, 'the browser print starts only after the audit record is written');
  for (const bad of [/fraud-free/i, /\bsafe\b/i, /fraudster/i, /\bproof\b/i, /auto-decline/i]) assert.doesNotMatch(view, bad, String(bad));
});

test('21 Dec regression: export, print, PDF and copy audit lines carry an Idempotency-Key, or the server refuses them', async () => {
  const { auditUi } = await import('../../components/v2/api');
  const seen: Array<Record<string, string>> = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_u: unknown, init?: { headers?: Record<string, string> }) => { seen.push(init?.headers ?? {}); return new Response(JSON.stringify({ audited: true }), { status: 201 }); }) as typeof fetch;
  try {
    for (const a of ['export_csv', 'download_pdf', 'print', 'copy_draft'] as const) await auditUi(a, { claim_ref: 'SYN-T-1' });
  } finally { globalThis.fetch = real; }
  assert.equal(seen.length, 4);
  for (const h of seen) assert.ok(h['idempotency-key'] && h['idempotency-key'].length >= 8, 'every audit write sends its own key');
  assert.equal(new Set(seen.map((h) => h['idempotency-key'])).size, 4, 'each action gets a fresh key, so none is replayed as another');
});

test('audit detail words: a removal shows its reason, refs, source file and the figures that stood; a conflict decision shows what was decided', () => {
  const removal = {
    audit_id: 'a1', created_at: '2026-12-30T10:00:00.000Z', actor_id: 'usr_1', actor_role: 'insurer_admin',
    action: 'IMPORTED_RECORD_REMOVED', object_type: 'consent_policy', object_id: 'POL-IMP-1',
    details: {
      mode: 'policy', reason: 'Wrong cover in the import file.',
      claim_refs: ['CLM-IMP-1', 'CLM-IMP-2'], policy_ref: 'POL-IMP-1', policy_removed: true,
      source_file: 'bad-cover.csv', source_files: ['bad-cover.csv'],
      claims_removed: [
        { claim_id: 'CLM-IMP-1', policy_ref: 'POL-IMP-1', claim_amount: 45000, status: 'UPLOADED_SAMPLE', source_file: 'bad-cover.csv' },
        { claim_id: 'CLM-IMP-2', policy_ref: 'POL-IMP-1', claim_amount: 12000, status: 'UPLOADED_SAMPLE', source_file: 'bad-cover.csv' },
      ],
      policy_figures_on_screen: { consent_tier: 'Standard', consent_gap_status: 'CONSENT GAP', assessment_status: 'Not Fully Assessed', exposure_at_gap: 300000 },
    },
  } as unknown as AuditLogRecord;
  const words = auditDetailText(removal);
  assert.match(words, /Reason: Wrong cover in the import file\./);
  assert.match(words, /Policy POL-IMP-1 removed/);
  assert.match(words, /CLM-IMP-1, CLM-IMP-2/);
  assert.match(words, /Source file: bad-cover\.csv/);
  assert.match(words, /Before removal: Standard · CONSENT GAP · Not Fully Assessed/);
  assert.match(words, /Exposure then R 300 000|Exposure then R300/);
  assert.match(words, /CLM-IMP-1 R ?45 000|CLM-IMP-1 R45/);

  const kept = { ...removal, details: { ...(removal.details as object), policy_removed: false, policy_kept_note: 'Policy POL-IMP-1 stays on file: CLM-IMP-2 still links to it.' } } as unknown as AuditLogRecord;
  assert.match(auditDetailText(kept), /Policy POL-IMP-1 kept/);
  assert.match(auditDetailText(kept), /stays on file/);

  const decision = {
    audit_id: 'a2', created_at: '2026-12-30T11:00:00.000Z', actor_id: 'usr_2', actor_role: 'underwriter',
    action: 'CONSENT_CONFLICT_RESOLVED', object_type: 'consent_policy', object_id: 'POL-C-1',
    details: { values: { consent_record_exists: true, cover_amount: 300000 }, reason: 'Signed form checked.' },
  } as unknown as AuditLogRecord;
  const decided = auditDetailText(decision);
  assert.match(decided, /consent record exists: Yes/);
  assert.match(decided, /Reason: Signed form checked\./);

  const ordinary = { audit_id: 'a3', created_at: '2026-12-30T12:00:00.000Z', actor_id: 'usr_1', actor_role: 'insurer_admin', action: 'UPLOAD_STORED', object_type: 'claim', object_id: 'file.csv', details: { claims: 3 } } as unknown as AuditLogRecord;
  assert.equal(auditDetailText(ordinary), '');
});

test('audit families: conflict decisions count as decisions and removals are visible records, findable by policy reference', () => {
  assert.equal(auditFamily('CONSENT_CONFLICT_RESOLVED'), 'decision');
  assert.equal(auditFamily('IMPORTED_RECORD_REMOVED'), 'evidence');
  assert.equal(auditFamily('CLAIM_REMOVED_BY_HAND'), 'evidence');
  const removal = {
    audit_id: 'a9', created_at: '2026-12-30T10:00:00.000Z', actor_id: 'usr_1', actor_role: 'insurer_admin',
    action: 'IMPORTED_RECORD_REMOVED', object_type: 'consent_policy', object_id: 'POL-IMP-1', details: { reason: 'Wrong cover.' },
  } as unknown as AuditLogRecord;
  const log = [removal];
  assert.equal(auditActionRows(log).length, 1, 'visible without page views');
  assert.equal(auditActionRows(log, false, 'POL-IMP-1').length, 1, 'findable by policy reference');
  assert.equal(auditFilterRows(log, 'decision').length, 0);
});
