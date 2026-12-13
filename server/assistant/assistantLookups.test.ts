// ClaimTrace Assistant, Phase E: register lookups (rules, proxy, service and gateway doors) and
// scheduled tasks (drafts only). SYNTHETIC DATA, no real people. No test here reaches the internet.
// The real-browser runs (Chromium against local register stand-ins) are in
// tests/e2e/assistant-lookups.spec.ts, because CI installs the browser for the e2e step.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { createAssistantService, type LookupStarter } from './service';
import { standInBackend, type AgentBackend, type CaseContext } from './backend';
import { assistantGateway } from './gateway';
import { egressAllowed } from './egressGuard';
import { checkLookupUrl, cleanSearch, stopReason } from './lookupPolicy';
import { startLookupProxy } from './lookupProxy';
import type { LookupRun } from './lookupRunner';
import { REGISTER_PAGES, STAND_IN_PAGES, isReady, readyRegisterPage, type RegisterPage } from './registerPages';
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

const listen = (app: express.Express | http.Server) => new Promise<{ url: string; port: number; close: () => Promise<void> }>((resolve) => {
  const server = app instanceof http.Server ? app : http.createServer(app);
  server.listen(0, '127.0.0.1', () => {
    const port = (server.address() as net.AddressInfo).port;
    resolve({ url: `http://127.0.0.1:${port}`, port, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) });
  });
});

/** A stand-in for the browser run: writes the pages it was told to "visit", with screenshots. */
function fakeLookups(script: (site: string) => Array<{ url: string; stop?: string }>, finalStatus: (site: string) => LookupRun['status']): { starter: LookupStarter; calls: string[]; args: Array<{ site: string; search: string; page: RegisterPage; checkOnly?: boolean }> } {
  const calls: string[] = [];
  const args: Array<{ site: string; search: string; page: RegisterPage; checkOnly?: boolean }> = [];
  const starter: LookupStarter = async ({ runId, site, dir, search, page, checkOnly }) => {
    calls.push(site.id);
    args.push({ site: site.id, search, page, ...(checkOnly ? { checkOnly } : {}) });
    fs.mkdirSync(dir, { recursive: true });
    const steps = script(site.id).map((p, i) => {
      const shot = `${String(i + 1).padStart(2, '0')}.png`;
      fs.writeFileSync(path.join(dir, shot), PNG);
      return { n: i + 1, url: p.url, at: new Date().toISOString(), http_status: 200, shot, shot_sha256: 'f'.repeat(64), ...(p.stop ? { stop: p.stop } : {}) };
    });
    const status = finalStatus(site.id);
    const run: LookupRun = { run_id: runId, register: site.id, search_used: false, status, message: 'x', started_at: new Date().toISOString(), finished_at: new Date().toISOString(), steps, blocked: [], ...(status === 'page_changed' ? { changed: 'start_sign_missing' as const, changed_sign: 'search box' } : {}), executed: false };
    fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(run));
    return run;
  };
  return { starter, calls, args };
}

