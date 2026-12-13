// ClaimTrace Assistant, Phase C: the six task buttons, check cards, the group room.
// SYNTHETIC DATA, no real people. No test here reaches the internet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { createAssistantService } from './service';
import { ROOM_BOTS, TASKS, standInBackend, type AgentBackend, type CaseContext } from './backend';
import { assistantGateway } from './gateway';
import { emptyRegistry, listViews } from './bots';
import { isApprovedLookupHost, registerLink } from './allowlist';
import { sanitizeBackendResult, wordingProblems } from './policy';
import { lintOutboundMessage } from '../../src/lib/engine/lint';
import type { RoleId } from '../../src/lib/engine/types';
import { NahaShieldStore } from '../store';

const SECRET = 'c'.repeat(40);
const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `ct-assistant-c-${name}-`));
const store = new NahaShieldStore('ws_' + 'c3'.repeat(16));
(store as unknown as { stateFile: string }).stateFile = path.join(tmp('store'), 'state.json');
const ready = store.init();
const claims = () => store.getSnapshot().claims_preview;
const ctxOf = (id: string) => store.getClaimAgentContext(id) as unknown as CaseContext;

const listen = (app: express.Express) => new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
  const server = http.createServer(app).listen(0, '127.0.0.1', () => {
    resolve({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) });
  });
});

