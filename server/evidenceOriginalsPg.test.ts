// Sealed evidence originals must live in PostgreSQL, not only on the
// container's local disk, so they survive a redeploy: after a full store
// restart on the same database (with a brand-new, empty disk-originals
// directory) the bytes read back byte-for-byte, the integrity sweep
// recomputes their SHA-256 and reports verified / changed / missing
// distinctly, and row-level security refuses the rows to a connection
// without the store's scope.
//
// Needs CT_TEST_PG_URL (a superuser URL, as in the CI postgres-integration
// job, which runs this file against PostgreSQL 16 and 17). The store only
// talks to PostgreSQL over verified TLS, so — as in
// connectorRestart.test.ts — a small TLS relay with a throwaway test
// certificate fronts the database; every query reaches the real server.
// A fresh role and database are created per run and dropped afterwards.
// Synthetic records only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';

const ADMIN_URL = process.env.CT_TEST_PG_URL;
const SSL_REQUEST = Buffer.from([0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

function testCertificates(dir: string) {
  const f = (n: string) => path.join(dir, n);
  const run = (args: string[]) => execFileSync('openssl', args, { stdio: 'pipe' });
  run(['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('ca.key'), '-out', f('ca.pem'), '-days', '1', '-subj', '/CN=ClaimTrace originals PG test CA only', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign']);
  run(['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('srv.key'), '-out', f('srv.csr'), '-subj', '/CN=ClaimTrace originals PG test relay']);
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

test('sealed originals persist in PostgreSQL across a restart; sweep reports verified/changed/missing distinctly; RLS refuses unscoped reads', {
  skip: ADMIN_URL ? false : 'set CT_TEST_PG_URL (runs in the CI postgres-integration job)',
  timeout: 300_000,
}, async () => {
  const { Pool } = await import('pg');
  const { NahaShieldStore } = await import('./store');
  const { EvidenceOriginals, verifyStoreEvidenceIntegrity } = await import('./evidenceOriginals');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-originals-pg-'));
  const tag = `${process.pid}_${Date.now()}`;
  const dbName = `ct_origpg_${tag}`, role = `ct_origpg_${tag}`, rolePassword = `OrigPg-${tag}-Only`;
  const admin = new Pool({ connectionString: ADMIN_URL, max: 1 });
  admin.on('error', () => undefined); // idle-client termination during FORCE drop must not crash the test
  await admin.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${rolePassword}'`);
  await admin.query(`CREATE DATABASE ${dbName} OWNER ${role}`);
  // Tampering/catalog checks must run against the TEST database as superuser
  // (the admin pool above stays on the maintenance database for CREATE/DROP).
  const dbAdminUrl = new URL(ADMIN_URL!); dbAdminUrl.pathname = `/${dbName}`;
  const dbAdmin = new Pool({ connectionString: dbAdminUrl.toString(), max: 1 });
  dbAdmin.on('error', () => undefined);
  const certs = testCertificates(root);
  const relay = await tlsRelay(new URL(ADMIN_URL!), certs.key, certs.cert);

  const savedEnv = { DATABASE_URL: process.env.DATABASE_URL, CA: process.env.CLAIMTRACE_CORE_DB_CA_PEM, DATA: process.env.NAHASHIELD_DATA_DIR };
  process.env.DATABASE_URL = `postgresql://${role}:${rolePassword}@127.0.0.1:${relay.port}/${dbName}?sslmode=verify-full`;
  process.env.CLAIMTRACE_CORE_DB_CA_PEM = certs.ca;
  process.env.NAHASHIELD_DATA_DIR = path.join(root, 'data');
  fs.mkdirSync(process.env.NAHASHIELD_DATA_DIR, { recursive: true });

  let storeSeq = 0;
  const freshStore = async () => {
    const store = new NahaShieldStore();
    // A brand-new, empty disk-originals directory per instance: after a restart
    // the bytes can only come from PostgreSQL, never from local disk.
    (store as any).originals = new EvidenceOriginals(path.join(root, `originals-${++storeSeq}`));
    await store.init();
    return store;
  };
  const stopStore = async (store: InstanceType<typeof NahaShieldStore>) => {
    await (store as any).pool?.end().catch(() => undefined);
  };

  const bytes = Buffer.from('synthetic sealed original bytes for the PostgreSQL durability test');
  const altered = Buffer.from('synthetic altered bytes written over the sealed original');
  const contentHash = sha(bytes);
  const meta = {
    filename: 'synthetic-sealed-original.txt',
    mime_type: 'application/pdf' as const,
    byte_size: bytes.length,
    binary_sha256: contentHash,
    capture_mode: 'drag_drop' as const,
    document_class: 'Death Notice / BI-1663' as const,
    pii_redactions_count: 0,
    extracted_refs: [] as string[],
    record_count: null,
  };

  let store = await freshStore();
  try {
    assert.equal(store.getSnapshot().db_mode, 'postgres', 'the original store is running on PostgreSQL');
    const sealed = await store.appendEvidence({
      case_ref: 'SYN-RC-004',
      evidence_binding: { kind: 'synthetic' },
      title: 'Originals durability probe (synthetic)',
      content_summary: 'synthetic originals durability probe',
      evidence_tag: 'Inference',
      source_adapter: 'unit test',
      uploader_id: 'originals-pg-tester',
      actor_role: 'head_of_forensics',
      access_authority: 'test only',
      attachment_meta: meta,
      original_bytes: bytes,
    });
    assert.equal(sealed.original_stored, true);
    assert.equal(sealed.attachment_meta?.binary_sha256, contentHash);

    const pool = (store as unknown as { pool: Pool }).pool;
    const stored = await pool.query<{ bytes: Buffer; byte_size: number }>(
      'SELECT bytes, byte_size FROM evidence_original_store WHERE store_key = $1 AND content_hash = $2',
      ['original', contentHash],
    );
    assert.equal(stored.rows.length, 1, 'the sealed bytes are in PostgreSQL (migration 023)');
    assert.deepEqual([...stored.rows[0].bytes], [...bytes]);
    assert.equal(stored.rows[0].byte_size, bytes.length);

    const clean = await verifyStoreEvidenceIntegrity(store);
    assert.equal(clean.valid, true, 'sweep verifies the sealed original before restart');
    assert.equal(clean.totals.originals_verified, 1);

    // RLS is on and forced, with a policy, on the originals table.
    const cat = await dbAdmin.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean; has_policy: boolean }>(
      `SELECT c.relrowsecurity, c.relforcerowsecurity,
              EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid) AS has_policy
       FROM pg_class c WHERE c.relname = 'evidence_original_store'`,
    );
    assert.deepEqual(
      [cat.rows[0].relrowsecurity, cat.rows[0].relforcerowsecurity, cat.rows[0].has_policy],
      [true, true, true],
      'evidence_original_store has forced row-level security with a policy',
    );

    // ---- Restart: end the pool, build a brand-new store (empty disk dir) ----
    await stopStore(store);
    store = await freshStore();

    const readBack = await store.readEvidenceOriginal(sealed.evidence_id);
    assert.deepEqual([...readBack.bytes], [...bytes], 'bytes survive the restart, read from PostgreSQL');
    assert.equal(sha(readBack.bytes), contentHash, 'read-back bytes hash to the sealed SHA-256');
    const afterRestart = await verifyStoreEvidenceIntegrity(store);
    assert.equal(afterRestart.valid, true, 'sweep still verifies after restart (badge and result agree)');

    // ---- Changed: alter the stored bytes inside the database ----
    await dbAdmin.query('UPDATE evidence_original_store SET bytes = $1 WHERE content_hash = $2', [altered, contentHash]);
    const changed = await verifyStoreEvidenceIntegrity(store);
    assert.equal(changed.valid, false, 'sweep fails when stored bytes were altered');
    assert.equal(changed.totals.originals_mismatched, 1);
    assert.equal(changed.mismatches.find((m) => m.evidence_id === sealed.evidence_id)?.original_status, 'hash_mismatch');
    await assert.rejects(() => store.readEvidenceOriginal(sealed.evidence_id), /integrity check failed/i, 'download refuses altered bytes');

    // ---- Missing: remove the stored row ----
    await dbAdmin.query('DELETE FROM evidence_original_store WHERE content_hash = $1', [contentHash]);
    const missing = await verifyStoreEvidenceIntegrity(store);
    assert.equal(missing.valid, false, 'sweep fails when the original is missing');
    assert.equal(missing.totals.originals_missing, 1);
    assert.equal(missing.mismatches.find((m) => m.evidence_id === sealed.evidence_id)?.original_status, 'missing_original');

    // ---- Restored: put the exact bytes back; badge and result return to pass ----
    await dbAdmin.query(
      'INSERT INTO evidence_original_store (store_key, content_hash, bytes, byte_size) VALUES ($1,$2,$3,$4)',
      ['original', contentHash, bytes, bytes.length],
    );
    const restored = await verifyStoreEvidenceIntegrity(store);
    assert.equal(restored.valid, true, 'sweep passes again after restore');
    assert.equal(restored.totals.originals_verified, 1);

    // ---- Database-level refusal: the app role without its scope sees nothing ----
    const direct = new URL(ADMIN_URL!);
    direct.username = role; direct.password = rolePassword; direct.pathname = `/${dbName}`;
    direct.searchParams.delete('sslmode');
    const unscoped = new Pool({ connectionString: direct.toString(), max: 1 });
    unscoped.on('error', () => undefined);
    try {
      const denied = await unscoped.query('SELECT content_hash FROM evidence_original_store');
      assert.equal(denied.rows.length, 0, 'RLS refuses the originals to a connection with no store scope');
    } finally { await unscoped.end().catch(() => undefined); }
    const scopedPool = new Pool({ connectionString: direct.toString(), max: 1, options: '-c app.org_id=org_sa_partner_01' });
    scopedPool.on('error', () => undefined);
    try {
      const allowed = await scopedPool.query('SELECT content_hash FROM evidence_original_store');
      assert.equal(allowed.rows.length, 1, 'the scoped core connection reads its own originals');
    } finally { await scopedPool.end().catch(() => undefined); }
  } finally {
    await stopStore(store).catch(() => undefined);
    for (const [k, v] of [['DATABASE_URL', savedEnv.DATABASE_URL], ['CLAIMTRACE_CORE_DB_CA_PEM', savedEnv.CA], ['NAHASHIELD_DATA_DIR', savedEnv.DATA]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    await relay.close().catch(() => undefined);
    await dbAdmin.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => undefined);
    await admin.query(`DROP ROLE IF EXISTS ${role}`).catch(() => undefined);
    await admin.end().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
});
