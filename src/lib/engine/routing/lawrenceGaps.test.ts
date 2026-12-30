// SYNTHETIC DATA, no real people. Lawrence's TR4716 checks, engine side:
// Section A email/address cross-policy matching (H-01/S-08), S-05 doctor-province
// geography + cluster concentration, employer-group facts (Sections G/H), and the
// staff-volume audit over recorded dispositions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assessClaim } from './assess';
import { defaultCatalogue } from './catalogue';
import { SCENARIOS, scenarioBook, factsFromPreview, markDoctorClusters, markInvoiceDuplicates } from './scenarios';
import { staffVolumeAudit } from './staffAudit';
import type { BookPolicy, Fact, RoutingFacts } from './types';
import type { ClaimPreviewRecord } from '../types';
import { SYNTHETIC_CLAIMS_PREVIEW } from '../../../../db/seeds/syntheticData';

const cat = defaultCatalogue();
const rec = <T,>(value: T, ref = 'r'): Fact<T> => ({ value, source: 'insurer_record', evidence_ref: ref });
const baseFacts = (): RoutingFacts => ({ ...SCENARIOS[0].facts });
const extraBook = (extra: BookPolicy[]) => ({
  source: 'insurer_record' as const,
  policies: [...scenarioBook().policies, ...extra],
});
const check = (a: ReturnType<typeof assessClaim>, id: string) => a.checks.find((c) => c.rule_id === id)!;

// ---- #7: Section A email / physical address matched across policies --------

test('shared claimant email across policies flags H-01 (case-insensitive)', () => {
  const book = extraBook([{ policy_ref: 'POL-EXTRA-1', email: 'shared@example.test', evidence_ref: 'policy-book:POL-EXTRA-1' }]);
  const a = assessClaim({ ...baseFacts(), email: rec('Shared@Example.Test') }, book, cat);
  const h = check(a, 'H-01');
  assert.equal(h.status, 'done_flag');
  assert.equal(h.counted, true);
  assert.match(h.detail, /email/);
  assert.deepEqual(h.related_policies, ['POL-EXTRA-1']);
  assert.equal(a.light, 'red');
});

test('shared physical address across policies flags H-01 (punctuation-insensitive)', () => {
  const book = extraBook([{ policy_ref: 'POL-EXTRA-2', physical_address: '14 example street johannesburg 2001', evidence_ref: 'policy-book:POL-EXTRA-2' }]);
  const a = assessClaim({ ...baseFacts(), physical_address: rec('14 Example Street, Johannesburg, 2001') }, book, cat);
  const h = check(a, 'H-01');
  assert.equal(h.status, 'done_flag');
  assert.match(h.detail, /physical address/);
});

test('email/address are optional: absent contact facts never block H-01', () => {
  // Base scenario 1 carries no email/address and stays green...
  const a = assessClaim(baseFacts(), scenarioBook(), cat);
  assert.equal(a.light, 'green');
  assert.equal(check(a, 'H-01').status, 'done_no_flag');
  // ...and a claim with an email nobody else holds is still green.
  const b = assessClaim({ ...baseFacts(), email: rec('only-me@example.test'), physical_address: rec('1 Unique Road, Pretoria') }, scenarioBook(), cat);
  assert.equal(b.light, 'green');
  // The three required fields still govern info_missing exactly as before.
  const none: Fact<string> = { value: null, source: 'insurer_record' };
  const c = assessClaim({ ...baseFacts(), bank_account: none, phone: none, beneficiary_id: none, email: rec('x@example.test') }, scenarioBook(), cat);
  assert.equal(check(c, 'H-01').status, 'info_missing');
});

test('a verified relationship explains a shared email, exactly like a shared bank account', () => {
  const book = extraBook([{ policy_ref: 'POL-EXTRA-3', email: 'family@example.test', evidence_ref: 'policy-book:POL-EXTRA-3' }]);
  const a = assessClaim({
    ...baseFacts(),
    email: rec('family@example.test'),
    declared_links: [{ policy_ref: 'POL-EXTRA-3', kind: 'family', verified: true, evidence_ref: 'r' }],
  }, book, cat);
  const h = check(a, 'H-01');
  assert.equal(h.status, 'done_no_flag');
  assert.match(h.exemption_applied ?? '', /family/i);
});

// ---- #3: S-05 doctor-province geography + cluster concentration ------------

