import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { requireAuth, signToken } from './auth';
import type { SpecRole } from './rbacMatrix';
import { pgliteDb, ReconStore, reconciliationRoutes, freezeUploadIntake, startReconciliation, DB_NOT_READY, type ReconDb } from './reconciliation';
import { intakeSaveMessage } from '../src/lib/intake/intakeSaveMessage';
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
let freezeThrows = false;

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
    (who, u) => { if (freezeThrows) throw Error('simulated database failure'); return freezeUploadIntake(storeOn ? store : null, who, u); },
  ));
  // The address check hands over reports for one claim in the caller's own organisation.
  const addressReports = (tenant: string, ref: string) => (tenant === 'ten_a' && ref === 'FNB-1002' ? [{
    check_id: 'adc_pack', address: '12 Mabaso Street Orlando West Soweto', run_by: 'lerato@ten_a.test', run_at: '2026-11-20T09:15:00.000Z',
    report: { overall: 'high' as const, seen_on: ['FNB-0901', 'FNB-0902'], lines: [
      { label: 'Address match', severity: 'clear' as const, sentence: 'Found as a single property (rooftop match).' },
      { label: 'Seen on', severity: 'high' as const, sentence: 'Also on 2 other claims in your organisation: FNB-0901 and FNB-0902.' },
    ] },
  }] : []);
  app.use('/api/reconciliation', reconciliationRoutes({ getStore: () => (storeOn ? store : null), loginOn: () => true, today: () => '2026-11-29', addressReports }));
  app.use('/api/recon-not-ready', reconciliationRoutes({ getStore: () => null, loginOn: () => true, unavailable: () => 'database_not_ready' }));
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => { server?.close(); await db?.close(); });

const call = async (method: string, path: string, auth: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { authorization: auth, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const type = res.headers.get('content-type') || '';
  return { status: res.status, type, json: type.includes('json') ? await res.json() : null, buf: type.includes('pdf') ? Buffer.from(await res.arrayBuffer()) : null };
};

// Fixture ID numbers fail the check digit on purpose: none can belong to a real person.
const ID_1 = '6001015009088';
const ID_2 = '8501016184085';
const CSV = [
  'Claim No,Policy Number,Claimant ID,Beneficiary,Bank Account,Date of Death,Cause of Death,Place of Death,Documents Received,Channel,Amount,Date Reported,Product',
  `FNB-1001,POL-1001,${ID_1},Thandi Mokoena,62012345678,2026-09-02,Natural causes,"Soweto, Johannesburg",Death certificate; ID copy,WhatsApp,20000,2026-09-10,Funeral`,
  `FNB-1002,POL-1002,${ID_2},Sipho Dlamini,1234,2026-09-12,,Durban,ID copy,Call centre,15000,2026-09-14,Funeral`,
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
  assert.equal(f('claimant_identity').intake.confidence, 40, 'the fixture ID fails the check digit');
  assert.equal(f('claimant_identity').intake.value, ID_1, 'an admin handles claims and sees the real value');
  assert.equal(f('claimant_identity').intake.value_state, 'shown');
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
  const proofB = await call('GET', '/api/reconciliation/controls', ADMIN_B);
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
  assert.equal(cls.location, 'unexplained', 'a wrong place with no rand effect is not leakage');
  assert.equal(closed.json.variance.leakage, 0);
  assert.equal(closed.json.variance.unexplained, 1);
  assert.equal(cls.beneficiary, 'clean');
  assert.equal(cls.policy_number, 'not_proven');

  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/outcome', tok('ten_a', 'claims_manager'), { outcome: 'closed', decided_on: '2026-10-21' })).status, 409);
  assert.equal((await call('POST', '/api/reconciliation/claims/FNB-1002/review', assessor, { field: 'cause', action: 'confirmed' })).status, 409);

  for (const role of ['compliance', 'insurer_admin']) {
    const pdf = await call('GET', '/api/reconciliation/claims/FNB-1002/evidence-pack.pdf', tok('ten_a', role));
    assert.equal(pdf.status, 200);
    assert.ok(pdf.buf!.subarray(0, 5).toString() === '%PDF-');
    assert.ok(pdf.buf!.length > 3000);
    const text = pdf.buf!.toString('latin1');
    assert.equal(text.includes(ID_2), false, `${role}: the claimant ID number is masked in the pack`);
    assert.equal(text.includes('62055556666'), false, `${role}: the bank account is masked in the pack`);
    assert.equal(text.includes('Bank confirmation letter received'), false, `${role}: reasons on personal fields stay out of the pack`);
    assert.ok(text.includes('4085'), 'last four digits of the ID number are shown');
    assert.equal(/holds the full value/.test(text), false);
    assert.match(text, /Personal values are masked in this pack/);
    assert.match(text, /Address report/, `${role}: the pack carries the address report`);
    assert.match(text, /Also on 2 other claims in your organisation: FNB-0901 and FNB-0902\./);
    assert.match(text, /Overall: High\./);
  }
  // A claim with no address check says so plainly, and never borrows another claim's report.
  const other = await call('GET', '/api/reconciliation/claims/FNB-1001/evidence-pack.pdf', tok('ten_a', 'compliance'));
  assert.equal(other.status, 200);
  assert.match(other.buf!.toString('latin1'), /No address check has been run for this claim yet/);
});

