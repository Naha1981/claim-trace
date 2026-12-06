// Proposed approval metadata consistency only; never real authority/signatures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadModel, validateFixtures } from '../../scripts/canonical-schema.mjs';
import { approvalSnapshot, APPROVAL_SNAPSHOT_VERSION } from '../../scripts/canonical-approval-review.mjs';
const model = loadModel();
const load = (): any => JSON.parse(fs.readFileSync('docs/delivery/canonical/synthetic-fixtures.json', 'utf8'));
const otherId = '00000000-0000-4000-8000-000000fe0001';
const reject = (f: any, pattern: RegExp) => { const before = JSON.stringify(f); assert.match(validateFixtures(model, f).join(';'), pattern); assert.equal(JSON.stringify(f), before); };
test('canonical synthetic approval controls retain valid fixture metadata without mutation', () => {
  const f = load(); const before = JSON.stringify(f); assert.deepEqual(validateFixtures(model, f), []); assert.equal(JSON.stringify(f), before);
});
test('a review approval cannot be consumed as reconciliation or financial-recognition approval', () => {
  const f = load(); f.rows.reconciliations[0].approval_id = f.rows.approvals[0].id; reject(f, /approval use target mismatch/);
  const g = load(); g.rows.financial_recognitions[0].approval_id = g.rows.approvals[0].id; reject(g, /approval use target mismatch/);
});
test('approval target kinds must be supported typed objects, not arbitrary table names', () => {
  const f = load(); f.rows.approvals[0].target_kind = 'users'; reject(f, /unsupported approval target/);
});
test('a typed target must exist in the approval insurer, not merely in another insurer', () => {
  const f = load(); f.rows.approvals[0].target_id = f.rows.review_decisions[1].id; reject(f, /approval target missing/);
});
test('approval claim must match the resolved target claim even within one insurer', () => {
  const f = load(); f.rows.claims.push({ ...f.rows.claims[0], id: otherId, claim_ref: 'SYN-other-claim' }); f.rows.approvals[0].claim_id = otherId;
  reject(f, /approval target claim mismatch/);
});
test('altered snapshot hashes and changed target versions are not valid approvals of current metadata', () => {
  const f = load(); f.rows.approvals[0].target_sha256 = 'f'.repeat(64); reject(f, /approval snapshot mismatch/);
  const g = load(); g.rows.review_decisions[0].record_version++; reject(g, /approval snapshot mismatch/);
  const amount = load(); amount.rows.reconciliations[0].amount_minor = '9000'; reject(amount, /approval snapshot mismatch/);
});
test('changed cited evidence is included in review approval binding, not only its ID', () => {
  const f = load(); f.rows.evidence_items[0].original_sha256 = 'e'.repeat(64); reject(f, /approval snapshot mismatch/);
});
test('rejected decisions cannot be consumed as successful approvals', () => {
  const f = load(); const rec = f.rows.reconciliations[0]; f.rows.approvals.find((a: any) => a.insurer_id === rec.insurer_id && a.id === rec.approval_id).decision = 'reject';
  reject(f, /approval use requires approve/);
});
test('approval time window must be nonempty and a recorded use must fall inside it', () => {
  const f = load(); f.rows.approvals[0].expires_at = f.rows.approvals[0].created_at; reject(f, /approval time window/);
  const g = load(); g.rows.reconciliations[0].created_at = '2026-11-03T08:00:00Z'; reject(g, /approval use outside time window/);
});
test('altered receipt or bank metadata invalidates the bound reconciliation snapshot', () => {
  const f = load(); f.rows.bank_transactions[0].bank_line_locator = 'SYN-changed-line'; reject(f, /approval snapshot mismatch/);
  const g = load(); g.rows.recovery_receipts[0].source_record_id = g.rows.source_records[1].id;
  // Existing cross-insurer FK check remains earlier than approval traversal.
  reject(g, /scoped foreign key source_records/);
});

