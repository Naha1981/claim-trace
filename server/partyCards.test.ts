import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { requireAuth, signToken } from './auth';
import type { SpecRole } from './rbacMatrix';
import { pgDb, pgliteDb, ReconStore, reconciliationRoutes, freezeUploadIntake, type ReconDb } from './reconciliation';
import { scoped } from './coreDb';
import { uploadStoreRoutes, type StoreLike } from './uploadStore';
import { PartyStore, partyRoutes, captureUploadParties, captureLodgeParties, startPartyCards, type PartyCardEntry } from './partyCards';
import { partyCardsSampleCsv, SAMPLE_BANK_TYPINGS, SAMPLE_IDS } from '../src/lib/engine/partyCardsSample';

// Party cards end to end: upload -> parties -> card API, run as an ordinary
// app role so forced row-level security really applies (a superuser would skip
// it). PGlite by default; set CT_TEST_PG_URL (a superuser URL, as in the CI
// postgres job) to run against a real PostgreSQL server.

const env = { NAHASHIELD_AUTH_SECRET: 'party-test-secret-0123456789abcdef' } as NodeJS.ProcessEnv;
const tok = (tenant_id: string, role: string) =>
  'Bearer ' + signToken({ user_id: `usr_${role}_${tenant_id}`, email: `${role}@${tenant_id}.test`, role: role as SpecRole, tenant_id }, env.NAHASHIELD_AUTH_SECRET!);
const ADMIN_A = tok('ten_pa', 'insurer_admin');
const INV_A = tok('ten_pa', 'investigator');
const FIN_A = tok('ten_pa', 'finance');
const ADMIN_B = tok('ten_pb', 'insurer_admin');

const SQL = (f: string) => fs.readFileSync(path.resolve(process.cwd(), 'db/migrations', f), 'utf8');
const PARTY_TABLES = ['party_token_key', 'party', 'claim_party', 'party_verification', 'party_view_log'];
const OWN = `GRANT USAGE ON SCHEMA public TO ct_app;
  ${PARTY_TABLES.map((t) => `ALTER TABLE ${t} OWNER TO ct_app;`).join('\n')}
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ct_app;
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ct_app;`;

/** A database with the reconciliation and party tables, used as the non-superuser ct_app. */
async function appDb(): Promise<ReconDb> {
  const realUrl = process.env.CT_TEST_PG_URL;
  if (realUrl) {
    const { Pool } = await import('pg');
    const name = `ct_party_${process.pid}_${Date.now() % 100000}`;
    const admin = new Pool({ connectionString: realUrl, max: 1 });
    try {
      await admin.query(`CREATE DATABASE ${name}`);
      await admin.query("DO $$ BEGIN CREATE ROLE ct_app NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$");
    } finally { await admin.end(); }
    const url = new URL(realUrl); url.pathname = '/' + name;
    const setup = pgDb(new Pool({ connectionString: url.toString(), max: 1 }));
    try { await setup.exec(SQL('003_reconciliation.sql')); await setup.exec(SQL('008_party_cards.sql')); await setup.exec(OWN); } finally { await setup.close(); }
    const pool = new Pool({ connectionString: url.toString(), max: 4 });
    pool.on('connect', (client) => { void client.query('SET ROLE ct_app'); });
    const db = pgDb(pool);
    const close = db.close.bind(db);
    db.close = async () => {
      await close();
      const drop = new Pool({ connectionString: realUrl, max: 1 });
      try { await drop.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); } finally { await drop.end(); }
    };
    return db;
  }
  const db = await pgliteDb();
  await db.exec(SQL('003_reconciliation.sql'));
  await db.exec(SQL('008_party_cards.sql'));
  await db.exec(`CREATE ROLE ct_app NOLOGIN; ${OWN} SET ROLE ct_app;`);
  return db;
}

function fakeLocalStore(): StoreLike {
  const claims: Array<{ claim_id: string }> = [];
  return { getSnapshot: () => ({ claims_preview: claims as never, ledger_entries: [] }), addUploadedClaims: async (p) => { claims.push(...p.claims); } };
}

