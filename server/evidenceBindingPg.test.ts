// Phase 2.1: binding_kind must persist in PostgreSQL and survive a restart,
// for claim-, policy- and synthetic-linked evidence alike — while legacy
// rows sealed before the column existed (NULL) keep verifying untouched.
//
// Needs CT_TEST_PG_URL (a superuser URL, as in the CI postgres-integration
// job, which runs this file against PostgreSQL 16 and 17). The store only
// talks to PostgreSQL over verified TLS, so — as in connectorRestart.test.ts
// — a small TLS relay with a throwaway test certificate fronts the database;
// every query reaches the real server. A fresh role and database are created
// per run and dropped afterwards. Synthetic records only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import type { Pool } from 'pg';
import { verifyEvidenceChain } from '../src/lib/engine/vault';
import { evidenceBindingKind } from '../src/lib/engine/evidenceDisplay';

const ADMIN_URL = process.env.CT_TEST_PG_URL;
const SSL_REQUEST = Buffer.from([0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]);

function testCertificates(dir: string) {
  const f = (n: string) => path.join(dir, n);
  const run = (args: string[]) => execFileSync('openssl', args, { stdio: 'pipe' });
  run(['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('ca.key'), '-out', f('ca.pem'), '-days', '1', '-subj', '/CN=ClaimTrace binding PG test CA only', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign']);
  run(['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('srv.key'), '-out', f('srv.csr'), '-subj', '/CN=ClaimTrace binding PG test relay']);
  fs.writeFileSync(f('srv.ext'), 'subjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n');
  run(['x509', '-req', '-in', f('srv.csr'), '-CA', f('ca.pem'), '-CAkey', f('ca.key'), '-CAcreateserial', '-out', f('srv.pem'), '-days', '1', '-extfile', f('srv.ext')]);
  return { ca: fs.readFileSync(f('ca.pem'), 'utf8'), key: fs.readFileSync(f('srv.key')), cert: fs.readFileSync(f('srv.pem')) };
}

function upstream(host: string, port: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const raw = net.connect(port, host, () => raw.write(SSL_REQUEST));
    raw.once('error', reject);
    raw.once('data', (answer) => {
      if (answer[0] === 0x4e) return resolve(raw);
      if (answer[0] !== 0x53) return reject(Error('unexpected SSL answer from the database'));
      const secure = tls.connect({ socket: raw, rejectUnauthorized: false }, () => resolve(secure));
      secure.once('error', reject);
    });
  });
}

