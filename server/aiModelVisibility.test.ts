// Model setting (14 Dec): the server answered as one model while CLAIMTRACE_AI_MODEL named another, and
// nothing showed it. The model is read in one place (cloudModelConfig); every answer now records and logs
// which model the provider says answered, and admin settings (/api/ai/status) shows both.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cloudConnectionTest, cloudReply, lastCloudOutcome, sameModel } from './cloudIntelligence';
import { aiStatus } from './aiDraft';
import { withIntelligenceScope, type IntelligenceScope } from './localIntelligence';

const KEY = 'Synthetic-ai-key-0123456789abcdef';
const ENV = { CLAIMTRACE_MODEL_MODE: 'cloud_api', CLAIMTRACE_AI_API_URL: 'https://ai.example.invalid/v1/chat/completions', CLAIMTRACE_AI_API_KEY: KEY, CLAIMTRACE_AI_MODEL: 'synthetic-model-set' };
const scope = (audits: unknown[] = []): IntelligenceScope => ({ workspace: 'ws_test', actor: { role: 'insurer_admin' as never, userId: 'usr_admin' }, signedIn: true, assertCurrent() {}, async appendAudit(e) { audits.push(e); } });
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
/** A provider that lists `listed` and answers as `answeredAs`. */
const provider = (answeredAs: string | undefined, listed = ['synthetic-model-set', 'synthetic-model-other']) => (async (url: string) =>
  String(url).endsWith('/models') ? json({ data: listed.map((id) => ({ id })) }) : json({ ...(answeredAs ? { model: answeredAs } : {}), choices: [{ message: { content: 'OK' } }] })) as unknown as typeof fetch;

test('the model name is read in exactly one place in the server code', () => {
  const files = ['server.ts', ...fs.readdirSync('server').filter((f) => f.endsWith('.ts') && !/\.test\.ts$/.test(f)).map((f) => `server/${f}`)];
  const readers = files.filter((f) => /CLAIMTRACE_AI_MODEL\s*[\]?)]|env\.CLAIMTRACE_AI_MODEL|\['CLAIMTRACE_AI_MODEL'\]/.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(readers, ['server/cloudIntelligence.ts']);
  const src = fs.readFileSync('server/cloudIntelligence.ts', 'utf8');
  assert.equal((src.match(/env\.CLAIMTRACE_AI_MODEL/g) ?? []).length, 1, 'one read, inside cloudModelConfig');
});

test('model names compare without the provider "models/" prefix', () => {
  assert.equal(sameModel('models/gemini-x', 'gemini-x'), true);
  assert.equal(sameModel('gemini-x', 'gemini-y'), false);
  assert.equal(sameModel('gemini-x', null), false);
});

test('connection test: a different model answering is a failed test that names both models', async () => {
  const log = mock.method(console, 'log', () => {});
  try {
    const out = await withIntelligenceScope(scope(), () => cloudConnectionTest(provider('synthetic-model-other'), ENV));
    assert.equal(out.ok, false);
    assert.equal(out.model, 'synthetic-model-set');
    assert.equal(out.answered_model, 'synthetic-model-other');
    assert.match(out.message, /answered as "synthetic-model-other", not "synthetic-model-set"/);
    const last = lastCloudOutcome();
    assert.equal(last?.code, 'CLOUD_MODEL_DIFFERENT_MODEL');
    assert.equal(last?.requested_model, 'synthetic-model-set');
    assert.equal(last?.answered_model, 'synthetic-model-other');
    const lines = log.mock.calls.map((c) => String(c.arguments[0]));
    assert.ok(lines.some((l) => /answered as synthetic-model-other; CLAIMTRACE_AI_MODEL is synthetic-model-set \(DIFFERENT model answered\)/.test(l)), lines.join('\n'));
    assert.ok(!lines.some((l) => l.includes(KEY)), 'the key is never logged');
  } finally { log.mock.restore(); }
});

test('connection test: the same model answering passes and says which model answered', async () => {
  const log = mock.method(console, 'log', () => {});
  try {
    const out = await withIntelligenceScope(scope(), () => cloudConnectionTest(provider('models/synthetic-model-set'), ENV));
    assert.equal(out.ok, true, out.message);
    assert.equal(out.answered_model, 'models/synthetic-model-set');
    assert.equal(lastCloudOutcome()?.code, undefined);
  } finally { log.mock.restore(); }
});

test('a draft records and logs which model answered, and the audit row carries both names (no key, no prompt)', async () => {
  const audits: Array<{ details?: Record<string, unknown> }> = [];
  const log = mock.method(console, 'log', () => {});
  try {
    const out = await withIntelligenceScope(scope(audits as unknown[]), () => cloudReply('Synthetic prompt about SYN-1', provider('synthetic-model-other'), ENV));
    assert.equal(out.model, 'synthetic-model-other');
    assert.equal(out.requested_model, 'synthetic-model-set');
    const done = audits.find((a) => (a as { event?: string }).event === 'claimtrace.cloud_draft.completed');
    assert.equal(done?.details?.requested_model, 'synthetic-model-set');
    assert.equal(done?.details?.answered_model, 'synthetic-model-other');
    assert.ok(!JSON.stringify(audits).includes(KEY) && !JSON.stringify(audits).includes('Synthetic prompt'));
    assert.ok(log.mock.calls.some((c) => /AI draft: ai\.example\.invalid answered as synthetic-model-other; CLAIMTRACE_AI_MODEL is synthetic-model-set \(DIFFERENT/.test(String(c.arguments[0]))));
  } finally { log.mock.restore(); }
});

test('admin settings status shows the model set, the model that last answered, and that they differ; never the key', async () => {
  const log = mock.method(console, 'log', () => {});
  try {
    await withIntelligenceScope(scope(), () => cloudReply('Synthetic prompt', provider('synthetic-model-other'), ENV));
    const s = aiStatus(ENV);
    assert.equal(s.model, 'synthetic-model-set');
    assert.equal(s.last_call?.requested_model, 'synthetic-model-set');
    assert.equal(s.last_call?.answered_model, 'synthetic-model-other');
    assert.equal(s.last_call?.model_matches, false);
    assert.equal(s.last_call?.uses_current_setting, true);
    assert.ok(typeof s.setting_read_at === 'string');
    assert.ok(!JSON.stringify(s).includes(KEY));
    // After the setting changes (Render redeploy), the old call is marked as using the earlier setting.
    const changed = aiStatus({ ...ENV, CLAIMTRACE_AI_MODEL: 'synthetic-model-new' });
    assert.equal(changed.model, 'synthetic-model-new');
    assert.equal(changed.last_call?.uses_current_setting, false);
  } finally { log.mock.restore(); }
});

test('/api/ai/status is served by the AI routes behind the sign-in gate, not a second copy in server.ts', () => {
  const s = fs.readFileSync('server.ts', 'utf8');
  assert.equal(s.includes("app.get('/api/ai/status'"), false);
  assert.ok(fs.readFileSync('server/aiDraft.ts', 'utf8').includes("r.get('/status'"));
});
