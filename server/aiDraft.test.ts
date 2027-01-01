// AI drafts through one gated door, and the admin Test connection.
// Rules under test: the key never appears in a response or a log; drafts run on sample data, or on the
// insurer's own data only when the server's security settings are in place; an unknown mode is refused;
// no model call without sign-in; the tenant comes from the signed-in user only.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AI_DRAFT_LABEL, aiConnectionRoutes, aiDraftReady, draftForSignedIn, type ModelReply } from './aiDraft';
import { withIntelligenceScope, type IntelligenceScope } from './localIntelligence';
import { assistantGateway } from './assistant/gateway';
import { teamRoomsRoutes, RULES_LABEL } from './teamRooms';

const KEY = 'Synthetic-ai-key-0123456789abcdef-zz';
const ENV = { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_MODEL_MODE: 'cloud_api', CLAIMTRACE_AI_API_URL: 'https://ai.example.invalid/v1beta/openai/chat/completions', CLAIMTRACE_AI_API_KEY: KEY, CLAIMTRACE_AI_MODEL: 'synthetic-model-1' };
/** The insurer's own data on a server with every security setting in place (server/dataMode.ts). */
const INSURER = { ...ENV, CLAIMTRACE_DATA_MODE: 'insurer', DATABASE_URL: 'postgres://ct:pw@db.example.invalid:5432/ct?sslmode=verify-full', NAHASHIELD_LOGIN: 'on', NAHASHIELD_AUTH_SECRET: 'Synthetic-Zq8xR2mL5vT9kP3wN7hJ4bF6cY1dG0sA', NODE_ENV: 'production', NAHASHIELD_DATA_DIR: '/var/data' };
/** Insurer data on a server missing its database and sign-in secret. */
const INSURER_UNSAFE = { ...ENV, CLAIMTRACE_DATA_MODE: 'insurer' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Fake sign-in: the tenant and role are set by the server stand-in, never by the request body. */
const signedIn: express.RequestHandler = (req, _res, next) => {
  delete req.headers['x-tenant-id'];
  const u = String(req.headers['x-test-user'] ?? '');
  if (u) {
    const [tenant, role, id] = u.split('|');
    (req as unknown as { authUser: unknown }).authUser = { user: { user_id: id, email: `${id}@insurer.test`, role, tenant_id: tenant }, via: 'token' };
    req.headers['x-tenant-id'] = tenant;
  }
  next();
};
/** Same scope the server binds for every /api request; signedIn follows the token. */
const scoped: express.RequestHandler = (req, _res, next) => {
  const s: IntelligenceScope = { workspace: 'ws', actor: { role: 'investigator' as never, userId: 'u' }, signedIn: !!(req as unknown as { authUser?: unknown }).authUser, assertCurrent() {}, async appendAudit() {} };
  withIntelligenceScope(s, next);
};
async function serve(mount: (a: express.Express) => void) {
  const a = express(); a.use(express.json()); a.use(signedIn); a.use(scoped); mount(a);
  const server = a.listen(0);
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
}
/** Everything written to the console while fn runs. */
async function captureLogs(fn: () => Promise<void>) {
  const out: string[] = []; const keep = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(keep) as Array<keyof typeof keep>) console[k] = (...a: unknown[]) => { out.push(a.map(String).join(' ')); };
  try { await fn(); } finally { Object.assign(console, keep); }
  return out.join('\n');
}

test('drafts are ready with a complete connection on sample data, or on insurer data with its security settings in place', () => {
  assert.equal(aiDraftReady(ENV).ready, true);
  assert.equal(aiDraftReady(INSURER).ready, true, 'the insurer\'s own data: AI drafts run (redaction first)');
  assert.deepEqual(aiDraftReady(INSURER_UNSAFE), { ready: false, reason: 'not_synthetic' }, 'insurer data without a database or sign-in secret: no drafts');
  for (const mode of ['live', 'pilot', 'insurrer']) assert.equal(aiDraftReady({ ...ENV, CLAIMTRACE_DATA_MODE: mode }).ready, false, mode);
  assert.equal(aiDraftReady({ ...ENV, CLAIMTRACE_AI_API_KEY: '' }).ready, false);
  assert.equal(aiDraftReady({}).ready, false);
});

