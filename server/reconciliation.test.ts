import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { requireAuth, signToken } from './auth';
import type { SpecRole } from './rbacMatrix';
import { pgliteDb, ReconStore, reconciliationRoutes, freezeUploadIntake, type ReconDb } from './reconciliation';
import { uploadStoreRoutes, type StoreLike } from './uploadStore';
import { verifyReconChain } from '../src/lib/engine/intakeReconciliation';

const env = { NAHASHIELD_AUTH_SECRET: 'recon-test-secret-0123456789abcdef' } as NodeJS.ProcessEnv;
const tok = (tenant_id: string, role: string, email = `${role}@${tenant_id}.test`) =>
  'Bearer ' + signToken({ user_id: 'usr_' + role + tenant_id, email, role: role as SpecRole, tenant_id }, env.NAHASHIELD_AUTH_SECRET!);

let db: ReconDb;
let store: ReconStore;
let base = '';
let server: import('node:http').Server;
let storeOn = true;

function fakeLocalStore(): StoreLike {
  const claims: Array<{ claim_id: string }> = [];
  return {
    getSnapshot: () => ({ claims_preview: claims as never, ledger_entries: [] }),
    addUploadedClaims: async (p) => { claims.push(...p.claims); },
  };
}

before(async () => {
  db = await pgliteDb();
  store = new ReconStore(db);
  await store.init();
  await store.init(); // the migration is safe to run on every boot
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use('/api', requireAuth(env));
  const locals = new Map<string, StoreLike>();
  app.use('/api/intake', uploadStoreRoutes(
    () => { const t = 'all'; if (!locals.has(t)) locals.set(t, fakeLocalStore()); return locals.get(t)!; },
    () => true,
    (who, u) => freezeUploadIntake(storeOn ? store : null, who, u),
  ));
  app.use('/api/reconciliation', reconciliationRoutes({ getStore: () => (storeOn ? store : null), loginOn: () => true, today: () => '2026-11-29' }));
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => { server?.close(); await db?.close(); });

const call = async (method: string, path: string, auth: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { authorization: auth, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, json: type.includes('json') ? await res.json() : null, buf: type.includes('pdf') ? Buffer.from(await res.arrayBuffer()) : null };
};

const CSV = [
  'Claim No,Policy Number,Claimant ID,Beneficiary,Bank Account,Date of Death,Cause of Death,Place of Death,Documents Received,Channel,Amount,Date Reported,Product',
  'FNB-1001,POL-1001,6001015009089,Thandi Mokoena,62012345678,2026-09-02,Natural causes,"Soweto, Johannesburg",Death certificate; ID copy,WhatsApp,20000,2026-09-10,Funeral',
  'FNB-1002,POL-1002,8501016184086,Sipho Dlamini,1234,2026-09-12,,Durban,ID copy,Call centre,15000,2026-09-14,Funeral',
].join('\n');
const upload = (auth: string, csv = CSV) => call('POST', '/api/intake/store-file', auth, { file_name: 'claims.csv', content_base64: Buffer.from(csv).toString('base64') });

const ADMIN_A = tok('ten_a', 'insurer_admin');
const ADMIN_B = tok('ten_b', 'insurer_admin');

test('importing a claims file freezes one intake snapshot per claim', async () => {
  const r = await upload(ADMIN_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.intake_frozen, 2);
  const list = await call('GET', '/api/reconciliation/claims', ADMIN_A);
  assert.equal(list.status, 200);
  assert.equal(list.json.claims.length, 2);
  assert.equal(list.json.label, 'uploaded');
  assert.equal(list.json.chain.valid, true);
  const one = await call('GET', '/api/reconciliation/claims/FNB-1001', ADMIN_A);
  const f = (name: string) => one.json.claim.fields.find((x: { field: string }) => x.field === name);
  assert.equal(f('location').intake.value, 'Soweto, Johannesburg');
  assert.equal(f('documents_received').intake.value, 'Death certificate; ID copy');
  assert.equal(f('claimant_identity').intake.source, 'chat');
  assert.equal(f('claimant_identity').intake.confidence, 95);
  const two = await call('GET', '/api/reconciliation/claims/FNB-1002', ADMIN_A);
  const bank = two.json.claim.fields.find((x: { field: string }) => x.field === 'bank_details');
  assert.equal(bank.low_confidence, true, 'a four-digit account fails the format check');
  assert.equal(two.json.claim.fields.find((x: { field: string }) => x.field === 'cause').intake.confidence, 0);
});

test('a second import never replaces the frozen snapshot', async () => {
  const changed = CSV.replace('POL-1001', 'POL-9999');
  const r = await upload(ADMIN_A, changed);
  assert.equal(r.json.intake_frozen, 0);
  assert.equal(r.json.intake_already_frozen, 2);
  const one = await call('GET', '/api/reconciliation/claims/FNB-1001', ADMIN_A);
  assert.equal(one.json.claim.fields.find((x: { field: string }) => x.field === 'policy_number').intake.value, 'POL-1001');
});

test('each account sees only its own workspace', async () => {
  const list = await call('GET', '/api/reconciliation/claims', ADMIN_B);
  assert.equal(list.status, 200);
  assert.equal(list.json.claims.length, 0);
  assert.equal((await call('GET', '/api/reconciliation/claims/FNB-1001', ADMIN_B)).status, 404);
  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1001/outcome', ADMIN_B, { outcome: 'closed', decided_on: '2026-11-01' })).status, 404);
  assert.equal((await call('GET', '/api/reconciliation/claims/FNB-1001/evidence-pack.pdf', ADMIN_B)).status, 404);
  const proofB = await call('GET', '/api/reconciliation/proof', ADMIN_B);
  assert.equal(proofB.json.proof.files, 0);
});

test('check, assess, close: variance and rand effect, then the evidence pack', async () => {
  const assessor = tok('ten_a', 'assessor');
  const bad = await call('POST', '/api/reconciliation/claims/FNB-1002/review', assessor, { field: 'bank_details', action: 'corrected', value: '62055556666', reason: '' });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /why/);
  for (const field of ['claimant_identity', 'beneficiary', 'location']) {
    assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/review', assessor, { field, action: 'confirmed' })).status, 201);
  }
  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/review', assessor, { field: 'bank_details', action: 'corrected', value: '62055556666', reason: 'Bank confirmation letter received' })).status, 201);
  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/review', assessor, { field: 'cause', action: 'overridden', value: 'Natural: illness', reason: 'Doctor notes on file' })).status, 201);
  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/review', assessor, { field: 'documents_received', action: 'confirmed' })).status, 201);
  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/assessment', assessor, {})).status, 201);

  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/outcome', tok('ten_a', 'finance'), { outcome: 'paid', amount_paid_zar: 15000, decided_on: '2026-10-20' })).status, 403);
  const closed = await call('POST', '/api/reconciliation/claims/FNB-1002/outcome', tok('ten_a', 'claims_manager'), {
    outcome: 'paid', amount_paid_zar: 15000, amount_due_zar: 15000, settlement_ref: 'SET-77', decided_on: '2026-10-20',
    proven: { bank_details: '62055556666', beneficiary: 'Sipho Dlamini', cause: 'Natural: illness', location: 'Pinetown' },
  });
  assert.equal(closed.status, 201, JSON.stringify(closed.json));
  assert.equal(closed.json.variance.rand_protected_zar, 15000);
  assert.equal(closed.json.variance.rand_found_zar, 0);
  const cls = Object.fromEntries(closed.json.variance.fields.map((f: { field: string; class: string }) => [f.field, f.class]));
  assert.equal(cls.bank_details, 'corrected');
  assert.equal(cls.location, 'leakage');
  assert.equal(cls.beneficiary, 'clean');
  assert.equal(cls.policy_number, 'not_proven');

  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/outcome', tok('ten_a', 'claims_manager'), { outcome: 'closed', decided_on: '2026-10-21' })).status, 409);
  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/review', assessor, { field: 'cause', action: 'confirmed' })).status, 409);

  const pdf = await call('GET', '/api/reconciliation/claims/FNB-1002/evidence-pack.pdf', tok('ten_a', 'compliance'));
  assert.equal(pdf.status, 200);
  assert.ok(pdf.buf!.subarray(0, 5).toString() === '%PDF-');
  assert.ok(pdf.buf!.length > 3000);
});

