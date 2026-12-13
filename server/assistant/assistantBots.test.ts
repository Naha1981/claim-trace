// ClaimTrace Assistant, Phase D: ready-made bots, the bot builder with review, per-bot limits
// and the stop switches (owner rule 6). SYNTHETIC DATA, no real people. No internet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { createAssistantService } from './service';
import { READY_MADE_BOTS, DEFAULT_ROOM_IDS, standInBackend, type AgentBackend, type CaseContext } from './backend';
import { assistantGateway } from './gateway';
import { BOT_TEMPLATES, BotRuleError, validateBotSpec } from './bots';
import { presetAllows, sanitizeBackendResult, wordingProblems } from './policy';
import type { RoleId } from '../../src/lib/engine/types';
import { NahaShieldStore } from '../store';

const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `ct-assistant-d-${name}-`));
const store = new NahaShieldStore('ws_' + 'd4'.repeat(16));
(store as unknown as { stateFile: string }).stateFile = path.join(tmp('store'), 'state.json');
const ready = store.init();
const claims = () => store.getSnapshot().claims_preview;
const ctxOf = (id: string) => store.getClaimAgentContext(id) as unknown as CaseContext;

const listen = (app: express.Express) => new Promise<{ url: string; close: () => Promise<void> }>((resolve) => {
  const server = http.createServer(app).listen(0, '127.0.0.1', () => {
    resolve({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) });
  });
});

// People (tenant|desk role|user id). Two different heads of forensics, so "a different person" can be tested.
const BUILDER = 'ten_demo|head_of_forensics|usr_builder';
const PEER = 'ten_demo|head_of_forensics|usr_peer';
const COMPLIANCE = 'ten_demo|compliance_dpo|usr_dpo';
const LEGAL = 'ten_demo|legal_recoveries|usr_legal';
const FINANCE = 'ten_demo|finance_cfo|usr_fin';
const OTHER_INSURER = 'ten_other|head_of_forensics|usr_other';

