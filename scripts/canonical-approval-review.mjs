// Offline proposal checks only. No authority service, DB, network or signatures.
import { createHash } from 'node:crypto';
export const APPROVAL_SNAPSHOT_VERSION = 'canonical-approval-snapshot-v1';
export const APPROVAL_TARGETS = Object.freeze(['review_decisions', 'adverse_actions', 'reconciliations', 'financial_recognitions', 'recovery_demands', 'report_artifacts']);
const canonical = value => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);

/** Versioned exact metadata snapshot; not original-byte or authority verification. */
export function approvalSnapshot(model, fixtures, { insurer_id, target_kind, target_id }) {
  if (fixtures?.synthetic !== true || fixtures?.not_customer_data !== true || fixtures?.not_actual_approvals_or_signatures !== true) throw Error('approval snapshot requires acknowledged synthetic non-authority fixtures');
  if (!APPROVAL_TARGETS.includes(target_kind)) throw Error('unsupported approval target');
  const get = (table, id) => {
    const found = (fixtures.rows?.[table] ?? []).filter(r => r.insurer_id === insurer_id && r.id === id);
    if (found.length !== 1) throw Error('approval target missing or ambiguous: ' + table);
    return found[0];
  };
  const project = (table, row) => {
    const definition = model.tables.find(t => t.name === table);
    if (!definition || Object.keys(row).some(k => !definition.columns.some(c => c.name === k))) throw Error('approval snapshot unknown model column');
    // The sole exclusion breaks target -> approval -> target circularity.
    // All other model columns, including version, status and timestamps, bind.
    return Object.fromEntries(definition.columns.filter(c => c.name !== 'approval_id').map(c => [c.name, row[c.name] ?? null]));
  };
  const source = id => {
    const record = get('source_records', id);
    return { record: project('source_records', record), batch: project('source_batches', get('source_batches', record.batch_id)) };
  };
  const recovery = id => {
    const row = get('recovery_cases', id); const investigation = get('investigations', row.investigation_id);
    if (row.claim_id !== investigation.claim_id) throw Error('approval target claim mismatch: recovery investigation');
    return { claim_id: row.claim_id, case: project('recovery_cases', row), investigation: project('investigations', investigation) };
  };
  const build = (kind, id) => {
    const row = get(kind, id); let claim_id; const dependencies = {};
    if (kind === 'review_decisions') {
      claim_id = row.claim_id; const evidence = get('evidence_items', row.evidence_id);
      if (claim_id !== evidence.claim_id) throw Error('approval target claim mismatch: review evidence');
      dependencies.evidence = project('evidence_items', evidence); dependencies.evidence_source = source(evidence.source_record_id);
    } else if (kind === 'adverse_actions') {
      claim_id = row.claim_id; const review = build('review_decisions', row.review_decision_id);
      if (review.claim_id !== claim_id) throw Error('approval target claim mismatch: adverse review');
      dependencies.review = review;
    } else if (kind === 'reconciliations') {
      const receipt = get('recovery_receipts', row.receipt_id); const bank = get('bank_transactions', row.bank_transaction_id);
      const scope = recovery(receipt.recovery_case_id); claim_id = scope.claim_id;
      dependencies.recovery = scope; dependencies.receipt = project('recovery_receipts', receipt); dependencies.bank = project('bank_transactions', bank);
      dependencies.receipt_identity = project('transaction_identities', get('transaction_identities', receipt.transaction_id));
      dependencies.bank_identity = project('transaction_identities', get('transaction_identities', bank.transaction_id));
      dependencies.receipt_source = source(receipt.source_record_id); dependencies.bank_source = source(bank.source_record_id);
    } else if (kind === 'financial_recognitions') {
      claim_id = row.claim_id;
      if (row.reconciliation_id) { const rec = build('reconciliations', row.reconciliation_id); if (rec.claim_id !== claim_id) throw Error('approval target claim mismatch: recognition reconciliation'); dependencies.reconciliation = rec; }
      if (row.loss_allocation_id) {
        const loss = get('loss_allocations', row.loss_allocation_id); const payment = get('payment_events', loss.payment_event_id);
        if (payment.claim_id !== claim_id) throw Error('approval target claim mismatch: recognition loss');
        dependencies.loss = project('loss_allocations', loss); dependencies.payment = project('payment_events', payment); dependencies.loss_source = source(loss.source_record_id);
      }
    } else if (kind === 'recovery_demands') { const scope = recovery(row.recovery_case_id); claim_id = scope.claim_id; dependencies.recovery = scope;
    } else if (kind === 'report_artifacts') {
      const snapshot = get('report_snapshots', row.snapshot_id); claim_id = snapshot.claim_id;
      dependencies.snapshot = project('report_snapshots', snapshot); dependencies.renderer_version = project('versions', get('versions', row.renderer_version_id));
    }
    dependencies.claim = project('claims', get('claims', claim_id));
    return { insurer_id, target_kind: kind, target_id: id, claim_id, target: project(kind, row), dependencies };
  };
  const payload = { snapshot_version: APPROVAL_SNAPSHOT_VERSION, ...build(target_kind, target_id) };
  return { claim_id: payload.claim_id, sha256: createHash('sha256').update(canonical(payload)).digest('hex') };
}

/** Called only after existing fixture shape/type/scoped-FK validation succeeds. */
export function validateApprovalBindings(model, fixtures) {
  const errors = []; const rows = table => fixtures.rows[table] ?? [];
  const find = (table, insurer, id) => rows(table).find(r => r.insurer_id === insurer && r.id === id);
  for (const approval of rows('approvals')) {
    try {
      const snapshot = approvalSnapshot(model, fixtures, approval);
      if (snapshot.claim_id !== approval.claim_id) errors.push('approval target claim mismatch');
      if (snapshot.sha256 !== approval.target_sha256) errors.push('approval snapshot mismatch');
    } catch (e) { errors.push(e instanceof Error ? e.message : 'invalid approval snapshot'); }
    if (!(Date.parse(approval.created_at) < Date.parse(approval.expires_at))) errors.push('approval time window must be nonempty');
  }
  const use = (table, row, kind, id, required, successful) => {
    if (!row.approval_id) { if (required) errors.push('approval use required: ' + table); return; }
    const a = find('approvals', row.insurer_id, row.approval_id);
    if (!a) { errors.push('approval use missing: ' + table); return; }
    if (a.target_kind !== kind || a.target_id !== id) errors.push('approval use target mismatch: ' + table);
    if (successful && a.decision !== 'approve') errors.push('approval use requires approve: ' + table);
    const at = Date.parse(row.updated_at ?? row.created_at);
    if (!(Date.parse(a.created_at) <= at && at < Date.parse(a.expires_at))) errors.push('approval use outside time window: ' + table);
  };
  for (const row of rows('adverse_actions')) use('adverse_actions', row, 'adverse_actions', row.id, row.status === 'active', row.status === 'active');
  for (const row of rows('reconciliations')) use('reconciliations', row, 'reconciliations', row.id, row.status === 'cleared', row.status === 'cleared');
  for (const row of rows('financial_recognitions')) use('financial_recognitions', row, 'financial_recognitions', row.id, true, true);
  for (const row of rows('recovery_demands')) use('recovery_demands', row, 'recovery_demands', row.id, ['approved', 'issued'].includes(row.status), ['approved', 'issued'].includes(row.status));
  for (const row of rows('report_status_events')) use('report_status_events', row, 'report_artifacts', row.artifact_id, row.status === 'released', row.status === 'released');
  return errors;
}
