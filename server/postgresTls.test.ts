import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Client } from 'pg';
import { verifiedPostgresConfig } from './postgresTransport';

// Ephemeral, TEST-ONLY certificates. No external endpoint, provider or real DB.
// OpenSSL is required (also installed on the configured Ubuntu CI runner).
let root: string;
const certs: Record<string, { key: Buffer; cert: Buffer; ca: Buffer }> = {};
before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-postgres-tls-'));
  // Sign leaves with explicit ordered dates. x509 -days -1 creates an
  // invalid notAfter < notBefore interval rejected by newer OpenSSL.
  const caKey = path.join(root, 'ca.key'), caCert = path.join(root, 'ca.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', caKey, '-out', caCert, '-days', '2', '-subj', '/CN=Synthetic test CA only', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign'], { stdio: 'pipe' });
  fs.writeFileSync(path.join(root, 'index'), ''); fs.writeFileSync(path.join(root, 'serial'), '01');
  const config = path.join(root, 'ca.cnf');
  fs.writeFileSync(config, `[ca]\ndefault_ca=issuer\n[issuer]\ndatabase=${root}/index\nserial=${root}/serial\nnew_certs_dir=${root}\ncertificate=${caCert}\nprivate_key=${caKey}\ndefault_md=sha256\npolicy=policy\n[policy]\ncommonName=supplied\n`);
  const date = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z').replace('T', '');
  const now = Date.now(), day = 86400000;
  for (const kind of ['valid', 'wrong-host', 'expired']) {
    const key = path.join(root, `${kind}.key`), csr = path.join(root, `${kind}.csr`), cert = path.join(root, `${kind}.pem`), ext = path.join(root, `${kind}.ext`);
    const san = kind === 'wrong-host' ? 'DNS:wrong.example.invalid' : 'IP:127.0.0.1,DNS:localhost';
    fs.writeFileSync(ext, `subjectAltName=${san}\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n`);
    execFileSync('openssl', ['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', key, '-out', csr, '-subj', `/CN=Synthetic TLS test ${kind}`], { stdio: 'pipe' });
    const start = date(now - (kind === 'expired' ? 2 * day : 300000));
    const end = date(now + (kind === 'expired' ? -day : day));
    execFileSync('openssl', ['ca', '-batch', '-config', config, '-in', csr, '-out', cert, '-notext', '-startdate', start, '-enddate', end, '-extfile', ext], { stdio: 'pipe' });
    certs[kind] = { key: fs.readFileSync(key), cert: fs.readFileSync(cert), ca: fs.readFileSync(caCert) };
    const parsed = new X509Certificate(certs[kind].cert);
    assert(Date.parse(parsed.validFrom) < Date.parse(parsed.validTo), 'valid ordered fixture interval');
    assert.equal(Date.parse(parsed.validTo) < now, kind === 'expired', 'only expired fixture is out of date');
  }
});
after(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); });

async function endpoint(kind: string, run: (url: string, starts: () => number) => Promise<void>, plaintext = false) {
  let startups = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => undefined);
    socket.once('data', request => {
      if (request.length !== 8 || request.readInt32BE(4) !== 80877103) { socket.destroy(); return; }
      if (plaintext) { socket.end('N'); return; }
      socket.write('S');
      const secure = new tls.TLSSocket(socket, { isServer: true, secureContext: tls.createSecureContext(certs[kind]) });
      secure.on('error', () => socket.destroy());
      secure.once('data', () => {
        startups++;
        // Minimal AuthenticationOk and ReadyForQuery for actual pg.Client.
        // This is NOT a PostgreSQL SQL, persistence or authentication server.
        secure.write(Buffer.from([82, 0, 0, 0, 8, 0, 0, 0, 0, 90, 0, 0, 0, 5, 73]));
        secure.on('data', () => secure.end());
      });
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as net.AddressInfo).port;
  try { await run(`postgresql://synthetic:NOT_A_REAL_PASSWORD@127.0.0.1:${port}/synthetic`, () => startups); }
  finally { for (const socket of sockets) socket.destroy(); await new Promise<void>(resolve => server.close(() => resolve())); }
}

test('actual pg client accepts trusted certificate with matching IP identity', () => endpoint('valid', async (url, starts) => {
  const client = new Client(verifiedPostgresConfig(url, certs.valid.ca.toString()));
  try { await client.connect(); assert.equal(starts(), 1); } finally { await client.end(); }
}));

for (const [kind, trust, pattern] of [
  ['valid', false, /self.signed|unable to verify/i],
  ['wrong-host', true, /IP.*not in|altname|certificate.*name/i],
  ['expired', true, /expired/i],
] as const) {
  test(`actual pg client rejects ${kind}/${trust ? 'trusted CA' : 'untrusted CA'} before startup payload`, () => endpoint(kind, async (url, starts) => {
    const client = new Client(verifiedPostgresConfig(url, trust ? certs[kind].ca.toString() : undefined));
    try { await assert.rejects(client.connect(), pattern); assert.equal(starts(), 0); } finally { await client.end(); }
  }));
}

