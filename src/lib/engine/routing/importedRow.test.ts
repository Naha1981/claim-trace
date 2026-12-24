// A claim that came from an insurer's own file must reach the rules on its own
// columns. Before this, every imported claim read "no usable bank account, phone
// number or beneficiary" and "no product code", so it could only ever land on
// not fully assessed and the red, amber and green tiles opened empty.

import test from 'node:test';
import assert from 'node:assert/strict';
import { assessClaim } from './assess';
import { defaultCatalogue } from './catalogue';
import { factsFromPreview, bookFromFacts, deathTypeOf } from './scenarios';
import { oneLine } from './display';
import type { ClaimPreviewRecord } from '../types';
import type { RoutingFacts } from './types';

const cat = defaultCatalogue();

/** A row exactly as the importer stores it: the file's own columns, nothing invented. */
const row = (over: Partial<ClaimPreviewRecord['routing_source']> = {}, overClaim: Partial<ClaimPreviewRecord> = {}): ClaimPreviewRecord => ({
  claim_id: 'IMP-001', policy_ref: 'POL-IMP-1', deceased_alias: 'Test Person',
  submitted_at: '2026-11-20T09:00:00.000Z', death_to_reg_days: 0, inception_to_death_days: 999,
  bi1663_box24_word_of_mouth: false, living_person_signal: false, dha_office_outlier: false,
  certifier_cluster_id: null, parlour_name: 'Test Parlour', voluntary_parlour_elected: false,
  avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: 50_000,
  has_dispute_notice: false, dispute_opened_at: null, dispute_reason: null, status: 'UPLOADED_SAMPLE',
  routing_source: {
    product_code: 'SYN-FUN-STD', cause_of_death: 'Natural causes', bank_account: 'ACC-IMP-1',
    phone: '0820000001', beneficiary_name: 'Test Beneficiary', claim_date: '2026-11-01',
    policy_inception_date: '2024-01-01', death_registered_date: '2026-11-04', document_ref: 'DOC-1',
    ...over,
  },
  ...overClaim,
});

const assess = (c: ClaimPreviewRecord, book = bookFromFacts([factsFromPreview(c)])) => assessClaim(factsFromPreview(c), book, cat);

test('an imported row reaches the rules: product, bank account, phone, beneficiary, dates', () => {
  const f = factsFromPreview(row());
  assert.equal(f.product_code, 'SYN-FUN-STD');
  assert.equal(f.bank_account.value, 'ACC-IMP-1');
  assert.equal(f.phone.value, '0820000001');
  assert.equal(f.beneficiary_id.value, 'Test Beneficiary');
  assert.equal(f.death_date.value, '2026-11-01');
  assert.equal(f.commencement_date.value, '2024-01-01');
  assert.equal(f.death_type.value, 'natural');
  assert.equal(f.late_registration_days?.value, 3);
  assert.equal(f.documents_supplied?.value, 1);
  // The rule that used to report "no usable bank account" now runs.
  const h = assess(row()).checks.find((c) => c.rule_id === 'H-01')!;
  assert.equal(h.missing.length, 0, 'H-01 has the facts it needs');
  assert.doesNotMatch(h.detail, /no usable/);
});

test('a natural death inside the waiting period comes out red from an imported row', () => {
  // Cover began 2026-08-01, the death was 2026-11-01: three months inside a six-month wait.
  const a = assess(row({ policy_inception_date: '2026-08-01' }));
  assert.equal(a.light, 'red');
  assert.deepEqual(a.counted_hard, ['H-02']);
  const h = a.checks.find((c) => c.rule_id === 'H-02')!;
  assert.equal(h.status, 'done_flag');
  assert.match(h.detail, /waiting period/i);
});

test('a death well after the waiting period does not flag the waiting period', () => {
  const a = assess(row({ policy_inception_date: '2024-01-01' }));
  const h = a.checks.find((c) => c.rule_id === 'H-02')!;
  assert.equal(h.status, 'done_no_flag');
  assert.equal(a.light, 'green');
});

test('an unnatural death is covered from the start and never flags the waiting period', () => {
  assert.equal(deathTypeOf('Motor vehicle accident'), 'unnatural');
  assert.equal(deathTypeOf('Natural causes'), 'natural');
  assert.equal(deathTypeOf(''), null);
  const a = assess(row({ policy_inception_date: '2026-08-01', cause_of_death: 'Motor vehicle accident' }));
  assert.equal(a.checks.find((c) => c.rule_id === 'H-02')!.status, 'done_no_flag');
  assert.notEqual(a.light, 'red');
});

