import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot, snapshotFingerprint, SNAPSHOT_ID } from './lumenSnapshot';
import { answerQuestion } from './lumenEngine';
import { supportedQuestions } from './lumenCompiler';

// Golden values captured from the retired Python/Lumen service over the same
// seeded snapshot (lumen-service/, removed in Task B). The in-process engine
// must reproduce them exactly; banking/phone tie order at the LIMIT boundary
// was parallel-dependent in DuckDB, so those intents pin the planted rows and
// ordering invariants instead of the full row set.

test('snapshot identity matches the retired Python service fingerprint', () => {
  const snapshot = buildSnapshot();
  assert.equal(SNAPSHOT_ID, 'synthetic-demo-20261230-r1');
  assert.equal(snapshotFingerprint(snapshot), '2aaddfa91a80');
  assert.equal(snapshot.claims.length, 540);
  assert.equal(snapshot.findings.length, 795);
  assert.equal(snapshot.evidence_items.length, 3240);
  assert.equal(snapshot.financials.length, 540);
  assert.deepEqual({ ...snapshot.claims[0] }, {
    claim_id: 'SYN-CLM-0001',
    insured_token: 'INS-0235',
    bank_token: 'BNK-499654A7',
    phone_token: 'PHN-FC00B2AC',
    beneficiary_token: 'INS-0294',
    provider_id: 'PROVIDER-07',
    product_class: 'funeral',
    rag: 'GREEN',
    status: 'closed',
    inception_date: '2024-12-10',
    death_date: '2026-10-17',
    lodged_month: '2026-10',
    waiting_days: 676,
  });
  // Deliberate plants: claims 10..13 share BNK-51ED02AA across three insured persons.
  assert.deepEqual(
    snapshot.claims.slice(10, 14).map((c) => [c.claim_id, c.bank_token, c.insured_token]),
    [
      ['SYN-CLM-0011', 'BNK-51ED02AA', 'INS-0008'],
      ['SYN-CLM-0012', 'BNK-51ED02AA', 'INS-0008'],
      ['SYN-CLM-0013', 'BNK-51ED02AA', 'INS-0042'],
      ['SYN-CLM-0014', 'BNK-51ED02AA', 'INS-0097'],
    ],
  );
});

test('banking known answer: the planted shared reference with exact figures', () => {
  const answer = answerQuestion('Which banking references are shared across different insured persons?');
  assert.equal(answer.unsupported, false);
  assert.equal(answer.intent, 'banking_patterns');
  assert.equal(answer.title, 'Banking references shared across different insured persons');
  assert.equal(answer.explanation_level, 'Confirmed');
  assert.equal(answer.dataset, 'synthetic-demo');
  assert.equal(answer.snapshot_id, 'synthetic-demo-20261230-r1');
  assert.equal(answer.snapshot_fingerprint, '2aaddfa91a80');
  assert.equal(answer.data_months, '2026-07..2026-12');
  assert.deepEqual(answer.columns, ['banking_reference', 'claims', 'insured_persons', 'first_seen_month', 'last_seen_month', 'claim_refs']);
  assert.equal(answer.row_count, 50);
  assert.ok(answer.sql?.includes('GROUP BY bank_token'));
  const plant = answer.rows.find((r) => r.banking_reference === 'BNK-51ED02AA');
  assert.deepEqual(plant, {
    banking_reference: 'BNK-51ED02AA',
    claims: 4,
    insured_persons: 3,
    first_seen_month: '2026-08',
    last_seen_month: '2026-12',
    claim_refs: ['SYN-CLM-0011', 'SYN-CLM-0012', 'SYN-CLM-0013', 'SYN-CLM-0014'],
  });
  for (const row of answer.rows) assert.ok(Number(row.insured_persons) > 1);
  for (let i = 1; i < answer.rows.length; i++) {
    assert.ok(Number(answer.rows[i - 1]!.claims) >= Number(answer.rows[i]!.claims), 'claims ordered descending');
  }
});

test('banking six-month cohort adds the lodged-month filter to the SQL', () => {
  const answer = answerQuestion('Which banking references are shared across different insured persons in the last six months?');
  assert.equal(answer.intent, 'banking_patterns');
  assert.ok(answer.sql?.includes("WHERE lodged_month >= '2026-07'"), answer.sql ?? '');
  assert.ok(answer.rows.some((r) => r.banking_reference === 'BNK-51ED02AA'));
});

test('phone planted pair is found with both insured persons', () => {
  const answer = answerQuestion('Which phone references appear on claims for different insured persons?');
  assert.equal(answer.intent, 'phone_patterns');
  const plant = answer.rows.find((r) => r.phone_reference === 'PHN-88C41D07');
  assert.ok(plant, 'planted phone reference present');
  assert.equal(plant.claims, 2);
  assert.equal(plant.insured_persons, 2);
  for (const row of answer.rows) assert.ok(Number(row.insured_persons) > 1);
});

