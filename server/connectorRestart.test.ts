// Claims saved from a connector survive a restart with an empty data folder (15 Dec 2026).
// The real server runs twice against a real PostgreSQL database, the way Render runs it: a new
// organisation pulls the Harbour Mutual test feed and adds the claims to its queue; the server stops;
// a second server starts on the SAME database with a brand-new, EMPTY data folder. The organisation
// must see exactly the same claims, once each, still labelled as added from a connector, and a second
// organisation must see none of them.
//
// Needs CT_TEST_PG_URL (a superuser URL, as in the CI postgres-integration job). The server only
// talks to PostgreSQL over verified TLS, so the test puts a small TLS relay with a throwaway test
// certificate in front of the database. The relay only forwards bytes; every query reaches the real
// PostgreSQL server. Fictional organisations and test-feed claims only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { baselineEnvironment } from '../scripts/run-test-baseline.mjs';

const ADMIN_URL = process.env.CT_TEST_PG_URL;
const SSL_REQUEST = Buffer.from([0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]);

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer(); s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
});

/** Throwaway CA and a server certificate for 127.0.0.1, valid for one day. */
function testCertificates(dir: string) {
  const f = (n: string) => path.join(dir, n);
  const run = (args: string[]) => execFileSync('openssl', args, { stdio: 'pipe' });
  run(['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('ca.key'), '-out', f('ca.pem'), '-days', '1', '-subj', '/CN=ClaimTrace restart test CA only', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign']);
  run(['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', f('srv.key'), '-out', f('srv.csr'), '-subj', '/CN=ClaimTrace restart test relay']);
  fs.writeFileSync(f('srv.ext'), 'subjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n');
  run(['x509', '-req', '-in', f('srv.csr'), '-CA', f('ca.pem'), '-CAkey', f('ca.key'), '-CAcreateserial', '-out', f('srv.pem'), '-days', '1', '-extfile', f('srv.ext')]);
  return { ca: fs.readFileSync(f('ca.pem'), 'utf8'), key: fs.readFileSync(f('srv.key')), cert: fs.readFileSync(f('srv.pem')) };
}

/** Opens a connection to the real database: TLS if it offers it (a local server), plain if not (the CI service). */
function upstream(host: string, port: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const raw = net.connect(port, host, () => raw.write(SSL_REQUEST));
    raw.once('error', reject);
    raw.once('data', (answer) => {
      if (answer[0] === 0x4e /* N: no TLS */) return resolve(raw);
      if (answer[0] !== 0x53 /* S */) return reject(Error('unexpected SSL answer from the database'));
      // Test-only hop to a local or CI database; the server-to-relay hop is the verified one.
      const secure = tls.connect({ socket: raw, rejectUnauthorized: false }, () => resolve(secure));
      secure.once('error', reject);
    });
  });
}

/** TLS relay: speaks PostgreSQL's SSLRequest, presents the test certificate, forwards everything else unchanged. */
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

type Claim = { claim_id: string; status: string };