interface RigOpts { backend?: AgentBackend; lookups?: LookupStarter; timerMs?: number; now?: () => Date; pageFor?: (id: RegisterPage['id']) => RegisterPage | null; realPages?: boolean; dailyCheckMs?: number; svcNow?: () => Date }
/** Tests use the local stand-in pages unless they ask for the real (owner-confirmed) list. */
const standIns = (id: RegisterPage['id']) => STAND_IN_PAGES[id];
async function rig(o: RigOpts = {}) {
  await ready;
  const svcDir = tmp('svc');
  const svc = await listen(createAssistantService({ tenant: 'ten_demo', secret: SECRET, dataDir: svcDir, backend: o.backend ?? standInBackend(() => new Date('2026-12-13T08:00:00Z')), log: () => {}, ...(o.realPages ? {} : { pageFor: o.pageFor ?? standIns }), ...(o.dailyCheckMs ? { dailyCheckMs: o.dailyCheckMs } : {}), ...(o.svcNow ? { now: o.svcNow } : {}), ...(o.lookups ? { lookups: o.lookups } : {}) }));
  const ledgerDir = tmp('ledger');
  const outbound: string[] = [];
  const spy = (async (url: string | URL | Request, init?: RequestInit) => { outbound.push(String(url)); return fetch(url, init); }) as typeof fetch;
  const app = express();
  app.use((req, _res, next) => {
    const [tenant, role, id] = String(req.headers['x-test-user'] ?? '').split('|');
    if (id) { (req as unknown as { authUser: unknown }).authUser = { user: { user_id: id, role, tenant_id: tenant }, via: 'token' }; req.headers['x-tenant-id'] = tenant; }
    next();
  });
  app.use('/api/assistant', assistantGateway({
    env: { CLAIMTRACE_DATA_MODE: 'synthetic', CLAIMTRACE_ASSISTANT_URL_TEN_DEMO: svc.url, CLAIMTRACE_ASSISTANT_SECRET_TEN_DEMO: SECRET },
    loginOn: () => true, dataDir: ledgerDir, fetchImpl: spy,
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
  const svcCall = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(`${svc.url}${p}`, { method, headers: { authorization: `Bearer ${SECRET}`, 'x-ct-tenant': 'ten_demo', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => null) as any };
  };
  const rows = () => { try { return fs.readFileSync(path.join(ledgerDir, 'ten_demo', 'ledger.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
  return { call, svcCall, rows, outbound, ledgerDir, svcUrl: svc.url, close: async () => { await gw.close(); await svc.close(); } };
}
const LEAD = 'ten_demo|head_of_forensics|usr_lead';
const FINANCE = 'ten_demo|finance_cfo|usr_fin';
const waitFor = async (fn: () => Promise<boolean> | boolean, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };

// ---- The rules ----------------------------------------------------------------------------

test('lookup rule: only the six approved registers, HTTPS, port 443, exact host', () => {
  assert.equal(checkLookupUrl('https://isystems.hpcsa.co.za/iregister/').ok, true);
  assert.equal(checkLookupUrl('https://www.saflii.org/za/cases/').site, 'saflii');
  for (const [url, code] of [
    ['https://www.google.com/', 'NOT_ON_LIST'],
    ['https://www.hpcsa.co.za.evil.example/', 'NOT_ON_LIST'],
    ['https://evil.example/?next=https://www.hpcsa.co.za/', 'NOT_ON_LIST'],
    ['https://sub.www.lpc.org.za/', 'NOT_ON_LIST'],
    ['http://www.lpc.org.za/', 'NOT_HTTPS'],
    ['https://www.lpc.org.za:8443/', 'NOT_ON_LIST'],
    ['https://user:pw@www.lpc.org.za/', 'CREDENTIALS_IN_URL'],
    ['ftp://www.lpc.org.za/', 'NOT_HTTPS'],
    ['not a url', 'BAD_URL'],
  ] as const) assert.equal(checkLookupUrl(url).code, code, url);
  assert.equal(checkLookupUrl('data:image/png;base64,AAAA').ok, true, 'inline images are local, not network');
});

test('stop rule: sign-in, captcha and payment pages stop the run; a plain register page does not', () => {
  const base = { url: 'https://isystems.hpcsa.co.za/iregister/', passwordFields: 0, captchaMarkers: 0, paymentFields: 0, heading: 'hpcsa iregister search the register' };
  assert.equal(stopReason(base), null);
  assert.equal(stopReason({ ...base, passwordFields: 1 }), 'stopped_login');
  assert.equal(stopReason({ ...base, url: 'https://www.lpc.org.za/account/login/' }), 'stopped_login');
  assert.equal(stopReason({ ...base, heading: 'please sign in to continue' }), 'stopped_login');
  assert.equal(stopReason({ ...base, status: 401 }), 'stopped_login');
  assert.equal(stopReason({ ...base, captchaMarkers: 1 }), 'stopped_captcha');
  assert.equal(stopReason({ ...base, heading: 'verify you are human' }), 'stopped_captcha');
  assert.equal(stopReason({ ...base, paymentFields: 2 }), 'stopped_payment');
  assert.equal(stopReason({ ...base, url: 'https://www.cipc.co.za/checkout' }), 'stopped_payment');
  // Captcha wins over sign-in when both show (it is the stronger "a human must do this").
  assert.equal(stopReason({ ...base, passwordFields: 1, captchaMarkers: 1 }), 'stopped_captcha');
});

test('search rule: one short plain search word only', () => {
  assert.deepEqual(cleanSearch(' Sample Practitioner '), { ok: true, value: 'Sample Practitioner' });
  assert.equal(cleanSearch('MP 0000001').ok, true);
  assert.equal(cleanSearch('<script>').ok, false);
  assert.equal(cleanSearch('a'.repeat(81)).ok, false);
  assert.equal(cleanSearch('name=1&pay=true').ok, false);
});

// ---- The proxy: the browser's only way out ------------------------------------------------

function connectVia(port: number, target: string): Promise<string> {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1', () => s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    let got = '';
    s.on('data', (d) => { got += d.toString('latin1'); if (got.includes('\r\n\r\n')) { s.destroy(); resolve(got.split('\r\n')[0]); } });
    s.on('error', () => resolve('error'));
    s.on('close', () => resolve(got.split('\r\n')[0] || 'closed'));
  });
}

test('proxy refuses a site that is not on the list before connecting, and records host and port only', async () => {
  let fixtureHits = 0;
  const fixture = net.createServer((c) => { fixtureHits += 1; c.end(); });
  await new Promise<void>((r) => fixture.listen(0, '127.0.0.1', r));
  const proxy = await startLookupProxy({ fixturePort: (fixture.address() as net.AddressInfo).port });
  try {
    assert.match(await connectVia(proxy.port, 'evil.example:443'), / 403 /);
    assert.match(await connectVia(proxy.port, 'www.hpcsa.co.za:8443'), / 403 /, 'right site, wrong port');
    assert.match(await connectVia(proxy.port, '127.0.0.1:22'), / 403 /, 'no way to the machine itself');
    assert.equal(fixtureHits, 0, 'nothing was connected for a refused site');
    assert.match(await connectVia(proxy.port, 'isystems.hpcsa.co.za:443'), / 200 /);
    await waitFor(() => fixtureHits === 1);
    assert.equal(fixtureHits, 1);
    // Plain HTTP is never forwarded.
    const plain = await new Promise<number>((resolve) => http.get({ host: '127.0.0.1', port: proxy.port, path: 'http://www.lpc.org.za/', headers: { host: 'www.lpc.org.za' } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); }).on('error', () => resolve(0)));
    assert.equal(plain, 403);
    assert.deepEqual(proxy.attempts.map((a) => [a.host, a.port, a.allowed]), [
      ['evil.example', 443, false], ['www.hpcsa.co.za', 8443, false], ['127.0.0.1', 22, false], ['isystems.hpcsa.co.za', 443, true], ['www.lpc.org.za', 80, false],
    ]);
    assert.deepEqual(Object.keys(proxy.attempts[0]).sort(), ['allowed', 'at', 'host', 'kind', 'port'], 'host, port and time only');
  } finally { await proxy.close(); fixture.close(); }
});

test('proxy test mode (local stand-ins) cannot be switched on in production', async () => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try { await assert.rejects(startLookupProxy({ fixturePort: 1 }), /FIXTURE_MODE_NOT_ALLOWED_IN_PRODUCTION/); }
  finally { if (before === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = before; }
});

test('outbound guard: loopback can be opened for one test port only, never all of it', () => {
  assert.equal(egressAllowed('127.0.0.1', 3443, { allowLoopbackPorts: [3443] }), true);
  assert.equal(egressAllowed('127.0.0.1', 5432, { allowLoopbackPorts: [3443] }), false);
  assert.equal(egressAllowed('localhost', 3100, {}), false);
  assert.equal(egressAllowed('evil.example', 3443, { allowLoopbackPorts: [3443] }), false);
});

// ---- Service and gateway doors --------------------------------------------------------------

test('a site not on the list is refused at the gateway and at the insurer copy; no browser starts', async () => {
  const fake = fakeLookups(() => [], () => 'done');
  const r = await rig({ lookups: fake.starter });
  try {
    for (const register of ['google', 'https://evil.example/', '', 'HPCSA ']) {
      const g = await r.call('POST', '/lookups', { register });
      assert.equal(g.status, 400, register); assert.equal(g.json.code, 'NOT_ON_LIST');
    }
    const s = await r.svcCall('POST', '/v1/lookups', { register: 'evil', actor: { id: 'usr_lead', role: 'head_of_forensics' } });
    assert.equal(s.status, 400); assert.equal(s.json.code, 'NOT_ON_LIST');
    assert.deepEqual(fake.calls, [], 'the browser was never started');
  } finally { await r.close(); }
});

test('only approval roles start lookups; a schedule never can; lookups off means off', async () => {
  const fake = fakeLookups(() => [], () => 'done');
  const r = await rig({ lookups: fake.starter });
  const off = await rig();
  try {
    assert.equal((await r.call('POST', '/lookups', { register: 'hpcsa' }, FINANCE)).status, 403);
    const g = await r.call('POST', '/lookups', { register: 'hpcsa' }, 'ten_demo|head_of_forensics|schedule:sch_000000000000');
    assert.equal(g.status, 403); assert.equal(g.json.code, 'SCHEDULE_CANNOT_LOOK_UP');
    const s = await r.svcCall('POST', '/v1/lookups', { register: 'hpcsa', actor: { id: 'schedule:sch_000000000000', role: 'head_of_forensics' } });
    assert.equal(s.status, 403); assert.equal(s.json.code, 'SCHEDULE_CANNOT_LOOK_UP');
    assert.deepEqual(fake.calls, []);
    const o = await off.call('POST', '/lookups', { register: 'hpcsa' });
    assert.equal(o.status, 503); assert.equal(o.json.code, 'LOOKUPS_OFF');
    assert.equal((await r.call('POST', '/lookups', { register: 'hpcsa', search: 'x<y' })).json.code, 'BAD_SEARCH');
  } finally { await r.close(); await off.close(); }
});

test('every page visited is logged once with its time and screenshot fingerprint; the live view gets the screenshots', async () => {
  const fake = fakeLookups((id) => (id === 'lpc' ? [{ url: 'https://www.lpc.org.za/account/login/', stop: 'stopped_login' }] : [{ url: 'https://isystems.hpcsa.co.za/iregister/' }, { url: 'https://isystems.hpcsa.co.za/iregister/results?q=Sample' }]), (id) => (id === 'lpc' ? 'stopped_login' : 'done'));
  const r = await rig({ lookups: fake.starter });
  try {
    const start = await r.call('POST', '/lookups', { register: 'hpcsa', search: 'Sample' });
    assert.equal(start.status, 202);
    const id = start.json.run_id as string;
    assert.match(id, /^lk_[a-f0-9]{16}$/);
    assert.ok(await waitFor(async () => (await r.call('GET', `/lookups/${id}`)).json?.status === 'done'));
    await r.call('GET', `/lookups/${id}`); // polling again must not log twice
    const pages = r.rows().filter((x) => x.type === 'lookup_page' && x.run_id === id);
    assert.equal(pages.length, 2);
    assert.deepEqual(pages.map((p) => p.url), ['https://isystems.hpcsa.co.za/iregister/', 'https://isystems.hpcsa.co.za/iregister/results?q=Sample']);
    assert.ok(pages.every((p) => /^[a-f0-9]{64}$/.test(p.shot_sha256) && p.at && p.executed === false));
    assert.equal(r.rows().filter((x) => x.type === 'lookup_finished' && x.run_id === id).length, 1);
    assert.equal(r.rows().find((x) => x.type === 'lookup_started')?.user, 'usr_lead');
    const shot = await r.call('GET', `/lookups/${id}/shot/01.png`);
    assert.equal(shot.status, 200); assert.equal(shot.type, 'image/png'); assert.deepEqual(shot.buf, PNG);
    assert.equal((await r.call('GET', `/lookups/${id}/shot/..%2Frun.json`)).status, 404);
    assert.equal((await r.call('GET', `/lookups/${id}/shot/01.png`, undefined, FINANCE)).status, 403);
    // A login page stops the run, and the stop is in the audit log.
    const lpc = await r.call('POST', '/lookups', { register: 'lpc' });
    assert.ok(await waitFor(async () => (await r.call('GET', `/lookups/${lpc.json.run_id}`)).json?.status === 'stopped_login'));
    assert.equal(r.rows().find((x) => x.type === 'lookup_page' && x.run_id === lpc.json.run_id)?.stop, 'stopped_login');
    const csv = await r.call('GET', '/audit?format=csv');
    assert.match(csv.buf.toString(), /visited https:\/\/isystems\.hpcsa\.co\.za\/iregister\/ \(HTTP 200\) screenshot 01\.png sha256 f{64}/);
    assert.match(csv.buf.toString(), /lookup lpc: stopped_login, 1 page\(s\)/);
  } finally { await r.close(); }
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
  const fake = fakeLookups(() => [{ url: 'https://isystems.hpcsa.co.za/iregister/' }], () => 'done');
  const r = await rig({ backend: pushy, lookups: fake.starter });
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
    // It talked to this insurer's own copy only: the bot list and the ask door. Never a lookup.
    const paths = r.outbound.map((u) => { const x = new URL(u); return `${x.origin === r.svcUrl ? 'svc' : x.origin}${x.pathname}`; });
    assert.ok(paths.length > 0);
    assert.deepEqual([...new Set(paths)].sort(), ['svc/v1/ask', 'svc/v1/bots']);
    assert.deepEqual(fake.calls, [], 'no browser was started by the schedule');
    assert.ok(!r.rows().some((x) => String(x.type).startsWith('lookup')));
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

// ---- Register pages: "Page looks different" (owner decisions, 13 Dec) -----------------------

const COMPLIANCE = 'ten_demo|compliance_dpo|usr_dpo';
const LEGAL = 'ten_demo|legal_recoveries|usr_legal';

test('a real register whose exact page has not been checked by hand is refused; no browser starts', async () => {
  // Every real register is waiting for the owner's hand check (13 Dec): none is ready.
  for (const id of Object.keys(REGISTER_PAGES) as Array<RegisterPage['id']>) assert.equal(readyRegisterPage(id), null, id);
  // A page without signs, or not checked by hand, is never ready.
  assert.equal(isReady(STAND_IN_PAGES.hpcsa), true);
  assert.equal(isReady(STAND_IN_PAGES.lpc), false, 'confirmed but no signs');
  assert.equal(isReady({ ...STAND_IN_PAGES.hpcsa, resultSigns: [] }), false);
  assert.equal(isReady({ ...STAND_IN_PAGES.hpcsa, confirmed: null }), false);
  assert.equal(isReady({ ...STAND_IN_PAGES.hpcsa, searchPage: null }), false);
  const fake = fakeLookups(() => [{ url: 'https://isystems.hpcsa.co.za/iregister/' }], () => 'done');
  const r = await rig({ lookups: fake.starter, realPages: true });
  try {
    for (const register of ['hpcsa', 'lpc', 'fsca', 'cipc', 'saflii', 'municipal']) {
      const g = await r.call('POST', '/lookups', { register, search: 'Sample' });
      assert.equal(g.status, 409, register); assert.equal(g.json.code, 'REGISTER_NOT_CONFIRMED');
    }
    const list = await r.call('GET', '/lookups');
    assert.ok(list.json.registers.every((x: { ready: boolean }) => x.ready === false));
    assert.deepEqual(fake.calls, [], 'the browser was never started');
  } finally { await r.close(); }
});

test('the run gets the confirmed page and its signs', async () => {
  const fake = fakeLookups(() => [{ url: 'https://isystems.hpcsa.co.za/iregister/' }], () => 'done');
  const r = await rig({ lookups: fake.starter });
  try {
    const g = await r.call('POST', '/lookups', { register: 'hpcsa', search: 'Sample' });
    assert.equal(g.status, 202);
    await waitFor(() => fake.args.length === 1);
    assert.equal(fake.args[0].page.searchPage, 'https://isystems.hpcsa.co.za/iregister/');
    assert.equal(fake.args[0].page.startSigns[0].label, 'search box');
    assert.equal(fake.args[0].checkOnly, undefined);
  } finally { await r.close(); }
});

test('ONE "Page looks different" pauses that register for everyone; only Forensics or Compliance switch it back on', async () => {
  const fake = fakeLookups(() => [{ url: 'https://isystems.hpcsa.co.za/iregister/' }], (id) => (id === 'hpcsa' ? 'page_changed' : 'done'));
  const r = await rig({ lookups: fake.starter });
  try {
    const g = await r.call('POST', '/lookups', { register: 'hpcsa', search: 'Sample' });
    const id = g.json.run_id as string;
    assert.ok(await waitFor(async () => (await r.call('GET', `/lookups/${id}`)).json?.status === 'page_changed'));
    assert.ok(await waitFor(async () => !!(await r.call('GET', '/lookups')).json.registers.find((x: { id: string }) => x.id === 'hpcsa').paused));
    const paused = (await r.call('GET', '/lookups')).json.registers.find((x: { id: string }) => x.id === 'hpcsa').paused;
    assert.equal(paused.reason, 'start_sign_missing'); assert.equal(paused.sign, 'search box'); assert.equal(paused.found_by, 'lookup');
    // Paused for everyone, including the person who started it and other admins.
    for (const user of [LEAD, COMPLIANCE]) {
      const again = await r.call('POST', '/lookups', { register: 'hpcsa', search: 'Sample' }, user);
      assert.equal(again.status, 423); assert.equal(again.json.code, 'REGISTER_PAUSED');
    }
    assert.equal(fake.calls.length, 1, 'no second browser run');
    // Other registers still work.
    assert.equal((await r.call('POST', '/lookups', { register: 'saflii' })).status, 202);
    assert.ok(r.rows().some((x) => x.type === 'register_paused' && x.register === 'hpcsa' && x.sign === 'search box'));
    // Who may switch it back on.
    assert.equal((await r.call('GET', '/lookups', undefined, LEAD)).json.can_resume, true);
    r.outbound.length = 0;
    for (const user of [FINANCE, LEGAL]) assert.equal((await r.call('POST', '/lookups/pauses/hpcsa/resume', {}, user)).status, 403, user);
    assert.ok(!r.outbound.some((u) => u.includes('/pauses/')), 'refused at the gateway, before the insurer copy is asked');
    const svcNo = await r.svcCall('POST', '/v1/lookups/pauses/hpcsa/resume', { actor: { id: 'usr_legal', role: 'legal_recoveries' } });
    assert.equal(svcNo.status, 403);
    const ok = await r.call('POST', '/lookups/pauses/hpcsa/resume', {}, COMPLIANCE);
    assert.equal(ok.status, 200);
    assert.equal((await r.call('GET', '/lookups')).json.registers.find((x: { id: string }) => x.id === 'hpcsa').paused, null);
    assert.ok(r.rows().some((x) => x.type === 'register_resumed' && x.user === 'usr_dpo'));
  } finally { await r.close(); }
});

test('"Not found" cannot be recorded on a check card whose lookup page looked different (server enforced)', async () => {
  const fake = fakeLookups(() => [{ url: 'https://isystems.hpcsa.co.za/iregister/' }], (id) => (id === 'hpcsa' ? 'page_changed' : 'done'));
  const r = await rig({ lookups: fake.starter });
  try {
    const ask = await r.call('POST', '/ask', { case_id: claims()[0].claim_id, task: 'verify_professional', question: 'Verify the doctor' });
    assert.equal(ask.status, 200);
    const cards = ask.json.proposals.filter((p: { kind: string; register?: string }) => p.kind === 'verify' && p.register === 'hpcsa');
    assert.ok(cards.length >= 1, 'a doctor check card');
    const card = cards[0];
    assert.equal(card.not_found_off, undefined);
    // A card for another register cannot be tied to this lookup.
    assert.equal((await r.call('POST', '/lookups', { register: 'saflii', proposal_id: card.proposal_id })).json.code, 'BAD_CARD');
    const g = await r.call('POST', '/lookups', { register: 'hpcsa', search: 'Sample', proposal_id: card.proposal_id });
    assert.equal(g.status, 202);
    assert.ok(await waitFor(async () => (await r.call('GET', `/lookups/${g.json.run_id}`)).json?.status === 'page_changed'));
    const listed = (await r.call('GET', '/proposals')).json.proposals.find((p: { proposal_id: string }) => p.proposal_id === card.proposal_id);
    assert.match(listed.not_found_off, /Not found cannot be recorded/);
    const nf = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'not_found' });
    assert.equal(nf.status, 409); assert.equal(nf.json.code, 'NOT_FOUND_OFF_PAGE_CHANGED');
    // Even after the register is switched back on, THIS card's lookup still never counts as Not found.
    assert.ok(await waitFor(async () => !!(await r.call('GET', '/lookups')).json.registers.find((x: { id: string }) => x.id === 'hpcsa').paused));
    assert.equal((await r.call('POST', '/lookups/pauses/hpcsa/resume', {}, LEAD)).status, 200);
    const still = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'not_found' });
    assert.equal(still.status, 409); assert.equal(still.json.code, 'NOT_FOUND_OFF_PAGE_CHANGED');
    // Found and Can't tell stay available.
    const ct = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'unclear' });
    assert.equal(ct.status, 200); assert.equal(ct.json.proposal.result, 'unclear');
  } finally { await r.close(); }
});

