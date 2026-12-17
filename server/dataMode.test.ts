// The data-mode switch: sample data by default, the insurer's own data when the server is secured,
// and nothing else. A typo never falls back to a mode nobody chose; no secret is ever echoed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertDataModeStartable, dataMode, insurerData, insurerModeProblems, syntheticData } from './dataMode';
import { assertEvaluationRelease } from './releasePolicy';

const SECRET = 'Synthetic-Zq8xR2mL5vT9kP3wN7hJ4bF6cY1dG0sA';
const SAFE = { CLAIMTRACE_DATA_MODE: 'insurer', DATABASE_URL: 'postgres://ct:pw@db.example.invalid:5432/ct?sslmode=verify-full', NAHASHIELD_LOGIN: 'on', NAHASHIELD_AUTH_SECRET: SECRET, NODE_ENV: 'production', NAHASHIELD_DATA_DIR: '/var/data' };

test('sample data is the default; insurer is chosen explicitly; anything else stops the server', () => {
  assert.equal(dataMode({}), 'synthetic');
  assert.equal(dataMode({ CLAIMTRACE_DATA_MODE: ' Synthetic ' }), 'synthetic');
  assert.equal(dataMode({ CLAIMTRACE_DATA_MODE: 'INSURER' }), 'insurer');
  for (const bad of ['live', 'pilot', 'production', 'pseudonymised', 'insurrer', 'real']) {
    assert.throws(() => dataMode({ CLAIMTRACE_DATA_MODE: bad }), /DATA_MODE_INVALID/, bad);
    assert.throws(() => assertDataModeStartable({ ...SAFE, CLAIMTRACE_DATA_MODE: bad }), /DATA_MODE_INVALID/, bad);
    assert.throws(() => assertEvaluationRelease({ ...SAFE, CLAIMTRACE_DATA_MODE: bad }), /LIVE_DATA_RELEASE_BLOCKED/, bad);
    assert.equal(insurerData({ CLAIMTRACE_DATA_MODE: bad }), false, 'an invalid mode is never insurer data');
    assert.equal(syntheticData({ CLAIMTRACE_DATA_MODE: bad }), false, 'an invalid mode is never sample data');
  }
});

test('insurer data starts when every security setting is in place', () => {
  assert.deepEqual(insurerModeProblems(SAFE), []);
  assert.equal(assertDataModeStartable(SAFE), 'insurer');
  assert.doesNotThrow(() => assertEvaluationRelease(SAFE));
  assert.equal(insurerData(SAFE), true);
  assert.equal(syntheticData(SAFE), false);
});

test('insurer data refuses to start for each missing security setting, naming it', () => {
  const cases: Array<[string, Record<string, string | undefined>, RegExp]> = [
    ['no database', { DATABASE_URL: undefined }, /DATABASE_URL is not set/],
    ['local dev database', { CLAIMTRACE_DEV_PGLITE_DIR: '/tmp/pg' }, /CLAIMTRACE_DEV_PGLITE_DIR/],
    ['sign-in off', { NAHASHIELD_LOGIN: 'off' }, /Sign-in is off/],
    ['no secret', { NAHASHIELD_AUTH_SECRET: undefined }, /NAHASHIELD_AUTH_SECRET is missing or weak/],
    ['short secret', { NAHASHIELD_AUTH_SECRET: 'Synthetic-short' }, /NAHASHIELD_AUTH_SECRET/],
    ['weak prefix', { NAHASHIELD_AUTH_SECRET: 'changeme' + SECRET }, /NAHASHIELD_AUTH_SECRET/],
    ['repeated characters', { NAHASHIELD_AUTH_SECRET: 'ab'.repeat(20) }, /NAHASHIELD_AUTH_SECRET/],
    ['development build', { NODE_ENV: 'development' }, /NODE_ENV is not production/],
    ['sample accounts on', { NAHASHIELD_SAMPLE_ROLES: 'on' }, /NAHASHIELD_SAMPLE_ROLES=on/],
    ['no data folder (no persistent disk)', { NAHASHIELD_DATA_DIR: undefined }, /NAHASHIELD_DATA_DIR is not set/],
    ['relative data folder', { NAHASHIELD_DATA_DIR: '.data' }, /NAHASHIELD_DATA_DIR is not set to an absolute path/],
  ];
  for (const [name, change, problem] of cases) {
    const env = { ...SAFE, ...change } as NodeJS.ProcessEnv;
    for (const k of Object.keys(change)) if (change[k] === undefined) delete env[k];
    assert.equal(insurerModeProblems(env).length, 1, name);
    assert.throws(() => assertDataModeStartable(env), (e: Error) => /^INSURER_MODE_NOT_SAFE: /.test(e.message) && problem.test(e.message), name);
    assert.throws(() => assertEvaluationRelease(env), /INSURER_MODE_NOT_SAFE/, name);
  }
  // Several problems at once are all listed in one message, so the operator fixes them in one go.
  assert.equal(insurerModeProblems({ CLAIMTRACE_DATA_MODE: 'insurer' }).length >= 4, true);
});

