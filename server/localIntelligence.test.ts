import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { localModelConfig, localSdkReply, withIntelligenceScope, intelligenceScopeMiddleware, type IntelligenceScope } from './localIntelligence';
import { AuditLog, type AuditEntry } from '../vendor/nahalabs-intelligence/src/index';
import { NahaShieldStore } from './store';
const env = { CLAIMTRACE_LOCAL_MODEL_URL: 'http://127.0.0.1:8081/v1/chat/completions', CLAIMTRACE_LOCAL_MODEL_NAME: 'synthetic-fixture', CLAIMTRACE_LOCAL_MODEL_APPROVAL_REF: 'SYN-REVIEW' };
const text = 'Unapproved fictional draft: missing records need a human check.';
const answer = () => Response.json({ model: env.CLAIMTRACE_LOCAL_MODEL_NAME, choices: [{ message: { content: text } }] });
function fixture(overrides: Partial<IntelligenceScope> = {}) {
  const entries: AuditEntry[] = [];
  const scope: IntelligenceScope = { workspace: 'SYN-WORKSPACE', actor: { role: 'head_of_forensics', userId: 'SYN-REVIEWER' }, assertCurrent() {}, async appendAudit(entry) { entries.push(entry); }, ...overrides };
  return { entries, scope, run: (fetcher: typeof fetch = async () => answer(), prompt = 'Fictional medical history, bank and name: SYN-ONLY.') => withIntelligenceScope(scope, () => localSdkReply(prompt, fetcher, env)) };
}

