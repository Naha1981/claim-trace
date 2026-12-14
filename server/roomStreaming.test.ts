// AI room speed (14 Dec): the first answer is shown as it is written. The server streams the draft
// (server-sent events) through the same gated path, with the same checks and the same label.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { insuranceTeamRoutes } from './insuranceTeam';
import { cloudReply } from './cloudIntelligence';
import { withIntelligenceScope, type IntelligenceScope } from './localIntelligence';

const KEY = 'Synthetic-ai-key-0123456789abcdef';
const ENV = { CLAIMTRACE_MODEL_MODE: 'cloud_api', CLAIMTRACE_AI_API_URL: 'https://ai.example.invalid/v1/chat/completions', CLAIMTRACE_AI_API_KEY: KEY, CLAIMTRACE_AI_MODEL: 'synthetic-model-1' };
const scope = (audits: unknown[] = []): IntelligenceScope => ({ workspace: 'ws_test', actor: { role: 'investigator' as never, userId: 'usr_1' }, signedIn: true, assertCurrent() {}, async appendAudit(e) { audits.push(e); } });

/** Parse an SSE body into [event, data] pairs. */
function events(raw: string): Array<[string, Record<string, unknown>]> {
  return raw.split('\n\n').filter((b) => b.trim()).map((b) => {
    const name = /^event: (.+)$/m.exec(b)?.[1] ?? 'message';
    const data = /^data: (.+)$/m.exec(b)?.[1] ?? '{}';
    return [name, JSON.parse(data)];
  });
}

async function serve(streamModel: Parameters<typeof insuranceTeamRoutes>[2]) {
  const app = express(); app.use(express.json());
  app.use('/team', insuranceTeamRoutes(async () => { throw Error('whole-answer route not used here'); }, undefined, streamModel));
  const s = app.listen(0, '127.0.0.1'); await new Promise<void>((r) => s.once('listening', r));
  const base = 'http://127.0.0.1:' + (s.address() as { port: number }).port;
  const agents = (await (await fetch(base + '/team')).json() as { agents: Array<{ id: string }> }).agents;
  const post = (body: Record<string, unknown>, origin = base) => fetch(base + '/team/chat/stream', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ agent_id: agents[0].id, text: 'SYN-CASE fictional question', synthetic_only: true, ...body }) });
  return { post, close: () => s.close() };
}

test('stream route: pieces arrive before the end, then the whole draft labelled "AI draft for human review"', async () => {
  const f = await serve(async (_p, onDelta) => { onDelta('First part. '); onDelta('Second part.'); return { text: 'First part. Second part.', provider: 'Your AI provider (ai.example.invalid) · draft', model: 'synthetic-model-1' }; });
  try {
    const r = await f.post({});
    assert.equal(r.status, 200);
    assert.match(String(r.headers.get('content-type')), /text\/event-stream/);
    const ev = events(await r.text());
    assert.deepEqual(ev.map(([n]) => n), ['start', 'delta', 'delta', 'done']);
    assert.equal(ev[1][1].text, 'First part. ');
    const done = ev[3][1];
    assert.equal(done.text, 'First part. Second part.');
    assert.equal(done.label, 'AI draft for human review');
    assert.equal(done.tools_used, 0); assert.equal(done.claim_decision, false); assert.equal(done.external_sent, false);
  } finally { f.close(); }
});

test('stream route: a failed model sends an error event with the real reason and code, and no draft', async () => {
  const f = await serve(async (_p, onDelta) => { onDelta('partial '); throw Error('CLOUD_MODEL_TIMEOUT'); });
  try {
    const ev = events(await (await f.post({})).text());
    const last = ev[ev.length - 1];
    assert.equal(last[0], 'error');
    assert.equal(last[1].code, 'CLOUD_MODEL_TIMEOUT');
    assert.match(String(last[1].error), /longer than 25 seconds/);
    assert.ok(!ev.some(([n]) => n === 'done'), 'no done event, so the page never shows the partial text as a draft');
  } finally { f.close(); }
});

test('stream route: signed out is status 401 inside the error event', async () => {
  const f = await serve(async () => { throw Error('CLOUD_MODEL_SIGN_IN_REQUIRED'); });
  try {
    const ev = events(await (await f.post({})).text());
    assert.equal(ev[ev.length - 1][1].status, 401);
  } finally { f.close(); }
});

test('stream route: the same checks as the whole-answer route refuse before anything streams', async () => {
  let calls = 0;
  const f = await serve(async () => { calls++; return { text: 'x', provider: 'p', model: 'm' }; });
  try {
    assert.equal((await f.post({}, 'https://bad.invalid')).status, 403);
    assert.equal((await f.post({ synthetic_only: false })).status, 400);
    const pii = await f.post({ text: 'call 0821234567' });
    assert.equal(pii.status, 400);
    assert.match(String(pii.headers.get('content-type')), /application\/json/);
    assert.equal(calls, 0);
  } finally { f.close(); }
});