test('the start-up message never echoes the secret or the database password', () => {
  const env = { ...SAFE, NODE_ENV: 'development', NAHASHIELD_AUTH_SECRET: 'changeme-' + SECRET };
  let message = '';
  try { assertDataModeStartable(env); } catch (e) { message = (e as Error).message; }
  assert.match(message, /INSURER_MODE_NOT_SAFE/);
  assert.equal(message.includes(SECRET), false);
  assert.equal(message.includes('pw@'), false);
});

test('sample-data servers need none of the insurer settings (the hosted sample keeps working)', () => {
  assert.equal(assertDataModeStartable({}), 'synthetic');
  assert.doesNotThrow(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: 'synthetic' }));
});

// PR #93 review, 15 Dec 2026: render.insurer.yaml and the shipping checklist said insurer mode refuses an
// unverified database link, but no start-up check looked at sslmode. A DATABASE_URL with none passed.
test('insurer data refuses any database link that does not verify the certificate, naming the fix', () => {
  const CA = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
  const url = (q: string) => `postgres://ct:pw-NOT-ECHOED@db.example.invalid:5432/ct${q}`;
  for (const [q, said] of [['', 'has no sslmode setting'], ['?sslmode=require', 'uses sslmode=require'], ['?sslmode=prefer', 'uses sslmode=prefer'], ['?sslmode=disable', 'uses sslmode=disable'], ['?sslmode=allow', 'uses sslmode=allow'], ['?sslmode=no-verify', 'uses sslmode=no-verify']] as const) {
    const problems = insurerModeProblems({ ...SAFE, DATABASE_URL: url(q) });
    assert.equal(problems.length, 1, q || 'no sslmode');
    assert.equal(problems[0], `DATABASE_URL ${said}, so the database's certificate is not checked: change DATABASE_URL to end with ?sslmode=verify-full, or paste your database CA certificate into CLAIMTRACE_CORE_DB_CA_PEM and use ?sslmode=verify-ca.`);
    assert.doesNotMatch(problems[0], /pw-NOT-ECHOED|db\.example/);
    assert.throws(() => assertDataModeStartable({ ...SAFE, DATABASE_URL: url(q) }), /INSURER_MODE_NOT_SAFE: DATABASE_URL/);
  }
  assert.deepEqual(insurerModeProblems({ ...SAFE, DATABASE_URL: url('?sslmode=verify-full') }), []);
  assert.deepEqual(insurerModeProblems({ ...SAFE, DATABASE_URL: url('?sslmode=verify-ca'), CLAIMTRACE_CORE_DB_CA_PEM: CA }), []);
  assert.match(insurerModeProblems({ ...SAFE, DATABASE_URL: url('?sslmode=verify-ca') })[0], /verify-ca but CLAIMTRACE_CORE_DB_CA_PEM is empty/);
  assert.match(insurerModeProblems({ ...SAFE, DATABASE_URL: 'not a url' })[0], /not a valid PostgreSQL address/);
  // Sample-data servers are unaffected.
  assert.doesNotThrow(() => assertDataModeStartable({ DATABASE_URL: url('') }));
});
