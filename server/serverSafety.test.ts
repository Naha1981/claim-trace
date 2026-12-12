import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { Pool } from 'pg';
import { loginRequired, assertLoginForRealData } from './loginPolicy';
import { healthProblem } from './healthCheck';
import { survivePoolErrors } from './pgPoolErrors';

const env = (v: Record<string, string>) => v as unknown as NodeJS.ProcessEnv;

test('sign-in: on by default in production, off only when asked', () => {
  assert.equal(loginRequired(env({ NODE_ENV: 'production' })), true, 'a deploy that forgets the setting is closed');
  assert.equal(loginRequired(env({ NODE_ENV: 'production', NAHASHIELD_LOGIN: 'on' })), true);
  assert.equal(loginRequired(env({ NODE_ENV: 'production', NAHASHIELD_LOGIN: ' ON ' })), true);
  assert.equal(loginRequired(env({ NODE_ENV: 'production', NAHASHIELD_LOGIN: 'off' })), false);
  assert.equal(loginRequired(env({ NODE_ENV: 'production', NAHASHIELD_LOGIN: 'maybe' })), true, 'an unclear value stays closed in production');
  assert.equal(loginRequired(env({ NAHASHIELD_LOGIN: 'on' })), true);
  assert.equal(loginRequired(env({})), false, 'a developer machine without the setting is open');
});

test('sign-in cannot be switched off for anything but synthetic data', () => {
  assert.doesNotThrow(() => assertLoginForRealData(env({ NAHASHIELD_LOGIN: 'off' })));
  assert.doesNotThrow(() => assertLoginForRealData(env({ NAHASHIELD_LOGIN: 'off', CLAIMTRACE_DATA_MODE: 'synthetic' })));
  assert.throws(() => assertLoginForRealData(env({ NAHASHIELD_LOGIN: 'off', CLAIMTRACE_DATA_MODE: 'pseudonymised' })), /LOGIN_REQUIRED_FOR_REAL_DATA/);
  assert.throws(() => assertLoginForRealData(env({ CLAIMTRACE_DATA_MODE: 'live' })), /LOGIN_REQUIRED_FOR_REAL_DATA/, 'unset outside production is still refused for real data');
  assert.doesNotThrow(() => assertLoginForRealData(env({ CLAIMTRACE_DATA_MODE: 'live', NODE_ENV: 'production' })));
});

const fine = { attached: true, healthy: true, conflict: false };

test('health: ok when the database answers and saved state is written', async () => {
  assert.equal(await healthProblem({ ping: async () => 1, saved: fine }), null);
  assert.equal(await healthProblem({ saved: { attached: false, healthy: true, conflict: false } }), null, 'no database: nothing to ping');
});

test('health: unavailable when the database fails or does not answer in time', async () => {
  assert.match(String(await healthProblem({ ping: async () => { throw Error('ECONNREFUSED 10.0.0.1:5432'); }, saved: fine })), /database is not answering/);
  const started = Date.now();
  const hung = await healthProblem({ ping: () => new Promise(() => {}), saved: fine, timeoutMs: 50 });
  assert.match(String(hung), /database is not answering/);
  assert.ok(Date.now() - started < 2000, 'a hung database does not hang the health check');
  assert.doesNotMatch(String(hung), /ECONN|5432|10\.0\.0/, 'no connection details leak');
});

test('health: unavailable when saved state is failing or another server wrote it', async () => {
  assert.match(String(await healthProblem({ ping: async () => 1, saved: { attached: true, healthy: false, conflict: false } })), /not yet saved/);
  assert.match(String(await healthProblem({ ping: async () => 1, saved: { attached: true, healthy: false, conflict: true } })), /Another server/);
});

test('a database restart does not crash the server', () => {
  const warn = console.warn; const lines: string[] = [];
  console.warn = (m: string) => { lines.push(m); };
  try {
    const bare = new EventEmitter();
    assert.throws(() => bare.emit('error', Object.assign(Error('terminating connection due to administrator command'), { code: '57P01' })), 'without the guard, Node treats it as a crash');
    const pool = survivePoolErrors(new EventEmitter() as unknown as Pool, 'test pool');
    assert.doesNotThrow(() => pool.emit('error', Object.assign(Error('terminating connection due to administrator command host=db.internal'), { code: '57P01' })));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /57P01/);
    assert.doesNotMatch(lines[0], /db\.internal/, 'the log line carries no connection details');
  } finally { console.warn = warn; }
});