test('step 3 (bullet 2): a hard red stays red even when a check is unavailable (no document supplied)', () => {
  // Waiting-period red (H-02) plus S-01 source_unavailable: red wins, and the
  // unavailable check is still shown.
  const a = assess(row({ policy_inception_date: '2026-08-01', document_ref: undefined }));
  assert.equal(a.light, 'red');
  assert.deepEqual(a.counted_hard, ['H-02']);
  assert.equal(a.checks.find((c) => c.rule_id === 'S-01')!.status, 'source_unavailable');
  assert.match(oneLine(a), /waiting period/i);
});

test('step 3: an imported date_of_death drives the death date, not the claim date', () => {
  // Claim lodged 2026-11-20, death 2026-11-01, registered 2026-11-04: three days.
  const c = row({ claim_date: '2026-11-20', date_of_death: '2026-11-01' });
  const f = factsFromPreview(c);
  assert.equal(f.death_date.value, '2026-11-01');
  assert.equal(f.late_registration_days?.value, 3);
});

test('a claim with no document supplied stays not fully assessed, and says why', () => {
  const a = assess(row({ document_ref: undefined }));
  assert.equal(a.completeness, 'not_fully_assessed');
  assert.equal(a.light, 'not_assessed');
  const s1 = a.checks.find((c) => c.rule_id === 'S-01')!;
  assert.equal(s1.status, 'source_unavailable');
  assert.match(s1.detail, /No document was supplied/);
});

test('with a document on file and every other check clean, the claim can be green', () => {
  const a = assess(row());
  assert.equal(a.light, 'green', 'the green path is reachable for an imported claim');
  // The document comparison itself is not run on an import, and the row says so
  // rather than implying the documents were compared.
  const s1 = a.checks.find((c) => c.rule_id === 'S-01')!;
  assert.equal(s1.status, 'not_performed');
  assert.match(s1.detail, /Nothing was compared/);
  // The simulated bank-holder check is named as not verified, so green never reads as fully verified.
  assert.match(oneLine(a), /Not verified here: Bank account holder check/);
});

test('a shared bank account between two imported rows is found on the rows themselves', () => {
  const a = row();
  const b = row({}, { claim_id: 'IMP-002', policy_ref: 'POL-IMP-2' });
  const book = bookFromFacts([factsFromPreview(a), factsFromPreview(b)]);
  const assessed = assessClaim(factsFromPreview(b), book, cat);
  assert.equal(assessed.light, 'red');
  assert.deepEqual(assessed.counted_hard, ['H-01']);
  const h = assessed.checks.find((c) => c.rule_id === 'H-01')!;
  assert.deepEqual(h.related_policies, ['POL-IMP-1']);
  assert.ok(h.evidence.some((e) => e.ref.includes('claims_preview:IMP-002')));
});

test('an informant who reported the death by word of mouth reaches the rule', () => {
  const a = assess(row({ informant: 'Word of mouth' }));
  const s2 = a.checks.find((c) => c.rule_id === 'S-02')!;
  assert.equal(s2.status, 'done_flag');
  assert.equal(a.light, 'amber');
});

test('a late registration in the file is counted from the two dates the file carries', () => {
  const a = assess(row({ death_registered_date: '2026-12-20' }));
  const s3 = a.checks.find((c) => c.rule_id === 'S-03')!;
  assert.equal(s3.status, 'done_flag');
  assert.equal(factsFromPreview(row({ death_registered_date: '2026-12-20' })).late_registration_days?.value, 49);
});

test('the built-in sample claims still come from the fixture, unchanged', () => {
  const sample: ClaimPreviewRecord = {
    claim_id: 'SYN-CLM-001', policy_ref: 'POL-SYN-1', deceased_alias: 'Sample', submitted_at: '2026-11-20T09:00:00.000Z',
    death_to_reg_days: 5, inception_to_death_days: 400, bi1663_box24_word_of_mouth: false, living_person_signal: false,
    dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'P', voluntary_parlour_elected: false,
    avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: 25_000, has_dispute_notice: false,
    dispute_opened_at: null, dispute_reason: null, status: 'SAMPLE',
  };
  const f = factsFromPreview(sample);
  assert.equal(f.product_code, 'SYN-FUN-STD');
  assert.equal(f.bank_account.value, 'SYN-ACC-S001');
  assert.equal(f.death_type.value, 'natural');
  assert.equal(f.documents_supplied, undefined, 'a sample claim is not given a document count it never had');
});

