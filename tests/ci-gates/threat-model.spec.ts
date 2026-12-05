import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const load = (name: string) => JSON.parse(fs.readFileSync(`docs/delivery/${name}`, 'utf8'));

test('P7 threat register covers every requested attack family with explicit evidence and residual risk', () => {
  const r = load('threat-model.json');
  assert.equal(r.prompt, 7); assert.equal(r.security_certified, false); assert.equal(r.release_authorised, false);
  const families = ['auth_sessions', 'tenant_tampering', 'bola', 'sql_injection', 'file_parser', 'zip_bomb', 'prompt_injection', 'model_leakage', 'agent_tools', 'browser_automation', 'webhook_replay', 'ssrf', 'credentials_keys', 'filesystem', 'logs_exports', 'backups_restore', 'support_insider', 'supply_chain', 'denial_of_service', 'queue_poisoning'];
  for (const f of families) assert(r.risks.some((x: any) => x.family === f), f);
  assert.equal(new Set(r.risks.map((x: any) => x.id)).size, r.risks.length);
  for (const x of r.risks) {
    assert(['P0', 'P1'].includes(x.priority)); assert.equal(x.shipment_blocking, true); assert.notEqual(x.status, 'CLOSED');
    for (const k of ['attack_path', 'impact', 'mitigation_required', 'residual_risk', 'owner_function']) assert(x[k]?.length > 15, `${x.id}/${k}`);
    assert(x.acceptance_tests.length >= 2);
    for (const f of [...x.source_paths, ...x.existing_tests]) assert(fs.existsSync(f), f);
    for (const id of x.boundary_ids) assert(r.trust_boundaries.some((b: any) => b.id === id), id);
  }
});

test('P7 sandbox/support/egress rules are explicit unapproved requirements, not claims of enforcement', () => {
  const r = load('threat-model.json');
  assert.equal(r.break_glass.accepted, false); assert.equal(r.break_glass.default_access, 'DENY');
  assert.equal(r.break_glass.maximum_minutes_proposed, 30);
  assert(r.break_glass.required_evidence.includes('automatic_expiry_and_revocation_test'));
  for (const p of r.sandbox_profiles) {
    assert.equal(p.accepted, false); assert.equal(p.default_network, 'DENY');
    for (const k of ['timeout_seconds_proposed', 'memory_mib_proposed', 'max_input_mib_proposed']) assert(p[k] > 0, k);
    assert(p.filesystem_boundary && p.required_negative_tests.length >= 2);
  }
  assert.equal(r.cross_insurer_sharing, false);
  assert.equal(r.untrusted_content_may_grant_tools_or_authority, false);
});

test('P7 shipment contract preserves both six-month stages and no deferred-deliverable substitution', () => {
  const r = load('shipment-requirements.json');
  assert.equal(r.historical_review_months, 6); assert.equal(r.live_pilot_months, 6);
  assert.equal(r.all_agreed_deliverables_required_at_shipment, true);
  assert.equal(r.deferred_work_satisfies_shipment, false);
  assert.equal(r.ship_ready, false); assert.equal(r.insurer_scope_approved_by, null);
  assert.equal(r.live_data_authorised, false); assert.equal(r.payment_guaranteed, false);
  const inventory = load('feature-inventory.json');
  assert.deepEqual(r.capability_dispositions.map((c: any) => c.id).sort(), inventory.features.map((c: any) => c.id).sort());
  for (const c of r.capability_dispositions) {
    assert.equal(c.accepted, false); assert.equal(c.evidence_reference, null);
    assert.equal(c.deferred_delivery_accepted, false);
  }
  for (const stage of r.stages) {
    assert.equal(stage.accepted, false); assert.equal(stage.start_date, null); assert.equal(stage.end_date, null);
    assert(stage.entry_requirements.length > 3 && stage.deliverables.length > 3);
  }
  assert(r.measurement_requirements.includes('independently_adjudicated_ground_truth_and_unknowns'));
  assert(r.measurement_requirements.includes('no_recall_claim_without_representative_reviewed_denominator'));
});