test('doctor province differing from province of death flags S-05 on geography alone', () => {
  const a = assessClaim({
    ...baseFacts(),
    certifier_province: rec('Gauteng', 'r-doc'),
    death_province: rec('Limpopo', 'r-death'),
  }, scenarioBook(), cat);
  const s = check(a, 'S-05');
  assert.equal(s.status, 'done_flag');
  assert.equal(s.counted, true);
  assert.match(s.detail, /Gauteng/);
  assert.match(s.detail, /Limpopo/);
});

test('same doctor and death province does not flag S-05', () => {
  const a = assessClaim({
    ...baseFacts(),
    certifier_province: rec('Gauteng'),
    death_province: rec('Gauteng'),
  }, scenarioBook(), cat);
  assert.equal(check(a, 'S-05').status, 'done_no_flag');
});

test('cluster marking records how many claims share the doctor, and S-05 says so', () => {
  const facts = [1, 2, 3].map((n) => ({
    ...baseFacts(),
    claim_ref: `SYN-TL-0${n}`,
    certifier_cluster: rec('DR-CONCENTRATED', 'r-doc'),
  }));
  const marked = markDoctorClusters(facts);
  assert.equal(marked[0].certifier_cluster_size?.value, 3);
  const a = assessClaim(marked[0], scenarioBook(), cat);
  const s = check(a, 'S-05');
  assert.equal(s.status, 'done_flag');
  assert.match(s.detail, /3 claims/);
});

// ---- #6/#7 facts: file columns and the synthetic fixture -------------------

test('factsFromPreview carries email, address, provinces and the employer flag from the file', () => {
  const row: ClaimPreviewRecord = {
    claim_id: 'CLM-FILE-1', policy_ref: 'POL-FILE-1', deceased_alias: 'File Person',
    submitted_at: '2026-12-01T00:00:00.000Z', death_to_reg_days: 2, inception_to_death_days: 900,
    bi1663_box24_word_of_mouth: false, living_person_signal: false, dha_office_outlier: false,
    certifier_cluster_id: null, parlour_name: '', voluntary_parlour_elected: false,
    avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: 25000,
    has_dispute_notice: false, dispute_opened_at: null, dispute_reason: null, status: 'UPLOADED_SAMPLE',
    routing_source: {
      product_code: 'SYN-FUN-STD', email: 'Claimant@Example.Test', physical_address: '9 Loop Street, Cape Town',
      doctor_province: 'Limpopo', death_province: 'Gauteng', employer_policy: true,
    },
  };
  const f = factsFromPreview(row);
  assert.equal(f.email?.value, 'claimant@example.test');
  assert.equal(f.physical_address?.value, '9 Loop Street, Cape Town');
  assert.equal(f.certifier_province?.value, 'Limpopo');
  assert.equal(f.death_province?.value, 'Gauteng');
  assert.equal(f.employer_policy?.value, true);
});

test('the synthetic CLM-001 fixture is an individual policy: employer flag false, contact facts present', () => {
  const row = SYNTHETIC_CLAIMS_PREVIEW.find((c) => c.claim_id === 'SYN-CLM-001')!;
  const f = factsFromPreview(row);
  assert.equal(f.employer_policy?.value, false);
  assert.equal(f.email?.value, 'sipho.mokoena@example.test');
});

// ---- #8: staff-volume audit -------------------------------------------------

test('staff-volume audit flags a person clearing many incomplete claims, and only them', () => {
  const incomplete = new Map<string, { completeness: string }>();
  const reviews = [];
  for (let i = 0; i < 6; i++) {
    incomplete.set(`INC-${i}`, { completeness: 'not_fully_assessed' });
    incomplete.set(`OK-${i}`, { completeness: 'complete' });
    reviews.push({ claim_ref: `INC-${i}`, actions: [{ action: 'clear_for_normal_processing', by: 'joe', by_role: 'assessor', at: `2026-12-0${i + 1}` }] });
    reviews.push({ claim_ref: `OK-${i}`, actions: [{ action: 'clear_for_normal_processing', by: 'amy', by_role: 'assessor', at: `2026-12-0${i + 1}` }] });
    reviews.push({ claim_ref: `INC-${i}`, actions: [{ action: 'request_verification', by: 'bob', by_role: 'assessor', at: `2026-12-0${i + 1}` }] });
  }
  const report = staffVolumeAudit(reviews, incomplete);
  assert.equal(report.threshold, 5);
  assert.equal(report.clearing_actions, 12);
  const joe = report.users.find((u) => u.user_id === 'joe')!;
  const amy = report.users.find((u) => u.user_id === 'amy')!;
  assert.equal(joe.cleared_incomplete, 6);
  assert.equal(joe.flagged, true);
  assert.equal(amy.cleared_incomplete, 0);
  assert.equal(amy.flagged, false);
  assert.deepEqual(report.flagged.map((u) => u.user_id), ['joe']);
  assert.equal(report.users.some((u) => u.user_id === 'bob'), false);
});

