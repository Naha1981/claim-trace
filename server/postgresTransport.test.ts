import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { NahaShieldStore } from './store';
import { restoreDurableFiles, resetDurableMirrorForTest, durableStatus } from './durableMirror';

const syntheticUrl = 'postgresql://synthetic:NOT_A_REAL_PASSWORD@localhost:5432/synthetic';
function env(key: string, value: string) { const before = process.env[key]; process.env[key] = value; return () => { if (before === undefined) delete process.env[key]; else process.env[key] = before; }; }

test('configured core database failure refuses local fallback and closes the failed pool', async t => {
  const restore = [env('DATABASE_URL', syntheticUrl), env('NODE_ENV', 'production')];
  let closed = 0; let options: any;
  t.mock.method(Pool.prototype, 'query', function (this: Pool) { options = this.options; throw Error('SYNTHETIC_DRIVER_ERROR_WITH_SECRET'); });
  t.mock.method(Pool.prototype, 'end', async () => { closed++; });
  const warnings: unknown[][] = []; t.mock.method(console, 'warn', (...args: unknown[]) => { warnings.push(args); });
  try {
    await assert.rejects(new NahaShieldStore().init(), /POSTGRES_STARTUP_FAILED/);
    assert.equal(closed, 1);
    assert.equal(options.ssl.rejectUnauthorized, true);
    assert.equal(JSON.stringify(warnings).includes('SYNTHETIC_DRIVER_ERROR_WITH_SECRET'), false);
  } finally { restore.reverse().forEach(f => f()); }
});

test('legacy mirror uses verified TLS before its first query and stays disconnected on failure', async t => {
  const restore = env('CLAIMTRACE_DURABLE_DB_URL', syntheticUrl); resetDurableMirrorForTest();
  let options: any; let closed = 0;
  t.mock.method(Pool.prototype, 'connect', async function (this: Pool) { options = this.options; throw Error('synthetic unavailable'); });
  t.mock.method(Pool.prototype, 'end', async () => { closed++; });
  try {
    await assert.rejects(restoreDurableFiles(), /synthetic unavailable/);
    assert.equal(options.ssl.rejectUnauthorized, true);
    assert.equal(closed, 1);
    assert.equal(durableStatus().connected, false);
  } finally { restore(); resetDurableMirrorForTest(); }
});

// Import the shared builder directly to exercise URL override rejection without
// letting pg parse attacker-controlled sslrootcert/key/host query parameters.
const { verifiedPostgresConfig } = await import('./postgresTransport');

test('verified config pins transport and explicit connection fields without reparse', () => {
  const config = verifiedPostgresConfig('postgresql://some%40user:p%40ss%3Aword@localhost:5433/synthetic%20db?sslmode=verify-full');
  assert.equal(config.host, 'localhost'); assert.equal(config.port, 5433);
  assert.equal(config.user, 'some@user'); assert.equal(config.password, 'p@ss:word'); assert.equal(config.database, 'synthetic db');
  assert.equal(config.connectionString, undefined);
  assert.equal((config.ssl as any).rejectUnauthorized, true);
  assert.equal((config.ssl as any).minVersion, 'TLSv1.2');
  assert.equal(typeof (config.ssl as any).checkServerIdentity, 'function');
  assert.equal(config.sslnegotiation, 'postgres');
  assert.equal(config.connectionTimeoutMillis, 10000); assert.equal(config.query_timeout, 15000);
});

for (const query of ['sslmode=disable', 'sslmode=no-verify', 'sslmode=require', 'sslmode=verify-ca', 'ssl=0', 'ssl=no-verify', 'sslrootcert=/not/read', 'sslcert=/not/read', 'sslkey=/not/read', 'host=other.invalid', 'port=1234', 'uselibpqcompat=true', 'sslmode=verify-full&sslmode=disable', '%73slmode=disable', 'SSLMode=verify-full', 'sslnegotiation=direct']) {
  test(`URL override refused before driver parsing: ${query.split('=')[0]}/${query.length}`, () => {
    assert.throws(() => verifiedPostgresConfig(`${syntheticUrl}?${query}`), /POSTGRES_CONFIG_INVALID/);
  });
}

for (const url of [undefined, '', 'not-a-url', 'postgresql:///synthetic', 'postgresql://localhost/synthetic', 'postgresql://user@localhost/synthetic', 'postgresql://u:p@localhost', 'postgresql://u:p@localhost/a/b', 'postgresql://u:p@localhost:0/db', 'https://u:p@localhost/db', `${syntheticUrl}#fragment`, `${syntheticUrl} `, 'postgresql://u:%00@localhost/db']) {
  test(`invalid/incomplete connection config is redacted (${String(url).length})`, () => {
    assert.throws(() => verifiedPostgresConfig(url), error => {
      assert(error instanceof Error); assert.match(error.message, /POSTGRES_CONFIG_INVALID/);
      assert.equal(error.message.includes('NOT_A_REAL_PASSWORD'), false);
      assert.equal(error.message.includes('localhost'), false);
      return true;
    });
  });
}

test('CA input must be explicit valid certificate PEM, never a file path or private key', () => {
  for (const ca of ['', '/not/read', '-----BEGIN PRIVATE KEY-----\nnot-real\n-----END PRIVATE KEY-----', '-----BEGIN CERTIFICATE-----\nbad\n-----END CERTIFICATE-----']) assert.throws(() => verifiedPostgresConfig(syntheticUrl, ca), /POSTGRES_CONFIG_INVALID/);
});
