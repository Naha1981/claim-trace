import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePolicyRisk, type PolicyFacts } from './policyRisk';

// P1-4 (Tests 4, 12): every indicator is a lead with innocent explanations
// and a next human step; never a verdict, never the word "murder".

const clean: PolicyFacts = {
  claim_id: 'CLM-2026-00421', policy_issue_date: '2024-01-15', date_of_death: '2026-11-20',
  waiting_period_days: 180, other_policies_on_deceased: 0, beneficiary_relationship: 'spouse',
  proposer_is_third_party: false, consent_captured: true, consent_template_complete: true,
  insurable_interest_documented: true, death_manner: 'natural',
};

test('a clean policy raises no indicators', () => {
  const r = evaluatePolicyRisk(clean);
  assert.equal(r.indicators.length, 0);
  assert.equal(r.never_a_verdict, true);
});

test('each risky fact raises its indicator with innocent explanations and a human step', () => {
  const r = evaluatePolicyRisk({
    ...clean,
    policy_issue_date: '2026-11-19', // 1 day before death
    cover_increases_before_death: [{ at: '2026-10-01', amount_cents: 500000 }],
    other_policies_on_deceased: 3,
    payer_funds_unrelated_lives: true,
    beneficiary_relationship: 'unrelated',
    proposer_is_third_party: true,
    consent_captured: false,
    consent_template_complete: false,
    insurable_interest_documented: false,
    death_manner: 'accident',
    accident_details_inconsistent: true,
    claimant_avoids_questions: true,
  });
  const ids = r.indicators.map((i) => i.rule_id);
  for (const expected of ['PI-01', 'PI-02', 'PI-03', 'PI-04', 'PI-05', 'PI-06', 'PI-07', 'PI-09', 'PI-10', 'PI-12']) {
    assert.ok(ids.includes(expected), `missing ${expected}`);
  }
  for (const ind of r.indicators) {
    assert.ok(ind.flag.length > 10, 'flag says what was seen');
    assert.ok(ind.innocent_explanations.length >= 1, `${ind.rule_id} has innocent explanations`);
    assert.ok(ind.next_human_step.startsWith('A person'), `${ind.rule_id} names the human step`);
  }
  assert.ok(!JSON.stringify(r).match(/murder|fraudster|guilty|scammer/i), 'never accusatory');
  const missingConsent = r.indicators.find((i) => i.rule_id === 'PI-07');
  assert.equal(missingConsent?.severity, 'priority_review');
});

test('waiting-period rule respects accident exemption', () => {
  const inside = evaluatePolicyRisk({ ...clean, policy_issue_date: '2026-09-01', waiting_period_days: 180, death_manner: 'natural' });
  assert.ok(inside.indicators.some((i) => i.rule_id === 'PI-11'));
  const accident = evaluatePolicyRisk({ ...clean, policy_issue_date: '2026-09-01', waiting_period_days: 180, death_manner: 'accident' });
  assert.ok(!accident.indicators.some((i) => i.rule_id === 'PI-11'));
});
