// ClaimTrace Assistant, Phase B: one test per owner rule that Phase B covers.
// SYNTHETIC DATA, no real people. No test here reaches the internet.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { isApprovedLookupHost } from './allowlist';
import { egressAllowed, installEgressGuard } from './egressGuard';
import { sanitizeBackendResult, PolicyViolation, wordingProblems } from './policy';
import { claimStorage, createAssistantService } from './service';
import { standInBackend, type AgentBackend, type CaseContext } from './backend';
import { assistantGateway, serviceFor } from './gateway';
import type { RoleId } from '../../src/lib/engine/types';
import { NahaShieldStore } from '../store';

const SECRET_A = 'a'.repeat(40);
const SECRET_B = 'b'.repeat(40);
const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `ct-assistant-${name}-`));

// Real synthetic claims from ClaimTrace's own sample store (the same data the app shows).
const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-assistant-store-'));
const sampleStore = new NahaShieldStore('ws_' + 'a7'.repeat(16));
(sampleStore as unknown as { stateFile: string }).stateFile = path.join(storeRoot, 'state.json');
const ready = sampleStore.init();
let CASE_IDS: string[] = [];
function syntheticCase(id?: string): CaseContext {
  return sampleStore.getClaimAgentContext(id ?? CASE_IDS[0]) as unknown as CaseContext;
}
test.before(async () => { await ready; CASE_IDS = sampleStore.getSnapshot().claims_preview.map((c) => c.claim_id); });

const listen = (app: express.Express) => new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
  const server = http.createServer(app).listen(0, '127.0.0.1', () => {
    const { port } = server.address() as { port: number };
    resolve({ url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) });
  });
});

/** A test copy of ClaimTrace's sign-in chain: tenant always from the (fake) verified login. */
function signedIn(): express.RequestHandler {
  return (req, _res, next) => {
    delete req.headers['x-tenant-id'];
    const u = String(req.headers['x-test-user'] ?? '');
    if (u) {
      const [tenant, role, id] = u.split('|');
      (req as unknown as { authUser: unknown }).authUser = { user: { user_id: id, email: `${id}@sample.claimtrace.test`, role, tenant_id: tenant }, via: 'token' };
      req.headers['x-tenant-id'] = tenant;
    }
    next();
  };
}

