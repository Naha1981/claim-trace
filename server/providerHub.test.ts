import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  PROVIDER_KINDS, PROVIDER_SPECS, PROVIDER_TO_BE_SELECTED, SYNTHETIC_PROVIDER_LABEL, contractProblems, indicatorsFor, syntheticAnswer,
} from '../src/lib/providers/catalogue';
import {
  ProviderAudit, ProviderError, agentProposal, callLiveProvider, providerHubRoutes, providerState, releaseGate, runProviderCheck,
  type FetchLike, type HubDeps, type LiveGate,
} from './providerHub';

const closed: LiveGate = () => ({ open: false, reason: 'closed for test' });
const open: LiveGate = () => ({ open: true, reason: 'open for test' });
const noFetch: FetchLike = async () => { throw new Error('no network in this test'); };
const person = { actor: 'usr_inv', role: 'head_of_forensics', agent: false, demo: true };
const sampleRequest: Record<string, Record<string, unknown>> = {
  home_affairs: { id_number: '8001015009084', date_of_death: '2026-05-01' },
  doctor_register: { practice_number: '0123454' },
  company_register: { registration_number: '2015/123456/07' },
  bank_verification: { account_number: '62000000004', branch_code: '250655', id_number: '8001015009084' },
  telecom: { msisdn: '+27820000004', id_number: '8001015009084' },
  court_records: { name: 'Synthetic Person', id_number: '8001015009084' },
  person_search: { name: 'Synthetic Person' },
  media_check: { file_sha256: 'a'.repeat(63) + '1', media_type: 'image' },
  geocode: { address: '12 Sample Street, Soweto', compare_to: 'Polokwane' },
  messaging: { channel: 'sms', to: '+27820000004', body: 'Please send a certified copy of the death certificate for your claim.' },
};
const hub = (over: Partial<HubDeps> = {}): HubDeps => ({ env: {}, gate: closed, fetch: noFetch, audit: new ProviderAudit('k'.repeat(32)), ...over });
const goodInput = (kind: string, request = sampleRequest[kind]) => ({ kind, request, purpose: 'Claim review before payout', reference: 'SYN-CLM-0001', approve: true });

test('every synthetic answer fits its own contract, and the same request always gets the same answer', () => {
  for (const kind of PROVIDER_KINDS) {
    assert.deepEqual(contractProblems(PROVIDER_SPECS[kind].request, sampleRequest[kind]), [], `${kind} sample request`);
    const a = syntheticAnswer(kind, sampleRequest[kind]);
    assert.deepEqual(contractProblems(PROVIDER_SPECS[kind].response, a), [], `${kind} synthetic answer`);
    assert.deepEqual(syntheticAnswer(kind, { ...sampleRequest[kind] }), a, `${kind} is deterministic`);
  }
});

test('the contract refuses unknown fields, missing fields and wrong types', () => {
  const spec = PROVIDER_SPECS.home_affairs.response;
  assert.match(contractProblems(spec, { id_valid: true, status: 'deceased', death_date_matches: true, extra: 1 }).join(' '), /Unknown field extra/);
  assert.match(contractProblems(spec, { status: 'deceased', death_date_matches: true }).join(' '), /Missing id_valid/);
  assert.match(contractProblems(spec, { id_valid: 'yes', status: 'deceased', death_date_matches: true }).join(' '), /true or false/);
  assert.match(contractProblems(spec, { id_valid: true, status: 'zombie', death_date_matches: true }).join(' '), /one of/);
});

