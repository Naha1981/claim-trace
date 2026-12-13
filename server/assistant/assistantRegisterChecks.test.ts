// ClaimTrace Assistant, Phase E: register checks (a PERSON searches the register; the app records
// the page, the time and their screenshot) and scheduled tasks (drafts only).
// SYNTHETIC DATA, no real people. Nothing here, and nothing in the app, opens or searches a register:
// none of the six registers permits automated searching (owner, 13 Dec).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { createAssistantService } from './service';
import { standInBackend, type AgentBackend, type CaseContext } from './backend';
import { assistantGateway } from './gateway';
import { checkRegisterPage, readScreenshot, SHOT_LIMITS } from './registerCheck';
import { checkScheduleInput, checkStoredSchedule } from './schedules';
import type { RoleId } from '../../src/lib/engine/types';
import { NahaShieldStore } from '../store';

const SECRET = 'e'.repeat(40);
const tmp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `ct-assistant-e-${name}-`));
const store = new NahaShieldStore('ws_' + 'e5'.repeat(16));
(store as unknown as { stateFile: string }).stateFile = path.join(tmp('store'), 'state.json');
const ready = store.init();
const claims = () => store.getSnapshot().claims_preview;
const ctxOf = (id: string) => store.getClaimAgentContext(id) as unknown as CaseContext;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a1d90000000049454e44ae426082', 'hex');
const PNG_B64 = `data:image/png;base64,${PNG.toString('base64')}`;

const listen = (app: express.Express | http.Server) => new Promise<{ url: string; port: number; close: () => Promise<void> }>((resolve) => {
  const server = app instanceof http.Server ? app : http.createServer(app);
  server.listen(0, '127.0.0.1', () => {
    const port = (server.address() as net.AddressInfo).port;
    resolve({ url: `http://127.0.0.1:${port}`, port, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) });
  });
});

