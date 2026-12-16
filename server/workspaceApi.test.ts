import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore, workspaceStore } from './workspaceApi';
import { isSaBusinessDay } from '../src/lib/engine/timers';

// Spec 2 sections 2-6. Synthetic data, sample mode (login off).

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetWorkspaceStore();
  const a = express();
  a.use(express.json());
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
let k = 0;
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'idempotency-key': `key-${++k}`, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), requestId: res.headers.get('x-request-id') };
}
const post = (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, b, h);
const get = (p: string, h?: Record<string, string>) => call('GET', p, undefined, h);

async function makeClaim(extra: Record<string, unknown> = {}): Promise<string> {
  const r = await post('/v1/claims', { policy_id: 'pol_01H1', claim_type: 'funeral', deceased_person_id: 'psn_dec1', claimant_person_id: 'psn_cl1', date_of_death: '2026-11-20', amount_claimed_cents: 7500000, channel: 'agent_app', agent_id: 'agt_01H1', consent_id: 'cns_01H1', ...extra });
  assert.equal(r.status, 201);
  return r.body.claim_id;
}

test('2.1 create claim: 201, clock waiting for documents, scores null, idempotent replay', () => withServer(async () => {
  const id = await makeClaim();
  const c = (await get(`/v1/claims/${id}`)).body;
  assert.equal(c.status, 'received');
  // P0-1: the PPR clock starts only once the required document set is complete.
  assert.equal(c.clock_status, 'waiting_documents');
  assert.equal(c.clock_due_at, null);
  assert.deepEqual(c.required_documents, ['death_certificate', 'claimant_id']);
  assert.equal(c.fraud_risk_score, null);
  assert.equal(c.appeal_available, true);
  assert.equal(c.automatic_adverse_action, false);
}));

test('2.1 validation: non-positive amount is a 400 envelope with details', () => withServer(async () => {
  const r = await post('/v1/claims', { policy_id: 'pol_x', claim_type: 'funeral', amount_claimed_cents: -5 });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'VALIDATION_ERROR');
  assert.equal(r.body.error.details[0].field, 'amount_claimed_cents');
  assert.ok(r.body.error.request_id);
}));

test('2.3 list claims: filters + sort + pagination, tenant isolation', () => withServer(async () => {
  await makeClaim();
  await makeClaim({ amount_claimed_cents: 100, agent_id: 'agt_02H2' });
  const filtered = await get('/v1/claims?min_amount_cents=1000000');
  assert.equal(filtered.body.total_count, 1);
  const byAgent = await get('/v1/claims?agent_id=agt_02H2');
  assert.equal(byAgent.body.total_count, 1);
  const other = await get('/v1/claims', { 'x-tenant-id': 'ten_other' });
  assert.equal(other.body.total_count, 0);
  const page = await get('/v1/claims?page_size=1&page=2');
  assert.equal(page.body.items.length, 1);
}));

test('2.4 assign + 2.5 note + 2.6 document', () => withServer(async () => {
  const id = await makeClaim();
  const a = await post(`/v1/claims/${id}/assignment`, { assignee_id: 'usr_01H9', assignment_reason: 'high_risk_review' });
  assert.equal(a.body.owner_id, 'usr_01H9');
  const n = await post(`/v1/claims/${id}/notes`, { note_type: 'investigator_note', content: 'Call-back completed.', visibility: 'internal' });
  assert.equal(n.status, 201);
  const d = await post(`/v1/claims/${id}/documents`, { document_type: 'certified_id', sha256_hash: 'sha256:' + 'c'.repeat(64) });
  assert.equal(d.status, 201);
}));

test('2.7 claim checks: duplicate check runs the real engine and flags a matched claim', () => withServer(async () => {
  const first = await makeClaim();
  const second = await makeClaim({ policy_id: 'pol_01H2' });
  const r = await post(`/v1/claims/${second}/checks`, { checks: ['identity', 'duplicate', 'documents'] });
  assert.equal(r.status, 200);
  const dup = r.body.checks.find((c: { check_type: string }) => c.check_type === 'duplicate');
  assert.equal(dup.status, 'failed');
  assert.equal(dup.result, 'duplicate_claim_detected');
  assert.ok(dup.duplicate_signal_id);
  assert.equal(r.body.automatic_adverse_action, false);
  const clean = await post(`/v1/claims/${first}/checks`, { checks: ['documents'] });
  assert.equal(clean.body.checks[0].result, 'documents_missing');
}));

