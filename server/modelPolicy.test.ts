import test from 'node:test';
import assert from 'node:assert/strict';
import { modelMode, assertSyntheticExternalAllowed, approvedEndpointReply } from './modelPolicy';
import { assertEvaluationRelease } from './releasePolicy';

test('safe default and only explicit local SDK opt-in; retired cloud modes cannot be enabled', () => {
  assert.equal(modelMode({}), 'rules_only');
  assert.equal(modelMode({ CLAIMTRACE_MODEL_MODE: 'local_sdk' }), 'local_sdk');
  for (const mode of ['synthetic_external', 'approved_endpoint', 'cloud', 'LOCAL_SDK']) assert.throws(() => modelMode({ CLAIMTRACE_MODEL_MODE: mode }), /MODEL_POLICY_BLOCKED/);
});
test('legacy exported helpers cannot emit network even with former approvals and keys', async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls++; throw Error('must not call'); };
  const env = { CLAIMTRACE_MODEL_MODE: 'approved_endpoint', CLAIMTRACE_APPROVED_MODEL_URL: 'https://model.example.invalid/v1/chat/completions', CLAIMTRACE_APPROVED_MODEL_ORIGINS: 'https://model.example.invalid', CLAIMTRACE_APPROVED_MODEL_NAME: 'operator-choice', CLAIMTRACE_MODEL_APPROVAL_REF: 'SYN-APPROVAL', CLAIMTRACE_SYNTHETIC_EXTERNAL_ACK: 'synthetic-data-only' };
  for (const prompt of ['SYN-CASE', 'fictional medical history', 'person@example.invalid']) {
    assert.throws(() => assertSyntheticExternalAllowed(prompt, env), /LEGACY_CLOUD_DISABLED/);
    await assert.rejects(approvedEndpointReply(prompt, fetcher, env), /LEGACY_CLOUD_DISABLED/);
  }
  assert.equal(calls, 0);
});
test('release gate cannot be bypassed by setting an approval string', () => {
  assert.doesNotThrow(() => assertEvaluationRelease({}));
  for (const mode of ['live', 'unknown']) assert.throws(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: mode, CLAIMTRACE_MODEL_APPROVAL_REF: 'not-a-certificate' }), /LIVE_DATA_RELEASE_BLOCKED/);
  // Insurer data: an approval string opens nothing; only the server's own security settings do.
  assert.throws(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: 'insurer', CLAIMTRACE_MODEL_APPROVAL_REF: 'not-a-certificate' }), /INSURER_MODE_NOT_SAFE/);
  assert.doesNotThrow(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: 'insurer', DATABASE_URL: 'postgres://ct:pw@db.example.invalid:5432/ct?sslmode=verify-full', NAHASHIELD_LOGIN: 'on', NAHASHIELD_AUTH_SECRET: 'Synthetic-Zq8xR2mL5vT9kP3wN7hJ4bF6cY1dG0sA', NODE_ENV: 'production', NAHASHIELD_DATA_DIR: '/var/data' }));
});
