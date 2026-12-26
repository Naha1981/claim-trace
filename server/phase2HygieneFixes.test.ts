// Prompt 3 hygiene fixes (P4s from the Phase 2 remainder pass):
//  NEW-P3-01 claim notes leave an audit entry (pseudonymous metadata, never note content)
//  NEW-P3-02 assistant gateway binds tenant to the verified sign-in, not the x-tenant-id header
//  NEW-P3-03 GET /claims/:id sends Cache-Control: no-store like its sibling routes
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachSignedInScope, signToken, authSecret, type AuthUser } from './auth';
import { workspaceApiRoutes, resetWorkspaceStore, disableWorkspacePersistence } from './workspaceApi';
import { assistantGateway } from './assistant/gateway';

const maker: AuthUser = { user_id: 'p3hygiene-maker', role: 'claims_manager', tenant_id: 'ten_p3hygiene', email: 'synthetic@example.invalid' };

async function withApi(fn: (call: (method: string, route: string, body?: unknown) => Promise<{ status: number; body: any; headers: Headers }>) => Promise<void>) {
  disableWorkspacePersistence(); resetWorkspaceStore();
  const app = express(); app.use(express.json(), attachSignedInScope()); app.use('/v1', workspaceApiRoutes());
  const srv = app.listen(0, '127.0.0.1'); await new Promise<void>((r) => srv.once('listening', r));
  const port = (srv.address() as { port: number }).port;
  let seq = 0;
  const call = async (method: string, route: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${port}/v1${route}`, {
      method,
      headers: { connection: 'close', 'content-type': 'application/json', authorization: 'Bearer ' + signToken(maker, authSecret()), 'idempotency-key': `p3hygiene-${++seq}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => ({})), headers: res.headers };
  };
  try { await fn(call); } finally { await new Promise<void>((r) => srv.close(() => r())); }
}

test('NEW-P3-01: saving a claim note writes a pseudonymous audit entry (no note content)', () => withApi(async (call) => {
  const created = await call('POST', '/claims', { policy_id: 'POL-P3H', claim_type: 'funeral', amount_claimed_cents: 1000 });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.claim_id as string;

  const secretNote = 'marker-secret-note-content-7f3a';
  const noted = await call('POST', `/claims/${id}/notes`, { note_type: 'call', content: secretNote });
  assert.equal(noted.status, 201, JSON.stringify(noted.body));
  assert.equal(noted.body.content, secretNote);

  const audit = await call('GET', `/claims/${id}/audit`);
  assert.equal(audit.status, 200, JSON.stringify(audit.body));
  const entry = (audit.body.items as any[]).find((e) => e.action === 'claim.note_added');
  assert.ok(entry, `expected a claim.note_added audit entry, got ${JSON.stringify(audit.body.items?.map((e: any) => e.action))}`);
  assert.equal(entry.actor_id, maker.user_id);
  assert.equal(entry.details.note_id, noted.body.note_id);
  assert.equal(entry.details.actor_role, 'claims_manager');
  assert.equal(entry.details.content, undefined);
  assert.ok(!JSON.stringify(entry).includes(secretNote), 'audit entry must never carry raw note content');
}));

test('NEW-P3-03: GET /claims/:id sends Cache-Control: no-store', () => withApi(async (call) => {
  const created = await call('POST', '/claims', { policy_id: 'POL-P3H2', claim_type: 'funeral', amount_claimed_cents: 1000 });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const got = await call('GET', `/claims/${created.body.claim_id}`);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('cache-control'), 'no-store');
  assert.equal(got.headers.get('etag'), '"v1"');
}));

test('NEW-P3-02: gateway binds tenant to the verified sign-in even when mounted without header-overwrite middleware', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3hygiene-gateway-'));
  // Seed tenant B's ledger with one awaiting-approval proposal: if the forged header wins, B leaks.
  fs.mkdirSync(path.join(dataDir, 'ten_p3victim'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'ten_p3victim', 'proposals.json'), JSON.stringify([{ proposal_id: 'prp_seed', status: 'awaiting_approval' }]));
  const env = { ...process.env, CLAIMTRACE_DATA_MODE: 'synthetic' } as NodeJS.ProcessEnv;
  const admin: AuthUser = { user_id: 'p3hygiene-admin', role: 'insurer_admin', tenant_id: 'ten_p3admin', email: 'synthetic@example.invalid' };
  const app = express();
  app.use(express.json());
  // Deliberately NO attachSignedInScope: the gateway itself must not trust x-tenant-id for signed-in users.
  // Simulate only token verification, as a bare mount with auth middleware elsewhere would.
  app.use((req, _res, next) => {
    const header = String(req.headers.authorization ?? '');
    if (header.startsWith('Bearer ')) (req as express.Request & { authUser?: unknown }).authUser = { user: admin, via: 'token' };
    next();
  });
  app.use('/assistant', assistantGateway({
    env,
    caseContext: () => { throw new Error('probe: no case context'); },
    actor: () => ({ role: 'insurer_admin' as never, userId: admin.user_id, displayName: 'P3 hygiene' }),
    dataDir,
    loginOn: () => true,
  }));
  const srv = app.listen(0, '127.0.0.1'); await new Promise<void>((r) => srv.once('listening', r));
  const port = (srv.address() as { port: number }).port;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/assistant/status`, {
      headers: { connection: 'close', authorization: 'Bearer ' + signToken(admin, authSecret(env)), 'x-tenant-id': 'ten_p3victim' },
    });
    assert.equal(res.status, 200);
    const body = await res.json() as { awaiting_approval?: number };
    assert.equal(body.awaiting_approval, 0, 'forged tenant header must not reach the victim ledger');
    // Unverified + login on: fail closed.
    const anon = await fetch(`http://127.0.0.1:${port}/assistant/status`, { headers: { connection: 'close', 'x-tenant-id': 'ten_p3victim' } });
    assert.equal(anon.status, 401);
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