test('proof screen numbers come from the recorded checks', async () => {
  const r = await call('GET', '/api/reconciliation/proof', tok('ten_a', 'executive'));
  assert.equal(r.status, 200);
  const p = r.json.proof;
  assert.equal(p.files, 2);
  assert.equal(p.files_assessed, 1);
  assert.equal(p.files_checked_before_assessment, 1);
  assert.equal(p.checked_share, 100);
  assert.equal(p.low_confidence_reviewed, 3, 'bank, cause and location on FNB-1002 were low confidence');
  assert.equal(p.override_rate, 66.7, 'bank corrected and cause overridden; location confirmed');
  assert.equal(p.confirmed_then_proved_wrong, 1, 'location was confirmed but the settlement record says Pinetown');
  assert.equal(p.portfolio.files_closed, 1);
  assert.equal(p.portfolio.rand_protected_zar, 15000);
  assert.deepEqual(p.trend.map((m: { month: string }) => m.month), ['2026-10']);
  assert.equal((await call('GET', '/api/reconciliation/claims', tok('ten_a', 'executive'))).status, 403, 'executives get the summary, not claim detail');
});

test('the table is append-only in the database itself', async () => {
  await assert.rejects(db.query("UPDATE recon_events SET content = 'x' WHERE tenant_id = 'ten_a'"), /append-only/);
  await assert.rejects(db.query("DELETE FROM recon_events WHERE tenant_id = 'ten_a'"), /append-only/);
  const fields = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM recon_intake_fields WHERE tenant_id = 'ten_a'");
  assert.equal(fields.rows[0].n, 16, 'eight fields per claim, queryable as rows');
});