test('no draft without sign-in, on an unsafe insurer server or in an unknown mode: the model is never called', async () => {
  let calls = 0; const model: ModelReply = async () => { calls += 1; return { text: 'x', provider: 'p', model: 'm' }; };
  const req = (signed: boolean) => ({ authUser: signed ? { user: { tenant_id: 'ten_a' }, via: 'token' } : undefined }) as unknown as express.Request;
  await assert.rejects(draftForSignedIn(req(false), 'q', model, ENV), /Sign in/);
  await assert.rejects(draftForSignedIn(req(false), 'q', model, INSURER), /Sign in/, 'insurer data: still a person\'s sign-in');
  const shared = { authUser: { user: { tenant_id: 'ten_bootstrap', role: 'insurer_admin' }, via: 'access-code' } } as unknown as express.Request;
  await assert.rejects(draftForSignedIn(shared, 'q', model, ENV), /Sign in/, 'a shared access code is not a person and names no organisation');
  await assert.rejects(draftForSignedIn(req(true), 'q', model, INSURER_UNSAFE), /security setting/);
  await assert.rejects(draftForSignedIn(req(true), 'q', model, { ...ENV, CLAIMTRACE_DATA_MODE: 'live' }), /unknown data mode/);
  assert.equal(calls, 0);
  assert.equal((await draftForSignedIn(req(true), 'q', model, ENV)).text, 'x');
  assert.equal((await draftForSignedIn(req(true), 'q', model, INSURER)).text, 'x', 'a signed-in person on insurer data gets a draft');
  assert.equal(calls, 2);
});

test('Test connection: one real call, the provider status, the model-name check, and never the key', async () => {
  const seen: string[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    seen.push(`${init.method} ${url}`);
    if (url.endsWith('/models')) return json({ data: [{ id: 'models/synthetic-model-1' }, { id: 'other' }] });
    return json({ choices: [{ message: { content: 'OK' } }] });
  }) as unknown as typeof fetch;
  const t = await serve((a) => a.use('/api/ai', aiConnectionRoutes({ fetcher, env: ENV })));
  try {
    let body = '';
    const logs = await captureLogs(async () => {
      const r = await fetch(`${t.base}/api/ai/test`, { method: 'POST', headers: { 'x-test-user': 'ten_a|insurer_admin|usr_admin' } });
      body = await r.text();
      assert.equal(r.status, 200);
    });
    const j = JSON.parse(body);
    assert.equal(j.ok, true);
    assert.equal(j.model_check, 'listed');
    assert.equal(j.provider_status, 200);
    assert.deepEqual(seen, ['GET https://ai.example.invalid/v1beta/openai/models', 'POST https://ai.example.invalid/v1beta/openai/chat/completions']);
    assert.equal(body.includes(KEY), false, 'key never in the response');
    assert.equal(logs.includes(KEY), false, 'key never in a log');
  } finally { t.close(); }
});

test('Test connection: an unknown model name is named plainly; signed out 401; non-admin 403', async () => {
  const fetcher = (async (url: string) => url.endsWith('/models') ? json({ data: [{ id: 'gemini-2.5-flash' }] }) : json({ error: { message: 'model not found' } }, 404)) as unknown as typeof fetch;
  const t = await serve((a) => a.use('/api/ai', aiConnectionRoutes({ fetcher, env: { ...ENV, CLAIMTRACE_AI_MODEL: 'gemini-4-neon' } })));
  try {
    const r = await fetch(`${t.base}/api/ai/test`, { method: 'POST', headers: { 'x-test-user': 'ten_a|insurer_admin|usr_admin' } });
    const j = await r.json();
    assert.equal(j.ok, false);
    assert.equal(j.model_check, 'not_listed');
    assert.equal(j.provider_status, 404);
    assert.match(j.message, /does not know the model "gemini-4-neon"/);
    assert.equal((await fetch(`${t.base}/api/ai/test`, { method: 'POST' })).status, 401);
    assert.equal((await fetch(`${t.base}/api/ai/test`, { method: 'POST', headers: { 'x-test-user': 'ten_a|investigator|usr_i' } })).status, 403);
  } finally { t.close(); }
});