test('versioned snapshot hashing is property-order independent and normalises omitted nullable values', () => {
  const f = load(); const a = f.rows.approvals[0]; const before = approvalSnapshot(model, f, a);
  assert.notEqual(before.sha256, approvalSnapshot(model, f, f.rows.approvals[1]).sha256, 'Insurer scope binds even where source/reference text is shared');
  assert.equal(APPROVAL_SNAPSHOT_VERSION, 'canonical-approval-snapshot-v1');
  for (const table of Object.keys(f.rows)) f.rows[table] = f.rows[table].map((row: any) => Object.fromEntries(Object.entries(row).reverse()));
  delete f.rows.review_decisions[0].supersedes_id;
  assert.deepEqual(approvalSnapshot(model, f, a), before); assert.deepEqual(validateFixtures(model, f), []);
});
test('circular approval pointer is excluded from the snapshot but always checked as a typed consumer reference', () => {
  const f = load(); const rec = f.rows.reconciliations[0]; const a = f.rows.approvals.find((a: any) => a.id === rec.approval_id && a.insurer_id === rec.insurer_id);
  const before = approvalSnapshot(model, f, a); rec.approval_id = f.rows.approvals[0].id;
  assert.deepEqual(approvalSnapshot(model, f, a), before); reject(f, /approval use target mismatch/);
});
test('approval of one object cannot authorise a new object ID with otherwise similar metadata', () => {
  const f = load(); f.rows.financial_recognitions.push({ ...f.rows.financial_recognitions[0], id: otherId, recognition_key: 'SYN-distinct-recognition' });
  reject(f, /approval use target mismatch/);
});
test('recorded uses reject expiry equality and not-yet-valid metadata without consulting the present clock', () => {
  for (const future of [false, true]) {
    const f = load(); const rec = f.rows.reconciliations[0]; const a = f.rows.approvals.find((a: any) => a.id === rec.approval_id && a.insurer_id === rec.insurer_id);
    a.created_at = future ? '2026-11-01T09:00:00Z' : '2026-10-31T08:00:00Z'; a.expires_at = future ? '2026-11-02T08:00:00Z' : rec.created_at;
    reject(f, /approval use outside time window/);
  }
});
test('standalone rejection can be retained; missing approval cannot activate an adverse action', () => {
  const f = load(); f.rows.approvals[0].decision = 'reject'; assert.deepEqual(validateFixtures(model, f), []);
  f.rows.adverse_actions[0].status = 'active'; reject(f, /approval use required: adverse_actions/);
});
test('supported additional consumers can retain target-bound synthetic metadata, never actual release or authority', () => {
  const f = load(); let n = 0;
  for (const table of ['adverse_actions', 'recovery_demands', 'report_artifacts']) {
    const row = f.rows[table][0]; if (table === 'adverse_actions') row.status = 'active';
    if (table === 'recovery_demands') { row.status = 'approved'; row.principal_minor = '10000'; }
    const a = { ...f.rows.approvals[0], id: '00000000-0000-4000-8000-' + (0xfc0000 + (++n)).toString(16).padStart(12, '0'), target_kind: table, target_id: row.id };
    f.rows.approvals.push(a); if (table === 'report_artifacts') f.rows.report_status_events[0].approval_id = a.id; else row.approval_id = a.id;
    a.target_sha256 = approvalSnapshot(model, f, a).sha256;
  }
  assert.equal(f.rows.report_status_events[0].status, 'draft'); assert.deepEqual(validateFixtures(model, f), []);
});
test('snapshot helper refuses missing synthetic/non-authority acknowledgement and unknown target columns', () => {
  for (const flag of ['synthetic', 'not_customer_data', 'not_actual_approvals_or_signatures']) { const f = load(); f[flag] = false; assert.throws(() => approvalSnapshot(model, f, f.rows.approvals[0]), /acknowledged synthetic/); }
  const f = load(); f.rows.review_decisions[0].unmodelled = 'SYN'; assert.throws(() => approvalSnapshot(model, f, f.rows.approvals[0]), /unknown model column/);
});
