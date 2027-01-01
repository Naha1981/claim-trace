import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { cloudModelConfig, cloudModelStatus, cloudReply } from './cloudIntelligence';
import { withIntelligenceScope, type IntelligenceScope } from './localIntelligence';
import { modelMode } from './modelPolicy';

const KEY = 'Synthetic-ai-key-0123456789abcdef';
const ENV = { CLAIMTRACE_MODEL_MODE: 'cloud_api', CLAIMTRACE_AI_API_URL: 'https://ai.example.invalid/v1/chat/completions', CLAIMTRACE_AI_API_KEY: KEY, CLAIMTRACE_AI_MODEL: 'synthetic-model-1' };

function scope(audits: unknown[]): IntelligenceScope {
  return { workspace: 'ws_test', actor: { role: 'investigator' as never, userId: 'usr_1' }, signedIn: true, assertCurrent() {}, async appendAudit(e) { audits.push(e); } };
}
function reply(text: string, status = 200) {
  return new Response(JSON.stringify({ model: 'synthetic-model-1', choices: [{ message: { content: text } }] }), { status, headers: { 'content-type': 'application/json' } });
}

test('mode: cloud_api is accepted; retired keyless modes stay refused', () => {
  assert.equal(modelMode({ CLAIMTRACE_MODEL_MODE: 'cloud_api' }), 'cloud_api');
  for (const m of ['synthetic_external', 'approved_endpoint', 'cloud']) assert.throws(() => modelMode({ CLAIMTRACE_MODEL_MODE: m }), /MODEL_POLICY_BLOCKED/);
});

test('config: https chat-completions URL, a real key and a model name are required; status never shows the key', () => {
  assert.equal(cloudModelConfig(ENV).host, 'ai.example.invalid');
  for (const bad of [
    { CLAIMTRACE_AI_API_URL: 'http://ai.example.invalid/v1/chat/completions' },
    { CLAIMTRACE_AI_API_URL: 'https://user:pw@ai.example.invalid/v1/chat/completions' },
    { CLAIMTRACE_AI_API_URL: 'https://ai.example.invalid/v1/models' },
    { CLAIMTRACE_AI_API_KEY: 'short' },
    { CLAIMTRACE_AI_MODEL: 'bad model name' },
  ]) assert.throws(() => cloudModelConfig({ ...ENV, ...bad }), /CLOUD_MODEL_CONFIG_REQUIRED/);
  for (const grok of [
    { CLAIMTRACE_AI_API_URL: 'https://api.x.ai/v1/chat/completions', CLAIMTRACE_AI_MODEL: 'grok-2-latest' },
    { CLAIMTRACE_AI_MODEL: 'grok-3' },
    { CLAIMTRACE_AI_MODEL: 'x-ai/grok-2' },
  ]) assert.throws(() => cloudModelConfig({ ...ENV, ...grok }), /CLOUD_MODEL_NON_OPEN_SOURCE_BLOCKED/);
  for (const oss of ['meta-llama/Llama-3.3-70B-Instruct', 'Qwen/Qwen2.5-72B-Instruct', 'mistralai/Mistral-Small-24B-Instruct-2501']) {
    assert.equal(cloudModelConfig({ ...ENV, CLAIMTRACE_AI_MODEL: oss }).model, oss);
  }
  const status = cloudModelStatus(ENV);
  assert.deepEqual(status, { mode: 'cloud_api', configured: true, provider_host: 'ai.example.invalid', model: 'synthetic-model-1' });
  assert.equal(JSON.stringify(status).includes(KEY), false);
  assert.equal(cloudModelStatus({}).configured, false);
});

test('reply: sends the key as Bearer, redacts ID numbers first, audits without prompt or key, returns a labelled draft', async () => {
  const audits: unknown[] = []; let seen: { url?: string; auth?: string; body?: string } = {};
  const fetcher = (async (url: string, init: RequestInit) => { seen = { url, auth: (init.headers as Record<string, string>).authorization, body: String(init.body) }; return reply('Confirmed: two claims share one account.'); }) as unknown as typeof fetch;
  const out = await withIntelligenceScope(scope(audits), () => cloudReply('Check ID 8001015009084 on claim SYN-1 {"deceased_alias":"Jane Citizen","parlour_name":"Eternal Rest"}', fetcher, ENV));
  assert.equal(seen.url, ENV.CLAIMTRACE_AI_API_URL);
  assert.equal(seen.auth, `Bearer ${KEY}`);
  assert.equal(seen.body!.includes('8001015009084'), false, 'the ID number is redacted before it leaves');
  assert.equal(seen.body!.includes('Jane Citizen') || seen.body!.includes('Eternal Rest'), false, 'structured name fields are redacted before it leaves');
  assert.match(out.text, /^Confirmed:/);
  assert.match(out.provider, /ai\.example\.invalid/);
  assert.equal(audits.length, 2);
  const log = JSON.stringify(audits);
  assert.equal(log.includes(KEY), false); assert.equal(log.includes('8001015009084'), false); assert.equal(log.includes('SYN-1'), false);
});