test('"Not found" is off on every check card for a paused register, and comes back after it is switched on', async () => {
  const fake = fakeLookups(() => [{ url: 'https://isystems.hpcsa.co.za/iregister/' }], (id) => (id === 'hpcsa' ? 'page_changed' : 'done'));
  const r = await rig({ lookups: fake.starter });
  try {
    const ask = await r.call('POST', '/ask', { case_id: claims()[1].claim_id, task: 'verify_professional', question: 'Verify the doctor' });
    const card = ask.json.proposals.find((p: { kind: string; register?: string }) => p.kind === 'verify' && p.register === 'hpcsa');
    assert.ok(card);
    // A lookup NOT started from the card still pauses the register.
    const g = await r.call('POST', '/lookups', { register: 'hpcsa', search: 'Sample' });
    assert.ok(await waitFor(async () => (await r.call('GET', `/lookups/${g.json.run_id}`)).json?.status === 'page_changed'));
    assert.ok(await waitFor(async () => !!(await r.call('GET', '/lookups')).json.registers.find((x: { id: string }) => x.id === 'hpcsa').paused));
    const nf = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'not_found' });
    assert.equal(nf.status, 409); assert.equal(nf.json.code, 'NOT_FOUND_OFF_PAGE_CHANGED');
    assert.match((await r.call('GET', '/proposals')).json.proposals.find((p: { proposal_id: string }) => p.proposal_id === card.proposal_id).not_found_off, /paused/);
    assert.equal((await r.call('POST', '/lookups/pauses/hpcsa/resume', {}, LEAD)).status, 200);
    const ok = await r.call('POST', `/proposals/${card.proposal_id}/decision`, { decision: 'not_found' });
    assert.equal(ok.status, 200); assert.equal(ok.json.proposal.result, 'not_found');
  } finally { await r.close(); }
});

