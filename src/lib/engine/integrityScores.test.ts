import test from 'node:test';
import assert from 'node:assert/strict';
import { agentIntegrityScore, providerIntegrityScore, bandFor, leaderboard, agentDimensionScores, PROVIDER_PEER_GROUP } from './integrityScores';

test('bands: 85+ Trusted, 70-84 Watch, 50-69 Elevated, <50 Investigate', () => {
  assert.equal(bandFor(100), 'trusted');
  assert.equal(bandFor(85), 'trusted');
  assert.equal(bandFor(84), 'watch');
  assert.equal(bandFor(70), 'watch');
  assert.equal(bandFor(69), 'elevated');
  assert.equal(bandFor(50), 'elevated');
  assert.equal(bandFor(49), 'investigate');
  assert.equal(bandFor(0), 'investigate');
});

test('agent score: all six detections fire with innocent explanations, no automatic action', () => {
  const r = agentIntegrityScore({
    agent_id: 'agt_x', tenant_id: 'ten_a', policies_sold: 200,
    ghost_policy_count: 2, post_clawback_lapse_count: 3, own_phone_on_claim_count: 1,
    duplicate_policy_count: 1, early_claim_count: 1,
    lapse_rate: 0.4, complaint_rate: 0.3, appeal_overturn_rate: 0.6,
    peer_lapse_rate: 0.1, peer_complaint_rate: 0.05, peer_appeal_overturn_rate: 0.2,
  });
  assert.deepEqual(r.detections.map((d) => d.rule_id), ['AI-01', 'AI-02', 'AI-03', 'AI-04', 'AI-05', 'AI-06']);
  assert.equal(r.components.length, 6);
  assert.equal(r.automatic_action, false);
  assert.ok(r.score < 50 && r.band === 'investigate');
  assert.match(r.recommendation, /a person/i);
  for (const d of r.detections) {
    assert.ok(d.innocent_explanations.length >= 1);
    assert.ok(d.next_human_step.startsWith('A person'));
    assert.doesNotMatch(d.flag + d.detail, /fraudster|criminal|guilty|scammer/i);
  }
  const clean = agentIntegrityScore({ agent_id: 'agt_ok', tenant_id: 'ten_a', policies_sold: 50 });
  assert.equal(clean.score, 100);
  assert.equal(clean.band, 'trusted');
  assert.equal(clean.detections.length, 0);
});

test('innocent control: rates at peer level and low volume never deduct', () => {
  const r = agentIntegrityScore({
    agent_id: 'agt_rural', tenant_id: 'ten_a', policies_sold: 30,
    lapse_rate: 0.2, peer_lapse_rate: 0.18, complaint_rate: 0.04, peer_complaint_rate: 0.04,
  });
  assert.equal(r.score, 100);
  const p = providerIntegrityScore({
    provider_id: 'parlour_big', tenant_id: 'ten_a', provider_type: 'funeral_parlour',
    phone_on_multiple_claims: 1, address_on_multiple_claims: 1, claim_volume: 12, peer_claim_volume: 10,
  });
  assert.equal(p.score, 100); // volume 12 vs peer 10 is normal; shared phone/address need >1
});

test('provider score + leaderboard ordering', () => {
  const bad = providerIntegrityScore({
    provider_id: 'doc_y', tenant_id: 'ten_a', provider_type: 'doctor',
    phone_on_multiple_claims: 6, fraud_linked_claim_count: 1, document_anomaly_count: 2, duplicate_document_count: 1,
  });
  assert.ok(bad.score < 85);
  assert.ok(bad.detections.some((d) => d.rule_id === 'PI-04' && d.severity === 'priority_review'));
  const board = leaderboard([bad, agentIntegrityScore({ agent_id: 'agt_ok', tenant_id: 'ten_a', policies_sold: 5 })]);
  assert.equal(board[0].subject_id, 'doc_y'); // lowest score first
  assert.equal(board[1].band, 'trusted');
});

// ---------- December 2026 additions ----------

test('hospital and clinic providers: admission and signatory checks deduct; other types ignore them', () => {
  const h = providerIntegrityScore({ provider_id: 'hosp_1', tenant_id: 'ten_a', provider_type: 'hospital', unconfirmed_admission_count: 2, unknown_signatory_count: 1 });
  assert.deepEqual(h.detections.map((d) => d.rule_id), ['PI-07', 'PI-08']);
  assert.equal(h.score, 100 - 16 - 8);
  assert.ok(h.detections.every((d) => d.innocent_explanations.length > 0));
  const c = providerIntegrityScore({ provider_id: 'clin_1', tenant_id: 'ten_a', provider_type: 'clinic', unconfirmed_admission_count: 1 });
  assert.equal(c.detections[0].rule_id, 'PI-07');
  const p = providerIntegrityScore({ provider_id: 'par_1', tenant_id: 'ten_a', provider_type: 'funeral_parlour', unconfirmed_admission_count: 5 });
  assert.equal(p.detections.length, 0);
  assert.equal(PROVIDER_PEER_GROUP.hospital, 'Hospitals');
  assert.equal(h.automatic_action, false);
});

test('agent dimension scores are separate, peer-relative and never default to Trusted without data', () => {
  const none = agentDimensionScores({ agent_id: 'a', tenant_id: 't' });
  for (const d of Object.values(none)) { assert.equal(d.score, null); assert.equal(d.band, 'no_data'); assert.match(d.recommendation, /No data/); }
  const s = agentDimensionScores({ agent_id: 'a', tenant_id: 't', early_lapse_rate: 0.3, peer_early_lapse_rate: 0.1, replacement_policy_count: 2, complaint_rate: 0.02, peer_complaint_rate: 0.02 });
  assert.equal(s.sales_quality.score, 100 - 15 - 8);
  assert.equal(s.customer_experience.score, 100); // complaint rate equals peers
  assert.equal(s.operational_reliability.band, 'no_data');
  assert.ok(s.sales_quality.inputs_missing.includes('Cooling-off cancellations'));
  assert.match(s.sales_quality.recommendation, /not an integrity finding/);
});

test('agent dimension: a small rate above a zero peer baseline needs at least 5 points to count', () => {
  const s = agentDimensionScores({ agent_id: 'a', tenant_id: 't', complaint_rate: 0.04, peer_complaint_rate: 0 });
  assert.equal(s.customer_experience.score, 100);
  const t = agentDimensionScores({ agent_id: 'a', tenant_id: 't', complaint_rate: 0.06, peer_complaint_rate: 0 });
  assert.equal(t.customer_experience.score, 85);
});

test('agent dimension: slow submission counts only when double the peer median and 3+ days slower', () => {
  assert.equal(agentDimensionScores({ agent_id: 'a', tenant_id: 't', median_days_sale_to_submission: 4, peer_median_days_sale_to_submission: 1 }).operational_reliability.score, 90);
  assert.equal(agentDimensionScores({ agent_id: 'a', tenant_id: 't', median_days_sale_to_submission: 3, peer_median_days_sale_to_submission: 1 }).operational_reliability.score, 100);
  assert.equal(agentDimensionScores({ agent_id: 'a', tenant_id: 't', median_days_sale_to_submission: 7, peer_median_days_sale_to_submission: 4 }).operational_reliability.score, 100);
});
