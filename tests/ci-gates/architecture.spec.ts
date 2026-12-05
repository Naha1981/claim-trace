import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (file: string) => JSON.parse(fs.readFileSync(`docs/delivery/${file}`, 'utf8'));

test('P8 is a full-product architecture proposal with an explicit unapproved implementation gate', () => {
  const a = read('target-architecture.json');
  assert.equal(a.prompt, 8); assert.equal(a.status, 'PROPOSED_AWAITING_REVIEW');
  assert.equal(a.implementation_authorised, false); assert.equal(a.reviewed_by, null);
  assert.equal(a.live_data_authorised, false); assert.equal(a.ship_ready, false);
  assert.equal(a.architecture_style, 'modular_monolith_with_isolated_workers');
  assert.equal(a.microservice_split_authorised, false);
  for (const adr of a.adrs) {
    assert(fs.existsSync(adr.path), adr.path); assert.equal(adr.status, 'PROPOSED_AWAITING_REVIEW'); assert.equal(adr.approved_by, null);
  }
  assert.equal(a.full_product_required, true); assert.equal(a.mvp_scope, false);
});

test('P8 independently provisions all insurer resources and forbids claim content in the control plane', () => {
  const a = read('target-architecture.json');
  assert.deepEqual(a.data_planes.map((x: any) => x.insurer), ['UMA', 'Liberty']);
  const resources = ['app_deployment', 'worker_deployments', 'configuration', 'database', 'object_storage', 'encryption_keys', 'secrets', 'queue', 'backups', 'logs', 'network_identity', 'service_identities'];
  for (const p of a.data_planes) {
    assert.equal(p.accepted, false); assert.equal(p.actual_region, null); assert.equal(p.transfer_assessment, null);
    for (const key of resources) { assert.equal(p.resources[key].shared, false, key); assert.equal(p.resources[key].actual_identifier, null, key); }
  }
  assert.equal(a.control_plane.claim_pii_allowed, false);
  assert.equal(a.control_plane.evidence_allowed, false);
  assert.equal(a.control_plane.impersonation_or_data_query_allowed, false);
  assert.equal(a.database_decision.recommendation, 'dedicated_database_per_insurer');
  assert.equal(a.database_decision.future_shared_mode_authorised, false);
  assert(a.database_decision.tenant_table_requirements.includes('explicit_insurer_ownership_and_audit_metadata'));
  assert(a.database_decision.tenant_table_requirements.includes('tested_database_enforcement_not_frontend_filters'));
});

test('P8 every inventoried capability has a full implementation and report-contribution requirement', () => {
  const a = read('target-architecture.json'); const inv = read('feature-inventory.json');
  assert.deepEqual(a.feature_report_matrix.map((f: any) => f.feature_id).sort(), inv.features.map((f: any) => f.id).sort());
  assert.equal(new Set(a.feature_report_matrix.map((f: any) => f.feature_id)).size, inv.features.length);
  for (const f of a.feature_report_matrix) {
    assert.equal(f.required_at_ship, true); assert.equal(f.implemented_and_accepted, false); assert.equal(f.silent_descope_allowed, false);
    assert(f.report_contribution.length > 30 && f.missing_or_held_behavior.length > 30);
    assert(a.modules.some((m: any) => m.id === f.module_id), f.module_id);
    assert(f.report_sections.length >= 1);
    for (const source of f.source_paths) assert(fs.existsSync(source), source);
  }
  assert.equal(a.legacy_store_migration.length, inv.data_stores.length);
  assert.deepEqual(a.legacy_store_migration.map((s: any) => s.id).sort(), inv.data_stores.map((s: any) => s.id).sort());
});

test('P8 documents every requested flow and gates every migration stage without executing a migration', () => {
  const a = read('target-architecture.json');
  for (const component of ['browser', 'api', 'database', 'file_storage', 'queue', 'ai_provider', 'external_connector', 'audit_log', 'backup']) {
    assert(a.data_flows.some((f: any) => f.components.includes(component)), component);
  }
  for (const f of a.data_flows) {
    assert(f.identity_scope && f.data && f.failure_policy && f.audit);
    assert.equal(f.region_verified, false);
  }
  for (const stage of a.migration_stages) {
    assert.equal(stage.executed, false); assert.equal(stage.approved_by, null);
    assert(stage.entry_evidence.length >= 2 && stage.rollback.length > 30 && stage.exit_evidence.length >= 2);
  }
});

test('P8 requires a counsel-reviewed court submission, never a generated admissibility or signature claim', () => {
  const a = read('target-architecture.json'); const c = a.court_submission;
  assert.equal(c.required_at_ship, true); assert.equal(c.current_capability_accepted, false);
  assert.equal(c.automatic_filing_allowed, false); assert.equal(c.admissibility_guaranteed, false);
  for (const k of ['forum', 'case_number', 'governing_rules', 'approved_template_version', 'legal_approver']) assert.equal(c[k], null, k);
  for (const item of ['source_originals_and_hash_manifest', 'chain_of_custody_and_collection_authority', 'fact_allegation_inference_hypothesis_separation', 'exculpatory_and_conflicting_material', 'methods_versions_reproducibility_and_limits', 'principal_receipt_cost_reconciliation', 'actual_deponent_expert_and_legal_review_signatures', 'pagination_annexures_redactions_and_disclosure_log']) assert(c.required_sections.includes(item), item);
  assert(c.fail_closed_conditions.includes('missing_required_original_or_custody'));
  assert(c.fail_closed_conditions.includes('unsigned_or_unapproved_case_specific_submission'));
  assert(c.fail_closed_conditions.includes('unresolved_material_contradiction_or_invented_fact'));
  assert.equal(a.report_pipeline.automatic_fraud_verdict_allowed, false);
});

test('P8 shipment update forbids an MVP or silent feature removal and includes the court pack', () => {
  const s = read('shipment-requirements.json');
  assert.equal(s.full_product_required, true); assert.equal(s.mvp_scope, false);
  assert.equal(s.court_submission_required, true); assert.equal(s.all_features_contribute_to_final_report, true);
  assert.equal(s.deferred_work_satisfies_shipment, false); assert.equal(s.ship_ready, false);
  for (const f of s.capability_dispositions) { assert.equal(f.required_at_ship, true); assert.equal(f.silent_descope_allowed, false); assert.equal(f.accepted, false); }
});