test('daily start-page check: confirmed registers only, start page only (no search), pauses a register whose page looks different', async () => {
  const fake = fakeLookups((id) => [{ url: STAND_IN_PAGES[id as RegisterPage['id']].searchPage! }], (id) => (id === 'saflii' ? 'page_changed' : 'done'));
  const only = new Set(['hpcsa', 'saflii']);
  const r = await rig({ lookups: fake.starter, dailyCheckMs: 30, pageFor: (id) => (only.has(id) ? STAND_IN_PAGES[id] : null) });
  try {
    assert.ok(await waitFor(async () => Object.keys((await r.call('GET', '/lookups')).json.checks).length === 2, 8000), 'both confirmed registers checked');
    assert.deepEqual([...new Set(fake.calls)].sort(), ['hpcsa', 'saflii'], 'unconfirmed registers are never opened');
    assert.ok(fake.args.every((a) => a.checkOnly === true && a.search === ''), 'start page only, no search');
    const list = (await r.call('GET', '/lookups')).json;
    assert.equal(list.daily_check, true);
    assert.equal(list.registers.find((x: { id: string }) => x.id === 'saflii').paused.found_by, 'daily_check');
    assert.equal(list.registers.find((x: { id: string }) => x.id === 'hpcsa').paused, null);
    // Once a day: no repeat runs, and the paused register is not checked again until switched on.
    await new Promise((res) => setTimeout(res, 300));
    assert.equal(fake.calls.length, 2);
    assert.equal((await r.call('POST', '/lookups', { register: 'saflii' })).json.code, 'REGISTER_PAUSED');
  } finally { await r.close(); }
});