async function tlsRelay(target: URL, key: Buffer, cert: Buffer) {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((client) => {
    sockets.add(client); client.on('close', () => sockets.delete(client)); client.on('error', () => undefined);
    client.once('data', (request) => {
      if (request.length !== 8 || !request.equals(SSL_REQUEST)) { client.destroy(); return; }
      client.write('S');
      const secure = new tls.TLSSocket(client, { isServer: true, secureContext: tls.createSecureContext({ key, cert }) });
      secure.on('error', () => client.destroy());
      upstream(target.hostname, Number(target.port || 5432)).then((up) => {
        sockets.add(up); up.on('close', () => { sockets.delete(up); secure.destroy(); }); up.on('error', () => secure.destroy());
        secure.on('close', () => up.destroy());
        secure.pipe(up); up.pipe(secure);
      }, () => secure.destroy());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as net.AddressInfo).port,
    close: async () => { for (const s of sockets) s.destroy(); await new Promise<void>((r) => server.close(() => r())); },
  };
}

test('binding_kind persists in PostgreSQL across a restart for claim, policy and synthetic evidence; legacy rows stay legacy and verifiable', {
  skip: ADMIN_URL ? false : 'set CT_TEST_PG_URL (runs in the CI postgres-integration job)',
  timeout: 300_000,
}, async () => {
  const { Pool } = await import('pg');
  const { NahaShieldStore } = await import('./store');
  const { EvidenceOriginals } = await import('./evidenceOriginals');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-binding-pg-'));
  const tag = `${process.pid}_${Date.now()}`;
  const dbName = `ct_bindpg_${tag}`, role = `ct_bindpg_${tag}`, rolePassword = `BindPg-${tag}-Only`;
  const admin = new Pool({ connectionString: ADMIN_URL, max: 1 });
  await admin.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${rolePassword}'`);
  await admin.query(`CREATE DATABASE ${dbName} OWNER ${role}`);
  const certs = testCertificates(root);
  const relay = await tlsRelay(new URL(ADMIN_URL!), certs.key, certs.cert);

  const savedEnv = { DATABASE_URL: process.env.DATABASE_URL, CA: process.env.CLAIMTRACE_CORE_DB_CA_PEM, DATA: process.env.NAHASHIELD_DATA_DIR };
  process.env.DATABASE_URL = `postgresql://${role}:${rolePassword}@127.0.0.1:${relay.port}/${dbName}?sslmode=verify-full`;
  process.env.CLAIMTRACE_CORE_DB_CA_PEM = certs.ca;
  process.env.NAHASHIELD_DATA_DIR = path.join(root, 'data');
  fs.mkdirSync(process.env.NAHASHIELD_DATA_DIR, { recursive: true });

  const freshStore = async () => {
    const store = new NahaShieldStore();
    (store as any).originals = new EvidenceOriginals(path.join(root, 'originals'));
    await store.init();
    return store;
  };
  const stopStore = async (store: InstanceType<typeof NahaShieldStore>) => {
    await (store as any).pool?.end().catch(() => undefined);
  };

  let store = await freshStore();
  try {
    assert.equal(store.getSnapshot().db_mode, 'postgres', 'the original store is running on PostgreSQL');
    const snap = store.getSnapshot();
    const claimId = snap.claims_preview[0].claim_id;
    const policyId = snap.consent_policies[0].policy_id;
    const base = {
      title: 'Phase 2.1 binding persistence probe (synthetic)',
      content_summary: 'synthetic binding persistence probe',
      evidence_tag: 'Inference' as const,
      source_adapter: 'unit test',
      uploader_id: 'binding-pg-tester',
      actor_role: 'head_of_forensics' as const,
      access_authority: 'test only',
    };

    const byClaim = await store.appendEvidence({ ...base, case_ref: claimId });
    const byPolicy = await store.appendEvidence({ ...base, case_ref: policyId, evidence_binding: { kind: 'policy' } });
    const bySynthetic = await store.appendEvidence({ ...base, case_ref: 'SYN-RC-004', evidence_binding: { kind: 'synthetic' } });
    assert.equal(byClaim.binding_kind, 'claim');
    assert.equal(byPolicy.binding_kind, 'policy');
    assert.equal(bySynthetic.binding_kind, 'synthetic');

    // The consent path (policy-linked) seals through the same guarded append.
    await store.applyConsentSimulation({
      policy_id: policyId,
      outcome: 'confirm',
      independent_contact_on_file: true,
      language: snap.consent_policies[0].preferred_language,
      actor_role: 'head_of_forensics',
      actor_id: 'binding-pg-tester',
    });
    assert.equal(verifyEvidenceChain(store.getSnapshot().evidence_items).valid, true, 'chain valid before restart');

    const pool = (store as unknown as { pool: Pool }).pool;
    // The column exists with values, and the CHECK constraint refuses other kinds.
    const cols = await pool.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'evidence_items' AND column_name = 'binding_kind'",
    );
    assert.equal(cols.rows.length, 1, 'evidence_items.binding_kind column exists (migration 022)');
    const orgRow = await pool.query<{ org_id: string }>('SELECT org_id FROM evidence_items LIMIT 1');
    await assert.rejects(
      pool.query(
        `INSERT INTO evidence_items (evidence_id, org_id, case_ref, title, content_summary, evidence_tag, source_adapter, sha256_content, prev_chain_hash, chain_hash, uploader_id, access_authority, binding_kind)
         VALUES ($1,$2,'CLM-X','t','c','Inference','test','h','h','h','u','a','bogus')`,
        [`EVD-BOGUS-${tag}`, orgRow.rows[0].org_id],
      ),
      /check constraint/i,
      'an unlisted binding_kind is refused by the database CHECK constraint',
    );
    // The append-only trigger refuses relabelling a sealed row in place.
    await assert.rejects(
      pool.query('UPDATE evidence_items SET binding_kind = $1 WHERE evidence_id = $2', ['policy', byClaim.evidence_id]),
      /append-only/i,
      'sealed rows cannot be relabelled in PostgreSQL',
    );

    const sealedIds = [byClaim.evidence_id, byPolicy.evidence_id, bySynthetic.evidence_id];
    const consentItem = store.getSnapshot().evidence_items.find((e) => e.case_ref === policyId && e.evidence_id !== byPolicy.evidence_id);
    assert.ok(consentItem, 'consent simulation sealed its policy evidence');
    assert.equal(consentItem!.binding_kind, 'policy');
    sealedIds.push(consentItem!.evidence_id);

    // ---- Restart: end the pool, build a brand-new store on the same database ----
    await stopStore(store);
    store = await freshStore();

    const reloaded = store.getSnapshot();
    assert.equal(reloaded.db_mode, 'postgres');
    const byId = new Map(reloaded.evidence_items.map((e) => [e.evidence_id, e]));
    assert.equal(byId.get(byClaim.evidence_id)?.binding_kind, 'claim', 'claim classification survived the restart');
    assert.equal(byId.get(byPolicy.evidence_id)?.binding_kind, 'policy', 'policy classification survived the restart');
    assert.equal(byId.get(bySynthetic.evidence_id)?.binding_kind, 'synthetic', 'synthetic classification survived the restart');
    assert.equal(byId.get(consentItem!.evidence_id)?.binding_kind, 'policy', 'consent evidence classification survived the restart');
    assert.equal(byId.get(byClaim.evidence_id)?.case_ref, claimId);
    assert.equal(byId.get(byPolicy.evidence_id)?.case_ref, policyId);
    assert.equal(byId.get(bySynthetic.evidence_id)?.case_ref, 'SYN-RC-004');

    // Legacy seeded rows: NULL column -> no binding_kind on the record, and
    // the whole chain (legacy v1 + new v2) verifies.
    const legacy = reloaded.evidence_items.find((e) => e.binding_kind === undefined);
    assert.ok(legacy, 'historical rows without binding_kind are still present');
    assert.equal(verifyEvidenceChain(reloaded.evidence_items).valid, true, 'mixed legacy+v2 chain verifies after reload');
    assert.equal(reloaded.vault_verification.valid, true);

    // Audit records agree with the reloaded classifications.
    const audit = await store.auditForExport();
    for (const id of sealedIds) {
      const expected = byId.get(id)?.binding_kind;
      const entry = audit.find((a) => a.action === 'EVIDENCE_APPENDED' && a.object_id === id);
      assert.ok(entry, `EVIDENCE_APPENDED audit row present for ${id}`);
      assert.equal((entry!.details as { binding_kind?: string }).binding_kind, expected, `audit binding_kind matches the reloaded item for ${id}`);
    }

    // Display classification agrees with the persisted kind.
    const claimRefs = reloaded.claims_preview.map((c) => c.claim_id);
    const policyRefs = reloaded.consent_policies.map((p) => p.policy_id);
    for (const id of sealedIds) {
      const item = byId.get(id)!;
      assert.equal(evidenceBindingKind(item, claimRefs, policyRefs), item.binding_kind, `display classification matches persisted kind for ${id}`);
    }
  } finally {
    await stopStore(store).catch(() => undefined);
    for (const [k, v] of [['DATABASE_URL', savedEnv.DATABASE_URL], ['CLAIMTRACE_CORE_DB_CA_PEM', savedEnv.CA], ['NAHASHIELD_DATA_DIR', savedEnv.DATA]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    await relay.close();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => undefined);
    await admin.query(`DROP ROLE IF EXISTS ${role}`).catch(() => undefined);
    await admin.end();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