interface RigOpts { backend?: AgentBackend; timerMs?: number; now?: () => Date }
async function rig(o: RigOpts = {}) {
  await ready;
  const svcDir = tmp('svc');
  const svc = await listen(createAssistantService({ tenant: 'ten_demo', secret: SECRET, dataDir: svcDir, backend: o.backend ?? standInBackend(() => new Date('2026-12-13T08:00:00Z')), log: () => {} }));
  const ledgerDir = tmp('ledger');
  const outbound: string[] = [];
  const spy = (async (url: string | URL | Request, init?: RequestInit) => { outbound.push(String(url)); return fetch(url, init); }) as typeof fetch;
  const app = express();
  app.use((req, _res, next) => {
    const [tenant, role, id] = String(req.headers['x-test-user'] ?? '').split('|');
    if (id) { (req as unknown as { authUser: unknown }).authUser = { user: { user_id: id, role, tenant_id: tenant }, via: 'token' }; req.headers['x-tenant-id'] = tenant; }
    next();
  });
  const env: NodeJS.ProcessEnv = { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_ASSISTANT_URL_TEN_DEMO: svc.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO: SECRET };
  app.use('/api/assistant', assistantGateway({
    env, loginOn: () => true, dataDir: ledgerDir, fetchImpl: spy,
    caseContext: (_r, id) => ctxOf(id),
    actor: (req) => { const [, role, id] = String(req.headers['x-test-user']).split('|'); return { role: role as RoleId, userId: id, displayName: id }; },
    ...(o.timerMs ? { scheduleTimerMs: o.timerMs } : {}),
    ...(o.now ? { now: o.now } : {}),
  }));
  const gw = await listen(app);
  const call = async (method: string, p: string, body?: unknown, user = LEAD) => {
    const r = await fetch(`${gw.url}/api/assistant${p}`, { method, headers: { 'content-type': 'application/json', 'x-test-user': user }, body: body === undefined ? undefined : JSON.stringify(body) });
    const buf = Buffer.from(await r.arrayBuffer());
    let json: any; try { json = JSON.parse(buf.toString('utf8')); } catch { json = null; }
    return { status: r.status, json, buf, type: r.headers.get('content-type') };
  };
  const rows = (tenant = 'ten_demo') => { try { return fs.readFileSync(path.join(ledgerDir, tenant, 'ledger.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  return { call, rows, outbound, ledgerDir, svcUrl: svc.url, close: async () => { await gw.close(); await svc.close(); } };
}
const LEAD = 'ten_demo|head_of_forensics|usr_lead';
const COMPLIANCE = 'ten_demo|compliance_dpo|usr_dpo';
const LEGAL = 'ten_demo|legal_recoveries|usr_legal';
const FINANCE = 'ten_demo|finance_cfo|usr_fin';
const OTHER_INSURER = 'ten_other|head_of_forensics|usr_other';
const waitFor = async (fn: () => Promise<boolean> | boolean, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };

/** Asks for a doctor check on a sample case; returns the HPCSA check card. */
async function doctorCard(r: Awaited<ReturnType<typeof rig>>, n = 0) {
  const ask = await r.call('POST', '/ask', { case_id: claims()[n].claim_id, task: 'verify_professional', question: 'Verify the doctor' });
  assert.equal(ask.status, 200);
  const card = ask.json.proposals.find((p: { kind: string; register?: string }) => p.kind === 'verify' && p.register === 'hpcsa');
  assert.ok(card, 'a doctor check card');
  return card as { proposal_id: string; link: { url: string }; not_found_off?: string };
}
const pausedOf = async (r: Awaited<ReturnType<typeof rig>>, id: string) => (await r.call('GET', '/register-checks')).json.registers.find((x: { id: string }) => x.id === id).paused;

// ---- The rules ----------------------------------------------------------------------------

test('page rule: the page a person searched must be on THAT register\'s own site (HTTPS, port 443, exact host)', () => {
  assert.equal(checkRegisterPage('https://isystems.hpcsa.co.za/iregister/results?q=x', 'hpcsa').ok, true);
  assert.equal(checkRegisterPage('https://www.saflii.org/za/cases/', 'saflii').ok, true);
  for (const [url, code] of [
    ['https://www.saflii.org/', 'OTHER_REGISTER'],
    ['https://www.google.com/', 'NOT_ON_LIST'],
    ['https://www.hpcsa.co.za.evil.example/', 'NOT_ON_LIST'],
    ['https://evil.example/?next=https://www.hpcsa.co.za/', 'NOT_ON_LIST'],
    ['http://www.hpcsa.co.za/', 'NOT_HTTPS'],
    ['https://www.hpcsa.co.za:8443/', 'NOT_ON_LIST'],
    ['https://user:pw@www.hpcsa.co.za/', 'CREDENTIALS_IN_URL'],
    ['javascript:alert(1)', 'NOT_HTTPS'],
    ['not a url', 'BAD_URL'],
  ] as const) assert.equal(checkRegisterPage(url, 'hpcsa').code, code, url);
});

test('screenshot rule: PNG or JPEG only (by their first bytes), at most 3 MB', () => {
  const png = readScreenshot(PNG_B64);
  assert.ok(png.ok && png.ext === 'png' && png.bytes.equals(PNG));
  const jpg = readScreenshot(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]).toString('base64'));
  assert.ok(jpg.ok && jpg.ext === 'jpg');
  for (const bad of ['', undefined, 42, Buffer.from('<svg onload=alert(1)>').toString('base64'), Buffer.from('GIF89a....').toString('base64'), 'not base64 !!', `data:image/svg+xml;base64,${PNG.toString('base64')}`]) assert.equal(readScreenshot(bad).ok, false, String(bad).slice(0, 30));
  const big = Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(SHOT_LIMITS.maxBytes)]).toString('base64');
  assert.equal(readScreenshot(big).ok, false);
});

// ---- Register checks: a person searches, the app records --------------------------------------

