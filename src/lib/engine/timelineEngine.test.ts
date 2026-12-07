import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseTimeline, DEFAULT_TIMELINE_RULES, type TimelineEvent, type TimelineRule } from './timelineEngine';
import { CATALOGUE_SCENARIOS } from './catalogueSamples';

const NOW = new Date('2026-12-01T00:00:00Z');
const ev = (type: TimelineEvent['type'], at: string): TimelineEvent => ({ type, at, source: 'test' });

test('events are sorted and invalid dates go last as data gaps', () => {
  const r = analyseTimeline([ev('claim_lodged', '2026-05-02'), ev('policy_issued', 'not a date'), ev('date_of_death', '2026-05-01')], [], NOW);
  assert.deepEqual(r.timeline.map((e) => e.type), ['date_of_death', 'claim_lodged', 'policy_issued']);
  assert.equal(r.anomalies[0].rule_id, 'T0');
  assert.equal(r.anomalies[0].status, 'gap');
  assert.equal(r.automatic_action, false);
});

test('order rule fires when the later event comes first, honouring tolerance', () => {
  const rules = DEFAULT_TIMELINE_RULES.filter((r) => r.id === 'T3');
  assert.equal(analyseTimeline([ev('date_of_death', '2026-05-01T10:00:00Z'), ev('mortuary_intake', '2026-05-01T09:30:00Z')], rules, NOW).leads, 0);
  assert.equal(analyseTimeline([ev('date_of_death', '2026-05-01T10:00:00Z'), ev('mortuary_intake', '2026-05-01T08:00:00Z')], rules, NOW).leads, 1);
});

test('a missing earlier event is a gap only when the later event is present', () => {
  const rules = DEFAULT_TIMELINE_RULES.filter((r) => r.id === 'T7');
  const paidNoLodge = analyseTimeline([ev('payment_released', '2026-05-01')], rules, NOW);
  assert.equal(paidNoLodge.gaps, 1);
  const lodgedNotPaid = analyseTimeline([ev('claim_lodged', '2026-05-01')], rules, NOW);
  assert.equal(lodgedNotPaid.anomalies.length, 0);
});

test('gap rule boundary: G3 bank change at exactly 72 hours after a SIM swap fires, 73 does not', () => {
  const rules = DEFAULT_TIMELINE_RULES.filter((r) => r.id === 'G3');
  assert.equal(analyseTimeline([ev('sim_swap', '2026-05-01T00:00:00Z'), ev('bank_changed', '2026-05-04T00:00:00Z')], rules, NOW).leads, 1);
  assert.equal(analyseTimeline([ev('sim_swap', '2026-05-01T00:00:00Z'), ev('bank_changed', '2026-05-04T01:00:00Z')], rules, NOW).leads, 0);
  // Reverse order is not this rule.
  assert.equal(analyseTimeline([ev('bank_changed', '2026-05-01T00:00:00Z'), ev('sim_swap', '2026-05-01T10:00:00Z')], rules, NOW).leads, 0);
});

test('repeated events: any pair inside the window fires once', () => {
  const rules = DEFAULT_TIMELINE_RULES.filter((r) => r.id === 'G7');
  const r = analyseTimeline([ev('bank_changed', '2026-01-01T00:00:00Z'), ev('bank_changed', '2026-05-01T00:00:00Z'), ev('payment_released', '2026-05-01T05:00:00Z'), ev('payment_released', '2026-05-01T06:00:00Z')], rules, NOW);
  assert.equal(r.leads, 1);
});

test('future dates are leads (likely capture errors)', () => {
  const r = analyseTimeline([ev('claim_lodged', '2027-03-01')], [], NOW);
  assert.equal(r.anomalies[0].rule_id, 'TF');
});

test('custom rules are data: a new rule works without code changes', () => {
  const custom: TimelineRule[] = [{ id: 'X1', kind: 'gap', from: 'otp_sent', to: 'bank_changed', within_hours: 1, rule: 'Bank change within an hour of a PIN', innocent: 'Fast customer.', severity: 'review' }];
  assert.equal(analyseTimeline([ev('otp_sent', '2026-05-01T00:00:00Z'), ev('bank_changed', '2026-05-01T00:20:00Z')], custom, NOW).leads, 1);
});

test('sample scenarios: clean has no anomalies; identity scenario shows release before registration', () => {
  const clean = CATALOGUE_SCENARIOS.find((s) => s.id === 'clean')!;
  assert.equal(analyseTimeline(clean.timeline, undefined, NOW).anomalies.length, 0);
  const identity = CATALOGUE_SCENARIOS.find((s) => s.id === 'identity')!;
  const ids = analyseTimeline(identity.timeline, undefined, NOW).anomalies.map((a) => a.rule_id);
  assert.ok(ids.includes('T4'));
  assert.ok(ids.includes('T3'));
});
