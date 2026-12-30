import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareFindings,
  ctFindingsFromChecks,
  demoInsurerFindingsFor,
  insurerFindingsFromReviews,
} from './investigatorComparison';
import type { CheckResult } from './routing/types';

function check(o: Partial<CheckResult>): CheckResult {
  return {
    rule_id: 'S-01', rule_name: 'Document inconsistency', kind: 'soft', family: 'documents',
    status: 'done_flag', counted: true, detail: 'Flagged.', evidence: [{ ref: 'ev:S-01', label: 'Documents' }],
    related_policies: [], missing: [], simulated: false, exemption_applied: null,
    not_counted_reason: null, required_verification: 'Verify with originals.', ...o,
  } as CheckResult;
}

test('claimtrace findings come only from checks that flagged', () => {
  const ct = ctFindingsFromChecks([
    check({ rule_id: 'S-01' }),
    check({ rule_id: 'H-02', status: 'done_no_flag', counted: false }),
    check({ rule_id: 'S-09', status: 'source_unavailable', simulated: true, counted: false }),
  ]);
  assert.deepEqual(ct.map((f) => f.key), ['S-01']);
});

test('insurer findings link by review rule codes and by cited evidence', () => {
  const checks = [check({ rule_id: 'S-01' }), check({ rule_id: 'H-01', rule_name: 'Shared account', evidence: [{ ref: 'ev:H-01', label: 'Bank' }] })];
  const byRule = insurerFindingsFromReviews([{
    rules: ['H-01'], reasons: [{ rule_id: 'H-01' }],
    actions: [{ action: 'confirm_irregularity', by: 'u1', by_role: 'investigator', reason: 'Same account on two policies.', evidence_refs: ['ev:H-01'], at: '2026-11-21T10:00:00Z' }],
  }], checks);
  assert.deepEqual(byRule.map((f) => f.key), ['H-01']);

  const byEvidence = insurerFindingsFromReviews([{
    rules: [], reasons: [],
    actions: [{ action: 'request_verification', by: 'u2', by_role: 'assessor', reason: 'Dates differ.', evidence_refs: ['ev:S-01'], at: '2026-11-21T11:00:00Z' }],
  }], checks);
  assert.deepEqual(byEvidence.map((f) => f.key), ['S-01']);
});

test('comparison outcomes: both found, claimtrace only, insurer only, disagreement, not compared', () => {
  const ct = ctFindingsFromChecks([check({ rule_id: 'S-01' }), check({ rule_id: 'H-01', rule_name: 'Shared account' })]);
  const insurer = insurerFindingsFromReviews([
    { rules: ['S-01'], actions: [{ action: 'confirm_irregularity', by: 'u', by_role: 'investigator', reason: 'Also found.', evidence_refs: [], at: '2026-11-21T10:00:00Z' }] },
    { rules: ['S-05'], reasons: [{ rule_id: 'S-05' }], actions: [{ action: 'confirm_irregularity', by: 'u', by_role: 'investigator', reason: 'Same doctor twice.', evidence_refs: [], at: '2026-11-21T10:05:00Z' }] },
  ], [check({ rule_id: 'S-01' }), check({ rule_id: 'H-01' }), check({ rule_id: 'S-05', status: 'done_no_flag', counted: false })]);

  const cmp = compareFindings(ct, insurer);
  assert.equal(cmp.compared, true);
  assert.equal(cmp.rows.find((r) => r.key === 'S-01')?.outcome, 'BOTH FOUND');
  assert.equal(cmp.rows.find((r) => r.key === 'H-01')?.outcome, 'CLAIMTRACE ONLY');
  assert.equal(cmp.rows.find((r) => r.key === 'S-05')?.outcome, 'INSURER ONLY');
  assert.deepEqual([cmp.both, cmp.ctOnly, cmp.insurerOnly, cmp.disagreements], [1, 1, 1, 0]);

  const clearing = compareFindings(ct, insurerFindingsFromReviews([
    { rules: ['S-01'], actions: [{ action: 'clear_for_normal_processing', by: 'u', by_role: 'claims_manager', reason: 'Clerical, confirmed with parlour.', evidence_refs: [], at: '2026-11-21T10:00:00Z' }] },
  ], [check({ rule_id: 'S-01' })]));
  assert.equal(clearing.rows.find((r) => r.key === 'S-01')?.outcome, 'DISAGREEMENT');

  const notCompared = compareFindings(ct, []);
  assert.equal(notCompared.compared, false);
  assert.ok(notCompared.rows.every((r) => r.outcome === 'NOT COMPARED'));
});

test('demo investigator findings are gated to the labelled synthetic worked example', () => {
  assert.equal(demoInsurerFindingsFor('SYN-TL-02', false).length, 0, 'never for live claims');
  assert.equal(demoInsurerFindingsFor('CLM-REAL-1', true).length, 0, 'only the worked-example claim');
  const demo = demoInsurerFindingsFor('SYN-TL-02', true);
  assert.equal(demo.length, 1);
  assert.equal(demo[0].demo, true);
  assert.equal(demo[0].key, 'S-01');
});