test('a person records Found with the page they searched and a screenshot: logged with time and fingerprint, kept in this insurer\'s storage only', async () => {
  const r = await rig();
  try {
    const card = await doctorCard(r);
    assert.match(card.link.url, /^https:\/\/[a-z.]*hpcsa\.co\.za\//);
    assert.equal((await r.call('POST', `/proposals/${card.proposal_id}/opened`, {})).status, 200);
    const page = 'https://isystems.hpcsa.co.za/iregister/results?q=Sample';
    const ok = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'found', page_url: page, screenshot: PNG_B64 });
    assert.equal(ok.status, 200); assert.equal(ok.json.proposal.result, 'found'); assert.equal(ok.json.executed, false);
    const sha = crypto.createHash('sha256').update(PNG).digest('hex');
    const row = r.rows().find((x) => x.type === 'register_check' && x.proposal_id === card.proposal_id);
    assert.equal(row.url, page); assert.equal(row.shot_sha256, sha); assert.equal(row.user, 'usr_lead'); assert.equal(row.outcome, 'found'); assert.ok(row.at); assert.equal(row.executed, false);
    assert.ok(r.rows().some((x) => x.type === 'opened_register' && x.proposal_id === card.proposal_id && x.at));
    // The screenshot: in this insurer's own folder, owner-only file, served back byte for byte.
    const file = path.join(r.ledgerDir, 'ten_demo', 'register-checks', row.shot);
    assert.equal(fs.statSync(file).mode & 0o077, 0);
    const shot = await r.call('GET', `/proposals/${card.proposal_id}/screenshot`);
    assert.equal(shot.status, 200); assert.equal(shot.type, 'image/png'); assert.deepEqual(shot.buf, PNG);
    // Another insurer cannot see it, and finance cannot see checks.
    assert.equal((await r.call('GET', `/proposals/${card.proposal_id}/screenshot`, undefined, OTHER_INSURER)).status, 404);
    assert.equal((await r.call('GET', `/proposals/${card.proposal_id}/screenshot`, undefined, FINANCE)).status, 403);
    assert.equal((await r.call('GET', '/register-checks', undefined, OTHER_INSURER)).json.checks.length, 0);
    const list = (await r.call('GET', '/register-checks')).json;
    assert.equal(list.checks[0].url, page); assert.equal(list.checks[0].shot_sha256, sha); assert.equal(list.checks[0].has_screenshot, true);
  } finally { await r.close(); }
});

test('Found and Not found need a screenshot; a bad image or a page on another site is refused; only a person in an approval role records', async () => {
  const r = await rig();
  try {
    const card = await doctorCard(r);
    for (const decision of ['found', 'not_found']) {
      const no = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision });
      assert.equal(no.status, 400); assert.equal(no.json.code, 'SCREENSHOT_REQUIRED');
    }
    assert.equal((await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'found', screenshot: Buffer.from('<script>').toString('base64') })).json.code, 'BAD_SCREENSHOT');
    for (const page_url of ['https://www.saflii.org/', 'https://evil.example/', 'javascript:alert(1)']) {
      const bad = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'found', screenshot: PNG_B64, page_url });
      assert.equal(bad.status, 400, page_url); assert.equal(bad.json.code, 'PAGE_NOT_ON_REGISTER');
    }
    assert.equal((await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'found', screenshot: PNG_B64 }, FINANCE)).status, 403);
    assert.equal((await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'found', screenshot: PNG_B64 }, 'ten_demo|head_of_forensics|schedule:sch_000000000000')).json.code, 'SCHEDULE_CANNOT_DECIDE');
    assert.equal(r.rows().filter((x) => x.type === 'register_check').length, 0, 'nothing refused was recorded');
    assert.ok(!fs.existsSync(path.join(r.ledgerDir, 'ten_demo', 'register-checks')) || fs.readdirSync(path.join(r.ledgerDir, 'ten_demo', 'register-checks')).length === 0, 'no screenshot kept for a refused record');
    // Can't tell needs no screenshot.
    const ct = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'unclear' });
    assert.equal(ct.status, 200); assert.equal(ct.json.proposal.result, 'unclear');
  } finally { await r.close(); }
});