test('parallel writes keep one valid chain', async () => {
  const lodges = Array.from({ length: 8 }, (_, i) => call('POST', '/api/reconciliation/lodge', ADMIN_B, { claim_ref: `MAN-${i}`, amount_claimed_zar: 1000 + i, source: 'voice', fields: { policy_number: `P-${i}`, beneficiary: 'Lerato Khumalo' } }));
  const res = await Promise.all(lodges);
  assert.ok(res.every((r) => r.status === 201), JSON.stringify(res.map((r) => r.status)));
  assert.equal((await call('POST', '/api/reconciliation/lodge', ADMIN_B, { claim_ref: 'MAN-0', amount_claimed_zar: 5, fields: { policy_number: 'Z' } })).status, 409);
  const events = await store.events('ten_b');
  assert.equal(events.length, 8);
  assert.deepEqual(events.map((e) => e.seq), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(verifyReconChain(events).valid, true);
});

test('roles and sign-in are enforced; no database means a clear 503, never a file fallback', async () => {
  assert.equal((await call('GET', '/api/reconciliation/claims', tok('ten_a', 'policyholder'))).status, 403);
  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1001/review', tok('ten_a', 'finance'), { field: 'cause', action: 'confirmed' })).status, 403);
  assert.equal((await fetch(base + '/api/reconciliation/claims')).status, 401);
  storeOn = false;
  try {
    const r = await call('GET', '/api/reconciliation/claims', ADMIN_A);
    assert.equal(r.status, 503);
    assert.match(r.json.error, /database/);
    const up = await upload(ADMIN_A);
    assert.equal(up.json.intake_database, false);
    assert.equal(up.json.intake_frozen, 0);
  } finally { storeOn = true; }
});

test('sample-role workspace is labelled demo', async () => {
  await upload(tok('ten_sample_roles', 'claims_manager'));
  const list = await call('GET', '/api/reconciliation/claims', tok('ten_sample_roles', 'claims_manager'));
  assert.equal(list.json.label, 'demo');
  assert.ok(list.json.claims.every((c: { label: string }) => c.label === 'demo'));
});