test('daily start-page check never runs against the real registers until the owner confirms their pages', async () => {
  const fake = fakeLookups(() => [], () => 'done');
  const r = await rig({ lookups: fake.starter, dailyCheckMs: 20, realPages: true });
  try {
    await new Promise((res) => setTimeout(res, 300));
    assert.deepEqual(fake.calls, []);
  } finally { await r.close(); }
});

test('daily start-page check treats a new sign-in, captcha or payment page as "looks different" and pauses', async () => {
  const fake = fakeLookups(() => [{ url: 'https://www.lpc.org.za/account/login/', stop: 'stopped_login' }], () => 'stopped_login');
  const r = await rig({ lookups: fake.starter, dailyCheckMs: 30, pageFor: (id) => (id === 'lpc' ? STAND_IN_PAGES[id] : null) });
  try {
    assert.ok(await waitFor(async () => !!(await r.call('GET', '/lookups')).json.registers.find((x: { id: string }) => x.id === 'lpc').paused, 8000));
    assert.equal((await r.call('GET', '/lookups')).json.registers.find((x: { id: string }) => x.id === 'lpc').paused.reason, 'stopped_login');
  } finally { await r.close(); }
});

test('a person\'s lookup that stops at sign-in does NOT pause the register (that is a normal stop)', async () => {
  const fake = fakeLookups(() => [{ url: 'https://www.lpc.org.za/account/login/', stop: 'stopped_login' }], () => 'stopped_login');
  const r = await rig({ lookups: fake.starter });
  try {
    const g = await r.call('POST', '/lookups', { register: 'lpc' });
    assert.ok(await waitFor(async () => (await r.call('GET', `/lookups/${g.json.run_id}`)).json?.status === 'stopped_login'));
    await new Promise((res) => setTimeout(res, 100));
    assert.equal((await r.call('GET', '/lookups')).json.registers.find((x: { id: string }) => x.id === 'lpc').paused, null);
  } finally { await r.close(); }
});