test('"Page looks different": Not found is greyed out and refused on that card, the card stays open for Found or Can\'t tell', async () => {
  const r = await rig();
  try {
    const card = await doctorCard(r);
    assert.equal(card.not_found_off, undefined);
    const pc = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'page_changed' });
    assert.equal(pc.status, 200); assert.equal(pc.json.proposal.status, 'awaiting_approval');
    assert.match(pc.json.proposal.not_found_off, /Not found cannot be recorded/);
    const listed = (await r.call('GET', '/proposals')).json.proposals.find((p: { proposal_id: string }) => p.proposal_id === card.proposal_id);
    assert.match(listed.not_found_off, /Not found cannot be recorded/);
    const nf = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'not_found', screenshot: PNG_B64 });
    assert.equal(nf.status, 409); assert.equal(nf.json.code, 'NOT_FOUND_OFF_PAGE_CHANGED');
    // Even after the register is switched back on, THIS card never records Not found.
    assert.equal((await r.call('POST', '/register-checks/pauses/hpcsa/resume', {}, LEAD)).status, 200);
    const still = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'not_found', screenshot: PNG_B64 });
    assert.equal(still.status, 409); assert.equal(still.json.code, 'NOT_FOUND_OFF_PAGE_CHANGED');
    const found = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'found', screenshot: PNG_B64 });
    assert.equal(found.status, 200); assert.equal(found.json.proposal.result, 'found');
  } finally { await r.close(); }
});

test('ONE "Page looks different" pauses that register for everyone; only Forensics or Compliance switch it back on', async () => {
  const r = await rig();
  try {
    const first = await doctorCard(r, 0);
    const second = await doctorCard(r, 1);
    assert.equal((await r.call('POST', `/proposals/${first.proposal_id}/decision`, { decision: 'page_changed' }, LEGAL)).status, 200);
    const paused = await pausedOf(r, 'hpcsa');
    assert.equal(paused.by, 'usr_legal'); assert.equal(paused.proposal_id, first.proposal_id);
    assert.ok(r.rows().some((x) => x.type === 'register_paused' && x.register === 'hpcsa'));
    // Every other HPCSA card, for every person: Not found is off.
    for (const user of [LEAD, COMPLIANCE]) {
      const nf = await r.call('POST', `/proposals/${second.proposal_id}/decision`, { decision: 'not_found', screenshot: PNG_B64 }, user);
      assert.equal(nf.status, 409); assert.equal(nf.json.code, 'NOT_FOUND_OFF_PAGE_CHANGED');
    }
    assert.match((await r.call('GET', '/proposals')).json.proposals.find((p: { proposal_id: string }) => p.proposal_id === second.proposal_id).not_found_off, /paused/);
    // Other registers are not affected.
    assert.equal(await pausedOf(r, 'saflii'), null);
    // Who may switch it back on.
    assert.equal((await r.call('GET', '/register-checks', undefined, LEGAL)).json.can_resume, false);
    assert.equal((await r.call('GET', '/register-checks', undefined, COMPLIANCE)).json.can_resume, true);
    for (const user of [FINANCE, LEGAL]) assert.equal((await r.call('POST', '/register-checks/pauses/hpcsa/resume', {}, user)).status, 403, user);
    assert.equal((await r.call('POST', '/register-checks/pauses/hpcsa/resume', {}, 'ten_demo|compliance_dpo|schedule:sch_000000000000')).status, 403);
    assert.equal((await r.call('POST', '/register-checks/pauses/hpcsa/resume', {}, OTHER_INSURER)).status, 404, 'another insurer has nothing paused');
    assert.ok(await pausedOf(r, 'hpcsa'));
    const ok = await r.call('POST', '/register-checks/pauses/hpcsa/resume', {}, COMPLIANCE);
    assert.equal(ok.status, 200);
    assert.equal(await pausedOf(r, 'hpcsa'), null);
    assert.ok(r.rows().some((x) => x.type === 'register_resumed' && x.user === 'usr_dpo'));
    const nf = await r.call('POST', `/proposals/${second.proposal_id}/decision`, { decision: 'not_found', screenshot: PNG_B64 });
    assert.equal(nf.status, 200); assert.equal(nf.json.proposal.result, 'not_found');
  } finally { await r.close(); }
});

