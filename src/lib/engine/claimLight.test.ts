import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClaimPreviewRecord } from './types';
import { claimLight, scoreWhy, countLights, byLight, CLAIM_LIGHT_WORD, recoveryVerdict, lightDeadlineMatrix, deadlineBucket } from './claimLight';
import type { RouteLight } from './routing/types';

// SYNTHETIC DATA, no real people.
const base: ClaimPreviewRecord = {
  claim_id: 'SYN-CLM-T01', policy_ref: 'POL-SYN-T01', deceased_alias: 'Sample A', submitted_at: '2026-11-19T08:00:00Z',
  death_to_reg_days: 3, inception_to_death_days: 400, bi1663_box24_word_of_mouth: false, living_person_signal: false,
  dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'Sample Parlour', voluntary_parlour_elected: false,
  avs_r_status: 'MATCHED', agent_churn_flag: false, claim_amount: 10000, has_dispute_notice: false,
  dispute_opened_at: null, dispute_reason: null, status: 'IN_REVIEW',
};
const c = (p: Partial<ClaimPreviewRecord>): ClaimPreviewRecord => ({ ...base, ...p });

// Since 14 Dec 2026 this per-claim view follows the insurer traffic-light model
// (src/lib/engine/routing). The old "three ordinary checks make red" and
// "bank not checked makes amber" rules were removed on purpose; these tests
// pin the approved behaviour instead.

test('no indicator and a simulated bank check: not fully assessed, never green', () => {
  assert.deepEqual(claimLight(base), { light: 'not_assessed', reasons: [], hits: 0, gaps: ['Bank check is simulated, not verified'] });
  for (const s of ['MATCHED', 'MISMATCH', 'UNVERIFIED'] as const) assert.notEqual(claimLight(c({ avs_r_status: s })).light, 'green', s);
});

test('the simulated bank check is never counted: a mismatch is not a reason and not red', () => {
  const r = claimLight(c({ avs_r_status: 'MISMATCH' }));
  assert.equal(r.hits, 0);
  assert.equal(r.reasons.length, 0);
  assert.notEqual(r.light, 'red');
  assert.equal(claimLight(c({ avs_r_status: 'UNVERIFIED' })).hits, 0, 'an unchecked bank account is a gap, not an indicator');
});

test('each soft indicator on the claim\'s own fields is amber (pay normally, review after payment)', () => {
  for (const p of [{ dha_office_outlier: true }, { bi1663_box24_word_of_mouth: true }, { certifier_cluster_id: 'CL-1' }, { agent_churn_flag: true }]) {
    const r = claimLight(c(p));
    assert.equal(r.light, 'amber', JSON.stringify(p));
    assert.equal(r.hits, 1);
  }
});

test('step 3 (D1): a living-person signal holds before payout — red in this view too, so no surface disagrees with the server', () => {
  const r = claimLight(c({ living_person_signal: true }));
  assert.equal(r.light, 'red');
  assert.equal(r.hits, 1);
  assert.match(scoreWhy(c({ living_person_signal: true })), /hold for a person to check before payout/);
});

test('three or four soft indicators stay amber: no approved combination rule exists', () => {
  assert.equal(claimLight(c({ dha_office_outlier: true, agent_churn_flag: true, bi1663_box24_word_of_mouth: true })).light, 'amber');
  const four = claimLight(c({ dha_office_outlier: true, bi1663_box24_word_of_mouth: true, certifier_cluster_id: 'CL-1', agent_churn_flag: true, avs_r_status: 'MISMATCH' }));
  assert.equal(four.light, 'amber');
  assert.equal(four.hits, 4);
});

test('all five indicators: the living-person hold makes it red, and every reason is still named', () => {
  const all = claimLight(c({ living_person_signal: true, dha_office_outlier: true, bi1663_box24_word_of_mouth: true, certifier_cluster_id: 'CL-1', agent_churn_flag: true, avs_r_status: 'MISMATCH' }));
  assert.equal(all.light, 'red', 'D1: person may be alive holds before payout');
  assert.equal(all.hits, 5);
  assert.deepEqual(all.reasons, ['Person may be alive', 'Unusual registration office', 'Death reported by word of mouth', 'Shared certifier', 'Agent pattern']);
});

