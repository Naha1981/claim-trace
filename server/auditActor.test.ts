// SYNTHETIC DATA, no real people. Regression test for the 21 Dec 2026 acceptance test, fix 2:
// "the audit row says the actor was head_of_forensics, not claims_manager, and a page view by the insurer
// admin is logged as finance_cfo: the role is not recorded verbatim (cause: getActorContext in server.ts)".
// Audit rows written for the signed-in account carry its real role; the workspace desk moves to details.desk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { NahaShieldStore } from './store';
import { auditActorMiddleware, runAsAuditActor, trueAuditRole } from './auditActor';

const WS = 'ws_' + 'c7'.repeat(16);
async function freshStore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-audit-actor-'));
  const store = new NahaShieldStore(WS, { kind: 'tenant' });
  (store as unknown as { stateFile: string }).stateFile = path.join(root, 'state.json');
  await store.init();
  return store;
}

test('a row written for the signed-in account carries its real role; the desk is kept as details.desk', async () => {
  const store = await freshStore();
  const row = await runAsAuditActor({ user_id: 'usr_syn_cm', role: 'claims_manager', email: 'cm@fictional-audit.test' }, () =>
    store.logAudit({ actor_role: 'head_of_forensics', actor_id: 'usr_syn_cm', action: 'HUMAN_DECISION_RECORDED', object_type: 'claim_review', object_id: 'SYN-AUD-01', details: { decision_id: 'DEC-syn' } }));
  assert.equal(row.actor_role, 'claims_manager');
  assert.equal(row.details.desk, 'head_of_forensics');
  assert.equal(row.details.decision_id, 'DEC-syn', 'other details kept');
  // Decision rows name the reviewer by e-mail: matched too.
  const byEmail = await runAsAuditActor({ user_id: 'usr_syn_admin', role: 'insurer_admin', email: 'admin@fictional-audit.test' }, () =>
    store.logAudit({ actor_role: 'finance_cfo', actor_id: 'admin@fictional-audit.test', action: 'STATE_READ', object_type: 'state', object_id: 'all' }));
  assert.equal(byEmail.actor_role, 'insurer_admin', 'the admin page view is not logged as finance_cfo');
  const stored = store.getSnapshot().audit_log.find((a) => a.audit_id === row.audit_id)!;
  assert.equal(stored.actor_role, 'claims_manager', 'stored as written');
});

test('rows for anyone else, and rows written outside a signed-in request, are unchanged', async () => {
  const store = await freshStore();
  const other = await runAsAuditActor({ user_id: 'usr_syn_cm', role: 'claims_manager' }, () =>
    store.logAudit({ actor_role: 'compliance_dpo', actor_id: 'scheduler', action: 'RETENTION_RUN', object_type: 'job', object_id: 'nightly' }));
  assert.equal(other.actor_role, 'compliance_dpo'); assert.equal(other.details.desk, undefined);
  const none = await store.logAudit({ actor_role: 'head_of_forensics', actor_id: 'usr_syn_cm', action: 'X', object_type: 'x', object_id: 'x' });
  assert.equal(none.actor_role, 'head_of_forensics', 'sample desk switcher rows unchanged');
  const same = { actor_role: 'claims_manager', actor_id: 'usr_a' };
  assert.equal(runAsAuditActor({ user_id: 'usr_a', role: 'claims_manager' }, () => trueAuditRole(same)), same, 'nothing to change: same object');
});

test('the middleware sets the account only for token sign-ins, and the context follows awaits', async () => {
  const store = await freshStore();
  const app = express();
  app.use((req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (typeof role === 'string') (req as express.Request & { authUser?: unknown }).authUser = { via: req.headers['x-test-via'] ?? 'token', user: { role, tenant_id: 'ten_syn', user_id: 'usr_syn_mw', email: 'mw@fictional-audit.test' } };
    next();
  });
  app.use(auditActorMiddleware());
  app.post('/write', async (_req, res) => {
    await new Promise((r) => setTimeout(r, 5));
    const row = await store.logAudit({ actor_role: 'head_of_forensics', actor_id: 'usr_syn_mw', action: 'X', object_type: 'x', object_id: 'x' });
    res.json(row);
  });
  const srv = app.listen(0); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  try {
    const signed = await (await fetch(`${base}/write`, { method: 'POST', headers: { 'x-test-role': 'senior_investigator' } })).json();
    assert.equal(signed.actor_role, 'senior_investigator');
    const sample = await (await fetch(`${base}/write`, { method: 'POST', headers: { 'x-test-role': 'manager', 'x-test-via': 'sample' } })).json();
    assert.equal(sample.actor_role, 'head_of_forensics', 'not a token sign-in: unchanged');
    const anon = await (await fetch(`${base}/write`, { method: 'POST' })).json();
    assert.equal(anon.actor_role, 'head_of_forensics');
  } finally { srv.close(); }
});