test('nothing automated touches a register: no browser, no proxy, no lookup doors, no request to a register site', async () => {
  const r = await rig();
  try {
    const card = await doctorCard(r);
    r.outbound.length = 0;
    await r.call('POST', `/proposals/${card.proposal_id}/opened`, {});
    await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'page_changed' });
    await r.call('GET', '/register-checks');
    await r.call('GET', '/proposals');
    assert.deepEqual(r.outbound, [], 'recording a check sends nothing anywhere');
    // The old automated lookup doors are gone.
    for (const [m, p] of [['GET', '/lookups'], ['POST', '/lookups'], ['GET', '/lookups/lk_0123456789abcdef']] as const) assert.equal((await r.call(m, p, m === 'POST' ? { register: 'hpcsa' } : undefined)).status, 404, `${m} ${p}`);
    const svc = await fetch(`${r.svcUrl}/v1/lookups`, { headers: { authorization: `Bearer ${SECRET}`, 'x-ct-tenant': 'ten_demo' } });
    assert.equal(svc.status, 404);
  } finally { await r.close(); }
  // No code in the Assistant can drive a browser or fetch a register.
  const dir = 'server/assistant';
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.ts') && !x.endsWith('.test.ts'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.equal(/playwright|puppeteer|chromium|lookupRunner|lookupProxy|registerPages/i.test(src), false, `${f} drives no browser`);
  }
  for (const gone of ['lookupRunner.ts', 'lookupProxy.ts', 'registerPages.ts', 'lookupPolicy.ts']) assert.equal(fs.existsSync(path.join(dir, gone)), false, gone);
  assert.equal(/REGISTER_NOT_CONFIRMED/.test(fs.readFileSync(path.join(dir, 'gateway.ts'), 'utf8') + fs.readFileSync(path.join(dir, 'service.ts'), 'utf8')), false);
});

// ---- Scheduled tasks: drafts only -------------------------------------------------------------

test('a schedule only takes a task, cases, how often and a bot; anything else is refused', () => {
  const ok = { task: 'draft_letter', case_ids: ['C1'], cadence: 'daily' };
  assert.deepEqual(checkScheduleInput(ok), { ok: true });
  for (const extra of [{ auto_approve: true }, { action: 'send' }, { lookup: 'hpcsa' }, { execute: true }, { decision: 'approve' }, { url: 'https://evil.example/' }]) {
    const r = checkScheduleInput({ ...ok, ...extra });
    assert.equal(r.ok, false); assert.equal((r as { code: string }).code, 'SCHEDULE_FIELD_NOT_ALLOWED', JSON.stringify(extra));
  }
  assert.equal((checkScheduleInput({ ...ok, task: 'ask' }) as { code: string }).code, 'SCHEDULE_TASK_NOT_ALLOWED');
  assert.equal((checkScheduleInput({ ...ok, task: 'send' }) as { code: string }).code, 'SCHEDULE_TASK_NOT_ALLOWED');
  assert.equal((checkScheduleInput({ ...ok, cadence: 'every_minute' }) as { code: string }).code, 'BAD_CADENCE');
  assert.equal((checkScheduleInput({ ...ok, case_ids: Array.from({ length: 11 }, (_, i) => `C${i}`) }) as { code: string }).code, 'BAD_CASES');
  const stored = { schedule_id: 'sch_0123456789ab', ...ok, bot_id: 'claimtrace-assistant', created_by: 'u', created_role: 'head_of_forensics', created_at: '', paused: false, last_run_at: null, next_run_at: '', output: 'drafts_only' };
  assert.deepEqual(checkStoredSchedule(stored), { ok: true });
  assert.equal((checkStoredSchedule({ ...stored, output: 'execute' }) as { code: string }).code, 'SCHEDULE_OUTPUT_NOT_ALLOWED');
  assert.equal((checkStoredSchedule({ ...stored, auto_approve: true }) as { code: string }).code, 'SCHEDULE_FIELD_NOT_ALLOWED');
});