test('claims saved from a connector are still in the same organisation\'s queue after a restart with an empty data folder, once each, and never in another organisation\'s', {
  skip: ADMIN_URL ? false : 'set CT_TEST_PG_URL (runs in the CI postgres-integration job)',
  timeout: 300_000,
}, async () => {
  const { Pool } = await import('pg');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-connector-restart-'));
  const tag = `${process.pid}_${Date.now()}`;
  const dbName = `ct_restart_${tag}`, role = `ct_restart_${tag}`, rolePassword = `Restart-${tag}-Only`;
  const admin = new Pool({ connectionString: ADMIN_URL, max: 1 });
  // Like the app user on Render: an ordinary login role that owns its database. No superuser, no BYPASSRLS.
  await admin.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${rolePassword}'`);
  await admin.query(`CREATE DATABASE ${dbName} OWNER ${role}`);
  const certs = testCertificates(root);
  const relay = await tlsRelay(new URL(ADMIN_URL!), certs.key, certs.cert);
  let child: ChildProcess | null = null;
  let output = '';

  const start = async (dataDir: string) => {
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    output = '';
    child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
      env: {
        ...baselineEnvironment(root), NAHASHIELD_DATA_DIR: dataDir, NODE_ENV: 'production', PORT: String(port),
        NAHASHIELD_LOGIN: 'on', NAHASHIELD_AUTH_SECRET: 'synthetic-restart-test-secret-'.repeat(2),
        DATABASE_URL: `postgresql://${role}:${rolePassword}@127.0.0.1:${relay.port}/${dbName}?sslmode=verify-full`,
        CLAIMTRACE_CORE_DB_CA_PEM: certs.ca,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout!.on('data', (b) => { output += b; }); child.stderr!.on('data', (b) => { output += b; });
    const deadline = Date.now() + 120_000;
    for (;;) {
      if (child.exitCode !== null) assert.fail('server exited early:\n' + output.slice(-3000));
      if (output.includes('Running on http')) break;
      if (Date.now() > deadline) assert.fail('server did not start in 120s:\n' + output.slice(-3000));
      await new Promise((r) => setTimeout(r, 250));
    }
    const call = async (method: string, p: string, body?: unknown, token?: string) => {
      const r = await fetch(base + p, { method, headers: { origin: base, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: await r.json().catch(() => ({})) as any };
    };
    return { base, call };
  };
  const stop = async () => {
    const c = child; child = null;
    if (!c || c.exitCode !== null) return;
    const closed = new Promise<void>((r) => c.once('close', () => r()));
    c.kill('SIGTERM');
    const timer = setTimeout(() => c.kill('SIGKILL'), 15_000);
    await closed; clearTimeout(timer);
  };

  try {
    const ORG_A = { email: `admin@restart-a-${tag}.test`, password: 'RestartTest#2026a', tenant_name: 'Restart Test Insurer A', display_name: 'Restart test admin' };
    const ORG_B = { email: `admin@restart-b-${tag}.test`, password: 'RestartTest#2026b', tenant_name: 'Restart Test Insurer B', display_name: 'Restart test admin' };

    // ---- First server: fresh data folder ----
    const disk1 = path.join(root, 'disk-first'); fs.mkdirSync(disk1);
    let s = await start(disk1);
    const health = await s.call('GET', '/api/health');
    assert.equal(health.status, 200);
    const signA = await s.call('POST', '/api/v1/auth/signup', ORG_A); assert.equal(signA.status, 201, JSON.stringify(signA.body));
    const signB = await s.call('POST', '/api/v1/auth/signup', ORG_B); assert.equal(signB.status, 201, JSON.stringify(signB.body));
    let tokenA: string = signA.body.access_token, tokenB: string = signB.body.access_token;
    const queue = async (token: string) => {
      const r = await s.call('GET', '/api/state', undefined, token);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.db_mode, 'postgres', 'the organisation\'s queue is kept in PostgreSQL');
      return r.body.claims_preview as Claim[];
    };
    assert.deepEqual(await queue(tokenA), [], 'a new organisation starts with an empty queue');

    const profiles = (await s.call('GET', '/api/intake/profiles', undefined, tokenA)).body.profiles as Array<{ id: string }>;
    const profile = profiles.find((p) => /harbour/i.test(p.id)) ?? profiles[0];
    assert.ok(profile, 'a connector profile is available');
    const pull = async () => s.call('POST', '/api/intake/store-pull', { profile_id: profile.id, base_url: `${s.base}/api/mock-insurer/${profile.id}` }, tokenA);
    const saved = await pull();
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.ok(saved.body.stored > 0, 'the pull added claims');

    const before = await queue(tokenA);
    const ids = before.map((c) => c.claim_id).sort();
    assert.equal(ids.length, saved.body.stored, 'every saved claim is in the queue');
    assert.equal(new Set(ids).size, ids.length, 'each claim is in the queue once');
    assert.ok(before.every((c) => c.status === 'ADDED_FROM_CONNECTOR'), 'claims saved from a connector are marked as such');
    const seenByB = (await queue(tokenB)).map((c) => c.claim_id);
    assert.equal(seenByB.filter((id) => ids.includes(id)).length, 0, 'the second organisation sees none of them before the restart');
    await stop();

    // ---- Second server: same database, brand-new EMPTY data folder ----
    const disk2 = path.join(root, 'disk-after-restart'); fs.mkdirSync(disk2);
    assert.deepEqual(fs.readdirSync(disk2), [], 'the second server starts with an empty data folder');
    s = await start(disk2);
    // A restart ends every session: sign in again.
    const loginA = await s.call('POST', '/api/v1/auth/login', { email: ORG_A.email, password: ORG_A.password }); assert.equal(loginA.status, 200, JSON.stringify(loginA.body));
    const loginB = await s.call('POST', '/api/v1/auth/login', { email: ORG_B.email, password: ORG_B.password }); assert.equal(loginB.status, 200, JSON.stringify(loginB.body));
    tokenA = loginA.body.access_token; tokenB = loginB.body.access_token;

    const after = await queue(tokenA);
    assert.deepEqual(after.map((c) => c.claim_id).sort(), ids, 'the same claims are in the same organisation\'s queue after the restart');
    assert.ok(after.every((c) => c.status === 'ADDED_FROM_CONNECTOR'), 'still marked as added from a connector');
    const seenByBAfter = (await queue(tokenB)).map((c) => c.claim_id);
    assert.equal(seenByBAfter.filter((id) => ids.includes(id)).length, 0, 'the second organisation sees none of them after the restart');

    // Pulling the same feed again adds nothing: no duplicates.
    const again = await pull();
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.stored, 0, 'nothing new is added');
    const final = (await queue(tokenA)).map((c) => c.claim_id).sort();
    assert.deepEqual(final, ids, 'still the same claims, once each');
    assert.equal(fs.existsSync(path.join(disk2, 'workspaces')), false, 'no workspace file was written to the data folder');
  } catch (e) {
    if (output) console.error('server output (tail):\n' + output.slice(-3000));
    throw e;
  } finally {
    await stop();
    await relay.close();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`).catch(() => undefined);
    await admin.query(`DROP ROLE IF EXISTS ${role}`).catch(() => undefined);
    await admin.end();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