test('P0-4 stand-in checks never report passed: simulated with reason, or data_gap when data is missing', () => withServer(async () => {
  const bare = await post('/v1/claims', { policy_id: 'pol_bare', claim_type: 'funeral', amount_claimed_cents: 100000 });
  const id = bare.body.claim_id;
  const r = await post(`/v1/claims/${id}/checks`, { checks: ['identity', 'death', 'beneficiary', 'fraud', 'nonsense'] });
  assert.equal(r.status, 200);
  for (const check of r.body.checks as { check_type: string; status: string }[]) {
    assert.notEqual(check.status, 'passed', `${check.check_type} must never fake a pass`);
  }
  const byType = Object.fromEntries((r.body.checks as { check_type: string; status: string; reason?: string }[]).map((c) => [c.check_type, c]));
  assert.equal(byType.identity.status, 'data_gap');
  assert.equal(byType.death.status, 'data_gap');
  assert.equal(byType.beneficiary.status, 'data_gap');
  assert.equal(byType.fraud.status, 'simulated');
  assert.ok(byType.fraud.reason);
  assert.equal(byType.nonsense.status, 'data_gap');
  const withData = await makeClaim();
  await post(`/v1/claims/${withData}/documents`, { document_type: 'claimant_id', sha256_hash: 'sha256:' + 'd'.repeat(64) });
  const r2 = await post(`/v1/claims/${withData}/checks`, { checks: ['identity', 'death', 'beneficiary'] });
  for (const check of r2.body.checks as { check_type: string; status: string; reason?: string }[]) {
    assert.equal(check.status, 'simulated', `${check.check_type} simulated with data present`);
    assert.ok(check.reason && check.reason.includes('Simulated'), 'reason says it is a stand-in');
  }
}));

