// Recovery cases, incidents and kill switches survive a restart (16 Dec 2026 staging rehearsal:
// all three were memory-only and a plain redeploy erased them; a switched-off rule came back on).
// A "restart" here empties the module's memory and loads the saved state again, exactly as a new
// server process does at boot. On an insurer server the saved state is a PostgreSQL app_state row
// (stateDb); without a database it is this file. The live rehearsal covers the PostgreSQL path.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { recoveryRoutes, resetRecoveryStore, initRecoveryPersistence, disableRecoveryPersistence } from './recoveryApi';
import { incidentControlRoutes, resetIncidentStore, initIncidentPersistence, disableIncidentPersistence, isDisabled, incidentAuditForTest, incidentChainValid } from './incidentControl';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-restart-'));
test.after(() => { disableRecoveryPersistence(); disableIncidentPersistence(); fs.rmSync(dir, { recursive: true, force: true }); });

async function serve(mount: string, router: () => express.Router) {
  const a = express(); a.use(express.json()); a.use(mount, router());
  const srv = a.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const call = async (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const out = { status: res.status, body: await res.json() };
    await new Promise((r) => setImmediate(r)); // the save runs when the reply has finished
    return out;
  };
  return { call, close: () => new Promise((r) => srv.close(r)) };
}

test('recovery cases, their audit trail and idempotent retries survive a restart', async () => {
  const file = path.join(dir, 'recovery-cases.json');
  resetRecoveryStore(); initRecoveryPersistence(file);
  let s = await serve('/rc', recoveryRoutes);
  const body = { claim_id: 'clm_SYN_RESTART', reason: 'confirmed_fraudulent_payment', amount_paid_cents: 8_000_000, initial_route: 'internal_review', notes: 'Synthetic.' };
  const created = await s.call('POST', '/rc', body, { 'idempotency-key': 'restart-create-0001' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.recovery_case_id;
  const patched = await s.call('PATCH', `/rc/${id}`, { notes: 'Updated before the restart.' }, { 'idempotency-key': 'restart-patch-0001' });
  assert.equal(patched.status, 200, JSON.stringify(patched.body));
  const before = (await s.call('GET', `/rc/${id}`)).body;
  await s.close();

  // Restart: memory gone, saved state loaded.
  resetRecoveryStore();
  assert.equal((await (s = await serve('/rc', recoveryRoutes)).call('GET', `/rc/${id}`)).status, 404, 'memory really was emptied');
  await s.close();
  initRecoveryPersistence(file);
  s = await serve('/rc', recoveryRoutes);
  const after = await s.call('GET', `/rc/${id}`);
  assert.equal(after.status, 200, 'the case is still there after the restart');
  assert.deepEqual(after.body, before, 'same case, same notes, same audit trail');
  const retry = await s.call('POST', '/rc', body, { 'idempotency-key': 'restart-create-0001' });
  assert.equal(retry.body.recovery_case_id, id, 'a client retrying across the restart gets the same case, not a second one');
  const next = await s.call('POST', '/rc', { ...body, claim_id: 'clm_SYN_RESTART_2' }, { 'idempotency-key': 'restart-create-0002' });
  assert.equal(next.status, 201);
  assert.notEqual(next.body.recovery_case_id, id, 'numbering continues; no id is reused');
  await s.close();
});

test('incidents, the audit chain and a switched-off rule survive a restart; the rule stays off', async () => {
  const file = path.join(dir, 'incident-control.json');
  resetIncidentStore(); initIncidentPersistence(file);
  let s = await serve('/ops', () => incidentControlRoutes({ allowDemoHeaders: true }));
  const inc = await s.call('POST', '/ops/incidents', { severity: 'S1', trigger: 'False-positive spike (synthetic)', affected_target: { type: 'rule', id: 'collision-a' } });
  assert.equal(inc.status, 201, JSON.stringify(inc.body));
  assert.equal((await s.call('POST', '/ops/kill-switch/rule/collision-b/disable', { reason: 'Synthetic.' })).status, 200);
  assert.equal(isDisabled('rule', 'collision-a', 'ten_demo'), true);
  const chain = incidentAuditForTest();
  await s.close();

  resetIncidentStore();
  assert.equal(isDisabled('rule', 'collision-a', 'ten_demo'), false, 'memory really was emptied');
  initIncidentPersistence(file);
  assert.equal(isDisabled('rule', 'collision-a', 'ten_demo'), true, 'the rule frozen by the incident is still off');
  assert.equal(isDisabled('rule', 'collision-b', 'ten_demo'), true, 'the rule switched off by hand is still off');
  assert.deepEqual(incidentAuditForTest(), chain, 'the audit chain came back whole');
  assert.ok(incidentChainValid(incidentAuditForTest()));
  s = await serve('/ops', () => incidentControlRoutes({ allowDemoHeaders: true }));
  const got = await s.call('GET', `/ops/incidents/${inc.body.incident_id}`);
  assert.equal(got.status, 200);
  assert.equal(got.body.severity, 'S1');
  const second = await s.call('POST', '/ops/incidents', { severity: 'S3', trigger: 'Second (synthetic)' });
  assert.notEqual(second.body.incident_id, inc.body.incident_id, 'numbering continues');
  assert.ok(incidentChainValid(incidentAuditForTest()), 'new entries chain onto the restored ones');
  await s.close();
});

test('unreadable or tampered saved state is set aside loudly, never half-loaded', () => {
  const bad = path.join(dir, 'recovery-bad.json');
  fs.writeFileSync(bad, '{not json');
  resetRecoveryStore(); initRecoveryPersistence(bad);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('recovery-bad.json.corrupt-')), 'quarantined, kept for inspection');

  const file = path.join(dir, 'incident-control.json');
  const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
  snap.audit[0].details = { ...snap.audit[0].details, trigger: 'rewritten afterwards' };
  const tampered = path.join(dir, 'incident-tampered.json');
  fs.writeFileSync(tampered, JSON.stringify(snap));
  resetIncidentStore(); initIncidentPersistence(tampered);
  assert.equal(incidentAuditForTest().length, 0, 'a chain that does not verify is not loaded');
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('incident-tampered.json.corrupt-')));
  disableRecoveryPersistence(); disableIncidentPersistence();
});
