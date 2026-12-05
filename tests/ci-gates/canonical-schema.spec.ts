import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadModel, validateModel, validateFixtures, validateMutation, generatedDocuments } from '../../scripts/canonical-schema.mjs';
const model = loadModel();
const load = () => JSON.parse(fs.readFileSync('docs/delivery/canonical/synthetic-fixtures.json', 'utf8'));
const newId = '00000000-0000-4000-8000-000000ffffff';

test('P9 model contains all required domains, scoped references, retention and unapproved migration gate', () => {
  assert.deepEqual(validateModel(model), []);
  assert.equal(model.prompt, 9); assert.equal(model.design_approved_by, null);
  for (const key of ['migration_executed', 'implementation_authorised', 'live_data_authorised', 'postgresql_integration_verified']) assert.equal(model[key], false, key);
  for (const name of ['insurers', 'workspaces', 'users', 'roles', 'portfolios', 'products', 'policies', 'person_refs', 'claimants', 'beneficiaries', 'claims', 'claim_events', 'policy_events', 'claim_documents', 'evidence_items', 'extractions', 'source_records', 'payment_events', 'investigations', 'findings', 'graph_nodes', 'graph_edges', 'review_decisions', 'appeals', 'recovery_cases', 'recovery_demands', 'recovery_receipts', 'reconciliations', 'consent_records', 'dsr_requests', 'approvals', 'versions', 'integrations', 'audit_events', 'report_snapshots', 'feature_contributions', 'report_signatures']) assert(model.tables.some((t: any) => t.name === name), name);
  for (const t of model.tables) {
    assert(t.primary_key.includes('insurer_id'));
    assert(!t.primary_key.some((k: string) => /sa_id|account|phone|email|token/.test(k)));
    for (const fk of t.foreign_keys) assert(fk.columns.includes('insurer_id'));
  }
  for (const tag of model.retention_tags) { assert.equal(tag.period, null); assert.equal(tag.legal_source, null); }
  for (const source of model.source_traces) for (const path of source.source_paths) assert(fs.existsSync(path), path);
});