// ---- Master reference rows 5/11/15/27: ID check digit, invoice duplicates,
// sum-assured ceiling, interim death certificate -----------------------------

test('a deceased ID number failing its check digit flags S-01 without attached documents', () => {
  const facts = { ...baseFacts(), deceased_id: rec('7905024612081', 'r-id'), document_inconsistencies: undefined, documents_supplied: undefined };
  const a = assessClaim(facts, scenarioBook(), cat);
  const s01 = check(a, 'S-01');
  assert.equal(s01.status, 'done_flag');
  assert.match(s01.detail, /check digit/);
});

test('a valid deceased ID number adds no S-01 inconsistency', () => {
  const facts = { ...baseFacts(), deceased_id: rec('7905024612080', 'r-id'), document_inconsistencies: undefined, documents_supplied: undefined };
  const a = assessClaim(facts, scenarioBook(), cat);
  assert.doesNotMatch(check(a, 'S-01').detail, /check digit/);
});

test('a claim amount above the sum assured flags S-01', () => {
  const facts = { ...baseFacts(), sum_assured_cents: rec(2_000_000, 'r-sched'), document_inconsistencies: undefined, documents_supplied: undefined };
  const a = assessClaim(facts, scenarioBook(), cat);
  const s01 = check(a, 'S-01');
  assert.equal(s01.status, 'done_flag');
  assert.match(s01.detail, /sum assured/);
});

test('the same parlour invoice reference on two claims marks both; a unique reference is untouched', () => {
  const mk = (ref: string, inv: string) => ({
    ...baseFacts(), claim_ref: ref, parlour_invoice_ref: rec(inv, 'r-invoice'),
  });
  const marked = markInvoiceDuplicates([mk('SYN-TL-01', 'INV-77'), mk('SYN-TL-02', 'INV-77'), mk('SYN-TL-03', 'INV-99')]);
  const summaries = (i: number) => (marked[i].document_inconsistencies?.value ?? []).map((d) => d.summary).join(' ');
  assert.match(summaries(0), /INV-77/);
  assert.match(summaries(1), /INV-77/);
  assert.doesNotMatch(summaries(2), /INV-99/);
  const a = assessClaim(marked[0], scenarioBook(), cat);
  assert.equal(check(a, 'S-01').status, 'done_flag');
  assert.match(check(a, 'S-01').detail, /INV-77/);
});

test('factsFromPreview carries deceased ID, invoice ref, sum assured and the interim flag', () => {
  const row: ClaimPreviewRecord = {
    claim_id: 'CLM-FILE-2', policy_ref: 'POL-FILE-2', deceased_alias: 'File Person',
    submitted_at: '2026-12-01T00:00:00.000Z', death_to_reg_days: 2, inception_to_death_days: 900,
    bi1663_box24_word_of_mouth: false, living_person_signal: false, dha_office_outlier: false,
    certifier_cluster_id: null, parlour_name: '', voluntary_parlour_elected: false,
    avs_r_status: 'UNVERIFIED', agent_churn_flag: false, claim_amount: 25000,
    has_dispute_notice: false, dispute_opened_at: null, dispute_reason: null, status: 'UPLOADED_SAMPLE',
    routing_source: {
      product_code: 'SYN-FUN-STD', insured_id: '7905 0246 1208 0', parlour_invoice_ref: 'INV-55',
      sum_assured_zar: '180000', interim_death_certificate: true,
    },
  };
  const f = factsFromPreview(row);
  assert.equal(f.deceased_id?.value, '7905024612080');
  assert.equal(f.parlour_invoice_ref?.value, 'INV-55');
  assert.equal(f.sum_assured_cents?.value, 18_000_000);
  assert.equal(f.interim_death_certificate?.value, true);
});