test('2.8 decision approves with amount; 2.9 payment instruction only on approved claims, capped at approved amount', () => withServer(async () => {
  const id = await makeClaim();
  const early = await post(`/v1/claims/${id}/payment-instruction`, { beneficiary_id: 'psn_cl1', amount_cents: 100, approved_by: 'usr_f' }, { 'x-nahashield-demo-role': 'finance_cfo' });
  assert.equal(early.status, 422);
  const d = await post(`/v1/claims/${id}/decision`, { decision: 'approve', amount_approved_cents: 7000000, reason_code: 'valid_claim', approver_id: 'usr_evil' });
  assert.equal(d.status, 200);
  assert.equal(d.body.status, 'approved');
  assert.equal(d.body.amount_approved_cents, 7000000);
  assert.equal(d.body.decided_by, 'usr_demo', 'P0-2: body-supplied approver_id is ignored; the session user approves');
  assert.equal(d.body.appeal_route, '/api/v1/appeals');
  const over = await post(`/v1/claims/${id}/payment-instruction`, { beneficiary_id: 'psn_cl1', amount_cents: 8000000, approved_by: 'usr_f' }, { 'x-nahashield-demo-role': 'finance_cfo' });
  assert.equal(over.status, 422);
  const ok = await post(`/v1/claims/${id}/payment-instruction`, { beneficiary_id: 'psn_cl1', amount_cents: 7000000, payment_method: 'eft', bank_account_token: 'tok_01H', approved_by: 'usr_f' }, { 'x-nahashield-demo-role': 'finance_cfo' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.status, 'instructed_not_dispatched');
}));

test('3.1 duplicate check: consent required, engine result returned, repeat submission is 202 one-job', () => withServer(async () => {
  const a = await makeClaim();
  const b = await makeClaim({ policy_id: 'pol_02H2', consent_id: undefined });
  const noConsent = await post('/v1/duplicate-checks', { claim_id: b, check_scope: ['same_deceased'] });
  assert.equal(noConsent.status, 403);
  assert.equal(noConsent.body.error.code, 'CONSENT_REQUIRED');
  const r = await post('/v1/duplicate-checks', { claim_id: b, check_scope: ['same_deceased'], consent_id: 'cns_01H1' });
  assert.equal(r.status, 201);
  assert.equal(r.body.risk_level, 'high');
  assert.equal(r.body.matches[0].match_type, 'same_deceased_policy');
  assert.ok(r.body.innocent_explanations.length > 0);
  assert.equal(r.body.human_review_required, true);
  assert.equal(r.body.automatic_adverse_action, false);
  assert.equal(r.body.appeal_available, true);
  const again = await post('/v1/duplicate-checks', { claim_id: b, check_scope: ['same_deceased'], consent_id: 'cns_01H1' });
  assert.equal(again.status, 202);
  assert.equal(again.body.duplicate_check_id, r.body.duplicate_check_id);
}));

test('3.2 get duplicate check + 3.3 resolve signal with reason', () => withServer(async () => {
  await makeClaim();
  const b = await makeClaim({ policy_id: 'pol_03H3', consent_id: undefined });
  const r = await post('/v1/duplicate-checks', { claim_id: b, consent_id: 'cns_01H1' });
  const d = await get(`/v1/duplicate-checks/${r.body.duplicate_check_id}`);
  assert.equal(d.status, 200);
  assert.ok(d.body.signals.length > 0);
  const sig = d.body.signals[0];
  const res = await post(`/v1/duplicate-signals/${sig.duplicate_signal_id}/resolution`, { resolution: 'false_positive', reason: 'Claimant confirmed the second policy belongs to a different family member.', reviewer_id: 'usr_01H9', evidence_ids: [] });
  assert.equal(res.status, 200);
  assert.equal(res.body.status, 'resolved');
  assert.equal(res.body.resolution.reviewer_id, 'usr_demo', 'P0-2: reviewer is the session user, not the body value');
  const bad = await post(`/v1/duplicate-signals/${sig.duplicate_signal_id}/resolution`, { resolution: 'whatever', reason: 'x', reviewer_id: 'u' });
  assert.equal(bad.status, 422);
}));

test('4. evidence: add, get, link, strength; executive sees summary only', () => withServer(async () => {
  const id = await makeClaim();
  const document = await post(`/v1/claims/${id}/documents`, { document_type: 'bank_statement', sha256_hash: 'a'.repeat(64) });
  assert.equal(document.status, 201);
  const e = await post('/v1/evidence', { claim_id: id, evidence_type: 'bank_statement', source: 'insurer_finance', document_id: document.body.document_id, description: 'Bank statement confirming payment', evidence_class: 'verified_fact', hash: 'sha256:' + 'a'.repeat(64) });
  assert.equal(e.status, 201);
  workspaceStore.claims.get(id)!.indicators.push({ indicator_id: 'ind_01H', rule_id: 'SYN-REVIEW', severity: 'review', status: 'open', summary: 'Synthetic indicator for link association.' });
  const l = await post(`/v1/claims/${id}/evidence-links`, { evidence_id: e.body.evidence_id, link_type: 'supports_indicator', indicator_id: 'ind_01H' });
  assert.equal(l.status, 201);
  const s = await post(`/v1/evidence/${e.body.evidence_id}/strength`, {});
  assert.equal(s.status, 200);
  assert.ok(s.body.evidence_strength_score >= 0 && s.body.evidence_strength_score <= 100);
  assert.ok(['strong', 'moderate', 'weak'].includes(s.body.label));
  const execView = await get(`/v1/evidence/${e.body.evidence_id}`, { 'x-nahashield-demo-role': 'executive' });
  assert.equal(execView.body.summary_only, true);
  assert.equal(execView.body.description, undefined, 'executives never see raw evidence');
}));

test('5. adverse actions: proposal needs approval, proposer cannot self-approve, hold sets claim on_hold', () => withServer(async () => {
  const id = await makeClaim();
  const a = await post('/v1/adverse-actions', { claim_id: id, action_type: 'hold', reason_code: 'duplicate_claim_detected', reason_text: 'A potential duplicate claim requires review before payment.', proposed_by: 'usr_forged', expires_at: '2026-12-02T16:00:00Z' }, { 'x-nahashield-demo-user': 'usr_inv1' });
  assert.equal(a.status, 201);
  assert.equal(a.body.status, 'proposed');
  assert.equal(a.body.proposed_by, 'usr_inv1', 'P0-2: proposer is the session user, not the body value');
  assert.equal(a.body.automatic, false);
  assert.equal(a.body.appeal_available, true);
  assert.equal((await get(`/v1/claims/${id}`)).body.status, 'received', 'no state change before approval');
  const selfApprove = await post(`/v1/adverse-actions/${a.body.adverse_action_id}/approval`, { decision: 'approve', approver_id: 'usr_someone_else' }, { 'x-nahashield-demo-user': 'usr_inv1' });
  assert.equal(selfApprove.status, 403);
  assert.equal(selfApprove.body.error.code, 'PROPOSER_CANNOT_APPROVE');
  const ok = await post(`/v1/adverse-actions/${a.body.adverse_action_id}/approval`, { decision: 'approve', approver_id: 'usr_forged', reason: 'Duplicate signal requires human review.' }, { 'x-nahashield-demo-user': 'usr_cm1' });
  assert.equal(ok.body.status, 'active');
  assert.equal(ok.body.approval.approver_id, 'usr_cm1');
  assert.equal(ok.body.appeal_route, '/api/v1/appeals');
  assert.equal((await get(`/v1/claims/${id}`)).body.status, 'on_hold');
}));

test('P0-2 decline/reduce are adverse: propose -> approve by a different user, claim unchanged until then', () => withServer(async () => {
  const id = await makeClaim();
  const d = await post(`/v1/claims/${id}/decision`, { decision: 'decline', reason_code: 'duplicate_cover', approver_id: 'usr_forged' }, { 'x-nahashield-demo-user': 'usr_cm1' });
  assert.equal(d.status, 202);
  assert.equal(d.body.claim.status, 'received', 'claim unchanged before approval');
  assert.equal(d.body.adverse_action.proposed_by, 'usr_cm1', 'proposer is the session user, not the body value');
  assert.equal(d.body.appeal_route, '/api/v1/appeals');
  const aid = d.body.adverse_action.adverse_action_id;
  const self = await post(`/v1/adverse-actions/${aid}/approval`, { decision: 'approve' }, { 'x-nahashield-demo-user': 'usr_cm1' });
  assert.equal(self.status, 403, 'proposer cannot approve their own decline');
  const other = await post(`/v1/adverse-actions/${aid}/approval`, { decision: 'approve', reason: 'Confirmed with the underwriter.' }, { 'x-nahashield-demo-user': 'usr_head1' });
  assert.equal(other.status, 200);
  const c = (await get(`/v1/claims/${id}`)).body;
  assert.equal(c.status, 'declined');
  const audit = (await get(`/v1/claims/${id}/audit`)).body;
  for (const action of ['claim.decision_proposed.decline', 'adverse_action.approved', 'claim.decision_applied.decline']) {
    assert.ok(audit.items.some((e: { action: string }) => e.action === action), `audit has ${action}`);
  }
  const id2 = await makeClaim();
  const dr = await post(`/v1/claims/${id2}/decision`, { decision: 'reduce', reason_code: 'partial_cover', amount_approved_cents: 5000000 }, { 'x-nahashield-demo-user': 'usr_cm1' });
  assert.equal(dr.status, 202);
  const approveReduce = await post(`/v1/adverse-actions/${dr.body.adverse_action.adverse_action_id}/approval`, { decision: 'approve' }, { 'x-nahashield-demo-user': 'usr_head1' });
  assert.equal(approveReduce.status, 200);
  const c2 = (await get(`/v1/claims/${id2}`)).body;
  assert.equal(c2.status, 'approved');
  assert.equal(c2.amount_approved_cents, 5000000);
  const id3 = await makeClaim();
  const noAmount = await post(`/v1/claims/${id3}/decision`, { decision: 'reduce', reason_code: 'partial_cover' });
  assert.equal(noAmount.status, 400, 'a reduction needs the reduced amount');
}));

test('5.3/5.4 appeal: always available, separate reviewer, overturn reverses the action', () => withServer(async () => {
  const id = await makeClaim();
  const a = await post('/v1/adverse-actions', { claim_id: id, action_type: 'hold', reason_code: 'duplicate_claim_detected', reason_text: 'Review needed.' }, { 'x-nahashield-demo-user': 'usr_inv1' });
  await post(`/v1/adverse-actions/${a.body.adverse_action_id}/approval`, { decision: 'approve' }, { 'x-nahashield-demo-user': 'usr_cm1' });
  const ap = await post('/v1/appeals', { claim_id: id, adverse_action_id: a.body.adverse_action_id, claimant_id: 'psn_cl1', appeal_reason: 'The second policy belongs to a different family member.', supporting_document_ids: ['doc_03H'] }, { 'x-nahashield-demo-role': 'beneficiary' });
  assert.equal(ap.status, 201);
  assert.equal(ap.body.status, 'received');
  const sameReviewer = await post(`/v1/appeals/${ap.body.appeal_id}/decision`, { outcome: 'overturned', reviewer_id: 'usr_forged' }, { 'x-nahashield-demo-user': 'usr_cm1' });
  assert.equal(sameReviewer.status, 422, 'appeal reviewer must differ from the approver');
  const support = await post('/v1/evidence', { claim_id: id, evidence_type: 'claimant_statement', source: 'claimant', evidence_class: 'documented_allegation', hash: 'sha256:' + 'b'.repeat(64) });
  assert.equal(support.status, 201);
  const d = await post(`/v1/appeals/${ap.body.appeal_id}/decision`, { outcome: 'overturned', outcome_reason: 'Independent evidence confirms no duplicate cover.', evidence_ids: [support.body.evidence_id] }, { 'x-nahashield-demo-user': 'usr_legal1' });
  assert.deepEqual(d.body.decision.evidence_ids, [support.body.evidence_id]);
  assert.equal(d.body.status, 'overturned');
  assert.equal(d.body.decision.reviewer_id, 'usr_legal1', 'P0-2: reviewer is the session user');
  assert.equal((await get(`/v1/claims/${id}`)).body.status, 'under_review', 'hold reversed on overturn');
}));

test('6. notifications: drafts only, insurer name is a variable, forbidden wording flagged, nothing is ever sent', () => withServer(async () => {
  const id = await makeClaim();
  const noName = await post('/v1/notifications', { claim_id: id, recipient_id: 'psn_cl1', channel: 'sms', template_id: 'claim_documents_required_v1', variables: { claim_reference: 'CLM-2026-00421' } });
  assert.equal(noName.status, 400, 'insurer_name is required as a variable');
  const n = await post('/v1/notifications', { claim_id: id, recipient_id: 'psn_cl1', channel: 'sms', template_id: 'claim_documents_required_v1', language: 'en', variables: { insurer_name: 'Pride Life', claim_reference: 'CLM-2026-00421', document_type: 'certified ID', due_date: '2 December 2026' }, approved_by: 'usr_cm1' });
  assert.equal(n.status, 201);
  assert.equal(n.body.send_disabled, true);
  assert.equal(n.body.status, 'draft_requires_human_approval');
  assert.ok(n.body.rendered_body.includes('Pride Life'));
  const status = await get(`/v1/notifications/${n.body.notification_id}`);
  assert.equal(status.body.send_disabled, true);
  const badTemplate = await post('/v1/notifications', { claim_id: id, recipient_id: 'psn_cl1', channel: 'sms', template_id: 'not_a_template' });
  assert.equal(badTemplate.status, 400);
}));

function businessDaysBefore(iso: string, n: number): string {
  let cursor = new Date(iso);
  let remaining = n;
  while (remaining > 0) {
    cursor = new Date(cursor.getTime() - 86400000);
    if (isSaBusinessDay(cursor)) remaining -= 1;
  }
  return cursor.toISOString();
}

async function makeClaimWithCompleteDocuments(): Promise<string> {
  const id = await makeClaim();
  await post(`/v1/claims/${id}/documents`, { document_type: 'death_certificate', sha256_hash: 'sha256:' + 'e'.repeat(64) });
  await post(`/v1/claims/${id}/documents`, { document_type: 'claimant_id', sha256_hash: 'sha256:' + 'd'.repeat(64) });
  return id;
}

test('P0-1 clock starts when the required document set completes, and never resets on later uploads', () => withServer(async () => {
  const id = await makeClaim();
  let c = (await get(`/v1/claims/${id}`)).body;
  assert.equal(c.clock_status, 'waiting_documents');
  await post(`/v1/claims/${id}/documents`, { document_type: 'death_certificate' });
  c = (await get(`/v1/claims/${id}`)).body;
  assert.equal(c.clock_status, 'waiting_documents', 'set still incomplete');
  await post(`/v1/claims/${id}/documents`, { document_type: 'claimant_id' });
  c = (await get(`/v1/claims/${id}`)).body;
  assert.equal(c.clock_status, 'running');
  assert.ok(c.clock_started_at);
  assert.ok(c.clock_due_at > c.clock_started_at);
  const startedAt = c.clock_started_at;
  const dueAt = c.clock_due_at;
  await post(`/v1/claims/${id}/documents`, { document_type: 'bank_details' });
  c = (await get(`/v1/claims/${id}`)).body;
  assert.equal(c.clock_started_at, startedAt, 'no automatic reset');
  assert.equal(c.clock_due_at, dueAt, 'no automatic reset');
  const audit = (await get(`/v1/claims/${id}/audit`)).body;
  assert.equal(audit.items.filter((e: { action: string }) => e.action === 'claim.clock_started').length, 1, 'clock started exactly once');
}));

test('P0-1 investigation pause is capped at 2 business days, and pause/resume are audited', () => withServer(async () => {
  const id = await makeClaimWithCompleteDocuments();
  const running = (await get(`/v1/claims/${id}`)).body;
  assert.equal(running.clock_status, 'running');
  const tooLong = await post(`/v1/claims/${id}/clock/pause`, { pause_business_days: 3, reason: 'waiting on records' });
  assert.equal(tooLong.status, 422);
  assert.equal(tooLong.body.error.code, 'PAUSE_CAP_EXCEEDED');
  const noReason = await post(`/v1/claims/${id}/clock/pause`, { pause_business_days: 1 });
  assert.equal(noReason.status, 400);
  const ok = await post(`/v1/claims/${id}/clock/pause`, { pause_business_days: 2, reason: 'waiting on records' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.clock_status, 'paused');
  assert.ok(ok.body.clock_due_at > running.clock_due_at, 'deadline extended by the pause');
  const again = await post(`/v1/claims/${id}/clock/pause`, { pause_business_days: 1, reason: 'more time' });
  assert.equal(again.status, 422, 'no stacking a second pause');
  const resumed = await post(`/v1/claims/${id}/clock/resume`, {});
  assert.equal(resumed.body.clock_status, 'running');
  const audit = (await get(`/v1/claims/${id}/audit`)).body;
  assert.ok(audit.items.some((e: { action: string }) => e.action === 'claim.clock_paused'));
  assert.ok(audit.items.some((e: { action: string }) => e.action === 'claim.clock_resumed'));
}));

test('P0-1 escalation fires once before breach and drafts a neutral claimant message needing approval', () => withServer(async () => {
  const id = await makeClaimWithCompleteDocuments();
  const running = (await get(`/v1/claims/${id}`)).body;
  const storeClaim = workspaceStore.claims.get(id)!;
  // Move the start back so well over 75% of business time has elapsed whatever the time of day the test runs (due stays in the future).
  // The deadline is 2 business days ahead, so 10 days back only reached 75% late in the working day (flaky mornings).
  storeClaim.clock_started_at = businessDaysBefore(running.clock_due_at, 30);
  const c = (await get(`/v1/claims/${id}`)).body;
  assert.equal(c.clock_status, 'due_soon');
  let audit = (await get(`/v1/claims/${id}/audit`)).body;
  assert.ok(audit.items.some((e: { action: string }) => e.action === 'claim.clock_escalation.elapsed_75pct'));
  assert.ok(audit.items.some((e: { action: string }) => e.action === 'claim.notification_drafted'), 'neutral claimant draft created');
  await get(`/v1/claims/${id}`);
  audit = (await get(`/v1/claims/${id}/audit`)).body;
  assert.equal(
    audit.items.filter((e: { action: string }) => e.action === 'claim.clock_escalation.elapsed_75pct').length,
    1,
    'each escalation fires once, never repeatedly',
  );
}));

test('P0-1 a breached clock is audited once, and the audit trail is tenant-scoped', () => withServer(async () => {
  const id = await makeClaimWithCompleteDocuments();
  const storeClaim = workspaceStore.claims.get(id)!;
  storeClaim.clock_started_at = '2020-01-01T08:00:00Z';
  storeClaim.clock_due_at = '2020-01-05T15:00:00.000Z';
  const c = (await get(`/v1/claims/${id}`)).body;
  assert.equal(c.clock_status, 'overdue');
  await get(`/v1/claims/${id}`);
  const audit = (await get(`/v1/claims/${id}/audit`)).body;
  assert.equal(audit.items.filter((e: { action: string }) => e.action === 'claim.clock_escalation.breached').length, 1);
  const other = await get(`/v1/claims/${id}/audit`, { 'x-tenant-id': 'ten_other' });
  // F-09: another insurer gets the same answer as for a claim that does not exist.
  assert.equal(other.status, 404, 'cross-tenant denial on the audit endpoint, indistinguishable from missing');
}));

test('conventions: mutation without Idempotency-Key is 400; X-Request-ID on every response', () => withServer(async () => {
  const res = await fetch(`${base}/v1/claims`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ policy_id: 'p', claim_type: 'funeral', amount_claimed_cents: 100 }) });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'IDEMPOTENCY_KEY_REQUIRED');
  const g = await get('/v1/claims');
  assert.ok(g.requestId);
}));