test('synthetic test cases by last digit give the worrying answers a demo needs', () => {
  const ind = (kind: Parameters<typeof syntheticAnswer>[0], req: Record<string, unknown>) => indicatorsFor(kind, syntheticAnswer(kind, req)).filter((i) => i.level === 'check').map((i) => i.text).join(' | ');
  assert.match(ind('home_affairs', { id_number: '8001015009081' }), /alive/);
  assert.match(ind('home_affairs', { id_number: '8001015009082' }), /not found/);
  assert.match(ind('home_affairs', { id_number: '8001015009083', date_of_death: '2026-05-01' }), /differs/);
  assert.equal(ind('home_affairs', { id_number: '8001015009084', date_of_death: '2026-05-01' }), '');
  assert.match(ind('bank_verification', { account_number: '1', branch_code: '1', id_number: '1' }), /not held under/);
  assert.match(ind('bank_verification', { account_number: '3', branch_code: '1', id_number: '1' }), /last three months/);
  assert.match(ind('telecom', { msisdn: '+27820000001', id_number: '1' }), /swapped 12 hours ago/);
  assert.match(ind('telecom', { msisdn: '+27820000002', id_number: '1' }), /registered to someone else/);
  assert.match(ind('telecom', { msisdn: '+27820000003', id_number: '1' }), /not RICA-registered/);
  assert.match(ind('doctor_register', { practice_number: '0000002' }), /suspended/);
  assert.match(ind('company_register', { registration_number: '2026/000002/07' }), /days ago/);
  assert.match(ind('media_check', { file_sha256: 'f'.repeat(64), media_type: 'image' }), /machine-made/);
});

test('defaults: register lookups start off, the other sources start synthetic, nothing starts live', () => {
  for (const kind of PROVIDER_KINDS) {
    const st = providerState(kind, {}, open);
    assert.equal(st.effective, PROVIDER_SPECS[kind].register ? 'off' : 'synthetic', kind);
    assert.equal(st.set_by, 'default');
    assert.equal(st.approval_required, true);
  }
  assert.equal(providerState('home_affairs', { CLAIMTRACE_PROVIDER_HOME_AFFAIRS: 'synthetic' }, open).effective, 'synthetic');
  assert.equal(providerState('telecom', { CLAIMTRACE_PROVIDER_TELECOM: 'nonsense' }, open).effective, 'synthetic');
});

test('live is held until the address, key and release gate are all in place; the name defaults to provider to be selected', () => {
  const env = { CLAIMTRACE_PROVIDER_BANK_VERIFICATION: 'live' };
  assert.equal(providerState('bank_verification', env, open).effective, 'blocked');
  assert.match(providerState('bank_verification', env, open).reason, /https address and an access key/);
  const full = { ...env, CLAIMTRACE_PROVIDER_BANK_VERIFICATION_URL: 'https://avs.example.invalid/v1', CLAIMTRACE_PROVIDER_BANK_VERIFICATION_KEY: 'x'.repeat(20) };
  const held = providerState('bank_verification', full, closed);
  assert.equal(held.effective, 'blocked');
  assert.match(held.reason, /held: closed for test/);
  assert.equal(held.provider_name, PROVIDER_TO_BE_SELECTED);
  assert.equal(providerState('bank_verification', full, open).effective, 'live');
  assert.equal(providerState('bank_verification', { ...full, CLAIMTRACE_PROVIDER_BANK_VERIFICATION_URL: 'http://plain.example.invalid' }, open).effective, 'blocked');
});

test('the real release gate keeps live closed in synthetic mode and in this build', () => {
  assert.equal(releaseGate({ CLAIMTRACE_DATA_MODE: 'synthetic' })().open, false);
  assert.equal(releaseGate({})().open, false);
  assert.equal(releaseGate({ CLAIMTRACE_DATA_MODE: 'live' })().open, false);
});

test('a person runs a check with approval, purpose and reference; each missing piece is refused and logged', async () => {
  const d = hub({ env: { CLAIMTRACE_PROVIDER_HOME_AFFAIRS: 'synthetic' } });
  const ok = await runProviderCheck(goodInput('home_affairs'), person, d);
  assert.equal(ok.synthetic, true);
  assert.equal(ok.label, SYNTHETIC_PROVIDER_LABEL);
  assert.equal(ok.cost_cents, 0);
  assert.match(ok.innocent, /Registers lag/);
  const refused = async (patch: Record<string, unknown>, who = person) => { try { await runProviderCheck({ ...goodInput('home_affairs'), ...patch }, who, d); return ''; } catch (e) { return (e as ProviderError).code; } };
  assert.equal(await refused({ approve: false }), 'APPROVAL_REQUIRED');
  assert.equal(await refused({ purpose: 'why' }), 'PURPOSE_REQUIRED');
  assert.equal(await refused({ reference: '' }), 'REFERENCE_REQUIRED');
  assert.equal(await refused({ request: { id_number: '8001015009084', surname: 'x' } }), 'REQUEST_INVALID');
  assert.equal(await refused({}, { ...person, role: 'finance_cfo' }), 'ROLE_DENIED');
  assert.equal(await refused({}, { ...person, agent: true }), 'AGENT_PROPOSES_ONLY');
  assert.deepEqual(d.audit.entries.map((x) => x.outcome), ['answered', 'refused', 'refused', 'refused', 'refused', 'refused', 'refused']);
});

