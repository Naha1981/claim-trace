import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import { Client } from 'pg';
import { verifiedPostgresConfig } from './postgresTransport';

// Ephemeral, TEST-ONLY certificates. No external endpoint, provider or real DB.
// OpenSSL is required (also installed on the configured Ubuntu CI runner).
let root: string;
const certs: Record<string, { key: Buffer; cert: Buffer }> = {};
before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-postgres-tls-'));
  for (const kind of ['valid', 'wrong-host', 'expired']) {
    const key = path.join(root, `${kind}.key`), csr = path.join(root, `${kind}.csr`), cert = path.join(root, `${kind}.pem`), ext = path.join(root, `${kind}.ext`);
    const san = kind === 'wrong-host' ? 'DNS:wrong.example.invalid' : 'IP:127.0.0.1,DNS:localhost';
    fs.writeFileSync(ext, `subjectAltName=${san}\nbasicConstraints=critical,CA:TRUE\n`);
    execFileSync('openssl', ['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-keyout', key, '-out', csr, '-subj', '/CN=Synthetic TLS test only'], { stdio: 'pipe' });
    execFileSync('openssl', ['x509', '-req', '-in', csr, '-signkey', key, '-out', cert, '-days', kind === 'expired' ? '-1' : '1', '-extfile', ext], { stdio: 'pipe' });
    certs[kind] = { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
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
  const client = new Client(verifiedPostgresConfig(url, certs.valid.cert.toString()));
  try { await client.connect(); assert.equal(starts(), 1); } finally { await client.end(); }
}));

for (const [kind, trust, pattern] of [
  ['valid', false, /self.signed|unable to verify/i],
  ['wrong-host', true, /IP.*not in|altname|certificate.*name/i],
  ['expired', true, /expired/i],
] as const) {
  test(`actual pg client rejects ${kind}/${trust ? 'trusted CA' : 'untrusted CA'} before startup payload`, () => endpoint(kind, async (url, starts) => {
    const client = new Client(verifiedPostgresConfig(url, trust ? certs[kind].cert.toString() : undefined));
    try { await assert.rejects(client.connect(), pattern); assert.equal(starts(), 0); } finally { await client.end(); }
  }));
}

test('actual pg client refuses plaintext-only endpoint without downgrade', () => endpoint('valid', async (url, starts) => {
  const client = new Client(verifiedPostgresConfig(url, certs.valid.cert.toString()));
  try { await assert.rejects(client.connect(), /does not support SSL/); assert.equal(starts(), 0); } finally { await client.end(); }
}, true));

test('ambient insecure PGSSLMODE cannot disable explicit verification', () => endpoint('valid', async (url, starts) => {
  const previous = process.env.PGSSLMODE; process.env.PGSSLMODE = 'no-verify';
  const client = new Client(verifiedPostgresConfig(url));
  try { await assert.rejects(client.connect(), /self.signed|unable to verify/i); assert.equal(starts(), 0); }
  finally { await client.end(); if (previous === undefined) delete process.env.PGSSLMODE; else process.env.PGSSLMODE = previous; }
}));