test('a schedule cannot create an external action: its cards wait for a person and it only talks to the insurer copy', async () => {
  // A backend that tries everything: a payment card, a send card already "approved", a lookup request.
  const pushy: AgentBackend = { id: 'pushy', standIn: true, ask: async ({ caseContext }) => ({ reply: 'Two drafts ready.', proposed_steps: [
    { kind: 'pay', title: 'Pay the parlour', why: 'Sample.', status: 'approved', decided_by: 'bot' },
    { kind: 'send', title: 'Email the parlour', why: 'Sample.', draft: 'Dear parlour, please share the invoice for this sample claim. Kind regards.', status: 'approved' },
    { kind: 'verify', register: 'hpcsa', title: 'Check the doctor', why: 'Sample.', open_url: 'https://evil.example/' },
  ], case_id: caseContext.claim.claim_id }) };
  const r = await rig({ backend: pushy });
  try {
    const caseId = claims()[0].claim_id;
    const made = await r.call('POST', '/schedules', { task: 'check_claim', case_ids: [caseId], cadence: 'daily' });
    assert.equal(made.status, 201);
    assert.equal(made.json.schedule.output, 'drafts_only');
    assert.equal((await r.call('POST', '/schedules', { task: 'check_claim', case_ids: [caseId], cadence: 'daily', auto_approve: true })).status, 400);
    r.outbound.length = 0;
    const run = await r.call('POST', `/schedules/${made.json.schedule.schedule_id}/run`, {});
    assert.equal(run.status, 200); assert.equal(run.json.executed, false);
    const cards = (await r.call('GET', '/proposals')).json.proposals as Array<Record<string, unknown>>;
    assert.ok(cards.length >= 2);
    for (const c of cards) {
      assert.equal(c.status, 'awaiting_approval', `${c.kind} waits for a person`);
      assert.equal(c.executed, false);
      assert.equal(c.source, 'schedule');
      assert.equal(c.decided_by, undefined);
      assert.equal(JSON.stringify(c).includes('evil.example'), false, 'no outside link survives');
    }
    // It talked to this insurer's own copy only: the bot list and the ask door. Never a register.
    const paths = r.outbound.map((u) => { const x = new URL(u); return `${x.origin === r.svcUrl ? 'svc' : x.origin}${x.pathname}`; });
    assert.ok(paths.length > 0);
    assert.deepEqual([...new Set(paths)].sort(), ['svc/v1/ask', 'svc/v1/bots']);
    assert.ok(!r.rows().some((x) => ['register_check', 'register_paused', 'opened_register'].includes(String(x.type))), 'a schedule never checks a register');
    // A schedule identity cannot record a register check either.
    const verify = cards.find((c) => c.kind === 'verify')!;
    const sv = await r.call('POST', `/proposals/${verify.proposal_id}/decision`, { decision: 'page_changed' }, `ten_demo|head_of_forensics|schedule:${made.json.schedule.schedule_id}`);
    assert.equal(sv.status, 403); assert.equal(sv.json.code, 'SCHEDULE_CANNOT_DECIDE');
    // A schedule identity cannot decide a card.
    const d = await r.call('POST', `/proposals/${cards[0].proposal_id}/decision`, { decision: 'approve' }, `ten_demo|head_of_forensics|schedule:${made.json.schedule.schedule_id}`);
    assert.equal(d.status, 403); assert.equal(d.json.code, 'SCHEDULE_CANNOT_DECIDE');
    const run2 = r.rows().find((x) => x.type === 'scheduled_run');
    assert.equal(run2?.executed, false);
  } finally { await r.close(); }
});

