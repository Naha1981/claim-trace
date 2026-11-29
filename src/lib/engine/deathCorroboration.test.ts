import test from 'node:test';
import assert from 'node:assert/strict';
import { corroborateDeath, EVIDENCE_GROUPS, type ClaimContext, type DeathEvidence } from './deathCorroboration';

// P1-3 (Test 3): corroboration needs >=2 independent groups; conflicts are
// human-review tasks with innocent explanations; never a verdict.

const baseClaim: ClaimContext = {
  claim_id: 'CLM-2026-00421', deceased_person_id: 'psn_dec1', date_of_death: '2026-11-20',
  other_claims: [], post_death_activity: [],
};
const ev = (group: DeathEvidence['group'], id: string): DeathEvidence => ({ evidence_id: id, group, source: 'sample', description: `${group} evidence` });

test('two independent groups corroborate; one group is partial; none is a gap', () => {
  assert.equal(corroborateDeath(baseClaim, [ev('medical', 'e1'), ev('mortuary', 'e2')]).status, 'corroborated');
  assert.equal(corroborateDeath(baseClaim, [ev('medical', 'e1'), ev('medical', 'e2')]).status, 'partially_corroborated');
  const gap = corroborateDeath(baseClaim, []);
  assert.equal(gap.status, 'data_gap');
  assert.equal(gap.human_review_required, true);
});

test('six evidence groups are registered', () => {
  assert.deepEqual(Object.keys(EVIDENCE_GROUPS).sort(), ['community', 'financial', 'medical', 'mortuary', 'police', 'telecom']);
});

test('post-death activity is a conflict with innocent explanations, never a verdict', () => {
  const r = corroborateDeath(
    { ...baseClaim, post_death_activity: [{ kind: 'bank', description: 'Debit order posted', at: '2026-11-25' }] },
    [ev('medical', 'e1'), ev('mortuary', 'e2')],
  );
  assert.equal(r.status, 'conflicts_for_human_review');
  assert.equal(r.conflicts[0].kind, 'post_death_activity');
  assert.ok(r.conflicts[0].innocent_explanations.length >= 2);
  assert.ok(r.conflicts[0].human_review_task.includes('person'));
  assert.equal(r.never_a_verdict, true);
  // Activity before the recorded death is not a conflict.
  const before = corroborateDeath(
    { ...baseClaim, post_death_activity: [{ kind: 'bank', description: 'Normal debit order', at: '2026-11-15' }] },
    [ev('medical', 'e1'), ev('mortuary', 'e2')],
  );
  assert.equal(before.status, 'corroborated');
});

test('duplicate death claim and shared certificate/doctor/mortuary each flag for review', () => {
  const r = corroborateDeath(
    { ...baseClaim, other_claims: [{ claim_id: 'CLM-2026-00555', deceased_person_id: 'psn_dec1' }] },
    [ev('medical', 'e1')],
    { same_certificate_hash: ['CLM-2026-00555'], same_doctor_signature: ['CLM-2026-00666'], same_mortuary: ['CLM-2026-00777'] },
  );
  assert.deepEqual(r.conflicts.map((c) => c.kind).sort(), ['duplicate_death_claim', 'shared_death_certificate', 'shared_doctor_signature', 'shared_mortuary']);
  assert.ok(r.conflicts.every((c) => c.innocent_explanations.length >= 1));
  assert.ok(!JSON.stringify(r).match(/fake death|fraudster|forged/i));
});
