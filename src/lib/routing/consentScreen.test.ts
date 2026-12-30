// Step 13 (P-Consent, F72): the ONE consent screen's rules — five clickable KPI filter
// cards with aria-pressed, a single clean table with the agreed columns, in-row consent &
// duress detail, no simulator / alert queue / stacked panels / scroll trap, and honest
// zeroes for a real empty organisation. SYNTHETIC DATA, no real people.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ConsentPolicyInput, RoleId } from '../engine/types';
import { evaluateConsentPolicy, summarizeConsentAudit } from '../engine/consent';
import { ConsentLead, ConsentPolicyDetail } from '../../components/v2/SectionScreens';
import {
  CONSENT_FILTER_KEYS,
  CONSENT_KPI_LABELS,
  consentConflictView,
  consentDetailFacts,
  consentKpiMatches,
  consentKpiValue,
  consentScreenRows,
} from './consentScreen';

const policy = (o: Partial<ConsentPolicyInput> = {}): ConsentPolicyInput =>
  ({
    policy_id: 'POL-1',
    product_type: 'Funeral',
    proposer_alias: 'Person B',
    assured_alias: 'Person C',
    payer_alias: 'Person B',
    proposer_ne_assured: true,
    payer_ne_assured: true,
    cover_amount: 50_000,
    accidental_multiplier: 1,
    cover_increase_12m: false,
    unrelated_lives_same_payer: 0,
    beneficiary_relationship: 'Non-immediate',
    independent_contact_on_file: false,
    contact_source: 'Proposer',
    consent_record_exists: false,
    consent_via_independent_channel: false,
    preferred_language: 'English',
    duress_alert: false,
    ...o,
  }) as ConsentPolicyInput;

const render = (policies: ConsentPolicyInput[]): string =>
  renderToStaticMarkup(React.createElement(ConsentLead, { policies, demo: false }));