test('configuration allows only explicit loopback IP, port and exact path, never hostname/cloud redirects', () => {
  assert.equal(localModelConfig(env).url, env.CLAIMTRACE_LOCAL_MODEL_URL);
  assert.doesNotThrow(() => localModelConfig({ ...env, CLAIMTRACE_LOCAL_MODEL_URL: 'http://[::1]:8081/v1/chat/completions' }));
  for (const url of ['', 'http://localhost:8081/v1/chat/completions', 'https://127.0.0.1:8081/v1/chat/completions', 'http://127.0.0.1/v1/chat/completions', 'http://127.0.0.2:8081/v1/chat/completions', 'http://model.example.invalid:8081/v1/chat/completions', 'http://169.254.169.254:8081/v1/chat/completions', 'http://u:p@127.0.0.1:8081/v1/chat/completions', env.CLAIMTRACE_LOCAL_MODEL_URL + '?key=bad', env.CLAIMTRACE_LOCAL_MODEL_URL + '#bad', env.CLAIMTRACE_LOCAL_MODEL_URL + '/']) assert.throws(() => localModelConfig({ ...env, CLAIMTRACE_LOCAL_MODEL_URL: url }), /CONFIG_REQUIRED/, url);
  for (const key of ['CLAIMTRACE_LOCAL_MODEL_NAME', 'CLAIMTRACE_LOCAL_MODEL_APPROVAL_REF']) for (const value of ['', 'bad\nvalue', 'x'.repeat(161)]) assert.throws(() => localModelConfig({ ...env, [key]: value }), /CONFIG_REQUIRED/);
});
test('real SDK emits verifiable request/router/result entries without personal prompt/result content', async () => {
  const f = fixture(); let calls = 0;
  const reply = await f.run(async (url, init) => {
    calls++; assert.equal(url, env.CLAIMTRACE_LOCAL_MODEL_URL); assert.equal(f.entries.length, 1, 'pre-inference audit acknowledged'); assert.equal(init?.redirect, 'error'); assert.equal((init?.signal as AbortSignal).aborted, false);
    const body = JSON.parse(String(init?.body)); assert.equal(body.max_tokens, 700); assert.equal(body.temperature, 0); assert.equal(body.model, env.CLAIMTRACE_LOCAL_MODEL_NAME); assert.equal(body.messages.length, 2); assert.equal(body.tools, undefined); assert.match(body.messages[0].content, /Never decide a claim/);
    return answer();
  });
  assert.equal(calls, 1); assert.equal(reply.text, text); assert.deepEqual(f.entries.map(e => e.action), ['claimtrace.draft.requested', 'model.complete', 'claimtrace.draft.completed']);
  assert.equal(AuditLog.verify(f.entries), -1); assert.equal(f.entries[2].detail?.decision_approved, false); assert.equal(f.entries[2].detail?.result_sha256, createHash('sha256').update(text).digest('hex'));
  assert.doesNotMatch(JSON.stringify(f.entries), /Fictional medical|SYN-REVIEWER|Unapproved fictional draft/);
});
test('pre-audit failure means zero inference requests', async () => {
  const f = fixture({ async appendAudit() { throw Error('private audit error'); } }); let calls = 0;
  await assert.rejects(f.run(async () => { calls++; return answer(); }), /^Error: LOCAL_MODEL_UNAVAILABLE_OR_AUDIT_HELD$/); assert.equal(calls, 0);
});
test('post-inference audit failure withholds text; no automatic retry or fallback', async () => {
  let writes = 0, calls = 0;
  const f = fixture({ async appendAudit() { if (++writes > 1) throw Error('private disk failure'); } });
  await assert.rejects(f.run(async () => { calls++; return answer(); }), /^Error: LOCAL_MODEL_UNAVAILABLE_OR_AUDIT_HELD$/); assert.equal(calls, 1);
  assert.equal((await fixture().run()).text, text, 'capacity released after withheld result');
});
test('already aborted scope does not start audit or model work', async () => {
  const abort = new AbortController(); abort.abort(); const f = fixture({ signal: abort.signal }); let calls = 0;
  await assert.rejects(f.run(async () => { calls++; return answer(); })); assert.equal(calls, 0); assert.equal(f.entries.length, 0);
});
test('scope revalidation stops dispatch after pre-audit and stops release after inference', async () => {
  for (const stage of ['audit', 'model']) {
    let current = true, calls = 0;
    const f = fixture({ assertCurrent() { if (!current) throw Error('private identity change'); }, async appendAudit() { if (stage === 'audit') current = false; } });
    await assert.rejects(f.run(async () => { calls++; current = false; return answer(); }), /^Error: LOCAL_MODEL_UNAVAILABLE_OR_AUDIT_HELD$/); assert.equal(calls, stage === 'audit' ? 0 : 1);
  }
});
test('unknown and personal text use the same local-only route, not regex-based cloud clearance', async () => {
  for (const prompt of ['Unknown provenance input', 'Fictional medical narrative: SYN-NAME', 'Fictional bank account: SYN-ACCOUNT']) { let calls = 0; await fixture().run(async url => { calls++; assert.equal(new URL(String(url)).hostname, '127.0.0.1'); return answer(); }, prompt); assert.equal(calls, 1); }
});
test('invalid or oversized prompts and live data fail before audit/inference', async () => {
  let calls = 0; const f = fixture(); const fetcher: typeof fetch = async () => { calls++; return answer(); };
  for (const prompt of ['', ' ', 'x'.repeat(64001), '\uD800']) await assert.rejects(f.run(fetcher, prompt), /INPUT_INVALID/);
  await assert.rejects(withIntelligenceScope(f.scope, () => localSdkReply('fictional', fetcher, { ...env, CLAIMTRACE_DATA_MODE: 'insurer' })), /INSURER_MODE_NOT_SAFE/, 'insurer data without its security settings');
  await assert.rejects(withIntelligenceScope(f.scope, () => localSdkReply('fictional', fetcher, { ...env, CLAIMTRACE_DATA_MODE: 'live' })), /LIVE_DATA_RELEASE_BLOCKED/, 'an unknown data mode');
  assert.equal(calls, 0); assert.equal(f.entries.length, 0);
});
for (const [name, response] of Object.entries<() => Response>({
  unavailable: () => new Response('private failure', { status: 503 }),
  redirect: () => new Response(null, { status: 302, headers: { location: 'https://model.example.invalid' } }),
  html: () => new Response('<html>private</html>', { headers: { 'content-type': 'text/html' } }),
  malformed: () => new Response('not json', { headers: { 'content-type': 'application/json' } }),
  missing: () => Response.json({}),
  empty: () => Response.json({ choices: [{ message: { content: ' ' } }] }),
  missingModel: () => Response.json({ choices: [{ message: { content: text } }] }),
  wrongModel: () => Response.json({ model: 'unexpected', choices: [{ message: { content: text } }] }),
  oversizedText: () => Response.json({ choices: [{ message: { content: 'x'.repeat(20001) } }] }),
  invalidUnicode: () => Response.json({ choices: [{ message: { content: '\uD800' } }] }),
  oversizedBytes: () => new Response(' '.repeat(128 * 1024 + 1), { headers: { 'content-type': 'application/json' } }),
  invalidUtf8: () => new Response(new Uint8Array([0xff]), { headers: { 'content-type': 'application/json' } }),
})) test(`${name}: bounded local response rejected, no success receipt, fixed error`, async () => {
  const f = fixture(); let calls = 0;
  await assert.rejects(f.run(async () => { calls++; return response(); }), /^Error: LOCAL_MODEL_UNAVAILABLE_OR_AUDIT_HELD$/);
  assert.equal(calls, 1); assert(!f.entries.some(e => e.action === 'claimtrace.draft.completed'));
});
test('oversized streaming body is cancelled before accepting unlimited data', async () => {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({ pull(c) { c.enqueue(new Uint8Array(65537)); }, cancel() { cancelled = true; } });
  await assert.rejects(fixture().run(async () => new Response(stream, { headers: { 'content-type': 'application/json' } }))); assert.equal(cancelled, true);
});
test('process-local capacity refuses overlapping draft instead of queueing/replaying', async () => {
  let release!: () => void, started!: () => void;
  const wait = new Promise<void>(r => { release = r; }), entered = new Promise<void>(r => { started = r; });
  const first = fixture().run(async () => { started(); await wait; return answer(); }); await entered;
  try { await assert.rejects(fixture().run(), /LOCAL_MODEL_BUSY/); } finally { release(); await first; }
  assert.equal((await fixture().run()).text, text);
});
test('actual loopback HTTP response required; abort cancels a stalled model connection', async () => {
  const model = express(); let started!: () => void; const entered = new Promise<void>(r => { started = r; });
  model.post('/v1/chat/completions', (_req, res) => { started(); res.writeHead(200, { 'content-type': 'application/json' }); res.write('{'); });
  const server = model.listen(0, '127.0.0.1'); await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/chat/completions`;
  const abort = new AbortController(); const f = fixture({ signal: abort.signal });
  try {
    const call = withIntelligenceScope(f.scope, () => localSdkReply('fictional', fetch, { ...env, CLAIMTRACE_LOCAL_MODEL_URL: url }));
    const rejected = assert.rejects(call, /^Error: LOCAL_MODEL_UNAVAILABLE_OR_AUDIT_HELD$/); await entered; abort.abort(); await rejected;
    assert(!f.entries.some(e => e.action === 'claimtrace.draft.completed'));
  } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
});
test('application middleware persists full SDK chain in selected workspace, reloads with result digest, never prompt', async () => {
  fs.mkdirSync('.cache', { recursive: true }); const dir = fs.mkdtempSync(path.resolve('.cache/local-sdk-store-'));
  try {
    const store = new NahaShieldStore('ws_' + 'e7'.repeat(16)); (store as any).stateFile = path.join(dir, 'state.json'); await store.init();
    const app = express(); app.use(rateLimit({ windowMs: 60_000, limit: 1000 })); app.use(intelligenceScopeMiddleware({ store, workspace: () => 'SYN-WORKSPACE', actor: () => ({ role: 'head_of_forensics', userId: 'SYN-REVIEWER' }) }));
    app.post('/draft', async (_req, res) => { try { res.json(await localSdkReply('Fictional medical narrative: SYN-ONLY', async () => answer(), env)); } catch { res.status(503).json({ error: 'held' }); } });
    const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
    try {
      const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/draft`, { method: 'POST' }); assert.equal(response.status, 200); assert.equal((await response.json()).text, text);
      const reloaded = new NahaShieldStore('ws_' + 'e7'.repeat(16)); (reloaded as any).stateFile = path.join(dir, 'state.json'); await reloaded.init();
      const rows = reloaded.getSnapshot().audit_log.filter(e => e.action === 'LOCAL_SDK_DRAFT_AUDIT').reverse(); assert.equal(rows.length, 3);
      const entries = rows.map(r => r.details.sdk_entry as AuditEntry); assert.equal(AuditLog.verify(entries), -1); assert.equal(entries[2].detail?.result_sha256, createHash('sha256').update(text).digest('hex'));
      assert.doesNotMatch(JSON.stringify(rows), /Fictional medical narrative|Unapproved fictional draft/);
    } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('actual HTTP success reports configured model; closed local service is unavailable, not stubbed', async () => {
  const app = express(); app.use(express.json()); app.post('/v1/chat/completions', (req, res) => { assert.equal(req.body.model, env.CLAIMTRACE_LOCAL_MODEL_NAME); res.json({ model: req.body.model, choices: [{ message: { content: text } }] }); });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const config = { ...env, CLAIMTRACE_LOCAL_MODEL_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/chat/completions` };
  try { assert.equal((await withIntelligenceScope(fixture().scope, () => localSdkReply('fictional', fetch, config))).text, text); }
  finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
  const f = fixture(); await assert.rejects(withIntelligenceScope(f.scope, () => localSdkReply('fictional', fetch, config)), /^Error: LOCAL_MODEL_UNAVAILABLE_OR_AUDIT_HELD$/); assert(!f.entries.some(e => e.action === 'claimtrace.draft.completed'));
});
test('model connection deadline cancels a stalled real HTTP stream without waiting for disconnect', { timeout: 25000 }, async t => {
  const app = express(); app.post('/v1/chat/completions', (_req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{'); });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  try {
    const f = fixture(), started = performance.now();
    await assert.rejects(withIntelligenceScope(f.scope, () => localSdkReply('fictional', fetch, { ...env, CLAIMTRACE_LOCAL_MODEL_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/chat/completions` })), /^Error: LOCAL_MODEL_UNAVAILABLE_OR_AUDIT_HELD$/);
    assert(performance.now() - started >= 19000); assert(!f.entries.some(e => e.action === 'claimtrace.draft.completed'));
  } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
});
for (const change of ['workspace', 'actor']) test(`middleware ${change} revalidation withholds draft after model returns`, async () => {
  const app = express(); let workspace = 'SYN-ONE', userId = 'SYN-REVIEWER', writes = 0;
  // No-op fixture store only here: durability is exercised separately above.
  const store = { assertAvailable() {}, async logAudit() { writes++; } } as unknown as NahaShieldStore;
  app.use(rateLimit({ windowMs: 60_000, limit: 1000 }));
  app.use(intelligenceScopeMiddleware({ store, workspace: () => workspace, actor: () => ({ role: 'head_of_forensics', userId }) }));
  app.post('/draft', async (_req, res) => { try { res.json(await localSdkReply('fictional', async () => { if (change === 'workspace') workspace = 'SYN-TWO'; else userId = 'SYN-OTHER'; return answer(); }, env)); } catch { res.status(503).json({ error: 'held' }); } });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  try { const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/draft`, { method: 'POST' }); assert.equal(response.status, 503); assert.deepEqual(await response.json(), { error: 'held' }); assert.equal(writes, 1); }
  finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
});