test('P9 generated SQL/ERD/dictionary have no drift and SQL is explicitly non-applicable', () => {
  for (const [name, text] of Object.entries(generatedDocuments(model))) assert.equal(fs.readFileSync('docs/delivery/canonical/' + name, 'utf8'), text, name);
  const sql = fs.readFileSync('docs/delivery/canonical/schema-proposal.sql', 'utf8');
  assert.match(sql, /RAISE EXCEPTION 'DESIGN_ONLY_NOT_APPROVED/);
  assert.match(sql, /ROLLBACK;\s*$/);
  assert.equal((sql.match(/FORCE ROW LEVEL SECURITY;/g) ?? []).length, model.tables.length);
  assert.equal((sql.match(/CREATE TRIGGER immutable_event/g) ?? []).length, model.tables.filter((t: any) => t.append_only).length);
  assert(!fs.existsSync('db/migrations/003_canonical.sql'), 'No production migration added');
});

test('P9 two-insurer synthetic relational fixtures are valid; same source references do not merge clients', () => {
  const f = load(); assert.deepEqual(validateFixtures(model, f), []);
  assert.equal(f.synthetic, true); assert.equal(f.not_actual_approvals_or_signatures, true);
  assert.equal(new Set(f.rows.insurers.map((r: any) => r.insurer_id)).size, 2);
  assert.equal(f.rows.claims[0].claim_ref, f.rows.claims[1].claim_ref);
  assert.equal(f.rows.claims[0].claimed_minor, null, 'Unknown amount is not zero');
  const unsafe = load(); unsafe.synthetic = false;
  assert.match(validateFixtures(model, unsafe).join(';'), /synthetic/);
});

test('P9 proposal rejects cross-insurer FK links even when the referenced UUID exists', () => {
  const f = load(); f.rows.claims[0].policy_id = f.rows.policies[1].id;
  assert.match(validateFixtures(model, f).join(';'), /scoped foreign key policies/);
});

test('P9 proposal rejects new-ID duplicate canonical outgoing identity and incoming receipt', () => {
  const f = load(); f.rows.transaction_identities.push({ ...f.rows.transaction_identities[0], id: newId });
  assert.match(validateFixtures(model, f).join(';'), /duplicate.*canonical_reference/);
  const g = load(); g.rows.recovery_receipts.push({ ...g.rows.recovery_receipts[0], id: newId });
  assert.match(validateFixtures(model, g).join(';'), /duplicate.*transaction_id/);
  // This is a proposed identity constraint, not a fix of the two existing P5 production TODOs.
});

test('P9 multiple findings can cite one economic loss without creating more principal', () => {
  const f = load(); const finding = f.rows.findings[0]; finding.loss_allocation_id = f.rows.loss_allocations[0].id;
  f.rows.findings.push({ ...finding, id: newId });
  assert.deepEqual(validateFixtures(model, f), []);
  assert.equal(f.rows.loss_allocations.filter((r: any) => r.insurer_id === finding.insurer_id).length, 1);
});

test('P9 proposal rejects overallocated loss, receipts and bank matches', () => {
  const f = load(); f.rows.loss_allocations[0].incorrect_minor = '100001';
  assert.match(validateFixtures(model, f).join(';'), /loss exceeds payment/);
  const g = load(); g.rows.receipt_allocations[0].amount_minor = '10001';
  assert.match(validateFixtures(model, g).join(';'), /allocation exceeds receipt/);
  const h = load(); h.rows.reconciliations[0].amount_minor = '10001';
  assert.match(validateFixtures(model, h).join(';'), /bank exceeds receipt|bank match exceeds transaction/);
});

test('P9 proposal validates minor-unit integer strings exactly beyond JS safe integers and rejects unsafe inputs', () => {
  const f = load(); const big = '9007199254740993';
  f.rows.transaction_identities[0].principal_minor = big; f.rows.payment_events[0].amount_minor = big;
  f.rows.loss_allocations[0].incorrect_minor = big;
  assert.deepEqual(validateFixtures(model, f), []);
  assert.equal(BigInt(big) - 9007199254740992n, 1n);
  for (const invalid of [9007199254740992, '1.2', '-1', '9223372036854775808']) {
    const g = load(); g.rows.payment_events[0].amount_minor = invalid;
    assert.match(validateFixtures(model, g).join(';'), /invalid amount_minor/);
  }
  const rate = load(); rate.rows.cost_events[0].agreed_rate = '0.150000001';
  assert.match(validateFixtures(model, rate).join(';'), /invalid agreed_rate/);
});

test('P9 proposal rejects maker/checker conflict, cross-claim appeal and same-investigation graph mismatch', () => {
  const f = load(); f.rows.approvals[0].checker_user_id = f.rows.approvals[0].maker_user_id;
  assert.match(validateFixtures(model, f).join(';'), /maker\/checker conflict/);
  const g = load(); const claim = { ...g.rows.claims[0], id: newId, claim_ref: 'SYNTHETIC-other' }; g.rows.claims.push(claim); g.rows.appeals[0].claim_id = newId;
  assert.match(validateFixtures(model, g).join(';'), /appeal claim linkage/);
  const h = load(); h.rows.investigations.push({ ...h.rows.investigations[0], id: newId }); h.rows.graph_edges[0].investigation_id = newId;
  assert.match(validateFixtures(model, h).join(';'), /graph investigation mismatch/);
});

test('P9 proposal rejects bank currency mismatch and appeal reviewer matching original action approver', () => {
  const f = load(); f.rows.bank_transactions[0].currency = 'USD';
  assert.match(validateFixtures(model, f).join(';'), /bank.*currency/);
  const g = load(); g.rows.adverse_actions[0].approval_id = g.rows.approvals[0].id;
  g.rows.appeals[0].reviewer_user_id = g.rows.approvals[0].checker_user_id;
  assert.match(validateFixtures(model, g).join(';'), /appeal reviewer independence/);
});

test('P9 event mutations, identity edits, invalid dates and timezone-free timestamps are rejected by proposal checks', () => {
  const f = load(); assert.match(validateMutation(model, 'payment_events', f.rows.payment_events[0], { ...f.rows.payment_events[0], amount_minor: '1' }).join(';'), /append-only/);
  assert.match(validateMutation(model, 'claims', f.rows.claims[0], { ...f.rows.claims[0], insurer_id: f.rows.insurers[1].insurer_id }).join(';'), /immutable identity/);
  const events = load(); events.rows.claim_events[0].new_version = 0;
  assert.match(validateFixtures(model, events).join(';'), /invalid new_version|nonmonotonic/);
  for (const bad of ['2026-02-30T08:00:00Z', '2026-11-01T08:00:00']) {
    const g = load(); g.rows.claims[0].created_at = bad;
    assert.match(validateFixtures(model, g).join(';'), /invalid created_at/);
  }
});

test('P9 unsigned/incomplete court release and signature/manifest tampering cannot validate as final', () => {
  const f = load(); f.rows.report_artifacts[0].kind = 'court'; f.rows.report_status_events[0].status = 'released';
  assert.match(validateFixtures(model, f).join(';'), /incomplete report feature coverage/);
  assert.match(validateFixtures(model, f).join(';'), /unsigned\/unapproved court/);
  const g = load(); g.rows.report_signatures[0].signed_artifact_sha256 = 'b'.repeat(64);
  assert.match(validateFixtures(model, g).join(';'), /signature hash mismatch/);
});