test('counts and rands add up per route light from the light function passed in; unknown lights are skipped, not guessed', () => {
  const list = [c({ claim_id: 'G', claim_amount: 5 }), c({ claim_id: 'A1', claim_amount: 7 }), c({ claim_id: 'R', claim_amount: 11 }), c({ claim_id: 'A2', claim_amount: 13 }), c({ claim_id: 'N', claim_amount: 17 }), c({ claim_id: 'X', claim_amount: 19 })];
  const route: Record<string, RouteLight | null> = { G: 'green', A1: 'amber', R: 'red', A2: 'amber', N: 'not_assessed', X: null };
  const lightOf = (x: { claim_id: string }) => route[x.claim_id];
  const n = countLights(list, lightOf);
  assert.deepEqual([n.red, n.amber, n.green, n.not_assessed], [1, 2, 1, 1]);
  assert.deepEqual(n.value, { red: 11, amber: 20, green: 5, not_assessed: 17 });
  assert.deepEqual([...list].filter((x) => route[x.claim_id]).sort(byLight(lightOf)).map((x) => x.claim_id), ['R', 'N', 'A1', 'A2', 'G']);
});

test('the words match the route labels and never claim a finding or safety', () => {
  assert.deepEqual(CLAIM_LIGHT_WORD, { red: 'Human review required', amber: 'Review after payment', green: 'No flags detected', not_assessed: 'Information incomplete' });
  for (const w of Object.values(CLAIM_LIGHT_WORD)) assert.doesNotMatch(w, /fraud|proof|proven|safe/i);
});

test('recovery colour comes only from the existing triage figures: recoverable is green, write-off is grey, else amber', () => {
  assert.deepEqual(recoveryVerdict(850000, 'Civil Delict + CPA s300'), { word: 'Worth recovering', tone: 'is-green', light: 'green' });
  assert.equal(recoveryVerdict(0, 'Early Write-Off — halt litigation spend').light, 'grey');
  assert.equal(recoveryVerdict(0, 'CPA s297 / Emoluments Attachment').light, 'amber');
  assert.equal(recoveryVerdict(1, 'Early Write-Off').light, 'green', 'money practically recoverable wins');
});

test('colour × deadline matrix: every claim lands in exactly one box, rands add up, buckets split at 0 and 2 working days', () => {
  assert.deepEqual([-3, 0, 1, 2, 3, 99].map(deadlineBucket), ['overdue', 'overdue', 'soon', 'soon', 'later', 'later']);
  const days: Record<string, number> = { R1: 0, R2: 5, A1: 2, G1: 9, G2: -1 };
  const route: Record<string, RouteLight> = { R1: 'red', R2: 'red', A1: 'amber', G1: 'green', G2: 'green' };
  const list = [c({ claim_id: 'R1', avs_r_status: 'MISMATCH', claim_amount: 100 }), c({ claim_id: 'R2', living_person_signal: true, claim_amount: 50 }), c({ claim_id: 'A1', agent_churn_flag: true, claim_amount: 30 }), c({ claim_id: 'G1', claim_amount: 7 }), c({ claim_id: 'G2', claim_amount: 3 })];
  const m = lightDeadlineMatrix(list, (x) => days[x.claim_id], (x) => route[x.claim_id]);
  assert.deepEqual(m.red.overdue, { claims: 1, value: 100 });
  assert.deepEqual(m.red.later, { claims: 1, value: 50 });
  assert.deepEqual(m.amber.soon, { claims: 1, value: 30 });
  assert.deepEqual(m.green.later, { claims: 1, value: 7 });
  assert.deepEqual(m.green.overdue, { claims: 1, value: 3 });
  let n = 0; let v = 0;
  for (const l of ['red', 'amber', 'green', 'not_assessed'] as const) for (const b of ['overdue', 'soon', 'later'] as const) { n += m[l][b].claims; v += m[l][b].value; }
  assert.equal(n, list.length); assert.equal(v, 190);
});
