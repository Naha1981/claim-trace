// Queue (14 Dec): every claim shows in one line why it got its colour, without opening it.
// SYNTHETIC DATA, no real people.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClaimPreviewRecord } from './types';
import { claimLight, scoreWhy, CLAIM_CHECK_COUNT } from './claimLight';

const base: ClaimPreviewRecord = {
  claim_id: 'SYN-CLM-W01', policy_ref: 'POL-SYN-W01', deceased_alias: 'Sample A', submitted_at: '2026-11-19T08:00:00Z',
  death_to_reg_days: 3, inception_to_death_days: 400, bi1663_box24_word_of_mouth: false, living_person_signal: false,
  dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'Sample Parlour', voluntary_parlour_elected: false,
  avs_r_status: 'MATCHED', agent_churn_flag: false, claim_amount: 10000, has_dispute_notice: false,
  dispute_opened_at: null, dispute_reason: null, status: 'IN_REVIEW',
};
const c = (p: Partial<ClaimPreviewRecord>): ClaimPreviewRecord => ({ ...base, ...p });

test('no indicator: says so, how many were read, and that the bank check is simulated', () => {
  assert.equal(scoreWhy(base), `No indicator on this claim's own fields (${CLAIM_CHECK_COUNT} checked). Bank check is simulated, not verified.`);
});

test('a simulated bank mismatch is not presented as a finding', () => {
  const s = scoreWhy(c({ avs_r_status: 'MISMATCH' }));
  assert.doesNotMatch(s, /does not match|contradicts|red/i);
  assert.match(s, /simulated, not verified/);
});

test('three soft indicators: names each, says review after payment, never red or a block', () => {
  const s = scoreWhy(c({ dha_office_outlier: true, certifier_cluster_id: 'SYN-C1', agent_churn_flag: true }));
  assert.equal(s, '3 soft indicators: unusual registration office; shared certifier; agent pattern. Soft indicators mean review after payment, never a block. Bank check is simulated, not verified.');
  assert.doesNotMatch(s, /\bred\b/i);
});

test('an uploaded claim whose bank account is not checked yet: a gap, not an indicator', () => {
  const s = scoreWhy(c({ avs_r_status: 'UNVERIFIED', status: 'UPLOADED_SAMPLE' }));
  assert.match(s, /^No indicator/);
});

test('every reason claimLight uses appears in the line, so the line cannot drift from the score', () => {
  const all = c({ living_person_signal: true, avs_r_status: 'MISMATCH', dha_office_outlier: true, bi1663_box24_word_of_mouth: true, certifier_cluster_id: 'SYN-C2', agent_churn_flag: true });
  const s = scoreWhy(all).toLowerCase();
  for (const r of claimLight(all).reasons) assert.ok(s.includes(r.toLowerCase()), r);
  assert.equal(scoreWhy(all).includes('\n'), false, 'one line');
});

test('the claims queue states the reason once (Step 5): server line plus unverified count, no second computed line', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync('src/components/ClaimsPreviewView.tsx', 'utf8');
  const row = src.slice(src.indexOf('claimQueue.rows.map'), src.indexOf('</tbody>'));
  assert.match(row, /data-testid="route-line"/);
  assert.match(row, /data-testid="route-unverified"/);
  assert.doesNotMatch(row, /score-why/);
  assert.doesNotMatch(row, /scoreWhy\(clm\)/);
});
