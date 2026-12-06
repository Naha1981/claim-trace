import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { READINESS_SOURCES, assessReadiness, readReadinessInputs, runReadiness } from '../../scripts/shipment-readiness.mjs';
const inputs = () => readReadinessInputs().inputs as any;

test('readiness reports stored acceptance denominators without inventing code or shipment percentages', () => {
  const v = inputs(); const before = JSON.stringify(v); const report = assessReadiness(v, { waitingInsurers: 10 });
  assert.equal(report.status, 'BLOCKED'); assert.equal(report.release_authorised_by_this_report, false);
  assert.equal(report.engineering_completion_percent, null); assert.equal(report.overall_shipment_completion_percent, null);
  assert.deepEqual(report.counters.map(c => [c.id, c.declared_accepted, c.total]), [
    ['required_capabilities', 0, 34], ['required_report_contributions', 0, 34], ['production_database_acceptance', 0, 12],
    ['common_insurer_acceptance_criteria', 0, 13], ['independent_insurer_data_planes', 0, 2], ['requirements_profiles_release_authorised', 0, 2], ['evaluation_and_pilot_stage_acceptance', 0, 2],
  ]);
  assert.deepEqual(report.demand_scope.recorded_requirements_profiles, ['UMA', 'Liberty']); assert.equal(report.demand_scope.additional_insurers_without_profiles, 8);
  assert.equal(report.implementation_inventory_snapshot.status, 'HISTORICAL_CLASSIFICATION_NOT_REAUDITED');
  assert.match(report.percentage_note, /Never average/); assert.equal(JSON.stringify(v), before);
});
test('waiting count is explicit demand only: unknown remains unknown and malformed or contradictory counts fail', () => {
  const report = assessReadiness(inputs()); assert.equal(report.demand_scope.owner_reported_waiting_insurers, null); assert.equal(report.demand_scope.additional_insurers_without_profiles, null);
  for (const count of [0, -1, 1, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN, '10', {}]) assert.throws(() => assessReadiness(inputs(), { waitingInsurers: count as any }));
  const larger = assessReadiness(inputs(), { waitingInsurers: 20 }); assert.equal(larger.demand_scope.recorded_requirements_profiles.length, 2); assert.equal(larger.demand_scope.additional_insurers_without_profiles, 18);
});
test('missing, duplicate, reduced and mismatched scope cannot silently shrink the denominator', () => {
  const patches = [(v: any) => { delete v.shipment; }, (v: any) => { v.shipment.capability_dispositions = []; },
    (v: any) => { v.shipment.capability_dispositions[0].id = v.shipment.capability_dispositions[1].id; },
    (v: any) => { v.architecture.feature_report_matrix[0].feature_id = 'SYN-unknown'; },
    (v: any) => { v.architecture.data_planes[0].insurer = 'SYN-unknown'; },
    (v: any) => { v.inventory.features.pop(); v.shipment.capability_dispositions.pop(); v.architecture.feature_report_matrix.pop(); },
    (v: any) => { v.persistence.acceptance_requirements.pop(); }, (v: any) => { v.insurer.acceptance_criteria.pop(); },
    (v: any) => { v.insurer.insurers.pop(); v.architecture.data_planes.pop(); }, (v: any) => { v.shipment.stages.pop(); }];
  for (const patch of patches) { const v = inputs(); patch(v); assert.throws(() => assessReadiness(v)); }
});
test('descope, deferred work, malformed booleans and unknown acceptance states fail closed', () => {
  const patches = [(v: any) => { v.shipment.full_product_required = false; }, (v: any) => { v.shipment.mvp_scope = true; },
    (v: any) => { v.shipment.court_submission_required = false; }, (v: any) => { v.shipment.all_features_contribute_to_final_report = false; },
    (v: any) => { v.shipment.capability_dispositions[0].required_at_ship = false; }, (v: any) => { v.shipment.capability_dispositions[0].silent_descope_allowed = true; },
    (v: any) => { v.shipment.capability_dispositions[0].deferred_delivery_accepted = true; }, (v: any) => { v.shipment.capability_dispositions[0].accepted = 'yes'; },
    (v: any) => { v.shipment.capability_dispositions[0].accepted = true; }, (v: any) => { v.architecture.feature_report_matrix[0].required_at_ship = false; },
    (v: any) => { v.architecture.data_planes[0].accepted = 'yes'; }, (v: any) => { delete v.insurer.insurers[0].release_authorised; },
    (v: any) => { v.persistence.acceptance_requirements[0].status = 'PASS'; }, (v: any) => { v.insurer.acceptance_criteria[0].acceptance_status = 'maybe'; },
    (v: any) => { v.inventory.features[0].status = null; }];
  for (const patch of patches) { const v = inputs(); patch(v); assert.throws(() => assessReadiness(v)); }
});
test('even all-positive declarations and synthetic test counts cannot authorise release or invent 100 percent', () => {
  const v = inputs();
  for (const row of v.shipment.capability_dispositions) { row.accepted = true; row.evidence_reference = 'SYN-DECLARATION-not-authenticated'; }
  for (const row of v.architecture.feature_report_matrix) row.implemented_and_accepted = true;
  for (const row of v.persistence.acceptance_requirements) row.status = 'ACCEPTED';
  for (const row of v.insurer.acceptance_criteria) row.acceptance_status = 'ACCEPTED';
  for (const row of v.insurer.insurers) row.release_authorised = true;
  for (const row of [...v.architecture.data_planes, ...v.shipment.stages]) row.accepted = true;
  v.architecture.implementation_authorised = true; v.persistence.architecture_approved = true; v.persistence.data_design_approved = true;
  v.synthetic_tests_passed = 1000000; v.merged_prs = 1000; v.shipment.ship_ready = true;
  const result = assessReadiness(v, { waitingInsurers: 10 }); assert.equal(result.status, 'UNVERIFIED_REQUIRES_INDEPENDENT_RELEASE_REVIEW');
  assert(result.counters.every(c => c.not_accepted === 0)); assert.equal(result.release_authorised_by_this_report, false);
  assert.equal(result.engineering_completion_percent, null); assert.equal(result.overall_shipment_completion_percent, null);
});
test('CLI is deterministic read-only stdout; blocked is exit2, invalid arguments exit1, only help exit0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-readiness-'));
  try {
    for (const source of Object.values(READINESS_SOURCES)) { const to = path.join(dir, source); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(source, to); }
    const before = Object.fromEntries(Object.values(READINESS_SOURCES).map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
    const result = runReadiness(['--waiting-insurers', '10'], dir); assert.equal(result.exitCode, 2); assert.deepEqual(result, runReadiness(['--waiting-insurers', '10'], dir));
    const report = JSON.parse(result.text); for (const [file, hash] of Object.entries(report.source_sha256)) assert.equal(createHash('sha256').update(before[file]).digest('hex'), hash);
    for (const [file, body] of Object.entries(before)) assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), body);
    assert.deepEqual(fs.readdirSync(dir), ['docs']); assert.deepEqual(fs.readdirSync(path.join(dir, 'docs/delivery')).sort(), Object.values(READINESS_SOURCES).map(f => path.basename(f)).sort());
    for (const args of [['--waiting-insurers'], ['--waiting-insurers', '0'], ['--waiting-insurers', '10.0'], ['--waiting-insurers', '1e1'], ['--waiting-insurers', '9007199254740992'], ['--promote'], ['--root', '/tmp'], ['--help', '--promote']]) {
      const invalid = runReadiness(args, dir); assert.equal(invalid.exitCode, 1); assert.equal(JSON.parse(invalid.text).status, 'BLOCKED_INVALID_INPUT');
    }
    assert.equal(runReadiness(['--help'], dir).exitCode, 0);
    fs.writeFileSync(path.join(dir, READINESS_SOURCES.shipment), '{bad json'); assert.equal(runReadiness([], dir).exitCode, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('readiness source symlinks outside repository are refused before reading their contents', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-readiness-link-')); const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-readiness-outside-'));
  try {
    const to = path.join(dir, READINESS_SOURCES.inventory); fs.mkdirSync(path.dirname(to), { recursive: true }); const file = path.join(outside, 'fictional.json'); fs.writeFileSync(file, '{"SYN-only":true}'); fs.symlinkSync(file, to);
    const result = runReadiness([], dir); assert.equal(result.exitCode, 1); assert.match(JSON.parse(result.text).error, /repository-local/); assert(!result.text.includes('SYN-only'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
});
test('published readiness snapshot matches fixed sources and the explicit ten-insurer demand input', () => {
  const report = runReadiness(['--waiting-insurers', '10']); assert.equal(report.exitCode, 2);
  assert.deepEqual(JSON.parse(fs.readFileSync('docs/delivery/shipment-readiness.json', 'utf8')), JSON.parse(report.text));
});
