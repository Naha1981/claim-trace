// AI workspace landing helpers: the brief counts only real loaded data, the
// attention list is dispute/review claims only, engine chips tell the truth
// about off/not-set-up/model states, and ask refusals map to plain remedies.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ClaimPreviewRecord } from '../lib/engine/types';
import { attentionClaims, describeAskError, engineChipLabel, pendingProposals, workspaceBriefText } from './agentOps/AiWorkspaceLogic';

const claim = (partial: Partial<ClaimPreviewRecord>): ClaimPreviewRecord => ({
  claim_id: 'SYN-CLM-001', policy_ref: 'P1', deceased_alias: 'X', submitted_at: '2026-11-23T09:15:00Z',
  death_to_reg_days: 1, inception_to_death_days: 2, bi1663_box24_word_of_mouth: false, living_person_signal: false,
  dha_office_outlier: false, certifier_cluster_id: null, parlour_name: 'Sample Parlour', voluntary_parlour_elected: false,
  avs_r_status: 'VERIFIED', agent_churn_flag: false, claim_amount: 45000, has_dispute_notice: false,
  dispute_opened_at: null, dispute_reason: null, status: 'Captured', ...partial,
}) as ClaimPreviewRecord;

test('attentionClaims picks dispute-flagged and review/investigation statuses only', () => {
  const claims = [
    claim({ claim_id: 'A' }),
    claim({ claim_id: 'B', has_dispute_notice: true }),
    claim({ claim_id: 'C', status: 'Under investigation' }),
    claim({ claim_id: 'D', status: 'Assessed' }),
  ];
  assert.deepEqual(attentionClaims(claims).map((c) => c.claim_id), ['B', 'C']);
});

test('pendingProposals counts pending only', () => {
  const mk = (status: 'pending' | 'approved' | 'rejected') => ({ status }) as never;
  assert.equal(pendingProposals([mk('pending'), mk('pending'), mk('approved'), mk('rejected')]).length, 2);
});

test('workspaceBriefText: insurer wording has no sample phrasing; sample wording says sample', () => {
  const insurer = workspaceBriefText({ insurer: true, pending: 2, attention: 3, runs: 5 });
  assert.match(insurer, /2 items need your OK/);
  assert.match(insurer, /3 claims need attention/);
  assert.doesNotMatch(insurer, /sample|fictional/i);
  const sample = workspaceBriefText({ insurer: false, pending: 1, attention: 1, runs: 1 });
  assert.match(sample, /sample workspace brief/);
  assert.match(sample, /1 item needs your OK/);
  assert.match(sample, /there is 1 recent agent run/);
});

test('engineChipLabel tells the truth for every state', () => {
  assert.equal(engineChipLabel(null), 'Checking assistant…');
  assert.equal(engineChipLabel({ available: false, reason: 'switched_off' }), 'Assistant switched off');
  assert.equal(engineChipLabel({ available: false, reason: 'model_off' }), 'AI model off');
  assert.equal(engineChipLabel({ available: false, reason: 'not_set_up_for_your_organisation' }), 'Assistant not set up');
  assert.equal(engineChipLabel({ available: true, engine: 'assistant_service' }), "Your organisation's Assistant copy");
  assert.equal(engineChipLabel({ available: true, engine: 'ai_model', ai_model: { model: 'gemini-2.5-flash', provider_host: 'generativelanguage.googleapis.com' } }), 'AI draft · gemini-2.5-flash');
  assert.equal(engineChipLabel({ available: true, engine: 'ai_model' }), 'AI draft for human review');
});

test('describeAskError maps refusals to plain remedies and keeps other messages', () => {
  assert.match(describeAskError('MODEL_OFF', 'anything'), /switched off/);
  assert.match(describeAskError('MODEL_OFF', 'anything'), /insurer administrator/);
  assert.match(describeAskError('NOT_SET_UP', 'anything'), /Admin, AI connection/);
  assert.match(describeAskError('ASSISTANT_OFF', 'anything'), /switched off by an administrator/);
  assert.match(describeAskError('RATE_LIMIT', 'anything'), /Wait a few minutes/);
  assert.equal(describeAskError(undefined, 'That case is not in your workspace.'), 'That case is not in your workspace.');
  assert.equal(describeAskError('WHATEVER', ''), 'Something went wrong. Nothing was done.');
});