test('reply: no scope, the release gate, a provider error and an empty answer all refuse', async () => {
  const ok = (async () => reply('fine')) as unknown as typeof fetch;
  await assert.rejects(cloudReply('x', ok, ENV), /CLOUD_MODEL_SCOPE_REQUIRED/);
  await assert.rejects(withIntelligenceScope(scope([]), () => cloudReply('x', ok, { ...ENV, CLAIMTRACE_DATA_MODE: 'insurer' })), /INSURER_MODE_NOT_SAFE/, 'insurer data without its security settings');
  await assert.rejects(withIntelligenceScope(scope([]), () => cloudReply('x', ok, { ...ENV, CLAIMTRACE_DATA_MODE: 'live' })), /LIVE_DATA_RELEASE_BLOCKED/, 'an unknown data mode');
  assert.equal((await withIntelligenceScope(scope([]), () => cloudReply('x', ok, { ...ENV, CLAIMTRACE_DATA_MODE: 'insurer', DATABASE_URL: 'postgres://ct:pw@db.example.invalid:5432/ct?sslmode=verify-full', NAHASHIELD_LOGIN: 'on', NAHASHIELD_AUTH_SECRET: 'Synthetic-Zq8xR2mL5vT9kP3wN7hJ4bF6cY1dG0sA', NODE_ENV: 'production', NAHASHIELD_DATA_DIR: '/var/data' }))).text, 'fine', 'a secured insurer server gets its draft');
  await assert.rejects(withIntelligenceScope(scope([]), () => cloudReply('x', (async () => reply('no', 401)) as unknown as typeof fetch, ENV)), /CLOUD_MODEL_HTTP_401/);
  await assert.rejects(withIntelligenceScope(scope([]), () => cloudReply('x', (async () => reply('  ')) as unknown as typeof fetch, ENV)), /CLOUD_MODEL_INVALID_OUTPUT/);
});

test('reply: a 400 (model refuses max_tokens/temperature) is retried once with max_completion_tokens', async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const fetcher = (async (_u: string, init: RequestInit) => { const b = JSON.parse(String(init.body)); bodies.push(b); return 'max_tokens' in b ? reply('x', 400) : reply('Confirmed: ok.'); }) as unknown as typeof fetch;
  const out = await withIntelligenceScope(scope([]), () => cloudReply('hello', fetcher, ENV));
  assert.equal(out.text, 'Confirmed: ok.');
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].max_completion_tokens, 900);
  assert.equal('temperature' in bodies[1], false);
});

test('reply: no model call without sign-in, even with a scope and a valid key', async () => {
  let called = 0;
  const fetcher = (async () => { called += 1; return reply('x'); }) as unknown as typeof fetch;
  const signedOut = { ...scope([]), signedIn: false };
  await assert.rejects(withIntelligenceScope(signedOut, () => cloudReply('Check SYN-1', fetcher, ENV)), /CLOUD_MODEL_SIGN_IN_REQUIRED/);
  const unknown = { ...scope([]) }; delete (unknown as { signedIn?: boolean }).signedIn;
  await assert.rejects(withIntelligenceScope(unknown, () => cloudReply('Check SYN-1', fetcher, ENV)), /CLOUD_MODEL_SIGN_IN_REQUIRED/);
  assert.equal(called, 0, 'the provider is never called for a signed-out request');
});

test('reply: our own 25-second deadline is named CLOUD_MODEL_TIMEOUT, so the page can say it took too long', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let started!: () => void; const begun = new Promise<void>((r) => { started = r; });
    const hang = ((_u: string, init?: RequestInit) => new Promise((_r, reject) => { started(); init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))); })) as unknown as typeof fetch;
    const pending = withIntelligenceScope(scope([]), () => cloudReply('Check SYN-1', hang, ENV));
    await begun;
    mock.timers.tick(25_000);
    await assert.rejects(pending, /^Error: CLOUD_MODEL_TIMEOUT$/);
  } finally { mock.timers.reset(); }
});

test('config: Google Gemini OpenAI-compatible endpoint is an accepted operator option (free-tier capable)', () => {
  // Per-deployment operator choice today (env only); per-insurer model preferences
  // will select from configured providers later. Keys stay out of status output.
  const gemini = { ...ENV, CLAIMTRACE_AI_API_URL: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', CLAIMTRACE_AI_MODEL: 'gemini-2.5-flash' };
  assert.equal(cloudModelConfig(gemini).host, 'generativelanguage.googleapis.com');
  assert.equal(cloudModelConfig(gemini).model, 'gemini-2.5-flash');
  const status = cloudModelStatus(gemini);
  assert.equal(status.configured, true);
  assert.equal(status.model, 'gemini-2.5-flash');
  assert.ok(!JSON.stringify(status).includes(KEY), 'status never carries the key');
});