test('proof screen numbers come from the recorded checks', async () => {
  assert.equal((await call('GET', '/api/reconciliation/proof', tok('ten_a', 'executive'))).status, 404, 'the old regulator route is gone');
  const r = await call('GET', '/api/reconciliation/controls', tok('ten_a', 'executive'));
  assert.equal(r.status, 200);
  const p = r.json.proof;
  assert.equal(p.files, 2);
  assert.equal(p.files_assessed, 1);
  assert.equal(p.files_checked_before_assessment, 1);
  assert.equal(p.checked_share, 100);
  assert.equal(p.low_confidence_reviewed, 4, 'identity, bank, cause and location on FNB-1002 were low confidence');
  assert.equal(p.override_rate, 50, 'bank corrected and cause overridden; identity and location confirmed');
  assert.equal(p.confirmed_then_proved_wrong, 1, 'location was confirmed but the settlement record says Pinetown');
  assert.equal(p.portfolio.files_closed, 1);
  assert.equal(p.portfolio.rand_protected_zar, 15000);
  assert.equal(p.portfolio.leakage, 0);
  assert.equal(p.portfolio.unexplained, 1);
  assert.equal(p.trend[0].files_with_rand_effect, 1);
  assert.equal(p.trend[0].leakage, 0);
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

test('no personal value is in any sealed record; they sit in their own table', async () => {
  const sealed = await db.query<Record<string, unknown>>('SELECT * FROM recon_events');
  const dump = JSON.stringify(sealed.rows);
  for (const raw of [ID_1, ID_2, '62012345678', '62055556666', 'Thandi Mokoena', 'Sipho Dlamini', 'Lerato Khumalo', 'Bank confirmation letter received']) {
    assert.equal(dump.includes(raw), false, `${raw} must not be in recon_events`);
  }
  assert.ok(sealed.rows.every(r => !String(r.uploader_id ?? r.actor_id ?? '').includes('@')), 'new reconciliation actors are pseudonymous user IDs');
  const view = await db.query<{ value: string; value_ref: string | null }>("SELECT value, value_ref FROM recon_intake_fields WHERE tenant_id = 'ten_a' AND claim_ref = 'FNB-1002' AND field = 'claimant_identity'");
  assert.equal(view.rows[0].value, '');
  assert.match(view.rows[0].value_ref!, /^pv_[0-9a-f]{64}$/);
  const side = await db.query<{ value: string }>("SELECT value FROM recon_personal_values WHERE tenant_id = 'ten_a' AND value_ref = $1", [view.rows[0].value_ref]);
  assert.equal(side.rows[0].value, ID_2);
  const reason = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM recon_personal_values WHERE tenant_id = 'ten_a' AND part = 'reason' AND value = 'Bank confirmation letter received'");
  assert.equal(reason.rows[0].n, 1, 'the reason for a bank change is held with the personal values');
});

test('a personal value is never rewritten or deleted, only erased once', async () => {
  const ref = (await db.query<{ value_ref: string }>("SELECT value_ref FROM recon_personal_values WHERE tenant_id = 'ten_b' LIMIT 1")).rows[0].value_ref;
  await assert.rejects(db.query("UPDATE recon_personal_values SET value = 'Someone Else' WHERE value_ref = $1", [ref]), /never rewritten/);
  await assert.rejects(db.query('DELETE FROM recon_personal_values WHERE value_ref = $1', [ref]), /never deleted/);
  await db.query("UPDATE recon_personal_values SET value = NULL, salt = NULL, erased_at = now(), erase_reason = 'test' WHERE value_ref = $1", [ref]);
  await assert.rejects(db.query("UPDATE recon_personal_values SET retain_until = now() WHERE value_ref = $1", [ref]), /stays erased/);
  await assert.rejects(db.query("UPDATE recon_personal_values SET value = 'x', salt = NULL, erased_at = now() WHERE tenant_id = 'ten_b' AND erased_at IS NULL"), /check constraint|violates/);
});

test('roles that do not handle claims see personal values masked', async () => {
  const r = await call('GET', '/api/reconciliation/claims/FNB-1002', tok('ten_a', 'compliance'));
  assert.equal(r.status, 200);
  const f = (name: string) => r.json.claim.fields.find((x: { field: string }) => x.field === name);
  assert.equal(f('claimant_identity').intake.value, '•••• 4085');
  assert.equal(f('claimant_identity').intake.value_state, 'masked');
  assert.equal(f('beneficiary').intake.value, 'S. D.');
  const bankReview = f('bank_details').reviews.find((x: { action: string }) => x.action === 'corrected');
  assert.equal(bankReview.value, '•••• 6666');
  assert.equal(bankReview.reason, '', 'reasons on personal fields are withheld');
  assert.equal(f('cause').intake.value, '', 'non-personal fields are unchanged');
  assert.ok(!JSON.stringify(r.json).includes(ID_2));
  const status = await call('GET', '/api/reconciliation/status', tok('ten_a', 'compliance'));
  assert.equal(status.json.can_see_personal, false);
  assert.equal((await call('GET', '/api/reconciliation/status', tok('ten_a', 'assessor'))).json.can_see_personal, true);
});

test('a failed freeze during upload is reported, never a clean save', async () => {
  freezeThrows = true;
  try {
    const r = await upload(ADMIN_A);
    assert.equal(r.status, 200);
    assert.equal(r.json.intake_failed, true);
    assert.equal(r.json.intake_frozen, 0);
    assert.match(intakeSaveMessage(r.json).warning, /intake snapshot failed/);
  } finally { freezeThrows = false; }
});

test('a failing migration does not stop the server; routes answer 503', async () => {
  const logs: string[] = [];
  const broken = await startReconciliation({} as NodeJS.ProcessEnv, {
    log: (m) => logs.push(m), purgeEveryMs: 0,
    // A table where the migration expects a view: a real migration failure.
    openDb: async () => { const d = await pgliteDb(); await d.exec('CREATE TABLE recon_intake_fields (x int)'); return d; },
  });
  assert.equal(broken.store, null);
  assert.equal(broken.unavailable, 'database_not_ready');
  assert.match(logs.join(' '), /reconciliation unavailable/);
  const none = await startReconciliation({} as NodeJS.ProcessEnv, { purgeEveryMs: 0 });
  assert.equal(none.store, null);
  assert.equal(none.unavailable, null, 'no database configured is not a failure');
  const r = await call('GET', '/api/recon-not-ready/claims', ADMIN_A);
  assert.equal(r.status, 503);
  assert.equal(r.json.error, DB_NOT_READY);
  assert.equal(r.json.code, 'DATABASE_NOT_READY');
});

// Last: erases every personal value in this database.
test('after the retention period values are erased; the chain and the reconciliation hold', async () => {
  const before = (await call('GET', '/api/reconciliation/claims/FNB-1002', ADMIN_A)).json;
  // Default retention is five years after capture or closure; look seven years ahead.
  const later = new ReconStore(db, () => new Date(Date.now() + 7 * 366 * 86400000));
  const erasedCount = await later.purgeExpired();
  assert.ok(erasedCount >= 6, `erased ${erasedCount}`);
  const left = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM recon_personal_values WHERE value IS NOT NULL');
  assert.equal(left.rows[0].n, 0);
  const after = (await call('GET', '/api/reconciliation/claims/FNB-1002', ADMIN_A)).json;
  assert.equal(after.chain.valid, true);
  assert.equal(after.chain.records, before.chain.records);
  const id = after.claim.fields.find((x: { field: string }) => x.field === 'claimant_identity');
  assert.equal(id.intake.value, '');
  assert.equal(id.intake.value_state, 'erased');
  assert.deepEqual(after.claim.variance.fields.map((f: { class: string }) => f.class), before.claim.variance.fields.map((f: { class: string }) => f.class));
  assert.equal(after.claim.variance.rand_protected_zar, before.claim.variance.rand_protected_zar);
  const pdf = await call('GET', '/api/reconciliation/claims/FNB-1002/evidence-pack.pdf', ADMIN_A);
  assert.equal(pdf.status, 200);
  assert.match(pdf.buf!.toString('latin1'), /Erased \(retention\)|Erased \\\(retention\\\)/);
  // A closed claim's values cannot be compared once erased; an open claim cannot be sealed on them.
  const sealOnErased = await call('POST', '/api/reconciliation/claims/FNB-1001/outcome', tok('ten_a', 'claims_manager'), { outcome: 'closed', decided_on: '2026-11-20', proven: { beneficiary: 'Thandi Mokoena' } });
  assert.equal(sealOnErased.status, 409);
  assert.equal(sealOnErased.json.code, 'PERSONAL_VALUES_ERASED');
});
