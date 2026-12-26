import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { incidentControlRoutes, resetIncidentStore, isDisabled, WORKFLOW_STEPS } from './incidentControl';

// Kill switch + incident log executing docs/false-flag-incident-response.md.

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetIncidentStore();
  const a = express();
  a.use(express.json());
  a.use('/ops', incidentControlRoutes({ allowDemoHeaders: true }));
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const post = (p: string, b?: unknown, h?: Record<string, string>) => call('POST', p, b, h);
const get = (p: string, h?: Record<string, string>) => call('GET', p, undefined, h);

test('kill switch disables a rule immediately; isDisabled consulted by other modules', () => withServer(async () => {
  const r = await post('/ops/kill-switch/rule/DUP-01/disable', { reason: 'False-positive spike on duplicate rule.' });
  assert.equal(r.status, 200);
  assert.equal(r.body.disabled, true);
  assert.equal(isDisabled('rule', 'DUP-01', 'ten_demo'), true);
  assert.equal(isDisabled('rule', 'DUP-02', 'ten_demo'), false);
}));

test('kill switch restricted to compliance and insurer_admin', () => withServer(async () => {
  const denied = await post('/ops/kill-switch/rule/DUP-01/disable', { reason: 'x' }, { 'x-nahashield-demo-role': 'finance_cfo' });
  assert.equal(denied.status, 403);
  const ok = await post('/ops/kill-switch/rule/DUP-01/disable', { reason: 'x' }, { 'x-nahashield-demo-role': 'insurer_admin' });
  assert.equal(ok.status, 200);
}));

test('opening an incident classifies severity, freezes the affected automation, notifies roles without sending', () => withServer(async () => {
  const r = await post('/ops/incidents', { severity: 'S1', trigger: 'Claimant appeal upheld after duplicate false positive.', affected_claim_ids: ['clm_1', 'clm_2'], affected_target: { type: 'rule', id: 'DUP-01' } });
  assert.equal(r.status, 201);
  assert.equal(r.body.response_due_within_hours, 1);
  assert.ok(r.body.steps.some((s: { step: string }) => s.step === 'freeze_automated_action'));
  assert.equal(isDisabled('rule', 'DUP-01', 'ten_demo'), true, 'affected rule frozen at once');
  assert.ok(r.body.notifications.every((n: { dispatched: boolean }) => n.dispatched === false), 'recorded, never sent');
  const steps = r.body.steps.map((s: { step: string }) => s.step);
  assert.deepEqual(steps.slice(0, 2), ['detect', 'classify_severity']);
}));

test('re-enabling a frozen target requires the incident to record test_fix and resume_workflow', () => withServer(async () => {
  const inc = (await post('/ops/incidents', { severity: 'S2', trigger: 'Model drift alert.', affected_target: { type: 'model', id: 'dup-scorer-v1' } })).body;
  const early = await post('/ops/kill-switch/model/dup-scorer-v1/enable', { reason: 'seems fine' });
  assert.equal(early.status, 422, 'cannot re-enable before the plan steps complete');
  for (const step of ['preserve_evidence', 'assess_claimant_impact', 'correct_claim_status', 'root_cause_analysis', 'correct_rule_model_or_data', 'test_fix', 'resume_workflow']) {
    const r = await post(`/ops/incidents/${inc.incident_id}/steps`, { step, notes: `${step} done` });
    assert.equal(r.status, 200);
  }
  const ok = await post('/ops/kill-switch/model/dup-scorer-v1/enable', { reason: 'Fix tested and workflow resumed.' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.disabled, false);
  assert.equal(isDisabled('model', 'dup-scorer-v1', 'ten_demo'), false);
}));

test('unknown workflow steps rejected; report_and_close closes the incident', () => withServer(async () => {
  const inc = (await post('/ops/incidents', { severity: 'S4', trigger: 'Isolated false positive, no claimant impact.' })).body;
  const bad = await post(`/ops/incidents/${inc.incident_id}/steps`, { step: 'make_tea' });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.error.message.includes('detect'));
  const close = await post(`/ops/incidents/${inc.incident_id}/steps`, { step: 'report_and_close', notes: 'Closed with no claimant impact.' });
  assert.equal(close.body.status, 'closed');
}));

