import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStressBook, scoreStressBook, THIN_FILE_BLIND, type StressPattern } from './stressBook';
import { analyseRows, type Finding } from './leakageEngine';
import { buildSixMonthReview } from './sixMonthReview';
import { scoreClaim, tierFromScore } from './riskTiering';

// S2 / S3 / S6 from the Success Definition, on a small stress book so CI stays fast.
// scripts/stress/run.mts runs the 15k, 30k and 100k books.
for (const [name, opts, skip] of [
  ['full columns', {}, new Set<StressPattern>()],
  ['no household column', { household: false }, new Set<StressPattern>()],
  ['thin file', { thin: true }, THIN_FILE_BLIND],
] as const) {
  test(`F-4 stress book (${name}): S2 recall and S3 precision`, () => {
    const book = buildStressBook({ claims: 4000, ...opts });
    const review = buildSixMonthReview(book.rows, { synthetic: true });
    const s = scoreStressBook(book, review.suspicious, skip);
    assert.ok(s.recall_high_or_medium >= 0.95, `planted in High/Medium ${s.high_or_medium}/${s.planted}`);
    assert.ok(s.ring_recall_high >= 0.7, `rings in High ${s.ring_high}/${s.ring_claims}`);
    assert.ok(s.control_high_rate <= 0.02, `controls in High ${s.controls_high}/${s.controls}`);
    assert.ok(s.tiers.High > 0, 'High tier is never empty on a book with planted rings');
  });
}

const row = (o: Record<string, string>) => ({ claim_ref: 'SYN-1', policy_ref: 'SYN-P1', insured_id: 'SYN-I1', insured_name: 'SYN Ann Nel', policyholder_id: 'SYN-I1', claimant_name: 'SYN Bo Nel', beneficiary_name: '', bank_account: '', phone: '', document_hash: '', funeral_parlour: '', doctor: '', agent: '', amount_zar: '1000', claim_date: '2026-05-01', policy_inception_date: '2020-01-01', status: 'Paid', household: '', ...o });
const finding = (rule: string, rows: ReturnType<typeof row>[]): Finding => ({ id: 'LEAK-1', rule, subject: 's', claim_refs: rows.map((r) => r.claim_ref), amount_flagged_zar: 0, amount_unknown_rows: 0, reason: '', innocent_explanation: '', next_check: '', death_checklist: false, tracing: false, evidence_rows: rows, status: 'Needs human investigation', evidence_class: 'Inference' });

test('a ring of four unrelated claims on one account is High on its own, with the reason shown', () => {
  const rows = ['Dube', 'Nel', 'Zulu', 'Pillay'].map((s, i) => row({ claim_ref: `SYN-${i}`, insured_id: `SYN-I${i}`, insured_name: `SYN A${i} ${s}`, claimant_name: `SYN C${i} ${s}` }));
  const r = scoreClaim([finding('Shared bank account across unrelated claims', rows)], [rows[0]]);
  assert.equal(r.tier, 'High');
  assert.match(r.basis, /links at least 4/);
  assert.match(r.basis, /lead, not a finding of fraud/);
});

test('a same-surname group is softened to Medium, never cleared, and says why', () => {
  const rows = [0, 1, 2, 3, 4].map((i) => row({ claim_ref: `SYN-${i}`, insured_id: `SYN-I${i}`, insured_name: `SYN A${i} Dlamini`, claimant_name: `SYN C${i} Dlamini` }));
  const r = scoreClaim([finding('Shared bank account across unrelated claims', rows)], [rows[0]]);
  assert.equal(r.tier, 'Medium');
  assert.match(r.basis, /one family/);
});

test('one claimant collecting for every life is not treated as a family', () => {
  const rows = [0, 1, 2, 3, 4].map((i) => row({ claim_ref: `SYN-${i}`, insured_id: `SYN-I${i}`, insured_name: '', claimant_name: 'SYN Collector Dlamini', beneficiary_name: 'SYN Collector Dlamini' }));
  assert.equal(scoreClaim([finding('Beneficiary across unrelated lives', rows)], [rows[0]]).tier, 'High');
});

test('same life on three policies held by different people is High (murder-for-money signature)', () => {
  const rows = [0, 1, 2].map((i) => row({ claim_ref: `SYN-${i}`, policy_ref: `SYN-P${i}`, policyholder_id: `SYN-H${i}` }));
  assert.equal(scoreClaim([finding('Same insured identity paid more than once', rows)], [rows[0]]).tier, 'High');
});

test('an early claim inside the waiting period is Medium; months 7-12 are Medium too; two independent families stack', () => {
  const early = row({ policy_inception_date: '2026-03-15' });
  const late = row({ policy_inception_date: '2025-09-01' });
  assert.equal(scoreClaim([finding('Claim soon after policy start', [early])], [early]).tier, 'Medium');
  assert.equal(scoreClaim([finding('Claim soon after policy start', [late])], [late]).tier, 'Medium');
  const both = scoreClaim([finding('Claim soon after policy start', [early]), finding('Reused document across claims', [early, row({ claim_ref: 'SYN-2' })])], [early]);
  assert.equal(both.tier, 'High');
  assert.match(both.basis, /\+1/);
  assert.equal(tierFromScore(2), 'Low');
});