test('five clickable KPI cards, each a button with aria-pressed, plus one Show all reset', () => {
  const html = render([policy({ policy_id: 'POL-A' })]);
  assert.equal((html.match(/class="v2-kpi /g) ?? []).length, 5, 'exactly five KPI cards');
  for (const k of CONSENT_FILTER_KEYS) {
    const btn = html.match(new RegExp(`<button[^>]*data-testid="v2-con-kpi-${k}"[^>]*>`))?.[0];
    assert.ok(btn, `card ${k} is a real <button>`);
    assert.ok(btn.includes('aria-pressed='), `card ${k} carries aria-pressed`);
    assert.ok(html.includes(`>${CONSENT_KPI_LABELS[k]}</span>`), CONSENT_KPI_LABELS[k]);
  }
  const showAll = html.match(/<button[^>]*data-testid="v2-con-show-all"[^>]*>/)?.[0];
  assert.ok(showAll, 'Show all reset exists as a button');
  assert.ok(showAll.includes('aria-pressed="true"'), 'Show all starts pressed');
  assert.ok(html.includes('>Show all</button>'));
});

test('ONE table with the agreed columns, an Open -> button per row, no second table', () => {
  const html = render([policy({ policy_id: 'POL-A' }), policy({ policy_id: 'POL-B' })]);
  assert.equal((html.match(/<table/g) ?? []).length, 1, 'exactly one table');
  const head = html.match(/<thead>[\s\S]*?<\/thead>/)?.[0] ?? '';
  const cols = [...head.matchAll(/<th scope="col"[^>]*>(.*?)<\/th>/g)].map((m) =>
    m[1].replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&'),
  );
  assert.deepEqual(
    cols,
    ['Policy', 'Product', 'Consent Status', 'Contact Independence', 'Exposure', 'Open ->'],
  );
  assert.ok(html.includes('aria-label="Open POL-A"'));
  assert.ok(html.includes('aria-label="Open POL-B"'));
  assert.equal((html.match(/aria-expanded="false"/g) ?? []).length, 2, 'rows start closed');
  assert.ok(html.includes('data-testid="v2-con-showing"'), 'Showing X of Y line');
});

test('default view has no simulator, no alert queue, no stacked panel, no scroll trap, no jargon', () => {
  const html = render([policy({ policy_id: 'SYN-POL-006', duress_alert: true })]);
  for (const forbidden of [
    'Consent & Silent Duress Simulator',
    'Silent Duress Simulator',
    'Underwriter Alert Queue',
    'Needs a person to look',
    'Tier (Age-Free)',
    'Age-Free',
    'ct-note-btn',
    'max-h-[460px]',
    'overflow-y-auto',
    'SYN-POL-002',
    'Full tools',
    'v2-classic',
    'Simulator',
  ]) {
    assert.ok(!html.includes(forbidden), `must not render: ${forbidden}`);
  }
  // the silent-duress alert box lives inside the opened row, not on the page
  assert.ok(!html.includes('SILENT DURESS ALERT'), 'alert box hidden until the row opens');
  assert.ok(html.includes('Duress alert'), 'row still says there is a duress alert, in words');
  assert.ok(html.includes('data-testid="v2-consent"'));
});

test('opening a policy shows its consent & duress detail with plain-English tier wording', () => {
  const p = policy({ policy_id: 'POL-DURESS', duress_alert: true, cert_hash: 'sha256:abc' });
  const rows = consentScreenRows([p]);
  const html = renderToStaticMarkup(
    React.createElement(ConsentPolicyDetail, { policy: rows[0]!.policy, out: rows[0]!.out }),
  );
  assert.ok(html.includes('SILENT DURESS ALERT · POL-DURESS'));
  assert.ok(html.includes('HIGH PRIORITY'));
  assert.ok(html.includes('Vault Seal'));
  assert.ok(html.includes('Policyholder Verification Tier'));
  assert.ok(html.includes('Lawful basis and human decision boundary'));
  assert.ok(!html.includes('Age-Free'));
  const facts = consentDetailFacts(p, rows[0]!.out);
  assert.ok(facts.some((f) => f.label === 'Policyholder Verification Tier' && f.value === 'Escalated'));
  assert.ok(!facts.some((f) => /\bage\b/i.test(f.label)), 'no age input anywhere (PEPUDA)');
});

test('a real empty organisation shows honest zeroes, no table, no sample data', () => {
  const html = render([]);
  assert.ok(html.includes('data-testid="v2-con-empty"'));
  assert.ok(html.includes('No policies loaded for consent review yet.'));
  const values = [...html.matchAll(/class="v2-kpi-value">([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(values, ['0 / 0', '0', '0', '0', 'R 0']);
  assert.ok(!html.includes('<table'), 'no table shell for an empty org');
  assert.ok(!html.includes('SYN-POL'), 'no sample policy ids');
  assert.ok(!html.includes('SILENT DURESS'), 'no duress alerts');
  assert.ok(!html.includes('Simulator'));
});

test("each card's number is exactly the rows its filter shows", () => {
  const policies = [
    policy({ policy_id: 'POL-GAP' }), // third party, no consent, contact unverified, escalated
    policy({
      policy_id: 'POL-OK',
      proposer_ne_assured: false,
      payer_ne_assured: false,
      consent_record_exists: true,
      consent_via_independent_channel: true,
      independent_contact_on_file: true,
      beneficiary_relationship: 'Spouse / Child',
    }), // first-party, everything fine
    policy({
      policy_id: 'POL-UNV',
      consent_record_exists: true,
      consent_via_independent_channel: true,
      independent_contact_on_file: false,
      beneficiary_relationship: 'Spouse / Child',
      payer_ne_assured: false,
    }), // third party, consent on record, contact unverified
    policy({
      policy_id: 'POL-ESC',
      consent_record_exists: true,
      consent_via_independent_channel: true,
      independent_contact_on_file: true,
      beneficiary_relationship: 'Non-immediate',
    }), // third party, clean contact, escalated on beneficiary alone
  ];
  const counts = summarizeConsentAudit(policies);
  const rows = consentScreenRows(policies);
  const shown = (k: (typeof CONSENT_FILTER_KEYS)[number]) =>
    rows.filter((r) => consentKpiMatches(r, k)).length;
  assert.equal(shown('third'), 3);
  assert.equal(consentKpiValue('third', counts), '3 / 4');
  assert.equal(shown('missing'), 1);
  assert.equal(consentKpiValue('missing', counts), '1');
  assert.equal(shown('unverified'), 2);
  assert.equal(consentKpiValue('unverified', counts), '2');
  assert.equal(shown('escalated'), 2);
  assert.equal(consentKpiValue('escalated', counts), '2');
  // exposure is counted only where the consent gap itself opened (gap or bad channel)
  assert.equal(shown('exposure'), 1);
  assert.ok(counts.total_exposure_at_gap > 0);
  assert.ok(consentKpiValue('exposure', counts).startsWith('R '));
  assert.ok(rows.every((r) => consentKpiMatches(r, 'all')));
  // duress sorts first when present
  const sorted = consentScreenRows([policy({ policy_id: 'POL-LATE' }), policy({ policy_id: 'POL-DURESS', duress_alert: true })]);
  assert.equal(sorted[0]!.policy.policy_id, 'POL-DURESS');
});


test('policy detail includes the geospatial location assurance workflow for a real insurer record', () => {
  const p = policy({ policy_id: 'POL-GEO-01' });
  const html = renderToStaticMarkup(
    React.createElement(ConsentPolicyDetail, { policy: p, out: evaluateConsentPolicy(p) }),
  );
  assert.ok(html.includes('Consent Assurance'));
  assert.ok(html.includes('GEO-01'));
  assert.ok(html.includes('Declared residential address'));
  assert.ok(html.includes('Save verified address reference'));
  assert.ok(html.includes('This acknowledgement is for the capture process only'));
  assert.ok(html.includes('Browser GPS is device-reported'));
});

test('synthetic preview never enables camera, GPS or address capture', () => {
  const p = policy({ policy_id: 'SYN-POL-GEO' });
  const html = renderToStaticMarkup(
    React.createElement(ConsentPolicyDetail, { policy: p, out: evaluateConsentPolicy(p), demo: true }),
  );
  assert.ok(html.includes('Camera, GPS and address storage are disabled'));
  assert.ok(!html.includes('Start rear camera'));
  assert.ok(!html.includes('Save verified address reference'));
});

test('unknown consent facts render as Not fully assessed (Grey), never as clean first-party', () => {
  const grey = policy({ policy_id: 'POL-GREY', proposer_ne_assured: null, payer_ne_assured: null, consent_record_exists: null, consent_via_independent_channel: null, independent_contact_on_file: null });
  const html = render([grey]);
  assert.ok(html.includes('Not fully assessed'), 'grey assessment is shown');
  assert.ok(!html.includes('First-party cover'), 'unknown relationship is not presented as first-party');
  const summary = summarizeConsentAudit([grey]);
  assert.equal(summary.not_fully_assessed_count, 1);
  assert.equal(summary.third_party_count, 0, 'unknown relationship is not counted as determinate third-party');
  assert.equal(summary.consent_gap_count, 0, 'unknown record is not counted as missing consent');

  const greyCover = policy({ policy_id: 'POL-GREY-2', proposer_ne_assured: true, payer_ne_assured: false, consent_record_exists: false, consent_via_independent_channel: null, independent_contact_on_file: null, cover_amount: null, accidental_multiplier: null, import_claim_amount: 80000, beneficiary_relationship: null, preferred_language: null });
  const facts = consentDetailFacts(greyCover, evaluateConsentPolicy(greyCover));
  const byLabel = Object.fromEntries(facts.map((f) => [f.label, f.value]));
  assert.equal(byLabel['Consent'], 'No consent on record — overall assessment incomplete', 'confirmed result stays visible but the incomplete overall assessment is stated');
  assert.match(byLabel['Cover'], /estimate only, not verified cover/, 'claim amount is labelled an estimate, never cover');
  assert.equal(byLabel['Preferred language'], 'Not supplied in file');
  assert.match(byLabel['Exposure at gap'], /not counted/, 'unconfirmed exposure is excluded from the confirmed total');
});

test('overall assessment governs the badge; confirmed consent result stays visible separately', () => {
  // Consent on record + independent channel, but independent contact unknown:
  // the consent result is confirmed, the overall assessment is not complete.
  const incomplete = policy({
    policy_id: 'POL-INC', proposer_ne_assured: true, payer_ne_assured: false,
    consent_record_exists: true, consent_via_independent_channel: true, independent_contact_on_file: null,
    cover_increase_12m: null, unrelated_lives_same_payer: null, beneficiary_relationship: null,
    duress_alert: null, preferred_language: null,
  });
  const out = evaluateConsentPolicy(incomplete);
  assert.equal(out.consent_gap_status, 'OK');
  assert.equal(out.assessment_status, 'Not Fully Assessed');
  const html = render([incomplete]);
  assert.ok(html.includes('Not fully assessed'), 'badge is the overall Grey assessment, not a clean pass');
  assert.ok(html.includes('Confirmed: Consent on record'), 'the confirmed consent result is shown separately');
  assert.ok(html.includes('Duress unknown'), 'unknown duress is visibly Unknown, not silently omitted');

  const facts = Object.fromEntries(consentDetailFacts(incomplete, out).map((f) => [f.label, f.value]));
  assert.equal(facts['Consent'], 'Consent on record — overall assessment incomplete');
  assert.equal(facts['Duress alert'], 'Unknown — not supplied in file');
  assert.match(facts['Policyholder Verification Tier'], /Not fully assessed/);

  const clean = policy({
    policy_id: 'POL-CLEAN', proposer_ne_assured: true, payer_ne_assured: false,
    consent_record_exists: true, consent_via_independent_channel: true, independent_contact_on_file: true,
    cover_increase_12m: false, unrelated_lives_same_payer: 0, beneficiary_relationship: 'Spouse / Child',
    duress_alert: false,
  });
  assert.ok(!render([clean]).includes('Confirmed:'), 'a complete assessment shows no incomplete-assessment subtext');
  assert.ok(render([clean]).includes('Consent on record'));
});

test('exposure detail: supplied cover without multiplier reads at cover; unknown cover reads Unknown', () => {
  const atCover = policy({
    policy_id: 'POL-COV', proposer_ne_assured: true, payer_ne_assured: false,
    consent_record_exists: false, consent_via_independent_channel: false, independent_contact_on_file: false,
    cover_amount: 500000, accidental_multiplier: null,
  });
  const f1 = Object.fromEntries(consentDetailFacts(atCover, evaluateConsentPolicy(atCover)).map((f) => [f.label, f.value]));
  assert.match(f1['Exposure at gap'], /500/, 'exposure shows the supplied cover');
  assert.match(f1['Exposure at gap'], /counted at cover/);

  const unknownCover = policy({
    policy_id: 'POL-UNC', proposer_ne_assured: true, payer_ne_assured: false,
    consent_record_exists: false, consent_via_independent_channel: false, independent_contact_on_file: false,
    cover_amount: null, accidental_multiplier: null, import_claim_amount: 45000,
  });
  const f2 = Object.fromEntries(consentDetailFacts(unknownCover, evaluateConsentPolicy(unknownCover)).map((f) => [f.label, f.value]));
  assert.match(f2['Exposure at gap'], /^Unknown/, 'unknown cover reads as unknown, never R 0 clean');
  assert.match(f2['Exposure at gap'], /not counted/);
  assert.match(f2['Cover'], /estimate only, not verified cover/, 'claim amount is never presented as cover');
});


const conflicted = (o: Partial<ConsentPolicyInput> = {}): ConsentPolicyInput => policy({
  policy_id: 'POL-CONFLICT',
  proposer_ne_assured: true,
  payer_ne_assured: true,
  consent_record_exists: null,
  independent_contact_on_file: null,
  consent_via_independent_channel: null,
  cover_amount: null,
  duress_alert: null,
  conflict_review: {
    status: 'open',
    detected_at: '2026-12-30T08:00:00.000Z',
    source: 'same_file_rows',
    observations: [
      { source: 'SYN-C1', claim_ref: 'SYN-C1', facts: { consent_record_exists: true, independent_contact_on_file: true, consent_via_independent_channel: true, cover_amount: 300000, payer_ne_assured: true } },
      { source: 'SYN-C2', claim_ref: 'SYN-C2', facts: { consent_record_exists: false, independent_contact_on_file: false, consent_via_independent_channel: false, cover_amount: 150000, payer_ne_assured: true } },
    ],
    disputed_fields: ['consent_record_exists', 'independent_contact_on_file', 'consent_via_independent_channel', 'cover_amount'],
  },
  ...o,
});

test('an open conflict is counted and bannered, tagged in the table, and its exposure reads Unknown', () => {
  const html = render([conflicted()]);
  assert.ok(html.includes('data-testid="v2-con-conflicts"'), 'the screen says a policy needs review');
  assert.ok(html.includes('needs review'), 'plain language: needs review');
  assert.ok(html.includes('Conflict — needs review'), 'the row itself is marked, not a clean record');
  assert.ok(html.includes('>Unknown</td>'), 'exposure is Unknown while the consent facts are disputed');
  assert.ok(!render([policy({ policy_id: 'POL-CLEAN' })]).includes('v2-con-conflicts'), 'no banner when nothing is in conflict');
});

test('the conflict detail shows both records side by side, marks disagreed fields, and offers the decision form', () => {
  const p = conflicted();
  const html = renderToStaticMarkup(React.createElement(ConsentPolicyDetail, { policy: p, out: evaluateConsentPolicy(p) }));
  assert.ok(html.includes('data-testid="v2-consent-conflict"'), 'conflict panel present');
  assert.ok(html.includes('SYN-C1') && html.includes('SYN-C2'), 'both rows visible');
  assert.ok(html.includes('Disagreed'), 'disagreed fields are marked');
  assert.ok(html.includes('data-testid="v2-conflict-decision-form"'), 'decision form offered to a signed-in reviewer');
  assert.ok(html.includes('data-testid="v2-conflict-decide"'), 'record-decision button present');
  assert.ok(html.includes('Consent via independent channel'), 'the disputed field is named in plain language');
});

test('a decided conflict reads decided, keeps who/when/why, and drops the banner', () => {
  const decided = conflicted({
    payer_ne_assured: true,
    consent_record_exists: true,
    independent_contact_on_file: true,
    consent_via_independent_channel: true,
    cover_amount: 300000,
    conflict_review: {
      status: 'resolved',
      detected_at: '2026-12-30T08:00:00.000Z',
      source: 'same_file_rows',
      observations: [
        { source: 'SYN-C1', claim_ref: 'SYN-C1', facts: { consent_record_exists: true, cover_amount: 300000 } },
        { source: 'SYN-C2', claim_ref: 'SYN-C2', facts: { consent_record_exists: false, cover_amount: 150000 } },
      ],
      disputed_fields: ['consent_record_exists', 'cover_amount'],
      resolution: { values: { consent_record_exists: true, cover_amount: 300000 }, decided_by: 'usr_decider', decided_by_role: 'head_of_forensics', decided_at: '2026-12-30T09:00:00.000Z', reason: 'signed consent form checked' },
    },
  });
  const list = render([decided]);
  assert.ok(list.includes('Conflict decided'), 'the table marks it decided, not silently clean');
  assert.ok(!list.includes('v2-con-conflicts'), 'no open-review banner once decided');
  const detail = renderToStaticMarkup(React.createElement(ConsentPolicyDetail, { policy: decided, out: evaluateConsentPolicy(decided) }));
  assert.ok(detail.includes('data-testid="v2-conflict-resolution"'), 'decision kept on the record');
  assert.ok(detail.includes('signed consent form checked'), 'the decider’s reason is shown');
  assert.ok(detail.includes('<strong>Yes</strong>'), 'the chosen fact values are shown on the record');
  assert.ok(!detail.includes('v2-conflict-decision-form'), 'no second decision form after deciding');
});

test('conflict view lists the distinct asserted values a decider may choose between', () => {
  const view = consentConflictView(conflicted());
  assert.ok(view);
  const record = view.fields.find((f) => f.field === 'consent_record_exists');
  assert.ok(record?.disputed);
  assert.deepEqual(record.choices.map((c) => c.value), [true, false]);
  assert.deepEqual(record.choices.map((c) => c.display), ['Yes', 'No']);
  assert.deepEqual(record.choices[0].sources, ['SYN-C1']);
  const cover = view.fields.find((f) => f.field === 'cover_amount');
  assert.deepEqual(cover?.choices.map((c) => c.value), [300000, 150000]);
  const agreed = view.fields.find((f) => f.field === 'payer_ne_assured');
  assert.equal(agreed?.disputed, false, 'agreed facts are not marked disputed');
});

test('open conflicts sort above consent gaps: they need a person first', () => {
  const rows = consentScreenRows([policy({ policy_id: 'POL-GAP' }), conflicted()]);
  assert.equal(rows[0].policy.policy_id, 'POL-CONFLICT');
});

test('imported policy detail offers removal to a signed-in importer, and not to anyone else', () => {
  const g = globalThis as unknown as { localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } };
  const session = (role: string) => ({
    getItem: () => JSON.stringify({ token: 't', userId: 'usr_1', email: 'a@b.c', name: 'A Person', role, expiresAt: Date.now() + 3_600_000 }),
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  const imported = policy({ policy_id: 'POL-IMP-9', contact_source: 'Claims file import' });
  try {
    g.localStorage = session('insurer_admin');
    const shown = renderToStaticMarkup(React.createElement(ConsentPolicyDetail, { policy: imported, out: evaluateConsentPolicy(imported), activeRole: 'insurer_admin' as RoleId }));
    assert.match(shown, /remove-imported-policy/);
    assert.match(shown, /Remove this imported policy/);

    g.localStorage = session('assessor');
    const hidden = renderToStaticMarkup(React.createElement(ConsentPolicyDetail, { policy: imported, out: evaluateConsentPolicy(imported), activeRole: 'assessor' as RoleId }));
    assert.doesNotMatch(hidden, /remove-imported-policy/);

    g.localStorage = session('insurer_admin');
    const sample = policy({ policy_id: 'POL-S-9', contact_source: 'CRM Primary' });
    const sampleHtml = renderToStaticMarkup(React.createElement(ConsentPolicyDetail, { policy: sample, out: evaluateConsentPolicy(sample), activeRole: 'insurer_admin' as RoleId }));
    assert.doesNotMatch(sampleHtml, /remove-imported-policy/);
  } finally {
    delete g.localStorage;
  }
});