test('a claim with no routing columns at all is assessed as missing its facts, not assumed', () => {
  const bare = row();
  delete bare.routing_source;
  const f = factsFromPreview(bare);
  assert.equal(f.product_code, null);
  assert.equal(f.bank_account.value, null);
  const a = assessClaim(f, bookFromFacts([f]), cat);
  assert.equal(a.light, 'not_assessed');
  assert.match(a.checks.find((c) => c.rule_id === 'H-02')!.detail, /no product code/i);
});

// ---- Pilot scope: Section C/D scheme funeral-parlour safeguard --------------
const parlourRow = (claim: string, pol: string, over: Partial<NonNullable<ClaimPreviewRecord['routing_source']>> = {}, overClaim: Partial<ClaimPreviewRecord> = {}) =>
  row({
    // A distinct phone per claim: the safeguard covers the shared bank account
    // and beneficiary only — a shared phone still flags exactly as before.
    phone: `082000${pol.replace(/\D/g, '').slice(-4)}`,
    beneficiary_name: 'Ubuntu Funeral Parlour', beneficiary_section: 'C', bank_account: 'ACC-PARLOUR-1', ...over,
  }, { claim_id: claim, policy_ref: pol, ...overClaim });

test('a Section C/D funeral-parlour beneficiary explains the shared bank account: innocent, recorded as the exemption, still green', () => {
  const a = parlourRow('IMP-P1', 'POL-P1');
  const b = parlourRow('IMP-P2', 'POL-P2');
  const book = bookFromFacts([factsFromPreview(a), factsFromPreview(b)]);
  for (const c of [a, b]) {
    const as = assessClaim(factsFromPreview(c), book, cat);
    const h = as.checks.find((x) => x.rule_id === 'H-01')!;
    assert.equal(h.status, 'done_no_flag', `${c.claim_id}: shared detail explained, not flagged`);
    assert.match(h.exemption_applied ?? '', /Section C\/D funeral-parlour/i);
    assert.match(h.detail, /explained by a Section C\/D funeral-parlour/i);
    assert.equal(as.light, 'green', `${c.claim_id} stays green with the safeguard on file`);
  }
});

test('the same shared account without a Section C/D nomination on file still flags', () => {
  const a = parlourRow('IMP-N1', 'POL-N1', { beneficiary_section: undefined });
  const b = parlourRow('IMP-N2', 'POL-N2', { beneficiary_section: undefined });
  const book = bookFromFacts([factsFromPreview(a), factsFromPreview(b)]);
  const as = assessClaim(factsFromPreview(a), book, cat);
  const h = as.checks.find((x) => x.rule_id === 'H-01')!;
  assert.equal(h.status, 'done_flag');
  assert.equal(as.light, 'red');
});

test('a shared account between two ordinary beneficiaries is never exempt', () => {
  const a = row({ beneficiary_name: 'Test Beneficiary', bank_account: 'ACC-SHARED' }, { claim_id: 'IMP-S1', policy_ref: 'POL-S1' });
  const b = row({ beneficiary_name: 'Other Beneficiary', bank_account: 'ACC-SHARED' }, { claim_id: 'IMP-S2', policy_ref: 'POL-S2' });
  const book = bookFromFacts([factsFromPreview(a), factsFromPreview(b)]);
  const as = assessClaim(factsFromPreview(a), book, cat);
  assert.equal(as.checks.find((x) => x.rule_id === 'H-01')!.status, 'done_flag');
  assert.equal(as.light, 'red');
});

test('the safeguard never suppresses the secondary parlour-doctor anomaly: a shared certifying doctor still flags', () => {
  const a = parlourRow('IMP-D1', 'POL-D1', {}, { certifier_cluster_id: 'DR-STAMP-1' });
  const b = parlourRow('IMP-D2', 'POL-D2', {}, { certifier_cluster_id: 'DR-STAMP-1' });
  const book = bookFromFacts([factsFromPreview(a), factsFromPreview(b)]);
  const as = assessClaim(factsFromPreview(a), book, cat);
  assert.equal(as.checks.find((x) => x.rule_id === 'H-01')!.status, 'done_no_flag', 'bank explained by the parlour safeguard');
  const s5 = as.checks.find((x) => x.rule_id === 'S-05')!;
  assert.equal(s5.status, 'done_flag', 'shared certifying doctor still flags');
  assert.equal(as.light, 'amber');
});