test('Test connection: refuses on an unsafe insurer server or an unknown mode, runs on a secured insurer server, and explains when nothing is set up', async () => {
  let calls = 0; const fetcher = (async (url: string) => { calls += 1; return url.endsWith('/models') ? json({ data: [{ id: 'models/synthetic-model-1' }] }) : json({ choices: [{ message: { content: 'OK' } }] }); }) as unknown as typeof fetch;
  const t = await serve((a) => {
    a.use('/unsafe', aiConnectionRoutes({ fetcher, env: INSURER_UNSAFE }));
    a.use('/unknown', aiConnectionRoutes({ fetcher, env: { ...ENV, CLAIMTRACE_DATA_MODE: 'live' } }));
    a.use('/insurer', aiConnectionRoutes({ fetcher, env: INSURER }));
    a.use('/none', aiConnectionRoutes({ fetcher, env: {} }));
  });
  try {
    const H = { 'x-test-user': 'ten_a|insurer_admin|usr_admin' };
    const r = await fetch(`${t.base}/unsafe/test`, { method: 'POST', headers: H });
    assert.equal(r.status, 409);
    assert.match((await r.json()).error, /security setting/);
    const u = await fetch(`${t.base}/unknown/test`, { method: 'POST', headers: H });
    assert.equal(u.status, 409);
    assert.match((await u.json()).error, /unknown data mode/);
    assert.equal(calls, 0);
    const ok = await fetch(`${t.base}/insurer/test`, { method: 'POST', headers: H });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).ok, true);
    assert.ok(calls > 0, 'a secured insurer server tests its own AI connection');
    const n = await (await fetch(`${t.base}/none/test`, { method: 'POST', headers: H })).json();
    assert.equal(n.ok, false);
    assert.match(n.message, /CLAIMTRACE_AI_API_KEY/);
  } finally { t.close(); }
});

const CTX = { claim_id: 'QA-CLM-001', synthetic_only: true, related_evidence: [], related_policies: [], related_recovery_cases: [] };
function assistant(env: Record<string, string>, model: ModelReply, loginOn = true) {
  return assistantGateway({
    env: { ...env, CLAIMTRACE_AI_AGENTS_MENU: 'on' }, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ct-ai-assistant-')), loginOn: () => loginOn,
    caseContext: (_req, id) => { if (id !== 'QA-CLM-001') throw new Error('unknown'); return CTX as never; },
    actor: (req) => ({ role: 'investigator' as never, userId: String((req as unknown as { authUser?: { user: { user_id: string } } }).authUser?.user.user_id ?? 'visitor'), displayName: 'x' }),
    modelReply: model,
  });
}

test('Assistant without its own service copy answers with an AI draft for human review, for the signed-in tenant only', async () => {
  const prompts: string[] = [];
  const model: ModelReply = async (p) => { prompts.push(p); return { text: 'Confirmed: amount is R45,000. Assumption: check the parlour.', provider: 'Your AI provider (ai.example.invalid) · draft', model: 'synthetic-model-1' }; };
  const t = await serve((a) => a.use('/api/assistant', assistant(ENV, model)));
  try {
    const H = { 'content-type': 'application/json', 'x-test-user': 'ten_a|investigator|usr_i' };
    // Model answers are off per workspace until its own administrator switches them on.
    const st0 = await (await fetch(`${t.base}/api/assistant/status`, { headers: H })).json();
    assert.equal(st0.available, false); assert.equal(st0.reason, 'model_off'); assert.equal(st0.model_answers.enabled, false);
    const tog = await fetch(`${t.base}/api/assistant/model-toggle`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'ten_a|insurer_admin|usr_admin' }, body: JSON.stringify({ enabled: true }) });
    assert.equal(tog.status, 200, await tog.text());
    const st = await (await fetch(`${t.base}/api/assistant/status`, { headers: H })).json();
    assert.equal(st.available, true);
    assert.equal(st.engine, 'ai_model');
    const r = await fetch(`${t.base}/api/assistant/ask`, { method: 'POST', headers: { ...H, 'x-tenant-id': 'ten_b' }, body: JSON.stringify({ case_id: 'QA-CLM-001', question: 'What should a person check?' }) });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.equal(j.answers[0].ai, true);
    assert.equal(j.answers[0].label, AI_DRAFT_LABEL);
    assert.equal(j.answers[0].stand_in, false);
    assert.equal(JSON.stringify(j).includes('Sample reply'), false, 'no sample label when a model ran');
    assert.deepEqual(j.proposals, [], 'a draft proposes and executes nothing');
    assert.equal(prompts.length, 1);
    assert.match(prompts[0], /QA-CLM-001/);
  } finally { t.close(); }
});