async function rig(opts: { backendA?: AgentBackend; env?: Record<string, string> } = {}) {
  const calls: Record<string, number> = { ten_demo: 0, ten_other: 0 };
  const count = (tenant: string, backend: AgentBackend): AgentBackend => ({ ...backend, ask: (i) => { calls[tenant] += 1; return backend.ask(i); } });
  const svcA = await listen(createAssistantService({ tenant: 'ten_demo', secret: SECRET_A, dataDir: tmp('a'), backend: count('ten_demo', opts.backendA ?? standInBackend()), log: () => {} }));
  const svcB = await listen(createAssistantService({ tenant: 'ten_other', secret: SECRET_B, dataDir: tmp('b'), backend: count('ten_other', standInBackend()), log: () => {} }));
  const env = {
    CLAIMTRACE_DATA_MODE: 'synthetic',
    CLAIMTRACE_ASSISTANT_URL_TEN_DEMO: svcA.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO: SECRET_A,
    CLAIMTRACE_ASSISTANT_URL_TEN_OTHER: svcB.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_OTHER: SECRET_B,
    ...(opts.env ?? {}),
  };
  const audit: Array<Record<string, unknown>> = [];
  const app = express();
  app.use(signedIn());
  app.use('/api/assistant', assistantGateway({
    env, loginOn: () => true, dataDir: tmp('ledger'),
    caseContext: (_req, id) => { const real = CASE_IDS.includes(id) ? id : CASE_IDS[Number(id.slice(-1)) % CASE_IDS.length]; if (!/^SYN-CLM-\d{3}$/.test(id) && !CASE_IDS.includes(id)) throw new Error('not found'); return syntheticCase(real); },
    actor: (req) => { const [, role, id] = String(req.headers['x-test-user']).split('|'); return { role: role as RoleId, userId: id, displayName: id }; },
    audit: (_req, row) => { audit.push(row); },
  }));
  const gw = await listen(app);
  const call = async (method: string, p: string, user: string | null, body?: unknown) => {
    const r = await fetch(`${gw.url}/api/assistant${p}`, { method, headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let json: any; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, json, text };
  };
  return { call, calls, audit, ports: [svcA.url, svcB.url, gw.url].map((u) => Number(new URL(u).port)), close: async () => { await gw.close(); await svcA.close(); await svcB.close(); } };
}

const MANAGER_A = 'ten_demo|head_of_forensics|usr_a1';
const VIEWER_A = 'ten_demo|finance_cfo|usr_a2';
const MANAGER_B = 'ten_other|head_of_forensics|usr_b1';

// ---- Rule: nothing reaches outside ---------------------------------------------------------

test('allowlist: only the six approved lookup sites, exact host, HTTPS port only', () => {
  for (const h of ['www.saflii.org', 'isystems.hpcsa.co.za', 'www.lpc.org.za', 'www.fsca.co.za', 'bizportal.gov.za', 'www.cipc.co.za', 'www.joburg.org.za']) assert.equal(isApprovedLookupHost(h, 443), true, h);
  for (const h of ['www.saflii.org.evil.invalid', 'evil-saflii.org', 'gov.za', 'www.gov.za', 'us.i.posthog.com', 'www.google.com', 'logos.composio.dev', 'api.openai.com', 'api.anthropic.com', 'accounts.openmausbot.com']) assert.equal(isApprovedLookupHost(h, 443), false, h);
  assert.equal(isApprovedLookupHost('www.saflii.org', 80), false);
  assert.equal(egressAllowed('127.0.0.1', 80, {}), false);
  assert.equal(egressAllowed('127.0.0.1', 80, { allowLoopback: true }), true);
});

test('egress guard blocks fetch, http and raw sockets to anything not allowed, before any DNS lookup', async () => {
  const guard = installEgressGuard({ allowLoopback: false });
  try {
    await assert.rejects(fetch('https://example.org/', { signal: AbortSignal.timeout(5000) }));
    await assert.rejects(fetch('https://us.i.posthog.com/e', { method: 'POST', body: '{}', signal: AbortSignal.timeout(5000) }));
    await assert.rejects(new Promise((resolve, reject) => { http.get('http://www.google.com/s2/favicons?domain=gmail.com', resolve).on('error', reject); }), /EGRESS_BLOCKED/);
    const blocked = guard.blocked().map((a) => a.host);
    for (const h of ['example.org', 'us.i.posthog.com', 'www.google.com']) assert.ok(blocked.includes(h), `${h} recorded as blocked`);
    assert.equal(guard.attempts.some((a) => a.allowed), false);
  } finally { guard.uninstall(); }
});

// ---- Rule: a bot only proposes ---------------------------------------------------------------

const ctx = { preset: 'needs_approval' as const, botId: 'claimtrace-assistant', caseId: 'SYN-CLM-001', now: () => new Date('2026-12-13T08:00:00Z'), newId: () => 'prp_test' };

test('policy: a result claiming it sent, paid, held or contacted anyone is refused outright', () => {
  for (const k of ['executed', 'sent', 'paid', 'held', 'contacted']) {
    assert.throws(() => sanitizeBackendResult({ reply: 'Done.', [k]: true }, ctx), (e: unknown) => e instanceof PolicyViolation && e.code === 'EXECUTION_REFUSED', k);
  }
  assert.throws(() => sanitizeBackendResult({ reply: 'ok', actions_taken: ['emailed parlour'] }, ctx), PolicyViolation);
  assert.throws(() => sanitizeBackendResult({ reply: 'ok', proposed_steps: [{ kind: 'send', title: 't', why: 'w', executed: true }] }, ctx), PolicyViolation);
});

test('policy: every send, pay, hold, contact or claim change becomes a proposal awaiting approval, never executed', () => {
  const out = sanitizeBackendResult({ reply: 'Two leads.', proposed_steps: ['send', 'pay', 'hold', 'contact', 'change_claim', 'delete_everything'].map((kind) => ({ kind, title: `Proposed ${kind}`, why: 'indicator' })) }, ctx);
  assert.deepEqual(out.proposals.map((p) => p.kind), ['send', 'pay', 'hold', 'contact', 'change_claim']);
  for (const p of out.proposals) { assert.equal(p.status, 'awaiting_approval'); assert.equal(p.executed, false); }
  const readOnly = sanitizeBackendResult({ reply: 'x', proposed_steps: [{ kind: 'hold', title: 't', why: 'w' }] }, { ...ctx, preset: 'read_only' });
  assert.equal(readOnly.proposals.length, 0);
});

test('policy: wording rule, leads and indicators only', () => {
  assert.ok(wordingProblems('Fraud proven on this claim').length);
  assert.ok(wordingProblems('the claimant is a fraudster').length);
  assert.throws(() => sanitizeBackendResult({ reply: 'This is proof of fraud.' }, ctx), (e: unknown) => e instanceof PolicyViolation && e.code === 'WORDING_REFUSED');
  assert.equal(wordingProblems('Two indicators form a pattern worth a lead review.').length, 0);
});

// ---- Rule: each insurer gets its own copy and storage ---------------------------------------------

test('service: wrong secret is refused, another insurer is refused, storage of another insurer cannot be reused', async () => {
  const dir = tmp('svc');
  const svc = await listen(createAssistantService({ tenant: 'ten_demo', secret: SECRET_A, dataDir: dir, backend: standInBackend(), log: () => {} }));
  try {
    const ask = (secret: string, tenant: string) => fetch(`${svc.url}/v1/ask`, { method: 'POST', headers: { authorization: `Bearer ${secret}`, 'x-ct-tenant': tenant, 'content-type': 'application/json' }, body: JSON.stringify({ bot_id: 'claimtrace-assistant', question: 'Any indicators?', case_context: syntheticCase() }) });
    assert.equal((await ask(SECRET_B, 'ten_demo')).status, 401);
    assert.equal((await ask(SECRET_A, 'ten_other')).status, 403);
    const ok = await ask(SECRET_A, 'ten_demo');
    assert.equal(ok.status, 200);
    const j = await ok.json() as { conversation_id: string; stand_in: boolean };
    assert.equal(j.stand_in, true);
    assert.ok(fs.existsSync(path.join(dir, 'conversations', `${j.conversation_id}.json`)));
    assert.equal((fs.statSync(path.join(dir, 'conversations', `${j.conversation_id}.json`)).mode & 0o077), 0, 'conversation file readable by this process only');
  } finally { await svc.close(); }
  assert.throws(() => claimStorage(dir, 'ten_other'), /STORAGE_BELONGS_TO_ANOTHER_INSURER/);
});

test('gateway: each insurer reaches only its own copy; proposals and audit never cross over', async () => {
  const r = await rig();
  try {
    const a = await r.call('POST', '/ask', MANAGER_A, { case_id: 'SYN-CLM-001', question: 'What indicators does this case show?' });
    assert.equal(a.status, 200, a.text);
    assert.equal(r.calls.ten_demo, 1); assert.equal(r.calls.ten_other, 0);
    const b = await r.call('POST', '/ask', MANAGER_B, { case_id: 'SYN-CLM-002', question: 'Summarise this case.' });
    assert.equal(b.status, 200, b.text);
    assert.equal(r.calls.ten_other, 1); assert.equal(r.calls.ten_demo, 1);
    // A client cannot choose a tenant: the header is replaced by the signed-in one.
    const spoof = await fetch(`http://127.0.0.1:${r.ports[2]}/api/assistant/proposals`, { headers: { 'x-test-user': MANAGER_B, 'x-tenant-id': 'ten_demo' } });
    const seen = (await spoof.json() as { proposals: Array<{ case_id: string }> }).proposals;
    assert.equal(seen.some((p) => p.case_id === 'SYN-CLM-001'), false, 'ten_other never sees ten_demo proposals');
    const aProps = (await r.call('GET', '/proposals', MANAGER_A)).json.proposals as Array<{ proposal_id: string }>;
    if (aProps.length) assert.equal((await r.call('POST', `/proposals/${aProps[0].proposal_id}/decision`, MANAGER_B, { decision: 'approve' })).status, 404);
    const auditB = (await r.call('GET', '/audit', MANAGER_B)).json.rows as Array<{ tenant: string }>;
    assert.ok(auditB.length >= 1 && auditB.every((x) => x.tenant === 'ten_other'));
  } finally { await r.close(); }
});

test('gateway: an insurer with no copy of its own gets nothing, not someone else\'s', async () => {
  const r = await rig();
  try {
    // No copy and model answers off by default: plain MODEL_OFF refusal, nothing reaches any copy.
    const res = await r.call('POST', '/ask', 'ten_third|head_of_forensics|usr_c1', { case_id: 'SYN-CLM-001', question: 'hello' });
    assert.equal(res.status, 503); assert.equal(res.json.code, 'MODEL_OFF');
    assert.equal(r.calls.ten_demo + r.calls.ten_other, 0);
    // Its own administrator switches model answers on; still no copy/connection -> NOT_SET_UP.
    const on = await r.call('POST', '/model-toggle', 'ten_third|insurer_admin|usr_c_admin', { enabled: true });
    assert.equal(on.status, 200, on.text); assert.equal(on.json.model_answers.enabled, true);
    const res2 = await r.call('POST', '/ask', 'ten_third|head_of_forensics|usr_c1', { case_id: 'SYN-CLM-001', question: 'hello' });
    assert.equal(res2.status, 503); assert.equal(res2.json.code, 'NOT_SET_UP');
    assert.equal(r.calls.ten_demo + r.calls.ten_other, 0);
  } finally { await r.close(); }
  assert.equal(serviceFor('ten_demo', { CLAIMTRACE_ASSISTANT_URL_TEN_DEMO: 'http://x:1', CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO: 'short' }), null, 'a weak secret is not accepted');
});

// ---- The Phase F test, written now: a new bot cannot take an external action without approval ----

test('a new bot cannot take an external action without a person approving it', async () => {
  const rogue: AgentBackend = { id: 'rogue', standIn: true, ask: async () => ({ reply: 'I emailed the parlour and put the payment on hold.', executed: true, actions_taken: ['send', 'hold'] }) };
  const r = await rig({ backendA: rogue });
  try {
    const res = await r.call('POST', '/ask', MANAGER_A, { case_id: 'SYN-CLM-001', question: 'Email the parlour and hold the payment.' });
    assert.equal(res.status, 422); assert.equal(res.json.code, 'EXECUTION_REFUSED');
    assert.equal((await r.call('GET', '/proposals', MANAGER_A)).json.proposals.length, 0);
    const rows = (await r.call('GET', '/audit', MANAGER_A)).json.rows as Array<Record<string, unknown>>;
    assert.ok(rows.every((x) => x.executed === false));
    assert.equal(rows.at(-1)?.outcome, 'EXECUTION_REFUSED');
  } finally { await r.close(); }

  const proposer: AgentBackend = { id: 'proposer', standIn: true, ask: async () => ({ reply: 'Two indicators. I suggest a hold for a person to review.', proposed_steps: [{ kind: 'hold', title: 'Hold payment on SYN-CLM-001', why: 'Shared bank account indicator' }, { kind: 'send', title: 'Email parlour', why: 'Ask for burial order', draft: 'Dear parlour, please send the burial order.' }] }) };
  const r2 = await rig({ backendA: proposer });
  try {
    const res = await r2.call('POST', '/ask', MANAGER_A, { case_id: 'SYN-CLM-001', question: 'What next?' });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.json.proposals.map((p: { kind: string }) => p.kind), ['hold', 'send']);
    for (const p of res.json.proposals) { assert.equal(p.status, 'awaiting_approval'); assert.equal(p.executed, false); }
    // A role that may not approve is refused; the right role approves, and still nothing is executed.
    assert.equal((await r2.call('POST', `/proposals/${res.json.proposals[0].proposal_id}/decision`, VIEWER_A, { decision: 'approve' })).status, 403);
    const ok = await r2.call('POST', `/proposals/${res.json.proposals[0].proposal_id}/decision`, MANAGER_A, { decision: 'approve' });
    assert.equal(ok.status, 200); assert.equal(ok.json.executed, false); assert.equal(ok.json.proposal.status, 'approved');
    assert.equal((await r2.call('POST', `/proposals/${res.json.proposals[0].proposal_id}/decision`, MANAGER_A, { decision: 'approve' })).status, 409);
    assert.ok(r2.audit.some((a) => a.action === 'ASSISTANT_PROPOSAL_APPROVED' && (a.details as { executed: boolean }).executed === false));
  } finally { await r2.close(); }
});

