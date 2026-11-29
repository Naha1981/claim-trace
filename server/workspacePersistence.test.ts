import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  workspaceApiRoutes, resetWorkspaceStore, initWorkspacePersistence,
  disableWorkspacePersistence, rehydrateWorkspaceState,
} from './workspaceApi';

// P0-5: a restart retains claims, evidence, idempotency keys and tenant
// scoping. Persistence is enabled explicitly (the server enables it at boot);
// each test uses its own temp file.

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ws-persist-')), 'workspace-api.json');

let base = '';
async function withServer(file: string, fn: () => Promise<void>) {
  resetWorkspaceStore();
  activeFile = file;
  initWorkspacePersistence(file);
  const a = express();
  a.use(express.json());
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); disableWorkspacePersistence(); resetWorkspaceStore(); }
}

async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const CLAIM_BODY = {
  policy_id: 'pol_01H1', claim_type: 'funeral', deceased_person_id: 'psn_dec1', claimant_person_id: 'psn_cl1',
  date_of_death: '2026-11-20', amount_claimed_cents: 7500000, channel: 'agent_app', agent_id: 'agt_01H1', consent_id: 'cns_01H1',
};

test('P0-5: restart retains a created claim, tenant-scoped', () => withServer(tmpFile(), async () => {
  const file = currentFile();
  const created = await call('POST', '/v1/claims', CLAIM_BODY, { 'idempotency-key': 'p05-create-1' });
  assert.equal(created.status, 201);
  const id = created.body.claim_id;
  assert.ok(fs.existsSync(file), 'mutation is written through to disk');

  // Simulate a process restart: wipe memory, reload from the store file.
  resetWorkspaceStore();
  rehydrateWorkspaceState(file);

  const after = await call('GET', `/v1/claims/${id}`);
  assert.equal(after.status, 200);
  assert.equal(after.body.claim_id, id);
  assert.equal(after.body.amount_claimed_cents, 7500000);

  const otherTenant = await call('GET', `/v1/claims/${id}`, undefined, { 'x-tenant-id': 'ten_other' });
  assert.equal(otherTenant.status, 403, 'tenant isolation survives the restart');
}));

test('P0-5: idempotency keys survive a restart (no duplicate action on retry)', () => withServer(tmpFile(), async () => {
  const file = currentFile();
  const first = await call('POST', '/v1/claims', CLAIM_BODY, { 'idempotency-key': 'p05-idem-1' });
  assert.equal(first.status, 201);

  resetWorkspaceStore();
  rehydrateWorkspaceState(file);

  const replay = await call('POST', '/v1/claims', CLAIM_BODY, { 'idempotency-key': 'p05-idem-1' });
  assert.equal(replay.status, 201);
  assert.equal(replay.body.claim_id, first.body.claim_id, 'replay returns the original claim, not a duplicate');
}));

test('P0-5: audit trail survives a restart', () => withServer(tmpFile(), async () => {
  const file = currentFile();
  const created = await call('POST', '/v1/claims', CLAIM_BODY, { 'idempotency-key': 'p05-audit-1' });
  const id = created.body.claim_id;

  resetWorkspaceStore();
  rehydrateWorkspaceState(file);

  const audit = await call('GET', `/v1/claims/${id}/audit`);
  assert.equal(audit.status, 200);
  const actions = (audit.body.items ?? []).map((e: { action: string }) => e.action);
  assert.ok(actions.some((a: string) => a.includes('claim')), `audit events reloaded, got: ${JSON.stringify(actions)}`);
}));

// withServer sets the active file path so tests can reach it.
let activeFile = '';
function currentFile() { return activeFile; }
