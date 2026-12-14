// The room's streaming call: same sign-in and same honest failures as postTeamChat; text arrives in pieces.
// Fictional data only; no network.
import test from 'node:test';
import assert from 'node:assert/strict';

const { streamTeamChat, TeamChatError } = await import('../../src/lib/agent/teamChatApi');
const auth = () => ({ authorization: 'Bearer synthetic-session-token' });
const body = { agent_id: 'a1', text: 'SYN fictional question', synthetic_only: true };
const sse = (frames: string[], status = 200) => new Response(new ReadableStream({ start(c) { for (const f of frames) c.enqueue(new TextEncoder().encode(f)); c.close(); } }), { status, headers: { 'content-type': 'text/event-stream' } });

test('posts to the stream route with the sign-in; text so far grows; returns the final draft', async () => {
  let url = ''; let headers: Record<string, string> = {};
  const fetcher = (async (u: string, init: RequestInit) => { url = u; headers = init.headers as Record<string, string>; return sse([
    'event: start\ndata: {"stub":false}\n\n',
    'event: delta\ndata: {"text":"Check "}\n\nevent: del', 'ta\ndata: {"text":"the form."}\n\n',
    'event: done\ndata: {"text":"Check the form.","provider":"Your AI provider (x) · draft","model":"m1","label":"AI draft for human review"}\n\n']); }) as unknown as typeof fetch;
  const seen: string[] = []; let started: boolean | null = null;
  const out = await streamTeamChat(body, { onStart: (i) => { started = i.stub; }, onDelta: (t) => seen.push(t) }, { fetcher, auth });
  assert.equal(url, '/api/insurance-team/chat/stream');
  assert.equal(headers.authorization, 'Bearer synthetic-session-token');
  assert.equal(started, false);
  assert.deepEqual(seen, ['Check ', 'Check the form.']);
  assert.equal(out.text, 'Check the form.');
  assert.equal(out.label, 'AI draft for human review');
});

test('an error event throws the real reason and code; no draft is returned', async () => {
  const fetcher = (async () => sse(['event: delta\ndata: {"text":"partial"}\n\n', 'event: error\ndata: {"error":"The AI took longer than 25 seconds. (code CLOUD_MODEL_TIMEOUT)","code":"CLOUD_MODEL_TIMEOUT","status":503}\n\n'])) as unknown as typeof fetch;
  await assert.rejects(streamTeamChat(body, {}, { fetcher, auth }), (e: unknown) => e instanceof TeamChatError && e.code === 'CLOUD_MODEL_TIMEOUT' && /25 seconds/.test(e.message));
});

test('a 401 before streaming says signed out', async () => {
  const fetcher = (async () => new Response(JSON.stringify({ error: 'Sign-in is required for this action.' }), { status: 401, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
  await assert.rejects(streamTeamChat(body, {}, { fetcher, auth }), /You are signed out, so no AI draft was made/);
});

test('a refusal with the server sentence keeps that sentence and code', async () => {
  const fetcher = (async () => new Response(JSON.stringify({ error: 'Free demonstration is busy or its hourly limit was reached. Try later.' }), { status: 429, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
  await assert.rejects(streamTeamChat(body, {}, { fetcher, auth }), /hourly limit was reached/);
});

test('a stream that stops before "done" is not shown as a draft', async () => {
  const fetcher = (async () => sse(['event: delta\ndata: {"text":"half an ans"}\n\n'])) as unknown as typeof fetch;
  await assert.rejects(streamTeamChat(body, {}, { fetcher, auth }), (e: unknown) => e instanceof TeamChatError && e.code === 'STREAM_INCOMPLETE');
});

test('server unreachable says so', async () => {
  const fetcher = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
  await assert.rejects(streamTeamChat(body, {}, { fetcher, auth }), /could not be reached/);
});