test('Assistant AI draft: signed out gets 401 (even with sign-in switched off); an unknown mode is refused; insurer data needs sign-in and works', async () => {
  let calls = 0; const model: ModelReply = async () => { calls += 1; return { text: 'x', provider: 'p', model: 'm' }; };
  const t = await serve((a) => {
    a.use('/off', assistant(ENV, model, false));
    a.use('/unknown', assistant({ ...ENV, CLAIMTRACE_DATA_MODE: 'live' }, model));
    a.use('/insurer', assistant(INSURER, model));
  });
  try {
    const body = JSON.stringify({ case_id: 'QA-CLM-001', question: 'q' });
    const r = await fetch(`${t.base}/off/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    assert.equal(r.status, 401);
    const unknown = await fetch(`${t.base}/unknown/ask`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'ten_a|investigator|usr_i' }, body });
    assert.equal(unknown.status, 403);
    const anon = await fetch(`${t.base}/insurer/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    assert.equal(anon.status, 401, 'insurer data: signed out never reaches the model');
    assert.equal(calls, 0);
    // Still off by default for this workspace: a signed-in investigator gets the plain MODEL_OFF refusal.
    const offAsk = await fetch(`${t.base}/insurer/ask`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'ten_a|investigator|usr_i' }, body });
    assert.equal(offAsk.status, 503); assert.equal((await offAsk.json()).code, 'MODEL_OFF');
    assert.equal(calls, 0);
    const tog = await fetch(`${t.base}/insurer/model-toggle`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'ten_a|insurer_admin|usr_admin' }, body: JSON.stringify({ enabled: true }) });
    assert.equal(tog.status, 200, await tog.text());
    const real = await fetch(`${t.base}/insurer/ask`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'ten_a|investigator|usr_i' }, body });
    assert.equal(real.status, 200);
    assert.equal(calls, 1);
  } finally { t.close(); }
});

test('team rooms: signed in with an AI connection, a bot answers with an AI draft; visitors get a labelled rules reply', async () => {
  let calls = 0;
  const model: ModelReply = async () => { calls += 1; return { text: 'Draft: check the certifier on both claims.', provider: 'p', model: 'synthetic-model-1' }; };
  const t = await serve((a) => a.use('/api/rooms', teamRoomsRoutes({ botDelayMs: 1, modelReply: model, env: ENV })));
  try {
    const rooms = await (await fetch(`${t.base}/api/rooms`)).json();
    const roomId = rooms.rooms[0].id as string;
    const post = (h: Record<string, string>) => fetch(`${t.base}/api/rooms/${roomId}/messages`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify({ name: 'Visitor', text: '@critic what should we check?' }) });
    assert.equal((await post({ 'x-test-user': 'ten_a|investigator|usr_i' })).status, 201);
    assert.equal((await post({})).status, 201);
    await new Promise((r) => setTimeout(r, 60));
    const signedMsgs = (await (await fetch(`${t.base}/api/rooms/${roomId}/messages`, { headers: { 'x-test-user': 'ten_a|investigator|usr_i' } })).json()).messages as Array<{ kind: string; label?: string; text: string }>;
    const visitorMsgs = (await (await fetch(`${t.base}/api/rooms/${roomId}/messages`)).json()).messages as Array<{ kind: string; label?: string; text: string }>;
    const lastBot = (m: typeof signedMsgs) => m.filter((x) => x.kind === 'bot').pop()!;
    assert.equal(lastBot(signedMsgs).label, AI_DRAFT_LABEL);
    assert.match(lastBot(signedMsgs).text, /check the certifier/);
    assert.equal(lastBot(visitorMsgs).label, RULES_LABEL);
    assert.equal(calls, 1, 'the visitor message never calls the model');
  } finally { t.close(); }
});
