import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { assertEvaluationRelease } from '../../server/releasePolicy';

const baseline = () => JSON.parse(fs.readFileSync('docs/delivery/baseline.json', 'utf8'));
const checks = () => JSON.parse(fs.readFileSync('docs/delivery/baseline-checks.json', 'utf8'));

test('delivery baseline preserves supplied programme provenance and names unresolved production authority', () => {
  const record = baseline();
  assert.equal(record.schema_version, 1);
  assert.equal(record.prompt, 1);
  assert.match(record.source_commit, /^[a-f0-9]{40}$/);
  assert.equal(record.repository, 'Naha1981/claim-trace');
  assert.equal(record.production_changes, false);
  assert.equal(record.production_routing_verified, false);
  assert.equal(record.known_good_production_commit, null);
  assert.equal(record.programme.next_prompt_started, false);
  const bytes = fs.readFileSync(record.programme.path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), record.programme.sha256);
  assert(record.blockers.length > 0);
  assert.equal(record.status, 'BLOCKED');
});

test('delivery evidence never counts skipped, unexecuted or diagnostic-only checks as complete passes', () => {
  const record = checks();
  assert.equal(record.source_commit, baseline().source_commit);
  assert(Array.isArray(record.checks) && record.checks.length > 5);
  for (const check of record.checks) {
    assert.equal(typeof check.command, 'string');
    assert(check.command.length > 0);
    assert(['PASS', 'FAIL', 'PARTIAL', 'BLOCKED', 'NOT_RUN'].includes(check.status));
    if (check.status === 'PASS') {
      assert.equal(check.exit_code, 0);
      assert.equal(check.skipped || 0, 0);
      assert.equal(check.not_run || 0, 0);
    }
    if (check.exit_code === null) assert(['BLOCKED', 'NOT_RUN'].includes(check.status));
  }
  const ordinaryInstall = record.checks.find((check: any) => check.id === 'normal-install');
  assert.equal(ordinaryInstall.status, 'FAIL');
  assert.notEqual(ordinaryInstall.exit_code, 0);
  assert.equal(record.clean_install_verified, false);
});

test('baseline documentation cannot authorise insurer data mode; only the server\'s own security settings can', () => {
  assert.equal(baseline().release_guard.changed, false, 'the baseline record itself changed nothing');
  assert.doesNotThrow(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: 'synthetic' }));
  for (const mode of ['live', 'production']) {
    assert.throws(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: mode, CLAIMTRACE_MODEL_APPROVAL_REF: 'SYN-NOT-A-RELEASE' }), /LIVE_DATA_RELEASE_BLOCKED/);
  }
  // An approval string opens nothing; insurer data starts only with the controls in server/dataMode.ts.
  assert.throws(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: 'insurer', CLAIMTRACE_MODEL_APPROVAL_REF: 'SYN-NOT-A-RELEASE' }), /INSURER_MODE_NOT_SAFE/);
  assert.doesNotThrow(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: 'insurer', DATABASE_URL: 'postgres://ct:pw@db.example.invalid:5432/ct?sslmode=verify-full', NAHASHIELD_LOGIN: 'on', NAHASHIELD_AUTH_SECRET: 'Synthetic-Zq8xR2mL5vT9kP3wN7hJ4bF6cY1dG0sA', NODE_ENV: 'production', NAHASHIELD_DATA_DIR: '/var/data' }));
});