async function rig(backend: AgentBackend = standInBackend(() => new Date('2026-12-13T08:00:00Z'))) {
  await ready;
  const svc = await listen(createAssistantService({ tenant: 'ten_demo', secret: SECRET, dataDir: tmp('svc'), backend, log: () => {} }));
  const audit: Array<Record<string, unknown>> = [];
  const app = express();
  app.use((req, _res, next) => {
    const [tenant, role, id] = String(req.headers['x-test-user'] ?? '').split('|');
    if (id) { (req as unknown as { authUser: unknown }).authUser = { user: { user_id: id, role, tenant_id: tenant }, via: 'token' }; req.headers['x-tenant-id'] = tenant; }
    next();
  });
  app.use('/api/assistant', assistantGateway({
    env: { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_ASSISTANT_URL_TEN_DEMO: svc.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO: SECRET },
    loginOn: () => true, dataDir: tmp('ledger'),
    caseContext: (_r, id) => ctxOf(id),
    peers: () => claims().map((c) => ({ claim_id: c.claim_id, parlour_name: c.parlour_name, certifier_cluster_id: c.certifier_cluster_id, avs_r_status: c.avs_r_status })),
    actor: (req) => { const [, role, id] = String(req.headers['x-test-user']).split('|'); return { role: role as RoleId, userId: id, displayName: id }; },
    audit: (_r, row) => { audit.push(row); },
  }));
  const gw = await listen(app);
  const call = async (method: string, p: string, body?: unknown, user = LEAD) => {
    const r = await fetch(`${gw.url}/api/assistant${p}`, { method, headers: { 'content-type': 'application/json', 'x-test-user': user }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let json: any; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, json, text };
  };
  return { call, audit, close: async () => { await gw.close(); await svc.close(); } };
}
const LEAD = 'ten_demo|head_of_forensics|usr_lead';
const FINANCE = 'ten_demo|finance_cfo|usr_fin';

test('each of the six task buttons answers on a sample case with no question typed', async () => {
  const r = await rig();
  try {
    const id = claims()[0].claim_id;
    for (const task of Object.keys(TASKS).filter((t) => t !== 'ask')) {
      const x = await r.call('POST', '/ask', { case_id: id, task });
      assert.equal(x.status, 200, `${task}: ${x.text}`);
      assert.equal(x.json.task, task);
      assert.match(x.json.reply, new RegExp(id));
      assert.match(x.json.reply, /Leads, not findings\. A person decides\./);
      assert.deepEqual(wordingProblems(x.json.reply), [], task);
      for (const p of x.json.proposals) { assert.equal(p.status, 'awaiting_approval'); assert.equal(p.executed, false); }
    }
    const st = await r.call('GET', '/status');
    assert.deepEqual(st.json.tasks.map((t: { label: string }) => t.label), ['Check a claim', 'Find connections', 'Verify a doctor, lawyer or parlour', 'Review a document', 'Draft a letter', 'Explain a lead']);
  } finally { await r.close(); }
});

test('Check a claim gives plain-language indicators and a hold card for a bank mismatch, never a done action', async () => {
  const r = await rig();
  try {
    const mismatch = claims().find((c) => c.avs_r_status === 'MISMATCH')!;
    const x = await r.call('POST', '/ask', { case_id: mismatch.claim_id, task: 'check_claim' });
    assert.match(x.json.reply, /Bank account holder did not match the claimant\./);
    const hold = x.json.proposals.find((p: { kind: string }) => p.kind === 'hold');
    assert.ok(hold, 'a hold is proposed, not done');
    assert.match(hold.summary, /Hold payment until a person checks\?$/);
  } finally { await r.close(); }
});

test('Find connections names other sample cases with the same doctor group or parlour, and proposes nothing', async () => {
  const r = await rig();
  try {
    const book = claims();
    const c = book.find((k) => k.certifier_cluster_id && book.some((o) => o.claim_id !== k.claim_id && o.certifier_cluster_id === k.certifier_cluster_id))!;
    const peers = book.filter((o) => o.claim_id !== c.claim_id && o.certifier_cluster_id === c.certifier_cluster_id).map((o) => o.claim_id);
    const x = await r.call('POST', '/ask', { case_id: c.claim_id, task: 'find_connections' });
    for (const p of peers) assert.match(x.json.reply, new RegExp(p));
    assert.match(x.json.reply, /often innocent/);
    assert.equal(x.json.proposals.length, 0);
  } finally { await r.close(); }
});

test('Verify makes check cards whose register link comes only from the six approved sites; a person records the result', async () => {
  const r = await rig();
  try {
    const c = claims().find((k) => k.certifier_cluster_id)!;
    const x = await r.call('POST', '/ask', { case_id: c.claim_id, task: 'verify_professional' });
    const checks = x.json.proposals.filter((p: { kind: string }) => p.kind === 'verify');
    assert.deepEqual(checks.map((p: { register: string }) => p.register).sort(), ['cipc', 'hpcsa']);
    for (const p of checks) {
      const u = new URL(p.link.url);
      assert.equal(u.protocol, 'https:'); assert.equal(isApprovedLookupHost(u.hostname), true, u.hostname);
    }
    const doctor = checks.find((p: { register: string }) => p.register === 'hpcsa');
    // Opening the register is logged with the time; finance cannot record; the lead records "found".
    assert.equal((await r.call('POST', `/proposals/${doctor.proposal_id}/opened`, {})).status, 200);
    assert.equal((await r.call('POST', `/proposals/${doctor.proposal_id}/decision`, { decision: 'approve' })).status, 400, 'a check is recorded, not approved');
    assert.equal((await r.call('POST', `/proposals/${doctor.proposal_id}/decision`, { decision: 'found' }, FINANCE)).status, 403);
    // Found needs the person's own screenshot of the register page they searched.
    assert.equal((await r.call('POST', `/proposals/${doctor.proposal_id}/decision`, { decision: 'found' })).json.code, 'SCREENSHOT_REQUIRED');
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+p9ah2QAAAABJRU5ErkJggg==';
    const ok = await r.call('POST', `/proposals/${doctor.proposal_id}/decision`, { decision: 'found', screenshot: png });
    assert.equal(ok.status, 200); assert.equal(ok.json.proposal.status, 'recorded'); assert.equal(ok.json.proposal.result, 'found'); assert.equal(ok.json.executed, false);
    const parlour = checks.find((p: { register: string }) => p.register === 'cipc');
    assert.equal((await r.call('POST', `/proposals/${parlour.proposal_id}/decision`, { decision: 'skip' })).json.proposal.status, 'declined');
    const rows = (await r.call('GET', '/audit')).json.rows as Array<Record<string, unknown>>;
    const opened = rows.find((w) => w.type === 'opened_register');
    assert.ok(opened && typeof opened.at === 'string' && opened.register === 'hpcsa' && opened.user === 'usr_lead');
    assert.ok(rows.some((w) => w.type === 'decision' && w.decision === 'recorded:found'));
    const csv = (await r.call('GET', '/audit?format=csv')).text;
    assert.match(csv, /opened https:\/\/isystems\.hpcsa\.co\.za\/iregister\//);
  } finally { await r.close(); }
});

test('a bot cannot invent a register: check cards for any other site are dropped', () => {
  const ctx = { preset: 'needs_approval' as const, botId: 'claimtrace-assistant', caseId: 'SYN-CLM-001', now: () => new Date('2026-12-13T08:00:00Z'), newId: () => 'prp_x' };
  const out = sanitizeBackendResult({ reply: 'Two checks.', proposed_steps: [
    { kind: 'verify', register: 'evil', title: 'Check doctor on lookup-site.invalid', why: 'w' },
    { kind: 'verify', title: 'No register at all', why: 'w' },
    { kind: 'verify', register: 'saflii', title: 'Check court records', why: 'w' },
  ] }, ctx);
  assert.deepEqual(out.proposals.map((p) => p.register), ['saflii']);
  assert.equal(registerLink('evil'), null);
  for (const id of ['hpcsa', 'lpc', 'fsca', 'cipc', 'saflii', 'municipal']) assert.equal(isApprovedLookupHost(new URL(registerLink(id)!.url).hostname), true, id);
});

test('Draft a letter: the parlour email is a draft card that passes the tipping-off check; nothing is sent', async () => {
  const r = await rig();
  try {
    const c = claims()[0];
    const x = await r.call('POST', '/ask', { case_id: c.claim_id, task: 'draft_letter' });
    const email = x.json.proposals.find((p: { title: string }) => p.title.startsWith(`Email ${c.parlour_name}`));
    assert.ok(email, x.text);
    assert.equal(email.kind, 'send'); assert.equal(email.status, 'awaiting_approval');
    assert.equal(email.summary, 'Ask the parlour for its invoice. Nothing is sent until you approve.');
    assert.equal(lintOutboundMessage(email.draft).ok, true);
    assert.match(email.draft, /invoice/);
    const ok = await r.call('POST', `/proposals/${email.proposal_id}/decision`, { decision: 'approve' });
    assert.equal(ok.json.executed, false);
    assert.match(ok.json.note, /Nothing was sent or changed automatically/);
  } finally { await r.close(); }
});

test('Explain a lead and Review a document only explain: no cards', async () => {
  const r = await rig();
  try {
    const id = claims()[0].claim_id;
    const e = await r.call('POST', '/ask', { case_id: id, task: 'explain_lead' });
    assert.match(e.json.reply, /Could be innocent:/);
    assert.equal(e.json.proposals.length, 0);
    const d = await r.call('POST', '/ask', { case_id: id, task: 'review_document' });
    assert.match(d.json.reply, /document/);
    assert.equal(d.json.proposals.length, 0);
  } finally { await r.close(); }
});

test('group room: every bot answers in one room, specialists first; only the Assistant may propose', async () => {
  const r = await rig();
  try {
    const id = claims().find((c) => c.avs_r_status === 'MISMATCH')!.claim_id;
    const x = await r.call('POST', '/ask', { case_id: id, task: 'check_claim', room: true });
    assert.equal(x.status, 200, x.text);
    assert.equal(x.json.room, true);
    assert.deepEqual(x.json.answers.map((a: { bot: { id: string } }) => a.bot.id).sort(), ROOM_BOTS.map((b) => b.id).sort());
    assert.equal(x.json.answers.at(-1).bot.id, 'claimtrace-assistant', 'the Assistant wraps up last');
    assert.ok(x.json.proposals.length >= 1);
    assert.ok(x.json.proposals.every((p: { bot_id: string }) => p.bot_id === 'claimtrace-assistant'));
    const row = ((await r.call('GET', '/audit')).json.rows as Array<Record<string, unknown>>).at(-1)!;
    assert.equal(row.bot, 'group-room'); assert.equal((row.answers as unknown[]).length, ROOM_BOTS.length);
    assert.ok(r.audit.some((a) => a.action === 'ASSISTANT_ASKED' && (a.details as { bots: number }).bots === ROOM_BOTS.length));
  } finally { await r.close(); }
});

test('group room: a read-only specialist that tries to propose gets no card, and an uninvited bot is refused', async () => {
  const pushy: AgentBackend = { id: 'pushy', standIn: true, ask: async (i) => ({ reply: `${i.botId} has one indicator.`, proposed_steps: [{ kind: 'hold', title: `Hold from ${i.botId}`, why: 'w' }] }) };
  const r = await rig(pushy);
  try {
    const x = await r.call('POST', '/ask', { case_id: claims()[0].claim_id, task: 'check_claim', room: true });
    assert.equal(x.status, 200, x.text);
    assert.deepEqual(x.json.proposals.map((p: { title: string }) => p.title), ['Hold from claimtrace-assistant']);
  } finally { await r.close(); }
});

test('gateway refuses an answer from a bot it did not ask, and records the refusal', async () => {
  await ready;
  // A copy that lists the normal bots but slips in an answer from a bot nobody asked.
  const forged = (async (url: string | URL) => new Response(JSON.stringify(String(url).endsWith('/v1/bots')
    ? { bots: listViews(emptyRegistry()), all_stopped: null, templates: [] }
    : { answers: [{ bot_id: 'claimtrace-assistant', reply: 'ok' }, { bot_id: 'evil-bot', reply: 'I am new here.' }] }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
  const dir = tmp('forged');
  const app = express();
  app.use((req, _res, next) => { (req as unknown as { authUser: unknown }).authUser = { user: { user_id: 'usr_lead', role: 'claims_manager', tenant_id: 'ten_demo' }, via: 'token' }; req.headers['x-tenant-id'] = 'ten_demo'; next(); });
  app.use('/api/assistant', assistantGateway({
    env: { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_ASSISTANT_URL_TEN_DEMO: 'http://127.0.0.1:9', CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO: SECRET },
    loginOn: () => true, dataDir: dir, fetchImpl: forged,
    caseContext: (_r, id) => ctxOf(id),
    actor: () => ({ role: 'head_of_forensics', userId: 'usr_lead', displayName: 'Lead' }),
  }));
  const gw = await listen(app);
  try {
    const r = await fetch(`${gw.url}/api/assistant/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ case_id: claims()[0].claim_id, task: 'check_claim', room: true }) });
    assert.equal(r.status, 422);
    assert.equal((await r.json() as { code: string }).code, 'UNKNOWN_BOT');
    const rows = fs.readFileSync(path.join(dir, 'ten_demo', 'ledger.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(rows.at(-1).outcome, 'UNKNOWN_BOT');
    assert.equal(fs.existsSync(path.join(dir, 'ten_demo', 'proposals.json')), false, 'no card was created');
  } finally { await gw.close(); }
});

test('pressing a task again does not pile up cards; Needs your OK lists money holds first', async () => {
  const r = await rig();
  try {
    const id = claims().find((c) => c.avs_r_status === 'MISMATCH')!.claim_id;
    const first = await r.call('POST', '/ask', { case_id: id, task: 'check_claim' });
    const again = await r.call('POST', '/ask', { case_id: id, task: 'check_claim' });
    assert.deepEqual(again.json.proposals.map((p: { proposal_id: string }) => p.proposal_id), first.json.proposals.map((p: { proposal_id: string }) => p.proposal_id));
    await r.call('POST', '/ask', { case_id: id, task: 'verify_professional' });
    await r.call('POST', '/ask', { case_id: id, task: 'draft_letter' });
    const waiting = (await r.call('GET', '/proposals')).json.proposals.filter((p: { status: string }) => p.status === 'awaiting_approval');
    const keys = waiting.map((p: { case_id: string; kind: string; title: string }) => `${p.case_id}|${p.kind}|${p.title}`);
    assert.equal(new Set(keys).size, keys.length, 'no duplicate cards');
    assert.equal(waiting[0].kind, 'hold');
    const kinds = waiting.map((p: { kind: string }) => p.kind);
    assert.ok(kinds.lastIndexOf('send') < kinds.indexOf('verify') && kinds.lastIndexOf('verify') < kinds.indexOf('change_claim'), kinds.join(','));
    // Once decided, asking again may raise a new card for a person to see.
    await r.call('POST', `/proposals/${waiting[0].proposal_id}/decision`, { decision: 'decline' });
    const third = await r.call('POST', '/ask', { case_id: id, task: 'check_claim' });
    assert.notEqual(third.json.proposals.find((p: { kind: string }) => p.kind === 'hold').proposal_id, waiting[0].proposal_id);
  } finally { await r.close(); }
});