test('a source that is off or held refuses the check and never calls out', async () => {
  let called = 0;
  const counting: FetchLike = async () => { called++; throw new Error('should not be called'); };
  const d = hub({ fetch: counting, env: { CLAIMTRACE_PROVIDER_TELECOM: 'live', CLAIMTRACE_PROVIDER_TELECOM_URL: 'https://t.example.invalid/', CLAIMTRACE_PROVIDER_TELECOM_KEY: 'k'.repeat(20) } });
  await assert.rejects(runProviderCheck(goodInput('home_affairs'), person, d), (e: ProviderError) => e.code === 'PROVIDER_OFF');
  await assert.rejects(runProviderCheck(goodInput('telecom'), person, d), (e: ProviderError) => e.code === 'PROVIDER_HELD');
  assert.equal(called, 0);
});

test('an agent can only propose: nothing runs and nothing is logged as a check', () => {
  const p = agentProposal('home_affairs', sampleRequest.home_affairs, 'Death date differs from the funeral date');
  assert.equal(p.executed, false);
  assert.deepEqual(p.request_fields, ['date_of_death', 'id_number']);
  assert.equal(JSON.stringify(p).includes('8001015009084'), false, 'the proposal does not echo the ID number');
});

test('the audit log keeps no ID, account, phone or name, and any edit breaks the chain', async () => {
  const d = hub({ env: { CLAIMTRACE_PROVIDER_HOME_AFFAIRS: 'synthetic', CLAIMTRACE_PROVIDER_COURT_RECORDS: 'synthetic' } });
  for (const kind of ['home_affairs', 'bank_verification', 'telecom', 'court_records']) await runProviderCheck(goodInput(kind), person, d);
  const text = JSON.stringify(d.audit.entries);
  for (const secret of ['8001015009084', '62000000004', '+27820000004', 'Synthetic Person']) assert.equal(text.includes(secret), false, `audit must not hold ${secret}`);
  assert.equal(d.audit.verify().ok, true);
  assert.equal(d.audit.entries[0].request_hash, d.audit.requestHash('home_affairs', sampleRequest.home_affairs));
  (d.audit.entries[1] as { reference: string }).reference = 'SYN-CLM-9999';
  assert.deepEqual(d.audit.verify(), { ok: false, broken_at: 1 });
});