test('workflow steps match the response plan document order', () => {
  assert.deepEqual(WORKFLOW_STEPS, ['detect', 'classify_severity', 'freeze_automated_action', 'preserve_evidence', 'assess_claimant_impact', 'correct_claim_status', 'notify_claimant_if_affected', 'root_cause_analysis', 'correct_rule_model_or_data', 'test_fix', 'resume_workflow', 'report_and_close']);
});

test('incident audit trail is hash-chained and verifies; tenant isolation on incidents', () => withServer(async () => {
  await post('/ops/incidents', { severity: 'S3', trigger: 'False-positive rate exceeded threshold.', affected_target: { type: 'integration', id: 'mock-liberty' } });
  const audit = await get('/ops/incident-audit');
  assert.equal(audit.body.chain_valid, true);
  assert.ok(audit.body.entries.length >= 2);
  const other = await get('/ops/incidents', { 'x-tenant-id': 'ten_other' });
  assert.equal(other.body.items.length, 0);
}));

// Phase 2 F-01 / F-02 / F-03: the kill switch and its audit trail are per organisation.
const A = { 'x-nahashield-demo-role': 'compliance', 'x-tenant-id': 'ten_alpha' };
const B = { 'x-nahashield-demo-role': 'compliance', 'x-tenant-id': 'ten_beta' };

test("one organisation cannot see another organisation's kill switches", () => withServer(async () => {
  const off = await post('/ops/kill-switch/rule/DUP-01/disable', { reason: 'Beta: rule misfiring on Beta claims' }, B);
  assert.equal(off.status, 200);
  const listA = await get('/ops/kill-switch', A);
  assert.equal(listA.status, 200);
  assert.equal(listA.body.items.length, 0, 'Alpha sees none of Beta\'s switches');
  assert.ok(!JSON.stringify(listA.body).includes('misfiring on Beta'));
  const listB = await get('/ops/kill-switch', B);
  assert.equal(listB.body.items.length, 1);
}));

test("one organisation cannot switch another organisation's rule back on, or off", () => withServer(async () => {
  await post('/ops/kill-switch/rule/DUP-01/disable', { reason: 'Beta stop' }, B);
  const en = await post('/ops/kill-switch/rule/DUP-01/enable', { reason: 'alpha re-enables' }, A);
  assert.equal(en.status, 404, 'same reply as a switch that does not exist');
  assert.equal(isDisabled('rule', 'DUP-01', 'ten_beta'), true, "Beta's stop still holds");
  await post('/ops/kill-switch/rule/DUP-02/disable', { reason: 'Alpha stop' }, A);
  assert.equal(isDisabled('rule', 'DUP-02', 'ten_alpha'), true);
  assert.equal(isDisabled('rule', 'DUP-02', 'ten_beta'), false, "Alpha's stop does not stop Beta's rule");
}));

test("a switch cannot be linked to another organisation's incident", () => withServer(async () => {
  const inc = (await post('/ops/incidents', { severity: 'S2', trigger: 'Beta incident.' }, B)).body;
  const r = await post('/ops/kill-switch/rule/DUP-03/disable', { reason: 'x', incident_id: inc.incident_id }, A);
  assert.equal(r.status, 404);
  assert.equal(isDisabled('rule', 'DUP-03', 'ten_alpha'), false);
}));

test("incident audit shows only the caller's organisation, and the shared chain still verifies", () => withServer(async () => {
  await post('/ops/incidents', { severity: 'S3', trigger: 'Beta trigger text.', affected_target: { type: 'rule', id: 'DUP-01' } }, B);
  await post('/ops/incidents', { severity: 'S4', trigger: 'Alpha trigger text.' }, A);
  const a = await get('/ops/incident-audit', A);
  assert.equal(a.body.chain_valid, true);
  assert.ok(a.body.entries.length >= 1);
  assert.ok(a.body.entries.every((e: { tenant_id: string }) => e.tenant_id === 'ten_alpha'));
  assert.ok(!JSON.stringify(a.body).includes('Beta trigger text'));
}));