let db: ReconDb;
let parties: PartyStore;
let base = '';
let server: import('node:http').Server;
let clock = new Date('2026-11-29T08:00:00Z');
const logs: string[] = [];
const origLog = { log: console.log, warn: console.warn, error: console.error, info: console.info };
const responses: string[] = [];

before(async () => {
  for (const k of Object.keys(origLog) as (keyof typeof origLog)[]) {
    console[k] = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); origLog[k](...a); };
  }
  db = await appDb();
  const recon = new ReconStore(db);
  parties = new PartyStore(db, { retentionDays: 30, now: () => clock });
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 10_000, standardHeaders: 'draft-8', legacyHeaders: false }), requireAuth(env));
  const locals = new Map<string, StoreLike>();
  app.use('/api/intake', uploadStoreRoutes(
    (() => { const t = 'all'; if (!locals.has(t)) locals.set(t, fakeLocalStore()); return locals.get(t)!; }) as () => StoreLike,
    () => true,
    async (who, u) => { const r = await freezeUploadIntake(recon, who, u); await captureUploadParties(parties, who, u); return r; },
  ));
  app.use('/api/reconciliation', reconciliationRoutes({ getStore: () => recon, loginOn: () => true, today: () => '2026-11-29', onLodged: (who, ref, f) => captureLodgeParties(parties, who, ref, f) }));
  app.use('/api/parties', partyRoutes({ getStore: () => parties, loginOn: () => true }));
  app.use('/api/parties-off', partyRoutes({ getStore: () => null, loginOn: () => true, unavailable: () => 'database_not_ready' }));
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const up = await call('POST', '/api/intake/store-file', ADMIN_A, { file_name: 'party-sample.csv', content_base64: Buffer.from(partyCardsSampleCsv()).toString('base64') });
  assert.equal(up.status, 200, JSON.stringify(up.json));
  assert.equal(up.json.intake_frozen, 5);
});

after(async () => {
  Object.assign(console, origLog);
  server?.close();
  await db?.close();
});