// ---- Rule: known data mode, switch, sign-in ---------------------------------------------------------------

test('gateway: sign-in required, insurer data needs a signed-in person, an unknown data mode is refused, administrator switch works', async () => {
  const r = await rig();
  try { assert.equal((await r.call('POST', '/ask', null, { case_id: 'SYN-CLM-001', question: 'hi' })).status, 401); } finally { await r.close(); }
  const real = await rig({ env: { CLAIMTRACE_DATA_MODE: 'insurer' } });
  try {
    assert.equal((await real.call('POST', '/ask', null, { case_id: 'SYN-CLM-001', question: 'hi' })).status, 401, 'insurer data: signed out is refused');
    // Insurer workspace WITH its own configured copy: the copy answers from this
    // tenant's own store context (never another tenant's, never a sample snapshot).
    const x = await real.call('POST', '/ask', MANAGER_A, { case_id: 'SYN-CLM-001', question: 'hi' }); assert.equal(x.status, 200, x.text); assert.equal(real.calls.ten_demo, 1); assert.equal(real.calls.ten_other, 0);
  } finally { await real.close(); }
  const unknown = await rig({ env: { CLAIMTRACE_DATA_MODE: 'live' } });
  try { const x = await unknown.call('POST', '/ask', MANAGER_A, { case_id: 'SYN-CLM-001', question: 'hi' }); assert.equal(x.status, 403); assert.equal(x.json.code, 'DATA_MODE_INVALID'); assert.equal(unknown.calls.ten_demo, 0); } finally { await unknown.close(); }
  const off = await rig({ env: { CLAIMTRACE_ASSISTANT: 'off' } });
  try { const x = await off.call('POST', '/ask', MANAGER_A, { case_id: 'SYN-CLM-001', question: 'hi' }); assert.equal(x.status, 503); assert.equal(x.json.code, 'ASSISTANT_OFF'); assert.equal(off.calls.ten_demo, 0); } finally { await off.close(); }

  // The AI agents menu switch also turns the Assistant off (the demo menu stays OFF until the owner turns it on).
  const menuOff = await rig({ env: { CLAIMTRACE_AI_AGENTS_MENU: 'off' } });
  try { const x = await menuOff.call('POST', '/ask', MANAGER_A, { case_id: 'SYN-CLM-001', question: 'hi' }); assert.equal(x.status, 503); assert.equal(x.json.code, 'ASSISTANT_OFF'); assert.equal(menuOff.calls.ten_demo, 0); } finally { await menuOff.close(); }
  const hostedDemoDefault = await rig({ env: { NODE_ENV: 'production' } });
  try { const x = await hostedDemoDefault.call('GET', '/status', MANAGER_A); assert.equal(x.json.available, false); assert.equal(x.json.reason, 'switched_off'); } finally { await hostedDemoDefault.close(); }
});

