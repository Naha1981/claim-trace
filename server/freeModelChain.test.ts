import test from 'node:test';
import assert from 'node:assert/strict';
import { runFreeModelChain, holdClaimAffectingModelReply } from './freeModelChain';
import { withIntelligenceScope, type IntelligenceScope } from './localIntelligence';
const env = { CLAIMTRACE_MODEL_MODE: 'local_sdk', CLAIMTRACE_LOCAL_MODEL_URL: 'http://127.0.0.1:8081/v1/chat/completions', CLAIMTRACE_LOCAL_MODEL_NAME: 'synthetic-fixture', CLAIMTRACE_LOCAL_MODEL_APPROVAL_REF: 'SYN-REVIEW' };
const scope: IntelligenceScope = { workspace: 'synthetic-only', actor: { userId: 'SYN-USER', role: 'head_of_forensics' }, assertCurrent() {}, async appendAudit() {} };
async function environment(run: () => Promise<void>) { const old = { ...process.env }; Object.assign(process.env, env); delete process.env.CLAIMTRACE_DATA_MODE; try { await run(); } finally { process.env = old; } }

test('compatibility facade returns exactly the existing keys through actual SDK, not legacy callback', () => environment(async () => {
  let calls = 0;
  const reply = await withIntelligenceScope(scope, () => runFreeModelChain('fictional draft', async () => { calls++; return Response.json({ model: env.CLAIMTRACE_LOCAL_MODEL_NAME, choices: [{ message: { content: 'Unapproved fictional draft.' } }] }); }, async () => { throw Error('cloud fallback must not run'); }));
  assert.deepEqual(Object.keys(reply).sort(), ['attempts', 'model', 'provider', 'text']); assert.equal(calls, 1); assert.deepEqual(reply.attempts, []); assert.equal(reply.text, 'Unapproved fictional draft.'); assert.match(reply.provider, /NahaLabs SDK/);
}));
test('old cloud modes and safe default never invoke transport or legacy fallback', () => environment(async () => {
  let calls = 0; const forbidden = async () => { calls++; throw Error('forbidden'); };
  for (const mode of ['rules_only', 'synthetic_external', 'approved_endpoint']) { process.env.CLAIMTRACE_MODEL_MODE = mode; await assert.rejects(runFreeModelChain('fictional', forbidden, forbidden), /MODEL_/); }
  assert.equal(calls, 0);
}));
test('local failure is one attempt with redacted error and no cloud fallback despite keys', () => environment(async () => {
  Object.assign(process.env, { GROQ_API_KEY: 'fixture-not-a-key', OPENROUTER_API_KEY: 'fixture-not-a-key', GEMINI_API_KEY: 'fixture-not-a-key' });
  let calls = 0, cloud = 0;
  await assert.rejects(withIntelligenceScope(scope, () => runFreeModelChain('fictional sensitive input', async () => { calls++; throw Error('sensitive error body'); }, async () => { cloud++; return 'must not return'; })), /^Error: LOCAL_MODEL_UNAVAILABLE_OR_AUDIT_HELD$/);
  assert.equal(calls, 1); assert.equal(cloud, 0);
}));
test('missing authoritative scope fails before network', () => environment(async () => {
  let calls = 0; await assert.rejects(runFreeModelChain('fictional', async () => { calls++; return Response.json({}); }), /SCOPE_REQUIRED/); assert.equal(calls, 0);
}));
test('claim-affecting narrative remains held, not silently treated as reviewed because SDK is wired', async () => {
  await assert.rejects(holdClaimAffectingModelReply('fictional claim'), /EXACT_RESULT_REVIEW_REQUIRED/);
});