test('rag trend matches the golden monthly distribution', () => {
  const answer = answerQuestion('Compare the number of Red and Amber claims over the past six months.');
  assert.equal(answer.intent, 'rag_trend');
  assert.equal(answer.chart?.type, 'line');
  assert.deepEqual(answer.rows, [
    { month: '2026-07', red: 16, amber: 26, green: 32, grey: 7, total_claims: 81 },
    { month: '2026-08', red: 11, amber: 24, green: 39, grey: 11, total_claims: 85 },
    { month: '2026-09', red: 20, amber: 28, green: 41, grey: 9, total_claims: 98 },
    { month: '2026-10', red: 21, amber: 24, green: 42, grey: 8, total_claims: 95 },
    { month: '2026-11', red: 14, amber: 27, green: 51, grey: 6, total_claims: 98 },
    { month: '2026-12', red: 7, amber: 27, green: 40, grey: 9, total_claims: 83 },
  ]);
});

test('financial measures stay separate and match the golden monthly sums', () => {
  const answer = answerQuestion('What potential exposure has been identified?');
  assert.equal(answer.intent, 'financial_measures');
  assert.deepEqual(answer.rows, [
    { month: '2026-07', potential_exposure_cents: 229982645, finance_verified_cents: 44693886, recovered_cash_cents: 3235808, investigation_cost_cents: 6530121 },
    { month: '2026-08', potential_exposure_cents: 182794777, finance_verified_cents: 47522972, recovered_cash_cents: 17329112, investigation_cost_cents: 6768278 },
    { month: '2026-09', potential_exposure_cents: 359841097, finance_verified_cents: 33269846, recovered_cash_cents: 0, investigation_cost_cents: 8031048 },
    { month: '2026-10', potential_exposure_cents: 344175209, finance_verified_cents: 44227933, recovered_cash_cents: 11024762, investigation_cost_cents: 7575684 },
    { month: '2026-11', potential_exposure_cents: 294182461, finance_verified_cents: 67535604, recovered_cash_cents: 28051477, investigation_cost_cents: 6892324 },
    { month: '2026-12', potential_exposure_cents: 215604062, finance_verified_cents: 28127311, recovered_cash_cents: 11192768, investigation_cost_cents: 5472238 },
  ]);
});

test('provider concentration matches the golden ranking (PROVIDER-03 first)', () => {
  const answer = answerQuestion('Which providers appear most frequently in review leads?');
  assert.equal(answer.intent, 'provider_concentration');
  assert.deepEqual(answer.rows, [
    { provider: 'PROVIDER-03', review_leads: 111, claims_affected: 84 },
    { provider: 'PROVIDER-04', review_leads: 74, claims_affected: 41 },
    { provider: 'PROVIDER-05', review_leads: 68, claims_affected: 40 },
    { provider: 'PROVIDER-08', review_leads: 65, claims_affected: 40 },
    { provider: 'PROVIDER-02', review_leads: 56, claims_affected: 34 },
    { provider: 'PROVIDER-06', review_leads: 55, claims_affected: 29 },
    { provider: 'PROVIDER-01', review_leads: 51, claims_affected: 31 },
    { provider: 'PROVIDER-07', review_leads: 46, claims_affected: 35 },
  ]);
});

test('check frequency: golden first row and full multiset', () => {
  const answer = answerQuestion('What are the most common qualification checks producing findings?');
  assert.equal(answer.intent, 'check_frequency');
  assert.equal(answer.row_count, 16);
  assert.deepEqual(answer.rows[0], { check_id: 'S-01', review_leads: 61, claims_affected: 61 });
  // Tie order (H-03/S-02 at 33, XC-01/S-09 at 24, C-01/S-06 at 19) was
  // parallel-dependent in DuckDB; compare the multiset sorted by check id.
  const byCheck = [...answer.rows].sort((a, b) => String(a.check_id).localeCompare(String(b.check_id)));
  assert.deepEqual(
    byCheck.map((r) => [r.check_id, r.review_leads]),
    [
      ['C-01', 19], ['DF-01', 43], ['H-01', 48], ['H-02', 39], ['H-03', 33],
      ['PK-01', 23], ['S-01', 61], ['S-02', 33], ['S-03', 44], ['S-04', 27],
      ['S-05', 32], ['S-06', 19], ['S-07', 28], ['S-08', 29], ['S-09', 24], ['XC-01', 24],
    ],
  );
});

