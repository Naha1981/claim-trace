// Queue (14 Dec): every claim shows in one line why it got its colour, without opening it.
// SYNTHETIC DATA, no real people.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClaimPreviewRecord } from './types';
import { claimLight, scoreWhy, CLAIM_CHECK_COUNT, RED_AT_HITS } from './claimLight';

const base: ClaimPreviewRecord = {
  claim_id: 'SYN-CLM-W01', policy_ref: 'POL-SYN-W01', deceased_alias: 'Sample A', submitted_at: '2026-11-19T08:00:00Z',
  death_to_reg_days: 3, inception_to_death_days: 400, bi1663_box24_word_of_mouth: false, living_person_signal: false,
  dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'Sample Parlour', voluntary_parlour_elected: false,
  avs_r_status: 'MATCHED', agent_churn_flag: false, claim_amount: 10000, has_dispute_notice: false,
  dispute_opened_at: null, dispute_reason: null, status: 'IN_REVIEW',
};
const c = (p: Partial<ClaimPreviewRecord>): ClaimPreviewRecord => ({ ...base, ...p });

test('green: says no check fired and how many checks ran', () => {
  assert.equal(scoreWhy(base), `Nothing found: none of the ${CLAIM_CHECK_COUNT} checks fired.`);
});

test('red from a contradiction: names it and says why that alone is red', () => {
  const s = scoreWhy(c({ avs_r_status: 'MISMATCH' }));
  assert.match(s, /^Check first: bank account does not match\./);
  assert.match(s, /contradicts itself/);
});

test('red from three ordinary checks: names each, gives the count and the threshold', () => {
  const s = scoreWhy(c({ dha_office_outlier: true, certifier_cluster_id: 'SYN-C1', agent_churn_flag: true }));
  assert.equal(s, `Check first: 3 of ${CLAIM_CHECK_COUNT} checks fired (unusual registration office; shared certifier; agent pattern). ${RED_AT_HITS} or more make a claim red.`);
});

test('amber (an uploaded claim whose bank account is not checked yet): names the check and how far from red', () => {
  const s = scoreWhy(c({ avs_r_status: 'UNVERIFIED', status: 'UPLOADED_SAMPLE' }));
  assert.equal(s, `Investigate: bank account not checked yet. 1 of ${CLAIM_CHECK_COUNT} checks fired; ${RED_AT_HITS} would make it red.`);
});

test('every reason claimLight uses appears in the line, so the line cannot drift from the score', () => {
  const all = c({ living_person_signal: true, avs_r_status: 'MISMATCH', dha_office_outlier: true, bi1663_box24_word_of_mouth: true, certifier_cluster_id: 'SYN-C2', agent_churn_flag: true });
  const s = scoreWhy(all).toLowerCase();
  for (const r of claimLight(all).reasons) assert.ok(s.includes(r.toLowerCase()), r);
  assert.equal(scoreWhy(all).includes('\n'), false, 'one line');
});

test('the claims queue renders the line in every row', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync('src/components/ClaimsPreviewView.tsx', 'utf8');
  const row = src.slice(src.indexOf('claimQueue.rows.map'), src.indexOf('</tbody>'));
  assert.match(row, /data-testid="score-why">\{scoreWhy\(clm\)\}/);
});
