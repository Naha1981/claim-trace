#!/usr/bin/env node
// Read-only manifest counters. NEVER a release gate, completion estimator or signoff.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const READINESS_SOURCES = Object.freeze({
  inventory: 'docs/delivery/feature-inventory.json',
  shipment: 'docs/delivery/shipment-requirements.json',
  insurer: 'docs/delivery/insurer-requirements.json',
  architecture: 'docs/delivery/target-architecture.json',
  persistence: 'docs/delivery/persistence-readiness.json',
});
const text = v => typeof v === 'string' && v.trim().length > 0;
const need = (ok, message) => { if (!ok) throw Error(message); };
const bool = (row, key) => need(typeof row[key] === 'boolean', `Missing or malformed ${key}`);
function rows(value, key) {
  need(Array.isArray(value) && value.length > 0, `Missing or empty ${key}`);
  need(value.every(v => v && typeof v === 'object' && !Array.isArray(v) && text(v[key])), `Malformed ${key}`);
  need(new Set(value.map(v => v[key])).size === value.length, `Duplicate ${key}`);
  return value;
}
function sameIds(left, leftKey, right, rightKey) {
  need(JSON.stringify(left.map(v => v[leftKey]).sort()) === JSON.stringify(right.map(v => v[rightKey]).sort()), 'Capability or insurer coverage differs across manifests');
}
function tally(id, items, accepted, source) {
  const count = items.filter(accepted).length;
  return { id, total: items.length, declared_accepted: count, not_accepted: items.length - count, source,
    basis: 'Stored manifest declarations only, not independent verification or a code-completion percentage.' };
}

export function readReadinessInputs(root = process.cwd()) {
  const inputs = {}; const source_sha256 = {}; const realRoot = fs.realpathSync(root);
  for (const [key, relative] of Object.entries(READINESS_SOURCES)) {
    const full = fs.realpathSync(path.join(realRoot, relative));
    need(full.startsWith(realRoot + path.sep) && fs.statSync(full).isFile(), `Source must be a repository-local file: ${relative}`);
    const bytes = fs.readFileSync(full);
    inputs[key] = JSON.parse(bytes.toString('utf8'));
    source_sha256[relative] = createHash('sha256').update(bytes).digest('hex');
  }
  return { inputs, source_sha256 };
}