test('missing evidence matches golden counts; bank-statement variant narrows to one row', () => {
  const answer = answerQuestion('Which document types are most frequently missing?');
  assert.equal(answer.intent, 'missing_evidence');
  assert.deepEqual(answer.rows, [
    { doc_type: 'Bank statement', missing_documents: 145, claims_affected: 145 },
    { doc_type: 'Proof of residential address', missing_documents: 84, claims_affected: 84 },
    { doc_type: 'Policy schedule excerpt', missing_documents: 67, claims_affected: 67 },
    { doc_type: 'Identity document', missing_documents: 60, claims_affected: 60 },
    { doc_type: 'Burial order', missing_documents: 57, claims_affected: 57 },
    { doc_type: 'Death certificate (BI-1663)', missing_documents: 27, claims_affected: 27 },
  ]);
  const onlyBank = answerQuestion('Which bank statement documents are most frequently missing?');
  assert.equal(onlyBank.intent, 'missing_evidence');
  assert.deepEqual(onlyBank.rows, [
    { doc_type: 'Bank statement', missing_documents: 145, claims_affected: 145 },
  ]);
});

test('multiple independent leads match golden group counts and example refs', () => {
  const answer = answerQuestion('Which claims have multiple independent review leads?');
  assert.equal(answer.intent, 'multiple_leads');
  assert.deepEqual(answer.rows, [
    { independent_lead_checks: 4, claims: 5, example_claim_refs: ['SYN-CLM-0010', 'SYN-CLM-0014', 'SYN-CLM-0150', 'SYN-CLM-0356', 'SYN-CLM-0416'] },
    { independent_lead_checks: 3, claims: 36, example_claim_refs: ['SYN-CLM-0002', 'SYN-CLM-0033', 'SYN-CLM-0042', 'SYN-CLM-0045', 'SYN-CLM-0056', 'SYN-CLM-0072'] },
    { independent_lead_checks: 2, claims: 105, example_claim_refs: ['SYN-CLM-0006', 'SYN-CLM-0007', 'SYN-CLM-0019', 'SYN-CLM-0020', 'SYN-CLM-0021', 'SYN-CLM-0028'] },
  ]);
});

test('waiting-period boundary: golden first row, plants, and range invariant', () => {
  const answer = answerQuestion('Show claims with policy inception and death dates close to the waiting-period boundary.');
  assert.equal(answer.intent, 'waiting_boundary');
  assert.equal(answer.row_count, 20);
  assert.deepEqual(answer.rows[0], {
    claim_id: 'SYN-CLM-0215',
    provider_id: 'PROVIDER-08',
    product_class: 'funeral',
    rag: 'AMBER',
    waiting_days: 82,
    inception_date: '2026-07-03',
    death_date: '2026-09-23',
  });
  const byId = new Map(answer.rows.map((r) => [r.claim_id, r]));
  assert.equal(byId.get('SYN-CLM-0031')?.waiting_days, 84);
  assert.equal(byId.get('SYN-CLM-0032')?.waiting_days, 89);
  assert.equal(byId.get('SYN-CLM-0033')?.waiting_days, 91);
  assert.equal(byId.get('SYN-CLM-0034')?.waiting_days, 93);
  assert.equal(byId.get('SYN-CLM-0035')?.waiting_days, 97);
  for (const row of answer.rows) {
    assert.ok(Number(row.waiting_days) >= 80 && Number(row.waiting_days) <= 100);
  }
});

test('awaiting-review question reaches the workload intent (substring-trap fix)', () => {
  const answer = answerQuestion('What is awaiting human review?');
  assert.equal(answer.intent, 'operational_workload');
  assert.deepEqual(answer.rows, [
    { status: 'awaiting_review', claims: 181, red: 27, amber: 60 },
    { status: 'decided', claims: 166, red: 30, amber: 43 },
    { status: 'in_investigation', claims: 121, red: 18, amber: 34 },
    { status: 'closed', claims: 72, red: 14, amber: 19 },
  ]);
  const also = answerQuestion('How many claims are awaiting human review?');
  assert.equal(also.intent, 'operational_workload');
});

test('every prompt-library question is supported', () => {
  for (const q of supportedQuestions()) {
    const answer = answerQuestion(q);
    assert.equal(answer.unsupported, false, `should be supported: ${q}`);
  }
});

test('unsupported question returns the honest not-found shape with the supported list', () => {
  const answer = answerQuestion('What is the airspeed velocity of an unladen swallow?');
  assert.equal(answer.unsupported, true);
  assert.equal(answer.explanation_level, 'Not found');
  assert.equal(answer.sql, null);
  assert.deepEqual(answer.rows, []);
  assert.equal(answer.row_count, 0);
  assert.ok(answer.supported_questions?.includes('Which banking references are shared across different insured persons?'));
});
