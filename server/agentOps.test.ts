// Agent Operations Hub routes: registry, orchestration, approvals, insurer
// bots, OSINT projection and the audit chain. Synthetic workspace only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { NahaShieldStore } from './store';
import { AgentOpsStore, agentOpsRoutes, osintTasksFromIntel, sha256 } from './agentOps';
import { verifyAudit } from '../src/lib/agent/taskContract';

const NOW = new Date('2026-11-29T08:00:00Z');

async function fixture(opts: { osint?: Record<string, any>; env?: NodeJS.ProcessEnv; research?: any } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-agent-ops-'));
  const store = new NahaShieldStore('ws_' + 'a7'.repeat(16));
  (store as any).stateFile = path.join(root, 'state.json');
  store.now = () => NOW;
  await store.init();
  const ops = new AgentOpsStore(path.join(root, 'ops.sqlite'));
  let ws = 'ws_one';
  const app = express(); app.use(express.json());
  app.use('/ops', agentOpsRoutes({
    ops, store: () => store, workspace: () => ws, now: () => NOW, env: opts.env ?? {},
    actor: (q) => ({ role: (q.header('x-role') || 'head_of_forensics') as never, userId: q.header('x-user') || 'usr_a' }),
    osintCases: () => opts.osint ?? {},
    research: opts.research ?? (async () => { throw Error('Public research source unavailable or rate-limited; no report fabricated.'); }),
  }));
  const s = app.listen(0); await new Promise((r) => s.once('listening', r));
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}/ops`;
  const call = async (method: string, url: string, body?: unknown, role = 'head_of_forensics', user = 'usr_a') => {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-role': role, 'x-user': user }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() as any };
  };
  const claimId = store.getSnapshot().claims_preview[0].claim_id;
  return { call, claimId, setWs: (w: string) => { ws = w; }, close: () => { s.close(); ops.close(); fs.rmSync(root, { recursive: true, force: true }); } };
}

test('overview lists every agent family through one registry with honest connection states', async () => {
  const f = await fixture();
  try {
    const o = (await f.call('GET', '/overview')).body;
    const kinds = new Set(o.agents.map((a: any) => a.agent_kind));
    for (const k of ['claims_role', 'specialist', 'research', 'osint_worker', 'document_worker', 'browser', 'scheduler']) assert.ok(kinds.has(k), k);
    assert.equal(o.agents.filter((a: any) => a.agent_kind === 'claims_role').length, 6);
    assert.equal(o.agents.filter((a: any) => a.agent_kind === 'scheduler').length, 9);
    assert.equal(o.connections.osint_worker, 'not_connected');
    assert.equal(o.connections.document_worker, 'sign_in_required');
    assert.equal(o.actor_role, 'head_of_forensics'); assert.equal(o.can_approve, true); assert.equal(o.can_build_bots, true);
    assert.equal(o.audit.tasks_verified, true); assert.equal(o.audit.hub_verified, true);
  } finally { f.close(); }
});

test('a claims role runs a read-only brief immediately, with findings and evidence refs from the real engine', async () => {
  const f = await fixture();
  try {
    const r = await f.call('POST', '/tasks', { agent_id: 'document_evidence_analyst', inputs: { case_ref: f.claimId } });
    assert.equal(r.status, 201);
    const t = r.body.task;
    assert.equal(t.status, 'completed'); assert.equal(t.result.provenance, 'rules');
    assert.ok(t.evidence_refs.some((e: any) => e.kind === 'claim' && e.ref === f.claimId));
    assert.ok(verifyAudit(t, sha256));
    const missing = await f.call('POST', '/tasks', { agent_id: 'investigator_lead', inputs: { case_ref: 'CLM-NOPE' } });
    assert.equal(missing.body.task.status, 'blocked'); assert.match(missing.body.task.status_reason, /not in this workspace/);
  } finally { f.close(); }
});

test('public research blocks honestly when the source is down and records source URLs when it is up', async () => {
  const down = await fixture();
  try {
    const t = (await down.call('POST', '/tasks', { agent_id: 'public_research', inputs: { repository: 'last30days' } })).body.task;
    assert.equal(t.status, 'blocked'); assert.equal(t.result, null); assert.match(t.status_reason, /no report fabricated/);
  } finally { down.close(); }
  const up = await fixture({ research: async (repo: string) => ({ repository: `x/${repo}`, window: { from_date: '2026-10-30', to_date: '2026-11-29', commit: 'c' }, results: [{ url: 'https://github.com/x/y/commit/' + 'a'.repeat(40), sha: 'a'.repeat(40), published_at: '2026-11-20T00:00:00Z', title: 'Fix', verification: 'UNVERIFIED_PUBLIC_SOURCE' }] }) });
  try {
    const t = (await up.call('POST', '/tasks', { agent_id: 'public_research', inputs: { repository: 'last30days' } })).body.task;
    assert.equal(t.status, 'completed'); assert.equal(t.result.provenance, 'public_source');
    assert.equal(t.evidence_refs[0].kind, 'source_url');
  } finally { up.close(); }
});

test('the browser agent waits for approval, rehearses, and stops before submit', async () => {
  const f = await fixture();
  try {
    const t = (await f.call('POST', '/tasks', { agent_id: 'browser_agent', inputs: { site: 'CIPC', query: 'SYN Funeral Services' } })).body.task;
    assert.equal(t.status, 'awaiting_approval'); assert.equal(t.queue, 'background');
    const denied = await f.call('POST', `/tasks/${t.id}/approve`, {}, 'finance_cfo', 'usr_cfo');
    assert.equal(denied.status, 403); assert.equal(denied.body.code, 'NOT_APPROVER');
    const done = (await f.call('POST', `/tasks/${t.id}/approve`, { note: 'Dry run ok' }, 'legal_recoveries', 'usr_b')).body.task;
    assert.equal(done.status, 'completed'); assert.equal(done.result.provenance, 'sample');
    assert.equal(done.result.steps.at(-1).state, 'stopped_before_submit');
    assert.ok(!done.result.steps.some((s: any) => /submit/i.test(s.action) && s.state !== 'stopped_before_submit'));
  } finally { f.close(); }
});

test('insurer bots: builder roles only, draft until activated, four-eyes to activate acting bots, then runnable', async () => {
  const f = await fixture();
  try {
    const spec = { name: 'Letter bot', purpose: 'Drafts document requests for assessors.', tools: ['claim_brief', 'draft_note'], approval_mode: 'auto_read_only', roles_allowed: ['head_of_forensics', 'legal_recoveries'] };
    assert.equal((await f.call('POST', '/bots', spec, 'finance_cfo')).status, 403);
    const bot = (await f.call('POST', '/bots', spec)).body.bot;
    assert.equal(bot.status, 'draft');
    assert.equal((await f.call('POST', '/bots', spec)).body.code, 'BOT_NAME_TAKEN');
    assert.equal((await f.call('POST', '/tasks', { agent_id: bot.id, inputs: { case_ref: f.claimId, audience: 'claimant' } })).body.code, 'AGENT_NOT_RUNNABLE');
    assert.equal((await f.call('POST', `/bots/${bot.id}/status`, { status: 'active' })).body.code, 'FOUR_EYES');
    assert.equal((await f.call('POST', `/bots/${bot.id}/status`, { status: 'active' }, 'compliance_dpo', 'usr_c')).body.bot.status, 'active');
    const t = (await f.call('POST', '/tasks', { agent_id: bot.id, inputs: { case_ref: f.claimId, audience: 'claimant' } })).body.task;
    assert.equal(t.status, 'awaiting_approval');
    const rejected = await f.call('POST', `/tasks/${t.id}/reject`, { note: 'Wrong claim' }, 'legal_recoveries', 'usr_b');
    assert.equal(rejected.body.task.status, 'rejected');
    const o = (await f.call('GET', '/overview')).body;
    assert.ok(o.agents.some((a: any) => a.agent_id === bot.id && a.status === 'available'));
    assert.deepEqual(o.audit.hub.map((e: any) => e.action), ['bot.created', 'bot.active']);
    assert.equal(o.audit.hub_verified, true);
  } finally { f.close(); }
});

test('workspaces are isolated: bots and tasks never cross', async () => {
  const f = await fixture();
  try {
    await f.call('POST', '/tasks', { agent_id: 'investigator_lead', inputs: { case_ref: f.claimId } });
    await f.call('POST', '/bots', { name: 'Only here', purpose: 'Belongs to workspace one only.', tools: ['claim_brief'], roles_allowed: ['head_of_forensics'] });
    f.setWs('ws_two');
    const o = (await f.call('GET', '/overview')).body;
    assert.equal(o.tasks.length, 0); assert.ok(!o.agents.some((a: any) => a.agent_kind === 'custom_bot'));
  } finally { f.close(); }
});

test('OSINT worker searches are projected into the contract without identifier values', async () => {
  const cases = { 'CLM-SYN-1': {
    created_at: '2026-11-28T08:00:00Z',
    identifiers: [{ id: 'i1', subject: 'deceased', type: 'username', value: 'secret_handle_77', added_by: 'usr_a', added_at: '2026-11-28T09:00:00Z', approved_by: 'usr_b', approved_at: '2026-11-28T10:00:00Z' }],
    searches: [{ id: 's1', identifier_id: 'i1', subject: 'deceased', tool: 'maigret', status: 'SUCCEEDED', submitted_at: '2026-11-28T10:01:00Z', completed_at: '2026-11-28T10:05:00Z', leads_found: 2, signals_found: 0, sites_failed: 3 },
      { id: 's2', identifier_id: 'i1', subject: 'deceased', tool: 'spiderfoot', status: 'NOT_SUBMITTED', error: 'OSINT worker is not connected.' }],
    items: [{ kind: 'profile_lead', search_id: 's1', url: 'https://example.test/secret_handle_77', record_sha256: 'b'.repeat(64) }],
  } };
  const tasks = osintTasksFromIntel(cases);
  assert.equal(tasks.length, 2);
  assert.equal(tasks[0].status, 'completed'); assert.equal(tasks[0].approval.state, 'approved'); assert.equal(tasks[0].approval.four_eyes, true);
  assert.equal(tasks[0].evidence_refs[0].ref, 'b'.repeat(64));
  assert.equal(tasks[1].status, 'blocked');
  assert.ok(tasks.every((t) => verifyAudit(t, sha256)));
  assert.ok(!JSON.stringify(tasks).includes('secret_handle_77'), 'identifier values and profile URLs never leave Claim Intelligence');
  const f = await fixture({ osint: cases });
  try {
    const o = (await f.call('GET', '/overview')).body;
    assert.equal(o.tasks.filter((t: any) => t.agent_kind === 'osint_worker').length, 2);
    assert.equal((await f.call('POST', `/tasks/${tasks[0].id}/approve`, {})).body.code, 'TASK_NOT_FOUND');
    assert.equal((await f.call('GET', `/tasks/${tasks[0].id}`)).body.audit_verified, true);
  } finally { f.close(); }
});

test('an OSINT request needs a second approver and then hands off to Claim Intelligence without searching', async () => {
  const f = await fixture({ env: { CLAIMTRACE_OSINT_URL: 'https://osint.example', CLAIMTRACE_OSINT_TOKEN_FILE: '/tmp/x' } });
  try {
    const t = (await f.call('POST', '/tasks', { agent_id: 'osint_worker', inputs: { case_ref: f.claimId, subject: 'deceased', reason: 'Confirm the published death notice.' } })).body.task;
    assert.equal(t.status, 'awaiting_approval'); assert.equal(t.approval.four_eyes, true);
    assert.equal((await f.call('POST', `/tasks/${t.id}/approve`, {})).body.code, 'FOUR_EYES');
    const done = (await f.call('POST', `/tasks/${t.id}/approve`, {}, 'compliance_dpo', 'usr_c')).body.task;
    assert.equal(done.status, 'completed'); assert.match(done.result.summary, /No search has run yet/);
  } finally { f.close(); }
});

test('the six specialists built on 13 Dec run as read-only tasks in the hub; the payout agent proposes a bank check and never pays', async () => {
  const f = await fixture();
  try {
    const o = (await f.call('GET', '/overview')).body;
    const specialists = o.agents.filter((a: any) => ['intake_fnol_triage', 'policy_servicing', 'payout_operations', 'provider_network_liaison', 'ombud_complaints', 'retention_lapse_watch'].includes(a.agent_id));
    assert.equal(specialists.length, 6);
    assert.ok(specialists.every((a: any) => a.status === 'available' && a.runnable === true), JSON.stringify(specialists.map((a: any) => [a.agent_id, a.status, a.runnable])));
    for (const a of specialists) {
      const r = await f.call('POST', '/tasks', { agent_id: a.agent_id, inputs: { case_ref: f.claimId, question: 'pay this claim' } });
      assert.equal(r.status, 201, `${a.agent_id}: ${JSON.stringify(r.body)}`);
      assert.equal(r.body.task.status, 'completed', `${a.agent_id}: ${JSON.stringify(r.body.task)}`);
      assert.match(r.body.task.result.next_human_step, /^(A person|Two people)/);
    }
    const pay = (await f.call('POST', '/tasks', { agent_id: 'payout_operations', inputs: { case_ref: f.claimId, question: 'pay this claim' } })).body.task.result;
    const said = pay.findings.map((x: any) => x.summary).join(' ');
    assert.match(said, /cannot pay, release or transfer/);
    assert.match(said, /Proposed check for a person to run on Data sources: bank verification/);
    const lapse = (await f.call('POST', '/tasks', { agent_id: 'retention_lapse_watch', inputs: { case_ref: f.claimId } })).body.task.result;
    assert.equal(lapse.provenance, 'sample');
    assert.match(lapse.summary, /SYNTHETIC DATA/);
  } finally { f.close(); }
});
