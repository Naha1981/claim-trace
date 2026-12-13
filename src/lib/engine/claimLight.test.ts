import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClaimPreviewRecord } from './types';
import { claimLight, countLights, byLight, CLAIM_LIGHT_WORD, RED_AT_HITS, recoveryVerdict, lightDeadlineMatrix, deadlineBucket } from './claimLight';

// SYNTHETIC DATA, no real people.
const base: ClaimPreviewRecord = {
  claim_id: 'SYN-CLM-T01', policy_ref: 'POL-SYN-T01', deceased_alias: 'Sample A', submitted_at: '2026-11-19T08:00:00Z',
  death_to_reg_days: 3, inception_to_death_days: 400, bi1663_box24_word_of_mouth: false, living_person_signal: false,
  dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'Sample Parlour', voluntary_parlour_elected: false,
  avs_r_status: 'MATCHED', agent_churn_flag: false, claim_amount: 10000, has_dispute_notice: false,
  dispute_opened_at: null, dispute_reason: null, status: 'IN_REVIEW',
};
const c = (p: Partial<ClaimPreviewRecord>): ClaimPreviewRecord => ({ ...base, ...p });

test('a clean claim is green with no reasons', () => {
  assert.deepEqual(claimLight(base), { light: 'green', reasons: [], hits: 0 });
});

test('the file contradicting itself is red on its own: bank mismatch, or the person may be alive', () => {
  assert.equal(claimLight(c({ avs_r_status: 'MISMATCH' })).light, 'red');
  assert.equal(claimLight(c({ living_person_signal: true })).light, 'red');
  assert.deepEqual(claimLight(c({ avs_r_status: 'MISMATCH', living_person_signal: true, agent_churn_flag: true })).reasons,
    ['Person may be alive', 'Bank account does not match', 'Agent pattern'], 'strongest reasons first');
});

test('each ordinary check alone is amber, never red', () => {
  for (const p of [{ dha_office_outlier: true }, { bi1663_box24_word_of_mouth: true }, { certifier_cluster_id: 'CL-1' }, { agent_churn_flag: true }, { avs_r_status: 'UNVERIFIED' as const }]) {
    const r = claimLight(c(p));
    assert.equal(r.light, 'amber', JSON.stringify(p));
    assert.equal(r.hits, 1);
  }
});

test(`${RED_AT_HITS} ordinary checks together make a claim red; one fewer stays amber`, () => {
  assert.equal(claimLight(c({ dha_office_outlier: true, agent_churn_flag: true })).light, 'amber');
  assert.equal(claimLight(c({ dha_office_outlier: true, agent_churn_flag: true, bi1663_box24_word_of_mouth: true })).light, 'red');
});

test('counts and rand totals add up per light; sorting puts red, then amber, then green, keeping ties in order', () => {
  const list = [c({ claim_id: 'G', claim_amount: 5 }), c({ claim_id: 'A1', agent_churn_flag: true, claim_amount: 7 }), c({ claim_id: 'R', avs_r_status: 'MISMATCH', claim_amount: 11 }), c({ claim_id: 'A2', dha_office_outlier: true, claim_amount: 13 })];
  const n = countLights(list);
  assert.deepEqual([n.red, n.amber, n.green], [1, 2, 1]);
  assert.deepEqual(n.value, { red: 11, amber: 20, green: 5 });
  assert.deepEqual([...list].sort(byLight).map((x) => x.claim_id), ['R', 'A1', 'A2', 'G']);
});

test('the words match the Before payout queue and never claim a finding', () => {
  assert.deepEqual(CLAIM_LIGHT_WORD, { red: 'Check first', amber: 'Investigate', green: 'Nothing found' });
  for (const w of Object.values(CLAIM_LIGHT_WORD)) assert.doesNotMatch(w, /fraud|proof|proven/i);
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
  const list = [c({ claim_id: 'R1', avs_r_status: 'MISMATCH', claim_amount: 100 }), c({ claim_id: 'R2', living_person_signal: true, claim_amount: 50 }), c({ claim_id: 'A1', agent_churn_flag: true, claim_amount: 30 }), c({ claim_id: 'G1', claim_amount: 7 }), c({ claim_id: 'G2', claim_amount: 3 })];
  const m = lightDeadlineMatrix(list, (x) => days[x.claim_id]);
  assert.deepEqual(m.red.overdue, { claims: 1, value: 100 });
  assert.deepEqual(m.red.later, { claims: 1, value: 50 });
  assert.deepEqual(m.amber.soon, { claims: 1, value: 30 });
  assert.deepEqual(m.green.later, { claims: 1, value: 7 });
  assert.deepEqual(m.green.overdue, { claims: 1, value: 3 });
  let n = 0; let v = 0;
  for (const l of ['red', 'amber', 'green'] as const) for (const b of ['overdue', 'soon', 'later'] as const) { n += m[l][b].claims; v += m[l][b].value; }
  assert.equal(n, list.length); assert.equal(v, 190);
});
