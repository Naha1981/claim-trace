import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from '../../server/workspaceApi';
import { recoveryRoutes } from '../../server/recoveryApi';
import { sanitizePopiaText } from '../../src/lib/engine/popia';
import { lintAccusatoryLanguage } from '../../src/lib/engine/lint';

// P0-8 CI gates. If any of these fail, CI fails. They assert the hard rules
// as executable checks: cross-tenant isolation, no automatic adverse action,
// named human approver, audit events, innocent explanations, evidence class,
// appeal route, no fake passes, negative-NRV block, PII masking in logs and
// banned accusatory wording.

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetWorkspaceStore();
  const a = express();
  a.use(express.json());
  a.use('/v1', workspaceApiRoutes());
  a.use('/v1/recovery-cases', recoveryRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}

let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'content-type': 'application/json', 'idempotency-key': `gate-${++k}`, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const post = (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, b, h);
const get = (p: string, h?: Record<string, string>) => call('GET', p, undefined, h);

async function makeClaim(): Promise<string> {
  const r = await post('/v1/claims', { policy_id: 'pol_gate', claim_type: 'funeral', deceased_person_id: 'psn_dec1', claimant_person_id: 'psn_cl1', date_of_death: '2026-11-20', amount_claimed_cents: 2500000, channel: 'agent_app', agent_id: 'agt_gate', consent_id: 'cns_gate' });
  assert.equal(r.status, 201);
  return r.body.claim_id;
}

test('GATE cross-tenant: another organisation cannot read, decide or audit a claim', () => withServer(async () => {
  const id = await makeClaim();
  const other = { 'x-tenant-id': 'ten_other' };
  // Phase 2 F-09: refused AND indistinguishable from a record that does not exist (no existence oracle).
  const same = async (realPath: string, fakePath: string, method: 'GET' | 'POST' = 'GET', body?: unknown) => {
    const real = method === 'GET' ? await get(realPath, other) : await post(realPath, body, other);
    const fake = method === 'GET' ? await get(fakePath, other) : await post(fakePath, body, other);
    assert.equal(real.status, 404, realPath);
    assert.equal(real.status, fake.status, `${realPath}: same status as a missing record`);
    assert.equal(real.body.error?.code, fake.body.error?.code, `${realPath}: same code`);
    assert.equal(real.body.error?.message, fake.body.error?.message, `${realPath}: same message`);
  };
  await same(`/v1/claims/${id}`, '/v1/claims/clm_missing_gate');
  await same(`/v1/claims/${id}/audit`, '/v1/claims/clm_missing_gate/audit');
  await same(`/v1/claims/${id}/decision`, '/v1/claims/clm_missing_gate/decision', 'POST', { decision: 'approve', reason: 'x' });
  const e = await post('/v1/evidence', { claim_id: id, evidence_type: 'bank_statement', source: 'insurer_finance', evidence_class: 'verified_fact', hash: 'sha256:' + 'a'.repeat(64) });
  assert.equal(e.status, 201);
  await same(`/v1/evidence/${e.body.evidence_id}`, '/v1/evidence/evd_missing_gate');
}));

