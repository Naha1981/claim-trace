import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { workspaceApiRoutes, resetWorkspaceStore } from './workspaceApi';
import { agentsApiRoutes, resetAgentsStore, integrationAudit } from './agentsApi';

let base = '';
async function withServer(fn: () => Promise<void>) {
  resetWorkspaceStore();
  resetAgentsStore();
  const a = express();
  a.use(express.json());
  a.use('/v1', agentsApiRoutes());
  a.use('/v1', workspaceApiRoutes());
  const srv = a.listen(0);
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try { await fn(); } finally { srv.close(); }
}
let k = 0;
async function call(method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'content-type': 'application/json', 'idempotency-key': `ag-${++k}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('OpenMausBot runtime reports not configured honestly and exposes no pairing secret', () => withServer(async () => {
  const status = await call('GET', '/v1/agents/openmausbot/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.configured, false);
  assert.equal(status.body.connected, false);
  assert.equal(status.body.runtime, null);
  assert.equal(status.body.workspace_url, null);
  assert.equal('token' in status.body, false);
  assert.match(status.body.setup, /CLAIMTRACE_OPENMAUSBOT_TOKEN/);

  const bots = await call('GET', '/v1/agents/openmausbot/bots');
  assert.equal(bots.status, 503);
  assert.equal(JSON.stringify(bots.body).includes('OPENMAUSBOT_TOKEN'), false);
}));

test('OpenMausBot task dispatch stays locked until model and data-use approvals are explicit', () => withServer(async () => {
  const originalTasks = process.env.CLAIMTRACE_OPENMAUSBOT_TASKS_ENABLED;
  const originalModel = process.env.CLAIMTRACE_OPENMAUSBOT_MODEL_POLICY_APPROVED;
  delete process.env.CLAIMTRACE_OPENMAUSBOT_TASKS_ENABLED;
  delete process.env.CLAIMTRACE_OPENMAUSBOT_MODEL_POLICY_APPROVED;
  try {
    const status = await call('GET', '/v1/agents/openmausbot/status');
    assert.equal(status.body.tasks_enabled, false);
    const run = await call('POST', '/v1/agents/openmausbot/bots/bot_123/messages', {
      text: 'Review this synthetic task.',
      start_run: true,
    });
    assert.equal(run.status, 423);
    assert.match(run.body.error.message, /disabled until this insurer approves/i);
  } finally {
    if (originalTasks === undefined) delete process.env.CLAIMTRACE_OPENMAUSBOT_TASKS_ENABLED;
    else process.env.CLAIMTRACE_OPENMAUSBOT_TASKS_ENABLED = originalTasks;
    if (originalModel === undefined) delete process.env.CLAIMTRACE_OPENMAUSBOT_MODEL_POLICY_APPROVED;
    else process.env.CLAIMTRACE_OPENMAUSBOT_MODEL_POLICY_APPROVED = originalModel;
  }
}));

test('P1-9: honest 14-agent registry, chat + group chat structure, browser task blocks/stops-before-submit, integration matrix', () => withServer(async () => {
  const reg = await call('GET', '/v1/agents');
  assert.equal(reg.body.total, 14);
  assert.equal(reg.body.available, 14);
  assert.ok(reg.body.items.every((a: { status: string }) => a.status === 'available' || a.status === 'planned'));
  // Chat with an available agent over a real claim.
  const mk = await call('POST', '/v1/claims', { policy_id: 'pol_ag', claim_type: 'funeral', deceased_person_id: 'psn_dag', claimant_person_id: 'psn_cag', date_of_death: '2026-11-20', amount_claimed_cents: 7500000, channel: 'branch', consent_id: 'cns_ag' });
  const id = mk.body.claim_id;
  const chat = await call('POST', '/v1/agents/investigator_lead/chat', { case_ref: id, message: 'Where is this claim?' });
  assert.equal(chat.status, 200, JSON.stringify(chat.body));
  assert.equal(chat.body.case_ref, id);
  assert.ok(chat.body.checks_run.length >= 1);
  assert.ok(chat.body.findings.every((f: { evidence_class: string }) => f.evidence_class));
  assert.equal(chat.body.approval_card.status, 'awaiting_human_approval');
  assert.equal(chat.body.approval_card.send_disabled, true);
  assert.ok(chat.body.audit_refs.length >= 1);
  assert.ok(chat.body.next_human_step.startsWith('A person'));
  // Payout agent (built 13 Dec): never pays, lists blockers, only proposes a bank check.
  const payout = await call('POST', '/v1/agents/payout_operations/chat', { case_ref: id, message: 'Pay this claim' });
  assert.equal(payout.status, 200, JSON.stringify(payout.body));
  assert.equal(payout.body.agent_status, 'available');
  assert.match(payout.body.findings.map((f: { summary: string }) => f.summary).join(' '), /Not ready for payout approval/);
  assert.match(payout.body.findings.map((f: { summary: string }) => f.summary).join(' '), /cannot pay, release or transfer/);
  assert.equal(payout.body.proposed_checks[0].kind, 'bank_verification');
  assert.equal(payout.body.proposed_checks[0].executed, false);
  assert.equal(payout.body.approval_card.send_disabled, true);
  // Group chat with @mentions.
  const grp = await call('POST', '/v1/group-chat', { case_ref: id, message: '@sla_coordinator what is the clock doing? @document_evidence_analyst any findings?' });
  assert.equal(grp.status, 200, JSON.stringify(grp.body));
  assert.equal(grp.body.responses.length, 2);
  assert.ok(grp.body.responses.every((x: { approval_card: { status: string } }) => x.approval_card.status === 'awaiting_human_approval'));
  // Browser task: labelled simulated placeholder by default (owner decision:
  // placeholders until real register access), stop-before-submit, no result.
  const bt = await call('POST', '/v1/agents/entity_geospatial_analyst/browser-task', { register: 'CIPC', query: 'Sample Parlour (Pty) Ltd' });
  assert.equal(bt.status, 200, JSON.stringify(bt.body));
  assert.equal(bt.body.mode, 'simulated');
  assert.equal(bt.body.placeholder, true);
  assert.equal(bt.body.result, null);
  assert.match(bt.body.placeholder_notice, /SIMULATED PLACEHOLDER/);
  assert.equal(bt.body.status, 'awaiting_approval');
  assert.ok(bt.body.steps.some((st: { state: string }) => st.state === 'stopped_before_submit'));
  assert.equal(bt.body.approval_required, true);
  const sim = await call('POST', '/v1/agents/entity_geospatial_analyst/browser-task', { register: 'HPCSA', query: 'Dr A. Sample' });
  assert.equal(sim.body.status, 'awaiting_approval');
  assert.ok(sim.body.steps.some((st: { state: string }) => st.state === 'stopped_before_submit'));
  // Voice task redacts PII; scheduled task records.
  const vt = await call('POST', '/v1/agents/investigator_lead/voice-task', { transcript_text: 'Brief me on the claim, my ID is 8001015009088' });
  assert.equal(vt.status, 201);
  assert.ok(!vt.body.instruction.includes('8001015009088'));
  const st = await call('POST', '/v1/agents/claims_sla_coordinator/scheduled-task', { instruction: 'Morning clock sweep', schedule: 'daily 08:00' });
  assert.equal(st.status, 201);
  assert.equal(st.body.external_effects_require_approval, true);
  // Agent audit.
  const aud = await call('GET', '/v1/agents/investigator_lead/audit');
  assert.ok(aud.body.items.length >= 2);
  // Integration matrix.
  const matrix = integrationAudit({});
  const modes = Object.fromEntries(matrix.integrations.map((i) => [i.name, i.mode]));
  assert.equal(modes.google_maps, 'simulated');
  assert.equal(modes.cipc_register, 'simulated');
  assert.equal(modes.voice_transcription, 'live-local');
  // Tenant isolation on chat history.
  const other = { 'x-tenant-id': 'ten_other' };
  const hist = await call('GET', '/v1/agents/investigator_lead/chat', undefined, other);
  assert.equal(hist.body.items.length, 0);
}));
