// Synthetic signed HTTP + disposable local snapshot tests; never claimant delivery.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachSignedInScope, authSecret, signToken, type AuthUser } from './auth';
import { workspaceApiRoutes, resetWorkspaceStore, disableWorkspacePersistence, initWorkspacePersistence, persistWorkspaceState, rehydrateWorkspaceState } from './workspaceApi';
const actor = (id = 'SYN-reviewer', role: AuthUser['role'] = 'claims_manager', tenant = 'SYN-notify-A'): AuthUser => ({ user_id: id, role, tenant_id: tenant, email: 'synthetic@example.invalid' });
type Call = (method: string, url: string, body?: unknown, user?: AuthUser | null, key?: string) => Promise<{ status: number; body: any }>;
async function withApi(fn: (call: Call, reload: () => void, file: string) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-notification-')); const file = path.join(dir, 'workspace.json'); disableWorkspacePersistence(); resetWorkspaceStore(); initWorkspacePersistence(file);
  const app = express(); app.use(express.json(), attachSignedInScope()); app.use('/v1', workspaceApiRoutes()); app.use((_req, res) => { res.status(404).json({ error: { code: 'NOT_FOUND' } }); }); const server = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve)); let n = 0;
  const call: Call = async (method, url, body, user = actor(), key = `SYN-notify-${++n}`) => {
    const r = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/v1${url}`, { method, headers: { connection: 'close', 'content-type': 'application/json', 'idempotency-key': key, ...(user ? { authorization: 'Bearer ' + signToken(user, authSecret()) } : { 'x-tenant-id': 'SYN-notify-A', 'x-nahashield-demo-role': 'claims_manager', 'x-nahashield-demo-user': 'SYN-reviewer' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const reload = () => { persistWorkspaceState(file); resetWorkspaceStore(); rehydrateWorkspaceState(file); };
  try { await fn(call, reload, file); } finally { await new Promise<void>(resolve => server.close(() => resolve())); disableWorkspacePersistence(); resetWorkspaceStore(); fs.rmSync(dir, { recursive: true, force: true }); }
}
async function claim(call: Call) { const c = await call('POST', '/claims', { policy_id: 'SYN-policy', claim_type: 'funeral', amount_claimed_cents: 10000 }); assert.equal(c.status, 201); return c.body.claim_id as string; }
const draftBody = (claim_id: string) => ({ claim_id, recipient_id: 'SYN-recipient', channel: 'sms', template_id: 'claim_documents_required_v1', language: 'en', variables: { insurer_name: 'SYN insurer', claim_reference: 'SYN-claim', document_type: 'certified document', due_date: 'the date in our letter' } });
async function draft(call: Call) { const id = await claim(call); const n = await call('POST', '/notifications', draftBody(id)); assert.equal(n.status, 201); return { id, n: n.body }; }
const approval = (n: any) => ({ expected_draft_sha256: n.draft_sha256, acknowledged_not_sent: true });
const trail = async (call: Call, id: string) => (await call('GET', `/claims/${id}/audit`)).body;

test('draft creation rejects malformed rendering input and unsupported channel/language without a server error or record', () => withApi(async call => {
  const id = await claim(call); const base = draftBody(id); const before = await trail(call, id);
  for (const patch of [{ recipient_id: {} }, { recipient_id: ' ' }, { channel: 'email' }, { language: 'zu' }, { variables: [] }, { variables: { insurer_name: {} } }, { variables: { insurer_name: ' ' } }, { variables: { insurer_name: 'SYN', document_type: { source: 'not text' } } }, { variables: { insurer_name: 'SYN', extra: 'unsupported' } }]) {
    assert.equal((await call('POST', '/notifications', { ...base, ...patch })).status, 400);
  }
  assert.deepEqual(await trail(call, id), before);
}));

test('approval requires a signed actor, exact current draft digest and explicit not-sent acknowledgement', () => withApi(async call => {
  const { n, id } = await draft(call); assert.match(n.draft_sha256, /^[0-9a-f]{64}$/);
  for (const body of [{}, { acknowledged_not_sent: true }, { expected_draft_sha256: n.draft_sha256 }, { ...approval(n), acknowledged_not_sent: false }]) assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, body)).status, 400);
  assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, approval(n), null)).status, 401);
  const before = await trail(call, id);
  assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, { ...approval(n), expected_draft_sha256: 'f'.repeat(64) })).status, 409);
  assert.deepEqual(await trail(call, id), before);
}));

test('warning-bearing rendered text cannot be approved and approval never clears wording warnings', () => withApi(async call => {
  const id = await claim(call); const body = draftBody(id); body.variables.document_type = 'fraud allegation';
  const n = (await call('POST', '/notifications', body)).body; assert.equal(n.status, 'draft_needs_rewording'); const before = await call('GET', `/notifications/${n.notification_id}`);
  assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, approval(n))).status, 422);
  assert.deepEqual((await call('GET', `/notifications/${n.notification_id}`)).body, before.body);
}));

test('approved wording is bound to exact content and preserves original actor, time and audit across fresh-key retries and reload', () => withApi(async (call, reload) => {
  const { n, id } = await draft(call); const first = await call('POST', `/notifications/${n.notification_id}/approval`, { ...approval(n), approved_by: 'SYN-forged-body-actor' }); assert.equal(first.status, 200);
  assert.equal(first.body.approved_by, 'SYN-reviewer'); assert.match(first.body.approved_at, /^\d{4}-/); assert.equal(first.body.approved_draft_sha256, n.draft_sha256); assert.equal(first.body.send_disabled, true); reload();
  const retry = await call('POST', `/notifications/${n.notification_id}/approval`, approval(n)); assert.equal(retry.status, 200); assert.deepEqual(retry.body, first.body);
  assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, approval(n), actor('SYN-later-reviewer'))).status, 409);
  assert.equal((await trail(call, id)).items.filter((e: any) => e.action === 'claim.notification_approved').length, 1);
}));

test('legacy draft content changes invalidate the reviewed digest, without inventing approval or dispatch', () => withApi(async (call, reload, file) => {
  const { n } = await draft(call); reload(); const snapshot = JSON.parse(fs.readFileSync(file, 'utf8')); snapshot.notifications[0].rendered_body += ' SYN corrected detail.';
  fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, approval(n))).status, 409);
  const fresh = (await call('GET', `/notifications/${n.notification_id}`)).body; assert.notEqual(fresh.draft_sha256, n.draft_sha256); assert.equal(fresh.approved_by, undefined); assert.equal(fresh.send_disabled, true);
}));

test('approval rechecks current wording, disabled delivery and stored status rather than trusting legacy flags', () => withApi(async (call, reload, file) => {
  const { n } = await draft(call); reload(); const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const patch of [(v: any) => { v.rendered_body += ' fraud'; v.wording_warnings = []; }, (v: any) => { v.send_disabled = false; }, (v: any) => { v.status = 'sent'; }, (v: any) => { v.rendered_body = null; }, (v: any) => { v.approved_by = 'SYN-orphan-approval'; }]) {
    const snapshot = structuredClone(original); patch(snapshot.notifications[0]); fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
    const fresh = (await call('GET', `/notifications/${n.notification_id}`)).body;
    assert([409, 422].includes((await call('POST', `/notifications/${n.notification_id}/approval`, approval(fresh))).status));
  }
}));

test('approved snapshot corruption or missing legacy approval metadata cannot be promoted or silently backfilled', () => withApi(async (call, reload, file) => {
  const { n } = await draft(call); await call('POST', `/notifications/${n.notification_id}/approval`, approval(n)); reload(); const original = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const patch of [(v: any) => { v.recipient_id = 'SYN-other'; }, (v: any) => { v.rendered_body += ' SYN changed'; }, (v: any) => { delete v.approved_draft_sha256; }, (v: any) => { v.approved_at = 'not-a-date'; }, (v: any) => { v.approved_by = {}; }]) {
    const snapshot = structuredClone(original); patch(snapshot.notifications[0]); fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
    const before = (await call('GET', `/notifications/${n.notification_id}`)).body;
    assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, approval(before))).status, 409);
    assert.deepEqual((await call('GET', `/notifications/${n.notification_id}`)).body, before);
  }
}));

test('notification approval enforces tenant/role boundaries and current linked claim integrity', () => withApi(async (call, reload, file) => {
  const { n } = await draft(call);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, approval(n), actor('SYN-other', 'claims_manager', 'SYN-notify-B'))).status, 404);
  assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, approval(n), actor('SYN-low', 'beneficiary'))).status, 403);
  reload(); const snapshot = JSON.parse(fs.readFileSync(file, 'utf8')); snapshot.claims = []; fs.writeFileSync(file, JSON.stringify(snapshot)); resetWorkspaceStore(); rehydrateWorkspaceState(file);
  assert.equal((await call('POST', `/notifications/${n.notification_id}/approval`, approval(n))).status, 409);
}));

test('concurrent different reviewers cannot overwrite one another and no send endpoint exists', () => withApi(async call => {
  const { n } = await draft(call);
  const results = await Promise.all(['SYN-checker-A', 'SYN-checker-B'].map(id => call('POST', `/notifications/${n.notification_id}/approval`, approval(n), actor(id)))); assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal((await call('POST', `/notifications/${n.notification_id}/send`, {})).status, 404);
  assert.equal((await call('GET', `/notifications/${n.notification_id}`)).body.send_disabled, true);
}));

test('full notification text is not exposed to summary roles and reading never approves', () => withApi(async call => {
  const { n, id } = await draft(call); const before = await trail(call, id);
  assert.equal((await call('GET', `/notifications/${n.notification_id}`, undefined, actor('SYN-exec', 'executive'))).status, 403);
  // Phase 2 F-09: another organisation's record answers 404, the same as a record that does not exist.
  assert.equal((await call('GET', `/notifications/${n.notification_id}`, undefined, actor('SYN-other', 'claims_manager', 'SYN-notify-B'))).status, 404);
  const read = await call('GET', `/notifications/${n.notification_id}`); assert.equal(read.body.approval_integrity, 'not_recorded'); assert.equal(read.body.approved_by, undefined);
  assert.deepEqual(await trail(call, id), before);
}));
