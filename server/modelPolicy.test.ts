import test from 'node:test';
import assert from 'node:assert/strict';
import { modelMode, assertSyntheticExternalAllowed, approvedEndpointReply } from './modelPolicy';
import { assertEvaluationRelease } from './releasePolicy';
const synthetic = { CLAIMTRACE_MODEL_MODE: 'synthetic_external', CLAIMTRACE_SYNTHETIC_EXTERNAL_ACK: 'synthetic-data-only' };
test('model egress defaults to blocked and screens actual complete prompts', () => {
  assert.equal(modelMode({}), 'rules_only');
  assert.throws(() => assertSyntheticExternalAllowed('SYN-CASE', {}), /BLOCKED/);
  assert.throws(() => assertSyntheticExternalAllowed('SYN-CASE', { CLAIMTRACE_MODEL_MODE: 'synthetic_external' }), /BLOCKED/);
  assert.throws(() => assertSyntheticExternalAllowed('SYN-CASE', { ...synthetic, CLAIMTRACE_DATA_MODE: 'insurer' }), /BLOCKED/);
  for (const value of ['8001015009087', 'person@example.invalid', '082-123-4567', '12345678']) assert.throws(() => assertSyntheticExternalAllowed(`history: ${value}`, synthetic), /INPUT_BLOCKED/);
  assert.doesNotThrow(() => assertSyntheticExternalAllowed('Fictional SYN-CASE. No identities supplied.', synthetic));
});
test('approved endpoint requires explicit origin, model, approval, TLS and refuses redirects', async () => {
  let calls = 0;
  const fetcher = (async (url: string, init: RequestInit) => { calls++; assert.equal(url, 'https://model.example.invalid/v1/chat/completions'); assert.equal(init.redirect, 'error'); return new Response(JSON.stringify({ choices: [{ message: { content: 'Unverified draft. Human checks required.' } }] })); }) as typeof fetch;
  const env = { CLAIMTRACE_MODEL_MODE: 'approved_endpoint', CLAIMTRACE_APPROVED_MODEL_URL: 'https://model.example.invalid/v1/chat/completions', CLAIMTRACE_APPROVED_MODEL_ORIGINS: 'https://model.example.invalid', CLAIMTRACE_APPROVED_MODEL_NAME: 'operator-choice', CLAIMTRACE_MODEL_APPROVAL_REF: 'SYN-APPROVAL' };
  for (const invalid of [{ CLAIMTRACE_APPROVED_MODEL_ORIGINS: '' }, { CLAIMTRACE_MODEL_APPROVAL_REF: '' }, { CLAIMTRACE_APPROVED_MODEL_URL: 'https://other.example.invalid/v1' }, { CLAIMTRACE_APPROVED_MODEL_URL: 'http://model.example.invalid/v1' }, { CLAIMTRACE_APPROVED_MODEL_URL: 'https://model.example.invalid/v1?token=bad' }]) await assert.rejects(approvedEndpointReply('Synthetic case', fetcher, { ...env, ...invalid }));
  assert.equal(calls, 0); assert.equal((await approvedEndpointReply('Synthetic case', fetcher, env)).provider, 'Operator-approved endpoint'); assert.equal(calls, 1);
});
test('release gate cannot be bypassed by setting an approval string', () => {
  assert.doesNotThrow(() => assertEvaluationRelease({}));
  for (const mode of ['insurer', 'live', 'unknown']) assert.throws(() => assertEvaluationRelease({ CLAIMTRACE_DATA_MODE: mode, CLAIMTRACE_MODEL_APPROVAL_REF: 'not-a-certificate' }), /LIVE_DATA_RELEASE_BLOCKED/);
});
