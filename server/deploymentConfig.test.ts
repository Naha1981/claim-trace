import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { deploymentProblems, assertDeploymentConfig, protectedDeployment } from './deploymentConfig';

const account = { user_id: 'usr_synthetic', email: 'synthetic@insurer.co.za', tenant_id: 'ten_synthetic', role: 'insurer_admin', password_hash: 'scrypt:16384:' + '1'.repeat(32) + ':' + '2'.repeat(64) };
function valid(): NodeJS.ProcessEnv {
  return { NAHASHIELD_DEPLOYMENT: 'staging', NODE_ENV: 'production', NAHASHIELD_LOGIN: 'on', NAHASHIELD_AUTH_SECRET: 'a'.repeat(64), NAHASHIELD_DATA_DIR: '/var/lib/claimtrace-staging', NAHASHIELD_REGION: 'af-south-1', APP_URL: 'https://staging.insurer.co.za', DATABASE_URL: 'postgresql://synthetic@db.internal/synthetic', NAHASHIELD_USERS_JSON: JSON.stringify([account]) };
}

test('evaluation remains explicit and backward compatible; unknown deployment fails closed', () => {
  assert.deepEqual(deploymentProblems({}), []);
  assert.equal(assertDeploymentConfig({}), 'evaluation');
  assert.equal(protectedDeployment({}), false);
  assert.throws(() => assertDeploymentConfig({ NAHASHIELD_DEPLOYMENT: 'prod' }), /Unknown/);
});

test('staging and production accept complete configuration without granting live approval', () => {
  for (const mode of ['staging', 'production']) {
    const env = { ...valid(), NAHASHIELD_DEPLOYMENT: mode };
    assert.deepEqual(deploymentProblems(env), []);
    assert.equal(assertDeploymentConfig(env), mode);
    assert.equal(protectedDeployment(env), true);
  }
});

test('protected deployments reject insecure runtime, secrets, data paths, regions and bootstrap bypass', () => {
  for (const patch of [{ NODE_ENV: 'development' }, { NAHASHIELD_LOGIN: 'off' }, { NAHASHIELD_AUTH_SECRET: 'short' }, { NAHASHIELD_ACCESS_CODE: 'synthetic' }, { NAHASHIELD_DATA_DIR: './data' }, { NAHASHIELD_REGION: 'eu-west-1' }]) {
    assert(deploymentProblems({ ...valid(), ...patch }).length > 0, JSON.stringify(Object.keys(patch)));
  }
});

test('dedicated HTTPS origins cannot replace public evaluation or use placeholders', () => {
  for (const APP_URL of ['http://staging.insurer.co.za', 'https://claimtrace.nahalabs.co.za', 'https://localhost', 'https://REPLACE-WITH-APPROVED-STAGING-HOST', 'https://staging.example.com', 'https://host.invalid', 'https://staging.insurer.co.za/path', 'https://user:secret@staging.insurer.co.za', 'https://staging.insurer.co.za?secret=1']) {
    const problems = deploymentProblems({ ...valid(), APP_URL });
    assert(problems.length > 0, APP_URL);
    assert(!problems.join().includes('secret=1'));
  }
});

test('protected database URLs require PostgreSQL and refuse certificate-check overrides', () => {
  for (const DATABASE_URL of ['', 'sqlite:///data.db', 'postgresql://db.internal/synthetic?sslmode=disable', 'postgresql://db.internal/synthetic?sslcert=synthetic', 'postgresql://db.internal/synthetic?SSLMode=no-verify']) {
    assert(deploymentProblems({ ...valid(), DATABASE_URL }).length > 0);
  }
});

test('account roster is complete, hashed, unique, valid and has a named administrator', () => {
  for (const users of [[], [null], [account, null], [account, account], [{ ...account, password: 'plaintext' }], [{ ...account, password_hash: 'bad' }], [{ ...account, role: 'superuser' }], [{ ...account, role: 'finance' }], [{ ...account, email: 123 }], [{ ...account, tenant_id: '../other' }], [{ ...account, email: 'invalid' }]]) {
    assert(deploymentProblems({ ...valid(), NAHASHIELD_USERS_JSON: JSON.stringify(users) }).length > 0);
  }
  assert(deploymentProblems({ ...valid(), NAHASHIELD_USERS_JSON: '{invalid' }).length > 0);
});


test('service preflight refuses an EnvironmentFile downgrade or wrong instance', () => {
  const run = (mode: string, expected: string) => spawnSync(process.execPath, ['--import', 'tsx', 'scripts/deployment-preflight.ts', expected], { encoding: 'utf8', env: { ...process.env, ...valid(), NAHASHIELD_DEPLOYMENT: mode } });
  assert.equal(run('staging', 'staging').status, 0);
  for (const [mode, expected] of [['evaluation', 'staging'], ['production', 'staging'], ['evaluation', 'unknown']]) {
    assert.notEqual(run(mode, expected).status, 0);
  }
});

test('unsafe protected server startup exits before creating a data root or leaking values', () => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'claimtrace-startup-test-'));
  const data = path.join(root, 'must-not-be-created');
  try {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'server.ts'], { encoding: 'utf8', timeout: 15000, env: { ...process.env, ...valid(), NAHASHIELD_DATA_DIR: data, NAHASHIELD_AUTH_SECRET: 'SYNTHETIC-DO-NOT-ECHO', NAHASHIELD_LOGIN: 'off' } });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Deployment configuration refused/);
    assert(!result.stderr.includes('SYNTHETIC-DO-NOT-ECHO'));
    assert.equal(fs.existsSync(data), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
