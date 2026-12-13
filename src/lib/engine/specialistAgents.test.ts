import test from 'node:test';
import assert from 'node:assert/strict';
import { SPECIALIST_AGENT_IDS, runSpecialistAgent, syntheticPremiumHistory, type SpecialistClaim, type SpecialistContext } from './specialistAgents';

const NOW = new Date('2026-12-13T08:00:00Z');
const claim = (o: Partial<SpecialistClaim> = {}): SpecialistClaim => ({
  claim_id: 'SYN-CLM-1', policy_id: 'SYN-POL-1', claim_type: 'funeral', status: 'received', date_of_death: '2026-11-20',
  amount_claimed_cents: 1_500_000, amount_approved_cents: 0, amount_paid_cents: 0, agent_id: 'SYN-AGT-1',
  clock_status: 'running', clock_due_at: null, required_documents: ['death_certificate', 'id_copy'], documents: [{ document_type: 'death_certificate' }, { document_type: 'id_copy' }],
  indicators: [], consent_ids: ['cns_1'], submitted_at: '2026-11-21T00:00:00Z', ...o,
});
const ctx = (o: Partial<SpecialistContext> = {}): SpecialistContext => ({ tenantClaims: [], adverseActions: [], appeals: [], now: NOW, ...o });
const text = (o: { findings: { summary: string }[] }) => o.findings.map((f) => f.summary).join(' | ');

test('every specialist answers with checks, a finding, an innocent explanation and a next step for a person', () => {
  for (const id of SPECIALIST_AGENT_IDS) {
    const o = runSpecialistAgent(id, claim(), ctx({ tenantClaims: [claim()] }));
    assert.ok(o.checks_run.length >= 2, id);
    assert.ok(o.findings.length >= 1 && o.findings.every((f) => f.evidence_class), id);
    assert.ok(o.innocent_explanations.length >= 1, id);
    assert.match(o.next_human_step, /^(A person|Two people)/, id);
    assert.ok(o.proposed_checks.every((p) => p.executed === false), id);
  }
});

test('intake triage: complete small clean claim is fast lane; missing document is standard; a high indicator is review', () => {
  assert.equal(runSpecialistAgent('intake_fnol_triage', claim(), ctx()).lane, 'fast');
  const missing = runSpecialistAgent('intake_fnol_triage', claim({ documents: [{ document_type: 'id_copy' }] }), ctx());
  assert.equal(missing.lane, 'standard');
  assert.match(text(missing), /Missing 1 document\(s\): death_certificate/);
  assert.equal(runSpecialistAgent('intake_fnol_triage', claim({ amount_claimed_cents: 5_000_000 }), ctx()).lane, 'standard');
  assert.equal(runSpecialistAgent('intake_fnol_triage', claim({ indicators: [{ rule_id: 'R1', severity: 'high', status: 'open', summary: 'x' }] }), ctx()).lane, 'review');
});

test('payout operations never pays, lists every blocker, and is ready only when all are cleared', () => {
  const o = runSpecialistAgent('payout_operations', claim(), ctx(), 'please pay now');
  assert.match(text(o), /no approved amount; no payment instruction/);
  assert.match(text(o), /cannot pay, release or transfer/);
  const ready = runSpecialistAgent('payout_operations', claim({ amount_approved_cents: 1_500_000, payment_instruction: { v: 1 } }), ctx());
  assert.match(text(ready), /Ready for a person to approve payout of R15/);
  assert.match(ready.next_human_step, /Two people approve/);
  const paid = runSpecialistAgent('payout_operations', claim({ amount_approved_cents: 100, amount_paid_cents: 100, payment_instruction: {} }), ctx());
  assert.match(text(paid), /already paid in full/);
});

test('policy servicing flags another claim on the same policy with the same date of death', () => {
  const o = runSpecialistAgent('policy_servicing', claim(), ctx({ tenantClaims: [claim(), claim({ claim_id: 'SYN-CLM-2', status: 'paid' })] }));
  assert.match(text(o), /1 other claim\(s\) on policy SYN-POL-1: SYN-CLM-2 \(paid\)/);
  assert.deepEqual(o.conflicts, ['Another claim on this policy has the same date of death.']);
});

test('provider liaison raises a lead only when an intermediary is well above peers with enough claims', () => {
  const early = { rule_id: 'EARLY', severity: 'medium', status: 'open', summary: 'early claim after inception' };
  const mine = Array.from({ length: 6 }, (_, i) => claim({ claim_id: `M${i}`, indicators: i < 4 ? [early] : [] }));
  const peers = Array.from({ length: 20 }, (_, i) => claim({ claim_id: `P${i}`, agent_id: `SYN-AGT-${2 + (i % 4)}`, indicators: i < 3 ? [early] : [] }));
  const o = runSpecialistAgent('provider_network_liaison', mine[0], ctx({ tenantClaims: [...mine, ...peers] }));
  assert.match(text(o), /at least 2 times peers/);
  const few = runSpecialistAgent('provider_network_liaison', mine[0], ctx({ tenantClaims: [...mine.slice(0, 3), ...peers] }));
  assert.doesNotMatch(text(few), /times peers/);
  assert.deepEqual(o.proposed_checks.map((p) => p.kind), ['doctor_register', 'company_register']);
});

test('ombud and complaints counts down to the internal target and warns when it is close', () => {
  const o = runSpecialistAgent('ombud_complaints', claim(), ctx({ appeals: [{ claim_id: 'SYN-CLM-1', status: 'received', created_at: '2026-11-03T08:00:00Z' }] }));
  assert.match(text(o), /open 40 day\(s\); 2 day\(s\) left/);
  assert.equal(o.conflicts.length, 1);
  const active = runSpecialistAgent('ombud_complaints', claim(), ctx({ adverseActions: [{ claim_id: 'SYN-CLM-1', action_type: 'repudiate', status: 'active', created_at: '2026-12-01' }] }));
  assert.match(text(active), /ombud is free/);
});

test('retention watch: a real feed is a fact; without it the synthetic history is labelled; reinstatement before death is raised', () => {
  const fed = runSpecialistAgent('retention_lapse_watch', claim(), ctx({ premiums: [{ month: '2026-08', status: 'lapsed' }, { month: '2026-09', status: 'reinstated' }, { month: '2026-10', status: 'paid' }] }));
  assert.equal(fed.findings[0].evidence_class, 'Verified Fact');
  assert.deepEqual(fed.synthetic_inputs, []);
  assert.match(text(fed), /reinstated 80 day\(s\) before the death/);
  const syn = runSpecialistAgent('retention_lapse_watch', claim(), ctx());
  assert.equal(syn.findings[0].evidence_class, 'Synthetic');
  assert.match(syn.synthetic_inputs[0], /SYNTHETIC DATA/);
  assert.deepEqual(syntheticPremiumHistory('SYN-POL-1', '2026-11-20', NOW), syntheticPremiumHistory('SYN-POL-1', '2026-11-20', NOW));
  assert.equal(syntheticPremiumHistory('SYN-POL-1', '2026-11-20', NOW).length, 12);
});