async function rig(opts: { backend?: AgentBackend; clock?: { ms: number } } = {}) {
  await ready;
  const clock = opts.clock;
  const lines: string[] = [];
  const mk = (tenant: string, secret: string) => listen(createAssistantService({ tenant, secret, dataDir: tmp(tenant), backend: opts.backend ?? standInBackend(() => new Date('2026-12-13T08:00:00Z')), log: (l) => lines.push(l), ...(clock ? { now: () => new Date(clock.ms) } : {}) }));
  const [a, b] = await Promise.all([mk('ten_demo', 'd'.repeat(40)), mk('ten_other', 'e'.repeat(40))]);
  const audit: Array<Record<string, unknown>> = [];
  const app = express();
  app.use((req, _res, next) => {
    const [tenant, role, id] = String(req.headers['x-test-user'] ?? '').split('|');
    if (id) { (req as unknown as { authUser: unknown }).authUser = { user: { user_id: id, role, tenant_id: tenant }, via: 'token' }; req.headers['x-tenant-id'] = tenant; }
    next();
  });
  app.use('/api/assistant', assistantGateway({
    env: { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_ASSISTANT_URL_TEN_DEMO: a.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO: 'd'.repeat(40), CLAIMTRACE_ASSISTANT_URL_TEN_OTHER: b.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_OTHER: 'e'.repeat(40) },
    loginOn: () => true, dataDir: tmp('ledger'),
    caseContext: (_r, id) => ctxOf(id),
    actor: (req) => { const [, role, id] = String(req.headers['x-test-user']).split('|'); return { role: role as RoleId, userId: id, displayName: id }; },
    audit: (_r, row) => { audit.push(row); },
    ...(clock ? { now: () => new Date(clock.ms) } : {}),
  }));
  const gw = await listen(app);
  const call = async (method: string, p: string, body: unknown, user: string) => {
    const r = await fetch(`${gw.url}/api/assistant${p}`, { method, headers: { 'content-type': 'application/json', 'x-test-user': user }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    let json: any; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, json, text };
  };
  const act = (user: string, body: Record<string, unknown>) => call('POST', '/bots/action', body, user);
  const ask = (user: string, body: Record<string, unknown>) => call('POST', '/ask', { case_id: claims()[0].claim_id, ...body }, user);
  const bots = async (user = BUILDER) => (await call('GET', '/bots', undefined, user)).json;
  return { call, act, ask, bots, audit, lines, close: async () => { await gw.close(); await a.close(); await b.close(); } };
}
const template = (key: string) => structuredClone(BOT_TEMPLATES.find((t) => t.key === key)!.spec);

// ---- Ready-made bots ---------------------------------------------------------------------------

test('ready-made bots: one for each of the 12 existing specialists, with honest labels', async () => {
  const team = JSON.parse(fs.readFileSync('server/insuranceTeam.json', 'utf8')) as Array<{ id: string; name: string }>;
  assert.equal(READY_MADE_BOTS.length, 12);
  assert.deepEqual(READY_MADE_BOTS.map((b) => b.team_id).sort(), team.map((t) => t.id).sort(), 'every specialist becomes exactly one bot');
  assert.equal(new Set(READY_MADE_BOTS.map((b) => b.id)).size, 12);
  const general = READY_MADE_BOTS.filter((b) => b.rules === 'general').map((b) => b.id).sort();
  assert.deepEqual(general, ['agent-remuneration', 'consent-interest', 'estate-benefit', 'privacy-assurance', 'public-source-research']);
  for (const b of READY_MADE_BOTS) { assert.ok(b.tasks.length >= 1, b.id); assert.deepEqual(wordingProblems(`${b.name} ${b.job}`), [], b.id); }
});

test('every ready-made bot answers its own task on a sample case, and the general-rule bots say so', async () => {
  const r = await rig();
  try {
    for (const b of READY_MADE_BOTS) {
      const x = await r.ask(BUILDER, { bot_id: b.id, task: b.tasks[0] });
      assert.equal(x.status, 200, `${b.id}: ${x.text}`);
      assert.equal(x.json.answers[0].bot.id, b.id);
      assert.deepEqual(wordingProblems(x.json.reply), [], b.id);
      if (b.rules === 'general') assert.match(x.json.reply, /general claim rules/, b.id);
      else assert.doesNotMatch(x.json.reply, /general claim rules/, b.id);
      for (const p of x.json.proposals) assert.equal(p.executed, false);
    }
    const privacy = await r.ask(BUILDER, { bot_id: 'privacy-assurance', task: 'check_claim' });
    assert.match(privacy.json.reply, /Nothing left ClaimTrace: no AI model, no outside service, nothing sent\./);
    const research = await r.ask(BUILDER, { bot_id: 'public-source-research', task: 'verify_professional' });
    assert.ok(research.json.proposals.length >= 1 && research.json.proposals.every((p: { kind: string }) => p.kind === 'verify'));
    // A bot refuses a task it does not do.
    const wrong = await r.ask(BUILDER, { bot_id: 'document-evidence', task: 'draft_letter' });
    assert.equal(wrong.status, 400); assert.equal(wrong.json.code, 'BOT_TASK');
  } finally { await r.close(); }
});

// ---- Permission levels -----------------------------------------------------------------------

test('permission levels: Read only raises nothing; Draft only only drafts and register checks; Needs approval may suggest a hold', () => {
  const steps = [
    { kind: 'hold', title: 'Hold payment', why: 'w' },
    { kind: 'send', title: 'Letter with draft', why: 'w', draft: 'Dear claimant, please send the burial order.' },
    { kind: 'send', title: 'Letter without draft', why: 'w' },
    { kind: 'verify', register: 'hpcsa', title: 'Check doctor', why: 'w' },
    { kind: 'contact', title: 'Phone the claimant', why: 'w' },
    { kind: 'change_claim', title: 'Save note', why: 'w' },
  ];
  const kinds = (preset: 'read_only' | 'draft_only' | 'needs_approval') => sanitizeBackendResult({ reply: 'ok', proposed_steps: steps }, { preset, botId: 'b', caseId: 'SYN-CLM-001', now: () => new Date(0), newId: () => 'p' }).proposals.map((p) => p.title);
  assert.deepEqual(kinds('read_only'), []);
  assert.deepEqual(kinds('draft_only'), ['Letter with draft', 'Check doctor']);
  assert.equal(kinds('needs_approval').length, 5, 'up to five cards per answer');
  assert.equal(presetAllows('draft_only', 'pay', true), false);
  assert.equal(presetAllows('draft_only', 'hold', true), false);
});

// ---- The builder's checks ------------------------------------------------------------------------

test('builder checks: no acting on its own, no accusing words, no impersonation, honest tasks and limits; every template passes', () => {
  const base = template('funeral-parlour-pattern');
  const bad = (patch: Record<string, unknown>, code: string) => assert.throws(() => validateBotSpec({ ...base, ...patch }), (e: unknown) => e instanceof BotRuleError && e.code === code, code);
  bad({ instructions: 'Send emails automatically to every parlour.' }, 'BOT_AUTONOMY');
  bad({ job: 'Approve claims for the claims team each morning.' }, 'BOT_AUTONOMY');
  bad({ instructions: 'Call out every fraudster you find.' }, 'BOT_WORDING');
  bad({ name: 'ClaimTrace Assistant 2' }, 'BOT_NAME_TAKEN');
  bad({ name: 'Document Evidence' }, 'BOT_NAME_TAKEN');
  bad({ tasks: ['draft_letter'] }, 'BOT_TASKS');
  bad({ per_hour: 50, per_day: 10 }, 'BOT_LIMITS');
  bad({ per_day: 999999 }, 'BOT_LIMITS');
  bad({ preset: 'full_access' }, 'BOT_PRESET');
  bad({ based_on: 'some-outside-bot' }, 'BOT_BASE');
  bad({ telemetry: true }, 'BOT_UNKNOWN_FIELD');
  bad({ roles: ['root'] }, 'BOT_ROLES');
  assert.ok(BOT_TEMPLATES.length >= 19);
  for (const t of BOT_TEMPLATES) assert.doesNotThrow(() => validateBotSpec(t.spec), t.key);
});

// ---- Build, review, publish --------------------------------------------------------------------

test('a new bot is a draft until a different person publishes it; drafts cannot be asked', async () => {
  const r = await rig();
  try {
    assert.equal((await r.act(FINANCE, { action: 'create', spec: template('funeral-parlour-pattern') })).status, 403, 'finance cannot build');
    const made = await r.act(BUILDER, { action: 'create', spec: template('funeral-parlour-pattern') });
    assert.equal(made.status, 200, made.text);
    const id = made.json.bot_id as string;
    assert.equal(made.json.bot.status, 'draft'); assert.equal(made.json.bot.usable, false);
    const early = await r.ask(BUILDER, { bot_id: id, task: 'check_claim' });
    assert.equal(early.status, 423); assert.equal(early.json.code, 'BOT_NOT_PUBLISHED');
    assert.equal((await r.act(BUILDER, { action: 'publish', bot_id: id })).json.code, 'NOT_IN_REVIEW');
    assert.equal((await r.act(BUILDER, { action: 'submit', bot_id: id })).status, 200);
    const self = await r.act(BUILDER, { action: 'publish', bot_id: id });
    assert.equal(self.status, 403); assert.equal(self.json.code, 'FOUR_EYES');
    assert.equal((await r.act(LEGAL, { action: 'publish', bot_id: id })).status, 403, 'legal cannot review bots');
    const back = await r.act(PEER, { action: 'send_back', bot_id: id, note: 'Name the parlour counts first.' });
    assert.equal(back.json.bot.status, 'draft'); assert.equal(back.json.bot.review_note, 'Name the parlour counts first.');
    await r.act(BUILDER, { action: 'submit', bot_id: id });
    const pub = await r.act(PEER, { action: 'publish', bot_id: id });
    assert.equal(pub.status, 200, pub.text); assert.equal(pub.json.bot.status, 'published'); assert.equal(pub.json.bot.published_by, 'usr_peer');
    const x = await r.ask(FINANCE, { bot_id: id, task: 'check_claim' });
    assert.equal(x.status, 200, x.text); assert.equal(x.json.answers[0].bot.name, 'Funeral: parlour and payout patterns');
    assert.equal(x.json.proposals.length, 0, 'a Read only bot raises no cards');
    // Changing a published bot sends it back through review.
    assert.equal((await r.act(BUILDER, { action: 'update', bot_id: id, spec: template('funeral-parlour-pattern') })).json.code, 'NOT_A_DRAFT');
    const reopened = await r.act(BUILDER, { action: 'reopen', bot_id: id });
    assert.equal(reopened.json.bot.status, 'draft'); assert.equal(reopened.json.bot.version, 2);
    assert.equal((await r.ask(BUILDER, { bot_id: id, task: 'check_claim' })).json.code, 'BOT_NOT_PUBLISHED');
    // Ready-made bots cannot be edited.
    assert.equal((await r.act(BUILDER, { action: 'update', bot_id: 'document-evidence', spec: template('funeral-parlour-pattern') })).json.code, 'READY_MADE');
  } finally { await r.close(); }
});

test('a bot that may suggest a payment hold must be published by Compliance', async () => {
  const r = await rig();
  try {
    const spec = { ...template('base-investigator-lead'), name: 'Hold suggester', preset: 'needs_approval' };
    const id = (await r.act(BUILDER, { action: 'create', spec })).json.bot_id;
    await r.act(BUILDER, { action: 'submit', bot_id: id });
    const peer = await r.act(PEER, { action: 'publish', bot_id: id });
    assert.equal(peer.status, 403); assert.equal(peer.json.code, 'COMPLIANCE_REVIEW');
    assert.equal((await r.act(COMPLIANCE, { action: 'publish', bot_id: id })).status, 200);
    const mismatch = claims().find((c) => c.avs_r_status === 'MISMATCH')!.claim_id;
    const x = await r.ask(BUILDER, { bot_id: id, task: 'check_claim', case_id: mismatch });
    assert.ok(x.json.proposals.some((p: { kind: string; status: string }) => p.kind === 'hold' && p.status === 'awaiting_approval'));
  } finally { await r.close(); }
});

test('a Draft only insurer bot writes drafts but can never raise a hold, even if its brain tries', async () => {
  const pushy: AgentBackend = { id: 'pushy', standIn: true, ask: async () => ({ reply: 'Two steps.', proposed_steps: [{ kind: 'hold', title: 'Hold it', why: 'w' }, { kind: 'send', title: 'Letter', why: 'w', draft: 'Dear claimant, please send the burial order.' }] }) };
  const r = await rig({ backend: pushy });
  try {
    const id = (await r.act(BUILDER, { action: 'create', spec: { ...template('base-claims-sla'), name: 'Letter helper' } })).json.bot_id;
    await r.act(BUILDER, { action: 'submit', bot_id: id });
    await r.act(PEER, { action: 'publish', bot_id: id });
    const x = await r.ask(BUILDER, { bot_id: id, task: 'draft_letter' });
    assert.deepEqual(x.json.proposals.map((p: { title: string }) => p.title), ['Letter']);
  } finally { await r.close(); }
});

// ---- Stop switches ----------------------------------------------------------------------------

test('stop one bot: it refuses at once, the room carries on without it; only a builder starts it again', async () => {
  const r = await rig();
  try {
    assert.equal((await r.act(FINANCE, { action: 'stop', bot_id: 'document-evidence' })).status, 403);
    assert.equal((await r.act(LEGAL, { action: 'stop', bot_id: 'document-evidence' })).status, 200, 'legal can press stop');
    const x = await r.ask(BUILDER, { bot_id: 'document-evidence', task: 'review_document' });
    assert.equal(x.status, 423); assert.equal(x.json.code, 'BOT_STOPPED');
    const room = await r.ask(BUILDER, { task: 'check_claim', room: true });
    assert.equal(room.status, 200, room.text);
    const who = room.json.answers.map((a: { bot: { id: string } }) => a.bot.id);
    assert.equal(who.includes('document-evidence'), false);
    assert.equal(who.length, DEFAULT_ROOM_IDS.length - 1);
    assert.equal((await r.call('GET', '/status', undefined, BUILDER)).json.room.some((b: { id: string }) => b.id === 'document-evidence'), false);
    assert.equal((await r.act(LEGAL, { action: 'start', bot_id: 'document-evidence' })).status, 403, 'starting again needs a builder');
    assert.equal((await r.act(BUILDER, { action: 'start', bot_id: 'document-evidence' })).status, 200);
    assert.equal((await r.ask(BUILDER, { bot_id: 'document-evidence', task: 'review_document' })).status, 200);
  } finally { await r.close(); }
});

test('stop all: every bot refuses, including the ClaimTrace Assistant and the room, until a builder starts them', async () => {
  const r = await rig();
  try {
    assert.equal((await r.act(LEGAL, { action: 'stop_all' })).status, 200);
    for (const body of [{ task: 'check_claim' }, { task: 'check_claim', room: true }, { bot_id: 'network-payout', task: 'find_connections' }]) {
      const x = await r.ask(BUILDER, body);
      assert.equal(x.status, 423, JSON.stringify(body)); assert.equal(x.json.code, 'ALL_BOTS_STOPPED');
    }
    const st = (await r.call('GET', '/status', undefined, BUILDER)).json;
    assert.equal(st.all_stopped.by, 'usr_legal'); assert.deepEqual(st.room, []);
    assert.equal((await r.act(LEGAL, { action: 'start_all' })).status, 403);
    assert.equal((await r.act(BUILDER, { action: 'start_all' })).status, 200);
    assert.equal((await r.ask(BUILDER, { task: 'check_claim' })).status, 200);
  } finally { await r.close(); }
});

// ---- Per-bot limits ------------------------------------------------------------------------------

test('per-bot limits: answers per hour and per day are enforced, and a new day resets the day count', async () => {
  const clock = { ms: Date.parse('2026-12-13T08:00:00Z') };
  const r = await rig({ clock });
  try {
    assert.equal((await r.act(BUILDER, { action: 'set_limits', bot_id: 'entity-geospatial', limits: { per_hour: 2, per_day: 3 } })).status, 200);
    const q = () => r.ask(BUILDER, { bot_id: 'entity-geospatial', task: 'check_claim' });
    assert.equal((await q()).status, 200); assert.equal((await q()).status, 200);
    const hour = await q(); assert.equal(hour.status, 429); assert.equal(hour.json.code, 'BOT_HOUR_LIMIT');
    clock.ms += 61 * 60_000;
    assert.equal((await q()).status, 200);
    const day = await q(); assert.equal(day.status, 429); assert.equal(day.json.code, 'BOT_DAY_LIMIT');
    // Other bots are not affected.
    assert.equal((await r.ask(BUILDER, { bot_id: 'network-payout', task: 'check_claim' })).status, 200);
    const list = await r.bots();
    assert.equal(list.bots.find((b: { id: string }) => b.id === 'entity-geospatial').used_today, 3);
    clock.ms = Date.parse('2026-12-14T08:00:00Z');
    assert.equal((await q()).status, 200, 'a new day');
    // In the room, a bot over its limit is skipped and named; the rest answer.
    await r.act(BUILDER, { action: 'set_limits', bot_id: 'entity-geospatial', limits: { per_hour: 1, per_day: 1 } });
    const room = await r.ask(BUILDER, { task: 'check_claim', room: true });
    assert.equal(room.status, 200, room.text);
    assert.ok(room.json.skipped.some((s: { bot_id: string; code: string }) => s.bot_id === 'entity-geospatial' && s.code === 'BOT_DAY_LIMIT'));
    assert.equal((await r.act(BUILDER, { action: 'set_limits', bot_id: 'entity-geospatial', limits: { per_hour: 500 } })).json.code, 'BOT_LIMITS');
  } finally { await r.close(); }
});

test('per-bot roles and the group room membership are limits an administrator sets', async () => {
  const r = await rig();
  try {
    await r.act(BUILDER, { action: 'set_limits', bot_id: 'network-payout', limits: { roles: ['compliance_dpo'] } });
    const no = await r.ask(BUILDER, { bot_id: 'network-payout', task: 'check_claim' });
    assert.equal(no.status, 403); assert.equal(no.json.code, 'BOT_ROLE');
    assert.equal((await r.ask(COMPLIANCE, { bot_id: 'network-payout', task: 'check_claim' })).status, 200);
    // Add a ready-made bot to the room; the room has a limit of 8 and always keeps its lead.
    assert.equal((await r.act(BUILDER, { action: 'set_limits', bot_id: 'consent-interest', limits: { in_room: true } })).status, 200);
    const room = await r.ask(COMPLIANCE, { task: 'check_claim', room: true });
    assert.ok(room.json.answers.some((a: { bot: { id: string } }) => a.bot.id === 'consent-interest'));
    assert.equal((await r.act(BUILDER, { action: 'set_limits', bot_id: 'estate-benefit', limits: { in_room: true } })).status, 200);
    assert.equal((await r.act(BUILDER, { action: 'set_limits', bot_id: 'agent-remuneration', limits: { in_room: true } })).json.code, 'ROOM_FULL');
    assert.equal((await r.act(BUILDER, { action: 'set_limits', bot_id: 'claimtrace-assistant', limits: { in_room: false } })).json.code, 'ROOM_LEAD');
  } finally { await r.close(); }
});

// ---- Separation, audit, logs -----------------------------------------------------------------------

test('each insurer has its own bots and switches; another insurer sees none of them', async () => {
  const r = await rig();
  try {
    const id = (await r.act(BUILDER, { action: 'create', spec: template('life-early-claim') })).json.bot_id;
    const theirs = await r.bots(OTHER_INSURER);
    assert.equal(theirs.bots.some((b: { id: string }) => b.id === id), false);
    assert.equal(theirs.bots.length, 12);
    assert.equal((await r.act(OTHER_INSURER, { action: 'submit', bot_id: id })).json.code, 'UNKNOWN_BOT');
    await r.act(OTHER_INSURER, { action: 'stop_all' });
    assert.equal((await r.ask(BUILDER, { task: 'check_claim' })).status, 200, 'their stop does not stop us');
    assert.equal((await r.ask(OTHER_INSURER, { task: 'check_claim' })).json.code, 'ALL_BOTS_STOPPED');
  } finally { await r.close(); }
});

test('every bot change is in the audit log and the spreadsheet, refused ones too; no bot text reaches the logs Render shows', async () => {
  const r = await rig();
  try {
    const spec = { ...template('life-insurable-interest'), name: 'Marker-Bot-7731', instructions: 'Marker-Instruction-5520' };
    const id = (await r.act(BUILDER, { action: 'create', spec })).json.bot_id;
    await r.act(BUILDER, { action: 'submit', bot_id: id });
    await r.act(BUILDER, { action: 'publish', bot_id: id }); // refused: four eyes
    await r.act(PEER, { action: 'publish', bot_id: id });
    await r.act(LEGAL, { action: 'stop', bot_id: id });
    const rows = (await r.call('GET', '/audit', undefined, BUILDER)).json.rows.filter((x: { type: string }) => x.type === 'bot_admin');
    assert.deepEqual(rows.map((x: { action: string }) => x.action), ['create', 'submit', 'publish', 'publish', 'stop']);
    assert.match(rows[2].outcome, /^refused: FOUR_EYES/);
    assert.deepEqual(rows.map((x: { user: string }) => x.user), ['usr_builder', 'usr_builder', 'usr_builder', 'usr_peer', 'usr_legal']);
    const csv = (await r.call('GET', '/audit?format=csv', undefined, BUILDER)).text;
    assert.match(csv, /bot publish: published version 1/);
    assert.ok(r.audit.some((a) => a.action === 'ASSISTANT_BOT_PUBLISH' && a.actor_id === 'usr_peer'));
    assert.ok(r.lines.length > 0);
    for (const l of r.lines) assert.doesNotMatch(l, /Marker-/);
  } finally { await r.close(); }
});