/** @param {any} inputs @param {{ waitingInsurers?: number | null }} [options] */
export function assessReadiness(inputs, { waitingInsurers = null } = {}) {
  need(waitingInsurers === null || (Number.isSafeInteger(waitingInsurers) && waitingInsurers > 0), 'Waiting-insurer count must be a positive safe integer or unknown');
  const { inventory, shipment, insurer, architecture, persistence } = inputs ?? {};
  for (const v of [inventory, shipment, insurer, architecture, persistence]) need(v?.schema_version === 1, 'Missing or unsupported readiness source schema');
  const features = rows(inventory.features, 'id');
  const capabilities = rows(shipment.capability_dispositions, 'id');
  const contributions = rows(architecture.feature_report_matrix, 'feature_id');
  const profiles = rows(insurer.insurers, 'id'); const planes = rows(architecture.data_planes, 'insurer');
  const db = rows(persistence.acceptance_requirements, 'id'); const criteria = rows(insurer.acceptance_criteria, 'id');
  const stages = rows(shipment.stages, 'id');
  need(features.length >= 34 && db.length >= 12 && criteria.length >= 13 && profiles.length >= 2 && stages.length === 2, 'Required scope is missing: retain at least 34 capabilities, 12 DB gates, 13 insurer criteria, two profiles and both evaluation/pilot stages');
  sameIds(features, 'id', capabilities, 'id'); sameIds(features, 'id', contributions, 'feature_id'); sameIds(profiles, 'id', planes, 'insurer');
  need(waitingInsurers === null || waitingInsurers >= profiles.length, 'Waiting-insurer count is less than the recorded requirements profiles; reconcile scope rather than guessing');
  need(shipment.full_product_required === true && shipment.mvp_scope === false && shipment.court_submission_required === true
    && shipment.all_features_contribute_to_final_report === true && shipment.all_agreed_deliverables_required_at_shipment === true
    && shipment.deferred_work_satisfies_shipment === false, 'Full-product shipment requirements must not be weakened');
  for (const row of capabilities) {
    bool(row, 'accepted');
    need(row.required_at_ship === true && row.silent_descope_allowed === false && row.deferred_delivery_accepted === false, 'Required capabilities cannot be excluded, silently descoped or deferred');
    need(!row.accepted || text(row.evidence_reference), 'Declared capability acceptance needs a retained evidence reference; the script does not authenticate it');
  }
  for (const row of contributions) { bool(row, 'implemented_and_accepted'); need(row.required_at_ship === true && row.silent_descope_allowed === false, 'Every capability must retain its required report contribution'); }
  for (const row of profiles) bool(row, 'release_authorised');
  for (const row of [...planes, ...stages]) bool(row, 'accepted');
  for (const row of db) need(['NOT_ACCEPTED', 'ACCEPTED'].includes(row.status), 'Unknown database acceptance state');
  for (const row of criteria) need(['NOT_ACCEPTED', 'ACCEPTED'].includes(row.acceptance_status), 'Unknown insurer acceptance state');
  need(typeof architecture.status === 'string' && typeof persistence.status === 'string', 'Missing design/persistence status');
  bool(architecture, 'implementation_authorised'); bool(persistence, 'architecture_approved'); bool(persistence, 'data_design_approved');
  const counters = [
    tally('required_capabilities', capabilities, v => v.accepted, READINESS_SOURCES.shipment),
    tally('required_report_contributions', contributions, v => v.implemented_and_accepted, READINESS_SOURCES.architecture),
    tally('production_database_acceptance', db, v => v.status === 'ACCEPTED', READINESS_SOURCES.persistence),
    tally('common_insurer_acceptance_criteria', criteria, v => v.acceptance_status === 'ACCEPTED', READINESS_SOURCES.insurer),
    tally('independent_insurer_data_planes', planes, v => v.accepted, READINESS_SOURCES.architecture),
    tally('requirements_profiles_release_authorised', profiles, v => v.release_authorised, READINESS_SOURCES.insurer),
    tally('evaluation_and_pilot_stage_acceptance', stages, v => v.accepted, READINESS_SOURCES.shipment),
  ];
  const blocked = counters.some(v => v.not_accepted > 0) || !architecture.implementation_authorised || !persistence.architecture_approved || !persistence.data_design_approved;
  return {
    schema_version: 1, mode: 'read_only_manifest_readiness', status: blocked ? 'BLOCKED' : 'UNVERIFIED_REQUIRES_INDEPENDENT_RELEASE_REVIEW',
    release_authorised_by_this_report: false, engineering_completion_percent: null, overall_shipment_completion_percent: null,
    percentage_note: 'No accepted effort-weighted, current implementation assessment or per-insurer shipment acceptance ledger exists in these inputs. Never average overlapping gate counters or convert test/commit counts into product completion.',
    demand_scope: { owner_reported_waiting_insurers: waitingInsurers, recorded_requirements_profiles: profiles.map(v => v.id),
      additional_insurers_without_profiles: waitingInsurers === null ? null : waitingInsurers - profiles.length,
      note: 'A waiting count is owner-reported demand, not a signed contract, approved scope, installed plane or accepted delivery. No identities or shared deployment configurations are invented.' },
    counters,
    design: { architecture_status: architecture.status, implementation_authorised: architecture.implementation_authorised,
      persistence_status: persistence.status, architecture_approved: persistence.architecture_approved, data_design_approved: persistence.data_design_approved },
    implementation_inventory_snapshot: { status: 'HISTORICAL_CLASSIFICATION_NOT_REAUDITED', source: READINESS_SOURCES.inventory,
      source_commit: inventory.source_commit ?? null, counts: Object.fromEntries([...new Set(features.map(v => v.status))].sort().map(status => { need(text(status), 'Missing feature status'); return [status, features.filter(v => v.status === status).length]; })) },
    required_sequence: [
      'Reconcile current full-product implementation and all-feature report/court acceptance evidence; historical classifications are not current completion scores.',
      'Complete architecture/data-design review before production schema/persistence implementation or migrations. Engineering continuation does not grant design acceptance.',
      'After approval, implement and prove canonical persistence, independent insurer resources/keys/access, replay/concurrency/restore and audit controls.',
      'Complete full source-to-reviewed-report/court-package, correction/appeal and Finance scenarios at representative authorised synthetic scale; retain provenance/native/media gaps.',
      'Complete per-insurer mapping, exact environment/purpose/processing authority and operational/security/legal/Finance acceptance before real historical intake.',
      'Harden maps last before shipment, not after shipment. All required capabilities must work on day one.',
      'Record separate six-month paid-claims evaluation acceptance and subsequent live-pilot approval. Do not fabricate future six-month results or payment terms.',
    ],
    limitations: ['Manifest flags are declarations, not authenticated signoff or current runtime/deployment verification.', 'Synthetic tests and engineering merges are not product, insurer, legal or release acceptance.', 'Zero recorded acceptances does not mean zero code exists; unknown is not a fabricated engineering percentage.', 'This report reads local fixed manifests only; no network, credentials, data import, migration, deployment or promotion.'],
  };
}

export function runReadiness(args, root = process.cwd()) {
  if (args.length === 1 && args[0] === '--help') return { exitCode: 0, text: 'Usage: node scripts/shipment-readiness.mjs [--waiting-insurers POSITIVE_INTEGER]\nRead-only JSON to stdout. Exit 2 = blocked/unverified; exit 1 = invalid input. Never authorises shipment.\n' };
  try {
    need(args.length === 0 || (args.length === 2 && args[0] === '--waiting-insurers' && /^[1-9][0-9]*$/.test(args[1])), 'Use only --waiting-insurers POSITIVE_INTEGER, or --help');
    const waitingInsurers = args.length ? Number(args[1]) : null;
    const { inputs, source_sha256 } = readReadinessInputs(root);
    return { exitCode: 2, text: JSON.stringify({ ...assessReadiness(inputs, { waitingInsurers }), source_sha256 }, null, 2) + '\n' };
  } catch (e) {
    return { exitCode: 1, text: JSON.stringify({ schema_version: 1, status: 'BLOCKED_INVALID_INPUT', release_authorised_by_this_report: false,
      engineering_completion_percent: null, overall_shipment_completion_percent: null, error: e instanceof Error ? e.message : 'Invalid readiness source' }, null, 2) + '\n' };
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = runReadiness(process.argv.slice(2)); process.stdout.write(result.text); process.exitCode = result.exitCode;
}