/** A second, unrelated CA: verify-ca must not accept a server certificate it did not sign. */
function unrelatedCa(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-other-ca-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'ca.pem'), '-days', '2', '-subj', '/CN=Unrelated synthetic CA', '-addext', 'basicConstraints=critical,CA:TRUE'], { stdio: 'pipe' });
  return fs.readFileSync(path.join(dir, 'ca.pem'), 'utf8');
}
// verify-ca (PR #93 review, 15 Dec 2026): accepted only with an explicit CA. The chain must lead to that
// CA and the certificate must be in date; the host name is not compared.
test('verify-ca with the trusted CA connects even when the host name differs', () => endpoint('wrong-host', async (url, starts) => {
  const client = new Client(verifiedPostgresConfig(url + '?sslmode=verify-ca', certs['wrong-host'].ca.toString()));
  try { await client.connect(); assert.equal(starts(), 1); } finally { await client.end(); }
}));
for (const [kind, trust, pattern] of [['valid', false, /self.signed|unable to verify/i], ['expired', true, /expired/i]] as const) {
  test(`verify-ca still rejects ${kind}/${trust ? 'trusted CA' : 'another CA'} before startup payload`, () => endpoint(kind, async (url, starts) => {
    const otherCa = kind === 'valid' ? unrelatedCa() : certs[kind].ca.toString();
    const client = new Client(verifiedPostgresConfig(url + '?sslmode=verify-ca', trust ? certs[kind].ca.toString() : otherCa));
    try { await assert.rejects(client.connect(), pattern); assert.equal(starts(), 0); } finally { await client.end(); }
  }));
}
test('verify-ca without a CA certificate is refused before any connection', () => {
  assert.throws(() => verifiedPostgresConfig('postgresql://u:NOT_A_REAL_PASSWORD@127.0.0.1:5432/db?sslmode=verify-ca'), /POSTGRES_CONFIG_INVALID/);
});

test('actual pg client refuses plaintext-only endpoint without downgrade', () => endpoint('valid', async (url, starts) => {
  const client = new Client(verifiedPostgresConfig(url, certs.valid.ca.toString()));
  try { await assert.rejects(client.connect(), /does not support SSL/); assert.equal(starts(), 0); } finally { await client.end(); }
}, true));

test('ambient insecure PGSSLMODE cannot disable explicit verification', () => endpoint('valid', async (url, starts) => {
  const previous = process.env.PGSSLMODE; process.env.PGSSLMODE = 'no-verify';
  const client = new Client(verifiedPostgresConfig(url));
  try { await assert.rejects(client.connect(), /self.signed|unable to verify/i); assert.equal(starts(), 0); }
  finally { await client.end(); if (previous === undefined) delete process.env.PGSSLMODE; else process.env.PGSSLMODE = previous; }
}));

// Exercise the real pool/connect/restore diagnostic boundary, not just pg.Client.
for (const [kind, trust, plaintext] of [['valid',false,false],['wrong-host',true,false],['expired',true,false],['valid',false,true]] as const) {
  test(`mirror startup reports fixed tls stage for actual ${kind}/${plaintext?'plaintext-refusal':trust?'trusted-CA':'untrusted-CA'} negotiation`,()=>endpoint(kind,async(url,starts)=>{
    const {restoreDurableFiles,resetDurableMirrorForTest,durableStatus}=await import('./durableMirror');
    const {durableMirrorStartupError}=await import('./durableStartupDiagnostics');
    const oldUrl=process.env.CLAIMTRACE_DURABLE_DB_URL,oldCa=process.env.CLAIMTRACE_DURABLE_DB_CA_PEM;
    process.env.CLAIMTRACE_DURABLE_DB_URL=url;if(trust)process.env.CLAIMTRACE_DURABLE_DB_CA_PEM=certs[kind].ca.toString();else delete process.env.CLAIMTRACE_DURABLE_DB_CA_PEM;
    resetDurableMirrorForTest();
    try{await assert.rejects(restoreDurableFiles(undefined,path.join(root,'never-created')),error=>{const safe=durableMirrorStartupError(error);assert.equal(safe.message,'POSTGRES_STARTUP_FAILED: configured mirror step=tls; local fallback refused');assert(!String(safe.stack).includes('NOT_A_REAL_PASSWORD'));assert(!safe.message.includes('127.0.0.1'));return true;});assert.equal(starts(),0);assert.equal(durableStatus().connected,false);}
    finally{resetDurableMirrorForTest();if(oldUrl===undefined)delete process.env.CLAIMTRACE_DURABLE_DB_URL;else process.env.CLAIMTRACE_DURABLE_DB_URL=oldUrl;if(oldCa===undefined)delete process.env.CLAIMTRACE_DURABLE_DB_CA_PEM;else process.env.CLAIMTRACE_DURABLE_DB_CA_PEM=oldCa;}
  },plaintext));
}

test('real server subprocess logs only tls stage for untrusted mirror endpoint and never serves local state',()=>endpoint('valid',async url=>{
  const {spawn}=await import('node:child_process');const {baselineEnvironment}=await import('../scripts/run-test-baseline.mjs');
  const scratch=fs.mkdtempSync(path.join(root,'startup-'));const env={...baselineEnvironment(scratch),NODE_ENV:'production',PORT:'0',CLAIMTRACE_DURABLE_DB_URL:url};
  fs.mkdirSync(path.join(scratch,'data'));const sentinel=path.join(scratch,'data','identity.json');fs.writeFileSync(sentinel,'KEEP_SYNTHETIC_IDENTITY');
  const child=spawn(process.execPath,['--import','tsx','server.ts'],{env,stdio:['ignore','pipe','pipe']});let output='';child.stdout.on('data',b=>{output+=b;});child.stderr.on('data',b=>{output+=b;});let timedOut=false;
  const timer=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},20000);
  const code=await new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);}).finally(()=>clearTimeout(timer));
  assert.equal(timedOut,false);assert.equal(code,1);assert.match(output,/configured mirror step=tls; local fallback refused/);assert(!output.includes('NOT_A_REAL_PASSWORD'));assert(!output.includes('postgresql://'));assert(!output.includes('127.0.0.1'));assert(!output.includes('Running on http'));assert.equal(fs.readFileSync(sentinel,'utf8'),'KEEP_SYNTHETIC_IDENTITY');
}));