test('the test stub streams in pieces and stays labelled "Sample reply, no model run"', async () => {
  process.env.CLAIMTRACE_SAMPLE_MODEL_STUB = '1';
  const app = express(); app.use(express.json()); app.use('/team', insuranceTeamRoutes());
  const s = app.listen(0, '127.0.0.1'); await new Promise<void>((r) => s.once('listening', r));
  const base = 'http://127.0.0.1:' + (s.address() as { port: number }).port;
  try {
    const agents = (await (await fetch(base + '/team')).json() as { agents: Array<{ id: string }> }).agents;
    const r = await fetch(base + '/team/chat/stream', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ agent_id: agents[0].id, text: 'SYN-CASE fictional', synthetic_only: true }) });
    const ev = events(await r.text());
    assert.equal(ev[0][1].stub, true);
    assert.ok(ev.filter(([n]) => n === 'delta').length >= 2);
    assert.equal(ev[ev.length - 1][1].label, 'Sample reply, no model run');
  } finally { s.close(); delete process.env.CLAIMTRACE_SAMPLE_MODEL_STUB; }
});

const sse = (frames: string[]) => new Response(new ReadableStream({ start(c) { for (const f of frames) c.enqueue(new TextEncoder().encode(f)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });

test('provider stream: asks with stream:true, passes each piece on, returns the whole text, audits once', async () => {
  const audits: unknown[] = [];
  let sent: Record<string, unknown> = {};
  const fetcher = (async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return sse([
    'data: {"model":"synthetic-model-1","choices":[{"delta":{"content":"Check the "}}]}\n\n',
    'data: {"model":"synthetic-model-1","choices":[{"delta":{"content":"signed form"}}]}\n',
    '\ndata: {"choices":[{"delta":{"content":" first."}}]}\n\ndata: [DONE]\n\n']); }) as unknown as typeof fetch;
  const pieces: string[] = [];
  const log = mock.method(console, 'log', () => {});
  try {
    const out = await withIntelligenceScope(scope(audits), () => cloudReply('Synthetic prompt about SYN-1', fetcher, ENV, (t) => pieces.push(t)));
    assert.equal(sent.stream, true);
    assert.deepEqual(pieces, ['Check the ', 'signed form', ' first.']);
    assert.equal(out.text, 'Check the signed form first.');
    assert.equal(out.model, 'synthetic-model-1');
    assert.equal(audits.filter((a) => (a as { event: string }).event === 'claimtrace.cloud_draft.completed').length, 1);
    assert.ok(!JSON.stringify(audits).includes(KEY));
  } finally { log.mock.restore(); }
});

test('provider that ignores stream:true: the whole answer is passed on once', async () => {
  const fetcher = (async () => new Response(JSON.stringify({ model: 'synthetic-model-1', choices: [{ message: { content: 'Whole answer.' } }] }), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
  const pieces: string[] = [];
  const log = mock.method(console, 'log', () => {});
  try {
    const out = await withIntelligenceScope(scope(), () => cloudReply('Synthetic prompt', fetcher, ENV, (t) => pieces.push(t)));
    assert.deepEqual(pieces, ['Whole answer.']);
    assert.equal(out.text, 'Whole answer.');
  } finally { log.mock.restore(); }
});

test('provider stream with an error frame or no text is refused, never a partial draft', async () => {
  const bad = (async () => sse(['data: {"choices":[{"delta":{"content":"part"}}]}\n\n', 'data: {"error":{"message":"quota"}}\n\n'])) as unknown as typeof fetch;
  await assert.rejects(withIntelligenceScope(scope(), () => cloudReply('Synthetic prompt', bad, ENV, () => {})), /CLOUD_MODEL_INVALID_OUTPUT/);
  const empty = (async () => sse(['data: [DONE]\n\n'])) as unknown as typeof fetch;
  await assert.rejects(withIntelligenceScope(scope(), () => cloudReply('Synthetic prompt', empty, ENV, () => {})), /CLOUD_MODEL_INVALID_OUTPUT/);
});

test('without onDelta nothing changes: no stream flag, JSON answer as before', async () => {
  let sent: Record<string, unknown> = {};
  const fetcher = (async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return new Response(JSON.stringify({ model: 'synthetic-model-1', choices: [{ message: { content: 'ok' } }] }), { status: 200, headers: { 'content-type': 'application/json' } }); }) as unknown as typeof fetch;
  const log = mock.method(console, 'log', () => {});
  try {
    await withIntelligenceScope(scope(), () => cloudReply('Synthetic prompt', fetcher, ENV));
    assert.equal(sent.stream, undefined);
  } finally { log.mock.restore(); }
});