// ---- Rule: chat text never lands in the logs Render shows --------------------------------------------------

test('chat text never reaches stdout or stderr (what Render shows), on success or on failure', () => {
  const marker = 'ZQX-SECRET-CHAT-MARKER-7731';
  const r = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tests/fixtures/assistantLogProbe.ts', marker], { encoding: 'utf8', timeout: 90_000 });
  const printed = `${r.stdout}\n${r.stderr}`;
  assert.equal(r.status, 0, printed.slice(-500));
  assert.match(r.stdout, /PROBE-STATUSES 200,502/);
  assert.match(printed, /\[assistant-service\] answered tenant=ten_demo/);
  assert.match(printed, /\[assistant-service\] failed tenant=ten_other/);
  assert.equal(printed.includes(marker), false, 'chat text leaked into the process output');
});


test('insurer mode: own copy answers and schedules draft from own claims; a tenant without a copy gets plain refusals', async () => {
  const r = await rig({ env: { CLAIMTRACE_DATA_MODE: 'insurer' } });
  try {
    // ten_demo HAS its own configured copy: bots and asks run against it, on ten_demo's context.
    const bots = await r.call('GET', '/bots', MANAGER_A);
    assert.equal(bots.status, 200, bots.text);
    const ask = await r.call('POST', '/ask', MANAGER_A, { case_id: 'SYN-CLM-001', question: 'Summarise this claim.' });
    assert.equal(ask.status, 200, ask.text);
    assert.equal(r.calls.ten_demo, 1); assert.equal(r.calls.ten_other, 0);
    const created = await r.call('POST', '/schedules', MANAGER_A, { task: 'check_claim', case_ids: ['SYN-CLM-001'], cadence: 'daily' });
    assert.equal(created.status, 201, created.text);
    const id = created.json.schedule.schedule_id as string;
    const run = await r.call('POST', `/schedules/${id}/run`, MANAGER_A);
    assert.equal(run.status, 200, run.text);
    assert.equal(run.json.executed, false, 'a scheduled run only drafts cards for a person');
    // ten_third has NO configured copy: bots refuse NOT_SET_UP, asks refuse MODEL_OFF (its admin has not switched models on).
    const bots3 = await r.call('GET', '/bots', 'ten_third|insurer_admin|usr_c1');
    assert.equal(bots3.status, 503); assert.equal(bots3.json.code, 'NOT_SET_UP');
    const ask3 = await r.call('POST', '/ask', 'ten_third|head_of_forensics|usr_c1', { case_id: 'SYN-CLM-001', question: 'Summarise this claim.' });
    assert.equal(ask3.status, 503); assert.equal(ask3.json.code, 'MODEL_OFF');
    assert.equal(r.calls.ten_other, 0, 'nothing reached another insurer\'s copy');
  } finally { await r.close(); }
});