test('live connector: a provider speaking the contract is used; a bad answer is rejected, not repaired', async () => {
  const env = { CLAIMTRACE_PROVIDER_BANK_VERIFICATION: 'live', CLAIMTRACE_PROVIDER_BANK_VERIFICATION_URL: 'http://127.0.0.1:0/', CLAIMTRACE_PROVIDER_BANK_VERIFICATION_KEY: 'Synthetic-key-0123456789', CLAIMTRACE_PROVIDER_ALLOW_LOOPBACK_FOR_TESTS: '1' };
  let seen: { auth?: string; body?: Record<string, unknown> } = {};
  let reply: unknown = { answer: { account_exists: true, account_open: true, id_matches: false, name_matches: false, older_than_3_months: true } };
  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; });
    req.on('end', () => { seen = { auth: req.headers.authorization, body: JSON.parse(raw) }; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(reply)); });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  env.CLAIMTRACE_PROVIDER_BANK_VERIFICATION_URL = `http://127.0.0.1:${port}/`;
  const realFetch: FetchLike = (url, init) => fetch(url, init) as unknown as ReturnType<FetchLike>;
  try {
    const d = hub({ env, gate: open, fetch: realFetch });
    const r = await runProviderCheck(goodInput('bank_verification'), person, d);
    assert.equal(r.effective, 'live');
    assert.equal(r.synthetic, false);
    assert.equal(r.label, null);
    assert.match(r.indicators.map((i) => i.text).join(' '), /not held under/);
    assert.equal(seen.auth, 'Bearer Synthetic-key-0123456789');
    assert.equal(seen.body?.contract, 'ct-provider-1');
    assert.equal(seen.body?.reference, 'SYN-CLM-0001');
    reply = { answer: { account_exists: 'probably' } };
    await assert.rejects(runProviderCheck(goodInput('bank_verification'), person, d), (e: ProviderError) => e.code === 'PROVIDER_RESPONSE_INVALID');
    assert.equal(d.audit.entries.at(-1)?.outcome, 'failed');
    assert.equal(JSON.stringify(d.audit.entries).includes('secret-key'), false, 'the key is never logged');
  } finally { server.close(); }
  await assert.rejects(callLiveProvider('bank_verification', { CLAIMTRACE_PROVIDER_BANK_VERIFICATION_URL: 'http://evil.example.invalid/' }, { request: {}, purpose: 'p', reference: 'r' }, noFetch), (e: ProviderError) => e.code === 'PROVIDER_NOT_CONFIGURED');
});