test('GATE no automatic adverse action: decline is a proposal until a second human approves', () => withServer(async () => {
  const id = await makeClaim();
  const d = await post(`/v1/claims/${id}/decision`, { decision: 'decline', reason_code: 'docs_missing', reason_text: 'Documents outstanding.', approver_id: 'usr_impostor' }, { 'x-nahashield-demo-user': 'usr_proposer1' });
  assert.equal(d.status, 202, 'decline never lands in one call');
  assert.equal(d.body.adverse_action.status, 'proposed');
  assert.notEqual(d.body.adverse_action.approved_by, 'usr_impostor', 'body-supplied approver is ignored');
  const claim = (await get(`/v1/claims/${id}`)).body;
  assert.notEqual(claim.status, 'declined', 'claim is not declined before approval');

  const aa = d.body.adverse_action.adverse_action_id;
  const selfApprove = await post(`/v1/adverse-actions/${aa}/approval`, { decision: 'approve' }, { 'x-nahashield-demo-user': 'usr_proposer1' });
  assert.equal(selfApprove.status, 403, 'proposer cannot approve their own proposal');
  assert.equal(selfApprove.body.error.code, 'PROPOSER_CANNOT_APPROVE');

  const approved = await post(`/v1/adverse-actions/${aa}/approval`, { decision: 'approve', reason: 'Reviewed.' }, { 'x-nahashield-demo-user': 'usr_reviewer2' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.appeal_available, true, 'appeal route is always offered');
  assert.ok(approved.body.appeal_route);
}));

test('GATE audit: every action writes an audit event', () => withServer(async () => {
  const id = await makeClaim();
  await post(`/v1/claims/${id}/decision`, { decision: 'approve', reason_code: 'docs_verified', reason_text: 'All documents verified.' }, { 'x-nahashield-demo-user': 'usr_mgr1' });
  const audit = await get(`/v1/claims/${id}/audit`);
  const actions = audit.body.items.map((e: { action: string }) => e.action);
  assert.ok(actions.includes('claim.created'), JSON.stringify(actions));
  assert.ok(actions.some((a: string) => a.includes('decision')), JSON.stringify(actions));
  assert.ok(audit.body.items.every((e: { actor_id: string }) => e.actor_id && e.actor_id.length > 0), 'every event names its actor');
}));

test('GATE duplicate checks carry innocent explanations and never auto-act or accuse', () => withServer(async () => {
  const id = await makeClaim();
  const d = await post('/v1/duplicate-checks', { claim_id: id, check_scope: ['tenant'] });
  assert.equal(d.status, 201);
  assert.ok(Array.isArray(d.body.innocent_explanations), 'innocent explanations present');
  assert.equal(d.body.automatic_adverse_action, false);
  assert.equal(d.body.accusation_wording, false);
  assert.equal(d.body.appeal_available, true);
}));

test('GATE evidence: class and SHA-256 hash are required, and the add is audited', () => withServer(async () => {
  const id = await makeClaim();
  const noClass = await post('/v1/evidence', { claim_id: id, evidence_type: 'bank_statement', source: 'insurer_finance', hash: 'sha256:' + 'a'.repeat(64) });
  assert.equal(noClass.status, 400);
  assert.equal(noClass.body.error.code, 'EVIDENCE_CLASS_REQUIRED');
  const noHash = await post('/v1/evidence', { claim_id: id, evidence_type: 'bank_statement', source: 'insurer_finance', evidence_class: 'verified_fact' });
  assert.equal(noHash.status, 400);
  assert.equal(noHash.body.error.code, 'EVIDENCE_HASH_REQUIRED');
  const shortHash = await post('/v1/evidence', { claim_id: id, evidence_type: 'bank_statement', source: 'insurer_finance', evidence_class: 'verified_fact', hash: 'sha256:abcd1234' });
  assert.equal(shortHash.status, 400);
  assert.equal(shortHash.body.error.code, 'EVIDENCE_HASH_REQUIRED');
  const ok = await post('/v1/evidence', { claim_id: id, evidence_type: 'bank_statement', source: 'insurer_finance', evidence_class: 'verified_fact', hash: 'sha256:' + 'a'.repeat(64) });
  assert.equal(ok.status, 201);
  const audit = await get(`/v1/claims/${id}/audit`);
  assert.ok(audit.body.items.some((e: { action: string }) => e.action === 'claim.evidence_added'));
}));

test('GATE no fake passes: identity, death, beneficiary and fraud checks are never "passed"', () => withServer(async () => {
  const id = await makeClaim();
  const r = await post(`/v1/claims/${id}/checks`, { checks: ['identity', 'death', 'beneficiary', 'fraud'] });
  assert.equal(r.status, 200);
  for (const res of r.body.results ?? r.body.checks ?? []) {
    assert.ok(['simulated', 'data_gap'].includes(res.status), `${res.check_type} returned ${res.status}`);
    assert.ok(res.reason, `${res.check_type} explains itself`);
  }
}));

test('GATE negative NRV: recovery routes blocked, audit recorded', () => withServer(async () => {
  const c = await post('/v1/recovery-cases', { claim_id: 'clm_gate', reason: 'confirmed_fraudulent_payment', amount_paid_cents: 100000 });
  assert.equal(c.status, 201);
  const id = c.body.recovery_case_id;
  await post(`/v1/recovery-cases/${id}/valuation`, { asset_type: 'rural_property', tenure_type: 'permission_to_occupy', estimated_sale_proceeds_cents: 1500000, legal_costs_cents: 4500000, auction_costs_cents: 0, outstanding_bond_cents: 0, arrears_cents: 0, probability_of_recovery: 0.15, time_to_recovery_months: 18 });
  const blocked = await post(`/v1/recovery-cases/${id}/route-approval`, { route: 'civil_claim', decision: 'approve' });
  assert.equal(blocked.status, 422);
  assert.equal(blocked.body.error.code, 'NEGATIVE_NRV_BLOCKED');
}));

test('GATE PII masking: SA ID, phone, email and bank account never reach logs in clear', () => {
  const line = 'Claimant 9001015009087 called from 082 555 1234, alt +27 82 555 1234, email t.naha@example.co.za, paid into account 62123456789.';
  const masked = sanitizePopiaText(line);
  assert.ok(!masked.includes('9001015009087'), 'SA ID masked');
  assert.ok(!masked.includes('555 1234'), 'phone masked');
  assert.ok(!masked.includes('t.naha@example.co.za'), 'email masked');
  assert.ok(!masked.includes('62123456789'), 'bank account masked');
  assert.ok(masked.includes('[SA-ID-REDACTED]') && masked.includes('[ACCOUNT-REDACTED]'));
});

test('GATE wording: accusation linter flags verdicts, allows negated policy text', () => {
  const bad = lintAccusatoryLanguage('This claimant is a fraudster and the certificate is forged.');
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.includes('fraudster'));
  const policy = lintAccusatoryLanguage('Never call anyone a fraudster. Do not label a document as fake or forged; write "inconsistency to review".');
  assert.equal(policy.ok, true, JSON.stringify(policy.violations));
  const neutral = lintAccusatoryLanguage('Two independent sources are inconsistent. A person should review the original documents.');
  assert.equal(neutral.ok, true);
});