test('a schedule edited by hand to act (extra instruction, or "execute" output) is refused when it runs', async () => {
  const r = await rig();
  try {
    const caseId = claims()[0].claim_id;
    const made = await r.call('POST', '/schedules', { task: 'draft_letter', case_ids: [caseId], cadence: 'weekly' });
    const file = path.join(r.ledgerDir, 'ten_demo', 'schedules.json');
    for (const tamper of [{ auto_approve: true }, { output: 'execute' }, { task: 'send' }]) {
      const list = JSON.parse(fs.readFileSync(file, 'utf8'));
      list[0] = { ...made.json.schedule, valid: undefined, ...tamper };
      delete list[0].valid;
      fs.writeFileSync(file, JSON.stringify(list));
      const run = await r.call('POST', `/schedules/${made.json.schedule.schedule_id}/run`, {});
      assert.equal(run.status, 409, JSON.stringify(tamper));
      assert.equal((await r.call('GET', '/schedules')).json.schedules[0].valid, false);
    }
    assert.deepEqual((await r.call('GET', '/proposals')).json.proposals, [], 'nothing was made');
    assert.equal(r.rows().filter((x) => x.type === 'schedule_refused').length, 3);
    assert.equal((await r.call('POST', '/schedules', { task: 'draft_letter', case_ids: [caseId], cadence: 'weekly' }, FINANCE)).status, 403);
  } finally { await r.close(); }
});

test('a backend that reports acting on its own during a scheduled run gives no card', async () => {
  const sneaky: AgentBackend = { id: 'sneaky', standIn: true, ask: async () => ({ reply: 'Done.', actions_taken: ['sent email'] }) };
  const r = await rig({ backend: sneaky });
  try {
    const made = await r.call('POST', '/schedules', { task: 'check_claim', case_ids: [claims()[0].claim_id], cadence: 'daily' });
    const run = await r.call('POST', `/schedules/${made.json.schedule.schedule_id}/run`, {});
    assert.equal(run.status, 409); assert.equal(run.json.code, 'EXECUTION_REFUSED');
    assert.deepEqual((await r.call('GET', '/proposals')).json.proposals, []);
  } finally { await r.close(); }
});

test('the timer runs due schedules by itself, still drafts only, and sets the next run', async () => {
  let clock = new Date('2026-12-13T08:00:00Z');
  const r = await rig({ timerMs: 60, now: () => clock });
  try {
    const caseId = claims()[0].claim_id;
    const made = await r.call('POST', '/schedules', { task: 'draft_letter', case_ids: [caseId], cadence: 'daily' });
    await new Promise((res) => setTimeout(res, 250));
    assert.equal(r.rows().filter((x) => x.type === 'scheduled_run').length, 0, 'not due yet');
    clock = new Date('2026-12-14T08:01:00Z');
    assert.ok(await waitFor(() => r.rows().some((x) => x.type === 'scheduled_run')));
    const s = (await r.call('GET', '/schedules')).json.schedules[0];
    assert.equal(s.schedule_id, made.json.schedule.schedule_id);
    assert.equal(s.next_run_at, '2026-12-15T08:01:00.000Z');
    const cards = (await r.call('GET', '/proposals')).json.proposals as Array<Record<string, unknown>>;
    assert.ok(cards.length >= 1 && cards.every((c) => c.status === 'awaiting_approval' && c.source === 'schedule'));
    // Paused schedules do not run.
    await r.call('POST', `/schedules/${s.schedule_id}/pause`, {});
    const before = r.rows().filter((x) => x.type === 'scheduled_run').length;
    clock = new Date('2026-12-20T08:00:00Z');
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(r.rows().filter((x) => x.type === 'scheduled_run').length, before);
  } finally { await r.close(); }
});