test('2.1 insurer staff register claims: a signed-in insurer admin may create one; finance, legal and executives may not', async () => {
  resetWorkspaceStore();
  const a = express();
  a.use(express.json());
  // A signed-in token, as on the live server (the role comes from the token, never a header).
  a.use((req, _res, next) => {
    const role = String(req.headers['x-test-role'] ?? '');
    if (role) (req as express.Request & { authUser?: unknown }).authUser = { via: 'token', user: { role, tenant_id: 'ten_synthetic_e', user_id: `usr_${role}`, email: `${role}@synthetic-insurer-e.test` } };
    next();
  });
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/v1/claims`;
  const create = async (role: string) => (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `reg-${role}-${++k}`, 'x-test-role': role }, body: JSON.stringify({ policy_id: 'pol_syn_e1', claim_type: 'funeral', amount_claimed_cents: 1500000 }) })).status;
  try {
    for (const role of ['insurer_admin', 'claims_manager', 'assessor', 'investigator', 'senior_investigator', 'head_of_recoveries']) assert.equal(await create(role), 201, role);
    for (const role of ['finance', 'legal', 'executive', 'compliance']) assert.equal(await create(role), 403, role);
    const created = [...workspaceStore.claims.values()].filter((c) => c.policy_id === 'pol_syn_e1');
    assert.equal(created.length, 6);
    assert.ok(created.every((c) => c.tenant_id === 'ten_synthetic_e'), 'the claim belongs to the signed-in insurer');
  } finally { srv.close(); }
});

// Pre-ship torture test (14 Dec 2026): an object sent as deceased_person_id was stored as-is (201).
test('2.1 validation: optional reference fields must be short text, not objects or arrays', () => withServer(async () => {
  for (const [field, value] of [['deceased_person_id', { $gt: '' }], ['claimant_person_id', ['a']], ['date_of_death', 20261120], ['channel', 'x'.repeat(300)], ['agent_id', '']] as const) {
    const r = await post('/v1/claims', { policy_id: 'pol_V', claim_type: 'funeral', amount_claimed_cents: 100, [field]: value });
    assert.equal(r.status, 400, `${field} ${JSON.stringify(value).slice(0, 30)}`);
    assert.equal(r.body.error.details[0].field, field);
  }
  assert.equal((await post('/v1/claims', { policy_id: 'pol_V', claim_type: 'funeral', amount_claimed_cents: 100, deceased_person_id: 'psn_1', date_of_death: null })).status, 201);
}));

// Torture test, 14 Dec 2026: a 200 KB note, an unknown visibility word and an overlong agent id were all stored.
test('notes and claim edits are bounded: long notes, unknown visibility and long ids are refused', () => withServer(async () => {
  const id = await makeClaim();
  const note = (body: unknown) => post(`/v1/claims/${id}/notes`, body);
  assert.equal((await note({ note_type: 'review', content: 'fine', visibility: 'internal' })).status, 201);
  assert.equal((await note({ note_type: 'review', content: 'no visibility given' })).status, 201);
  assert.equal((await note({ note_type: 'review', content: 'x'.repeat(10_001) })).status, 400);
  assert.equal((await note({ note_type: 'review', content: 'v', visibility: 'public-everyone' })).status, 400);
  assert.equal((await note({ note_type: { a: 1 }, content: 'v' })).status, 400);
  const patch = (body: unknown) => call('PATCH', `/v1/claims/${id}`, body);
  assert.equal((await patch({ agent_id: 'AGENT-7' })).status, 200);
  assert.equal((await patch({ agent_id: 'A'.repeat(300) })).status, 400);
  assert.equal((await patch({ channel: '' })).status, 400);
}));