test('routes: the list shows modes; a screen can switch off or synthetic but never live; finance cannot switch', async () => {
  const app = express(); app.use(express.json());
  let role = 'compliance_dpo';
  app.use('/p', providerHubRoutes({ demo: () => true, actor: () => ({ role, userId: 'usr_x' }), env: {}, gate: closed, auditKey: 'z'.repeat(32) }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/p`;
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  try {
    const list = await (await fetch(base + '/')).json() as { sources: { kind: string; effective: string }[]; live_gate: { open: boolean } };
    assert.equal(list.sources.length, PROVIDER_KINDS.length);
    assert.equal(list.sources.find((x) => x.kind === 'home_affairs')?.effective, 'off');
    assert.equal(list.live_gate.open, false);
    assert.equal((await post('/home_affairs/mode', { mode: 'live', note: 'try live' })).status, 400);
    assert.equal((await post('/home_affairs/mode', { mode: 'synthetic', note: 'demo day' }, { 'x-claimtrace-agent': 'bot' })).status, 403);
    assert.equal(((await (await post('/home_affairs/mode', { mode: 'synthetic', note: 'demo day' })).json()) as { effective: string }).effective, 'synthetic');
    role = 'finance_cfo';
    assert.equal((await post('/home_affairs/mode', { mode: 'off', note: 'no' })).status, 403);
    assert.equal((await fetch(base + '/audit')).status, 403);
    role = 'head_of_forensics';
    const run = await post('/home_affairs/check', goodInput('home_affairs'));
    assert.equal(run.status, 200);
    const audit = await (await fetch(base + '/audit')).json() as { entries: { code: string | null }[]; verification: { ok: boolean } };
    assert.equal(audit.verification.ok, true);
    assert.deepEqual(audit.entries.map((x) => x.code), [null, 'MODE_CHANGED']);
  } finally { server.close(); }
});

test('messaging: synthetic writes an outbox entry, sends nothing, blocks tipping-off wording, and keeps no number or wording in the log', async () => {
  const d = hub();
  const ok = await runProviderCheck(goodInput('messaging'), person, d);
  assert.equal(ok.synthetic, true);
  assert.match(String(ok.answer.message_id), /^SYN-MSG-/);
  assert.equal(ok.answer.delivery, 'queued');
  const rejected = await runProviderCheck(goodInput('messaging', { channel: 'sms', to: '+27820000000', body: 'Your documents are received.' }), person, d);
  assert.match(rejected.indicators.map((i) => i.text).join(' '), /not accepted/);
  await assert.rejects(runProviderCheck(goodInput('messaging', { channel: 'sms', to: '+27820000004', body: 'We suspect fraud and reported you to the FIC.' }), person, d), (e: ProviderError) => e.code === 'TIPPING_OFF_WORDING');
  const log = JSON.stringify(d.audit.entries);
  assert.equal(log.includes('+27820000004'), false);
  assert.equal(log.includes('death certificate'), false);
});


test('D5: real callers cannot receive simulated provider answers, even for SAMPLE-looking references', async () => {
  for (const kind of PROVIDER_KINDS) {
    const d = hub({ env: { [`CLAIMTRACE_PROVIDER_${kind.toUpperCase()}`]: 'synthetic' } });
    for (const reference of ['REAL-1', 'SAMPLE-1', 'SYN-CLM-0001']) {
      await assert.rejects(runProviderCheck({ ...goodInput(kind), reference }, { ...person, demo: false }, d), (e: ProviderError) => e.code === 'PROVIDER_NOT_CONNECTED');
      assert.equal(d.audit.entries.some((e) => e.outcome === 'answered'), false);
    }
    const insurer = { ...d.env, CLAIMTRACE_DATA_MODE: 'insurer' };
    assert.equal(providerState(kind, insurer, open, 'synthetic').effective, 'off');
    await assert.rejects(runProviderCheck(goodInput(kind), person, { ...d, env: insurer }), (e: ProviderError) => e.code === 'PROVIDER_OFF');
  }
});

test('D5: production route defaults to real; real accounts cannot enable demo overrides', async () => {
  const app = express(); app.use(express.json());
  app.use('/p', providerHubRoutes({ actor: () => ({ role: 'head_of_forensics', userId: 'real' }), env: {}, gate: closed }));
  const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/p`;
  try {
    const list = await (await fetch(base)).json() as { sources: { effective: string }[]; can_switch: boolean };
    assert.ok(list.sources.every((s) => s.effective !== 'synthetic'));
    assert.equal(list.can_switch, false);
    const response = await fetch(base + '/telecom/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...goodInput('telecom'), demo: true }) });
    assert.equal(response.status, 409); assert.equal('answer' in await response.json(), false);
    assert.equal((await fetch(base + '/telecom/mode', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'synthetic', note: 'pretend demo' }) })).status, 403);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});

test('Forensics gets a minimal read-only status endpoint, never connection administration', async () => {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { (req as express.Request & { authUser: unknown }).authUser = { via: 'token', user: { user_id: 'usr_forensics', role: 'head_of_forensics', tenant_id: 'ten_forensics' } }; next(); });
  app.use('/p', providerHubRoutes({ actor: () => ({ role: 'head_of_forensics', userId: 'usr_forensics' }), env: {}, gate: closed, demo: () => true }));
  const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/p`;
  try {
    const response = await fetch(base + '/status'); assert.equal(response.status, 200);
    const body = await response.json() as { sources: Record<string, unknown>[] };
    assert.equal(body.sources.length, 10);
    for (const source of body.sources) assert.deepEqual(Object.keys(source).sort(), ['effective', 'kind', 'provider_name']);
    for (const path of ['/', '/contract', '/audit']) assert.equal((await fetch(base + path)).status, 403, path);
    for (const path of ['/telecom/check', '/telecom/mode', '/telecom/propose']) assert.equal((await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'synthetic', note: 'must be denied' }) })).status, 403, path);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});


test('provider hub blocks synthetic answers and synthetic-mode changes in insurer mode', async () => {
  const env = { CLAIMTRACE_DATA_MODE: 'insurer' } as NodeJS.ProcessEnv;
  const state = providerState('bank_verification', env, closed);
  assert.equal(state.effective, 'off', 'insurer mode: synthetic resolves to off/manual, never synthetic');
  assert.match(state.reason, /Not connected — manual verification required/);
  await assert.rejects(runProviderCheck(goodInput('bank_verification'), person, hub({ env })), (e: ProviderError) => ['PROVIDER_HELD', 'NOT_CONNECTED', 'PROVIDER_OFF'].includes(e.code));
});