async function call(method: string, p: string, auth: string, body?: unknown) {
  const res = await fetch(base + p, { method, headers: { authorization: auth, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  responses.push(text);
  return { status: res.status, json: text ? JSON.parse(text) : null };
}
const card = async (ref: string, auth = ADMIN_A) => (await call('GET', `/api/parties/claims/${ref}`, auth)).json as { parties: PartyCardEntry[]; can_see_personal: boolean; can_record_check: boolean };
const byRole = (c: { parties: PartyCardEntry[] }, role: string) => c.parties.find((p) => p.role === role)!;

test('one phone typed three ways resolves to one party across three claims', async () => {
  const ids = await Promise.all(['FNP-001', 'FNP-002', 'FNP-003'].map(async (r) => byRole(await card(r), 'contact_phone').party_id));
  assert.equal(new Set(ids).size, 1, 'one phone party');
  const phone = byRole(await card('FNP-001'), 'contact_phone');
  assert.equal(phone.label, '•••• 0101');
  assert.equal(phone.other_claims, 2);
  assert.deepEqual(phone.other_claim_refs, ['FNP-002', 'FNP-003']);
});

test('false positive: a phone and bank account shared inside one family stay one household, with the innocent reason shown', async () => {
  const c = await card('FNP-001');
  for (const role of ['contact_phone', 'payout_account']) {
    const p = byRole(c, role);
    assert.ok(p.other_claims >= 1, role);
    assert.equal(p.same_household, true, role);
    assert.match(p.shared_text!, /same household/);
  }
  const people = c.parties.filter((p) => p.kind === 'person').map((p) => p.party_id);
  assert.equal(new Set(people).size, people.length, 'family members are not merged into one person');
  assert.doesNotMatch(JSON.stringify(c), /fraud|suspicious|collusion|\bhold\b/i);
});

test('a bank account shared by two unrelated households shows a plain count, no household reason', async () => {
  const p = byRole(await card('FNP-004'), 'payout_account');
  assert.equal(p.other_claims, 1);
  assert.deepEqual(p.other_claim_refs, ['FNP-005']);
  assert.equal(p.same_household, false);
  assert.equal(p.shared_text, 'Also on 1 other claim.');
});

test('the same beneficiary name on two claims without an ID is two people', async () => {
  const a = byRole(await card('FNP-001'), 'beneficiary');
  const b = byRole(await card('FNP-004'), 'beneficiary');
  assert.notEqual(a.party_id, b.party_id);
  assert.equal(a.other_claims, 0);
});

test('providers spelled differently resolve to one party; a person joins by ID number', async () => {
  const [p1, p2, p3] = await Promise.all(['FNP-001', 'FNP-002', 'FNP-003'].map((r) => card(r)));
  assert.equal(byRole(p1, 'funeral_parlour').party_id, byRole(p2, 'funeral_parlour').party_id);
  assert.equal(byRole(p1, 'funeral_parlour').party_id, byRole(p3, 'funeral_parlour').party_id);
  assert.equal(byRole(p1, 'certifying_doctor').party_id, byRole(p3, 'certifying_doctor').party_id);
  assert.equal(byRole(p1, 'claimant').party_id, byRole(p2, 'claimant').party_id, 'same claimant ID on two claims');
  assert.equal(byRole(p1, 'address').other_claims, 0);
  assert.equal(byRole(p2, 'address').party_id, byRole(p3, 'address').party_id, 'one address written two ways');
});

test('claim handlers see values with their source; other roles see masks only', async () => {
  const admin = byRole(await card('FNP-001'), 'claimant');
  assert.equal(admin.value_state, 'shown');
  assert.equal(admin.value, SAMPLE_IDS.claimantA);
  assert.equal(admin.name, 'Sample Thandi Zulu');
  assert.match(admin.source, /upload party-sample\.csv, columns claimant_id, claimant_name/);
  assert.match(admin.notes, /check digit/);
  const fin = await card('FNP-001', FIN_A);
  assert.equal(fin.can_see_personal, false);
  assert.equal(fin.can_record_check, false);
  for (const p of fin.parties) { assert.equal(p.value, null); assert.equal(p.name, null); assert.equal(p.value_state, 'masked'); }
  assert.equal(byRole(fin, 'claimant').label, 'ID •••• 0086');
});

test('a bank account is never stored, returned or shown as digits, even to a claim handler', async () => {
  const bank = byRole(await card('FNP-004'), 'payout_account');
  assert.equal(bank.label, '•••• 1122');
  assert.equal(bank.value, null);
  assert.equal(bank.value_state, 'masked');
  const rows = await scoped(db, { tenant: 'ten_pa' }, async (q) => {
    const out: string[] = [];
    for (const t of PARTY_TABLES) out.push(JSON.stringify((await q.query(`SELECT * FROM ${t}`)).rows));
    return out.join('\n');
  });
  const digits = [...SAMPLE_BANK_TYPINGS.map((b) => b.replace(/\D/g, '')), '41002222333', '41009999001'];
  for (const d of digits) {
    assert.ok(!rows.includes(d), `party tables hold no bank number ${d.slice(-4)}`);
    assert.ok(!logs.join('\n').replace(/\s/g, '').includes(d), 'no bank number in the logs');
  }
  // Party API responses only (the intake snapshot route has its own masking rules).
  const partyResponses = await Promise.all(['FNP-001', 'FNP-002', 'FNP-003', 'FNP-004', 'FNP-005'].map((r) => card(r)));
  const flat = JSON.stringify(partyResponses).replace(/[\s-]/g, '');
  for (const d of digits) assert.ok(!flat.includes(d), `no bank number ending ${d.slice(-4)} in a party card`);
});

test('checks on a party: recorded with source, date, answer and cost; newest shown; role and tenant enforced', async () => {
  const phone = byRole(await card('FNP-002'), 'contact_phone');
  const body = { check_name: 'Phone answers as the claimant', status: 'verified', source: 'Called the number from the claim', answer_received: 'Claimant answered and confirmed the claim', cost_zar: 0, claim_ref: 'FNP-002' };
  const ok = await call('POST', `/api/parties/${phone.party_id}/checks`, INV_A, body);
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  const seen = byRole(await card('FNP-001'), 'contact_phone');
  assert.equal(seen.latest_check?.status, 'verified');
  assert.equal(seen.latest_check?.source, 'Called the number from the claim');
  assert.equal(seen.latest_check?.checked_by, 'usr_investigator_ten_pa');
  assert.equal(seen.latest_check?.cost_zar, 0);
  assert.equal((await call('POST', `/api/parties/${phone.party_id}/checks`, FIN_A, body)).status, 403, 'finance cannot record checks');
  assert.equal((await call('POST', `/api/parties/${phone.party_id}/checks`, ADMIN_B, body)).status, 404, 'another tenant cannot see the party');
  assert.equal((await call('POST', '/api/parties/not-a-party/checks', INV_A, body)).status, 400);
  assert.equal((await call('POST', `/api/parties/${phone.party_id}/checks`, INV_A, { ...body, status: 'probably' })).status, 400);
  assert.equal(byRole(await card('FNP-003'), 'household').latest_check, null, 'a party with no check shows none');
});

test('RLS: another tenant sees no parties; with no scope nothing is visible or writable', async () => {
  assert.deepEqual((await card('FNP-001', ADMIN_B)).parties, []);
  for (const t of PARTY_TABLES) {
    assert.equal(Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${t}`)).rows[0].n), 0, `${t} hidden without a scope`);
  }
  const seen = await scoped(db, { tenant: 'ten_pb' }, (q) => q.query('SELECT 1 FROM claim_party'));
  assert.equal(seen.rows.length, 0);
  await assert.rejects(scoped(db, { tenant: 'ten_pb' }, (q) => q.query("INSERT INTO party (tenant_id, party_id, kind, token, label) VALUES ('ten_pa', 'pty_x', 'phone', $1, 'x')", ['a'.repeat(64)])), /row-level security/);
});

test('each tenant has its own token key: the same phone gives different tokens, so books cannot be pooled', async () => {
  const up = await call('POST', '/api/intake/store-file', ADMIN_B, { file_name: 'party-sample.csv', content_base64: Buffer.from(partyCardsSampleCsv()).toString('base64') });
  assert.equal(up.status, 200);
  const ta = await scoped(db, { tenant: 'ten_pa' }, (q) => q.query<{ token: string }>("SELECT token FROM party WHERE kind = 'phone'"));
  const tb = await scoped(db, { tenant: 'ten_pb' }, (q) => q.query<{ token: string }>("SELECT token FROM party WHERE kind = 'phone'"));
  assert.equal(ta.rows.length, tb.rows.length);
  const a = new Set(ta.rows.map((r) => r.token));
  assert.ok(tb.rows.every((r) => !a.has(r.token)));
  assert.equal(byRole(await card('FNP-001', ADMIN_B), 'contact_phone').other_claims, 2, 'tenant B sees only its own book');
});

test('uploading the same file again adds no parties', async () => {
  const n = await scoped(db, { tenant: 'ten_pa' }, (q) => q.query<{ n: string }>('SELECT count(*) AS n FROM claim_party'));
  const up = await call('POST', '/api/intake/store-file', ADMIN_A, { file_name: 'party-sample.csv', content_base64: Buffer.from(partyCardsSampleCsv()).toString('base64') });
  assert.equal(up.status, 200);
  const m = await scoped(db, { tenant: 'ten_pa' }, (q) => q.query<{ n: string }>('SELECT count(*) AS n FROM claim_party'));
  assert.equal(m.rows[0].n, n.rows[0].n);
});

test('a lodged claim gets its party card', async () => {
  const r = await call('POST', '/api/reconciliation/lodge', ADMIN_A, {
    claim_ref: 'FNP-L01', amount_claimed_zar: '5000', lodged_on: '2026-11-20', source: 'manual', product: 'Funeral',
    fields: { claimant_identity: `Sample Musa Dube ${SAMPLE_IDS.claimantC}`, beneficiary: 'Sample Zanele Khumalo', bank_details: SAMPLE_BANK_TYPINGS[0] },
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const c = await card('FNP-L01');
  assert.equal(byRole(c, 'claimant').party_id, byRole(await card('FNP-004'), 'claimant').party_id, 'same claimant ID as FNP-004');
  assert.equal(byRole(c, 'payout_account').other_claims, 2, 'the shared account now spans three claims');
});

test('every card view is logged with the viewer and whether personal values were shown', async () => {
  await card('FNP-005', FIN_A);
  const v = await scoped(db, { tenant: 'ten_pa' }, (q) => q.query<{ actor_id: string; personal_shown: boolean }>("SELECT actor_id, personal_shown FROM party_view_log WHERE claim_ref = 'FNP-005' ORDER BY viewed_at"));
  assert.ok(v.rows.some((r) => r.actor_id === 'usr_finance_ten_pa' && r.personal_shown === false));
  assert.ok(v.rows.some((r) => r.actor_id === 'usr_insurer_admin_ten_pa' && r.personal_shown === true));
  assert.ok(v.rows.every(r => !r.actor_id.includes('@')), 'new viewer events omit profile emails');
  await assert.rejects(scoped(db, { tenant: 'ten_pa' }, (q) => q.query('DELETE FROM party_view_log')), /append-only/);
});

test('tokens, parties and checks are append-only; an erased value stays erased', async () => {
  await assert.rejects(scoped(db, { tenant: 'ten_pa' }, (q) => q.query("UPDATE party SET label = 'x'")), /append-only/);
  await assert.rejects(scoped(db, { tenant: 'ten_pa' }, (q) => q.query("UPDATE party_verification SET status = 'failed'")), /append-only/);
  await assert.rejects(scoped(db, { tenant: 'ten_pa' }, (q) => q.query('DELETE FROM party_token_key')), /append-only/);
  await assert.rejects(scoped(db, { tenant: 'ten_pa' }, (q) => q.query("UPDATE claim_party SET raw_value = 'changed' WHERE role = 'contact_phone'")), /only the retention date/);
  await assert.rejects(scoped(db, { tenant: 'ten_pa' }, (q) => q.query('DELETE FROM claim_party')), /never deleted/);
});

test('retention: values are erased when their date passes; counts and links stay', async () => {
  clock = new Date('2027-01-15T08:00:00Z'); // 47 days later, past 30-day retention
  await parties.extendRetention('ten_pa', 'FNP-004'); // a claim that just closed restarts its clock
  const erased = await parties.purgeExpired();
  assert.ok(erased > 0);
  const c = await card('FNP-001');
  for (const p of c.parties) { assert.equal(p.value_state, 'erased'); assert.equal(p.value, null); assert.equal(p.name, null); }
  assert.equal(byRole(c, 'contact_phone').other_claims, 2, 'the link survives erasure');
  assert.equal(byRole(await card('FNP-004'), 'claimant').value_state, 'shown', 'a claim whose clock restarted keeps its values');
  await assert.rejects(scoped(db, { service: true }, (q) => q.query("UPDATE claim_party SET erased_at = NULL, raw_value = 'back' WHERE claim_ref = 'FNP-001' AND role = 'contact_phone'")), /stays erased/);
  clock = new Date('2026-11-29T08:00:00Z');
});

test('without a database the party routes answer 503, and startup with no database is harmless', async () => {
  const r = await call('GET', '/api/parties-off/claims/FNP-001', ADMIN_A);
  assert.equal(r.status, 503);
  assert.equal(r.json.code, 'DATABASE_NOT_READY');
  assert.equal((await call('GET', '/api/parties/claims/FNP-001', 'Bearer nope')).status, 401);
  const none = await startPartyCards(null, env);
  assert.equal(none.store, null);
});

test('the party migration is safe to run on every start', async () => {
  const fresh = await pgliteDb();
  try {
    const a = await startPartyCards(fresh, env, { purgeEveryMs: 0, log: () => undefined });
    assert.ok(a.store);
    const b = await startPartyCards(fresh, env, { purgeEveryMs: 0, log: () => undefined });
    assert.ok(b.store);
    a.stop(); b.stop();
  } finally { await fresh.close(); }
});
