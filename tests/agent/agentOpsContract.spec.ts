// Shared agent task/result contract and insurer bot rules (Agent Operations Hub).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  ContractError, TOOL_CATALOG, createTask, planApproval, rehearsePlaybook, summarise, transition, validateInputs, validatePlaybook, verifyAudit, defaultPlaybook,
  type AgentRef,
} from '../../src/lib/agent/taskContract';
import { BOT_TEMPLATES, validateBotSpec } from '../../src/lib/agent/customBots';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const NOW = '2026-11-29T08:00:00.000Z';
const agent = (over: Partial<AgentRef> = {}): AgentRef => ({ agent_id: 'investigator_lead', agent_kind: 'claims_role', agent_name: 'Lead', tools: ['claim_brief'], approval_mode: 'auto_read_only', roles_allowed: ['head_of_forensics', 'legal_recoveries'], ...over });
const ctx = (actor = 'usr_a', role = 'head_of_forensics') => ({ actor, role, now: NOW, hash });
const throwsCode = (fn: () => unknown, code: string) => assert.throws(fn, (e: unknown) => e instanceof ContractError && e.code === code);

test('every task carries the full contract: id, inputs, permissions, tools, queue, status, result, evidence refs, approval, audit', () => {
  const t = createTask({ id: 'AT-1', agent: agent(), inputs: { case_ref: 'CLM-1' }, actor: 'usr_a', role: 'head_of_forensics', now: NOW, hash });
  for (const k of ['id', 'inputs', 'permissions', 'tools', 'queue', 'status', 'result', 'evidence_refs', 'approval', 'audit']) assert.ok(k in t, k);
  assert.equal(t.status, 'queued'); assert.equal(t.queue, 'interactive'); assert.equal(t.permissions.data_class, 'personal');
  assert.equal(t.approval.required, false); assert.equal(t.audit.length, 1); assert.ok(verifyAudit(t, hash));
});

test('read-only work runs straight away; drafts, browser fills and OSINT wait for a person', () => {
  assert.equal(planApproval(['claim_brief', 'evidence_lookup'], 'auto_read_only').required, false);
  assert.equal(planApproval(['claim_brief'], 'ask_every_step').required, true);
  assert.equal(planApproval(['draft_note'], 'auto_read_only').required, true);
  assert.equal(planApproval(['browser_fill'], 'auto_read_only').required, true);
  const osint = planApproval(['osint_request'], 'auto_read_only');
  assert.equal(osint.required, true); assert.equal(osint.four_eyes, true); assert.deepEqual(osint.approvers, ['head_of_forensics', 'compliance_dpo']);
});

test('state machine: approve re-queues, reject needs a reason, four-eyes blocks self-approval, terminal states are final', () => {
  const osint = createTask({ id: 'AT-2', agent: agent({ agent_id: 'osint_worker', agent_kind: 'osint_worker', tools: ['osint_request'], roles_allowed: ['head_of_forensics'] }), inputs: { case_ref: 'CLM-1', subject: 'deceased', reason: 'Confirm the death notice is public.' }, actor: 'usr_a', role: 'head_of_forensics', now: NOW, hash });
  assert.equal(osint.status, 'awaiting_approval'); assert.equal(osint.queue, 'remote_worker');
  throwsCode(() => transition(osint, { type: 'approve' }, ctx('usr_a')), 'FOUR_EYES');
  throwsCode(() => transition(osint, { type: 'approve' }, ctx('usr_b', 'finance_cfo')), 'NOT_APPROVER');
  throwsCode(() => transition(osint, { type: 'reject', note: 'no' }, ctx('usr_b')), 'NOTE_REQUIRED');
  const ok = transition(osint, { type: 'approve', note: 'Lawful basis recorded.' }, ctx('usr_b', 'compliance_dpo'));
  assert.equal(ok.status, 'queued'); assert.equal(ok.approval.state, 'approved'); assert.equal(ok.approval.decided_by, 'usr_b');
  assert.equal(osint.status, 'awaiting_approval', 'input task is not mutated');
  const done = transition(transition(ok, { type: 'start' }, ctx('agent')), { type: 'complete', result: { summary: 's', findings: [], provenance: 'rules', next_human_step: 'n' }, evidence_refs: [{ kind: 'claim', ref: 'CLM-1' }] }, ctx('agent'));
  assert.equal(done.status, 'completed'); assert.equal(done.evidence_refs.length, 1);
  throwsCode(() => transition(done, { type: 'start' }, ctx()), 'BAD_TRANSITION');
  assert.ok(verifyAudit(done, hash));
  assert.deepEqual(done.audit.map((e) => e.action), ['task.created', 'approval.requested', 'approval.granted', 'task.started', 'task.completed']);
});

test('the audit chain detects tampering', () => {
  const t = createTask({ id: 'AT-3', agent: agent({ approval_mode: 'ask_every_step' }), inputs: { case_ref: 'CLM-1' }, actor: 'usr_a', role: 'head_of_forensics', now: NOW, hash });
  const forged = structuredClone(t); forged.audit[0].actor = 'someone_else';
  assert.ok(verifyAudit(t, hash)); assert.equal(verifyAudit(forged, hash), false);
});

test('inputs are validated against the tool catalogue', () => {
  throwsCode(() => validateInputs(['claim_brief'], {}), 'INPUTS_MISSING');
  throwsCode(() => validateInputs(['claim_brief'], { case_ref: 'CLM-1', extra: 'x' }), 'INPUTS_UNKNOWN');
  throwsCode(() => validateInputs(['public_research'], { repository: 'torvalds/linux' }), 'INPUTS_OPTION');
  throwsCode(() => validateInputs(['claim_brief'], { case_ref: 'x'.repeat(41) }), 'INPUTS_TOO_LONG');
  assert.deepEqual(validateInputs(['public_research'], { repository: ' last30days ' }), { repository: 'last30days' });
  throwsCode(() => createTask({ id: 'AT-4', agent: agent({ roles_allowed: ['legal_recoveries'] }), inputs: { case_ref: 'CLM-1' }, actor: 'u', role: 'finance_cfo', now: NOW, hash }), 'ROLE_NOT_ALLOWED');
});

test('browser playbooks drive by visible names, never click or submit, and always end before submit', () => {
  const keys = Object.keys(TOOL_CATALOG.browser_fill.inputs);
  const steps = validatePlaybook([{ action: 'open', target: 'CIPC search page' }, { action: 'fill', target: 'Company name', value_from: 'query' }], keys);
  assert.equal(steps.at(-1)!.action, 'stop_before_submit');
  throwsCode(() => validatePlaybook([{ action: 'click', target: 'Search' }], keys), 'PLAYBOOK_ACTION');
  throwsCode(() => validatePlaybook([{ action: 'open', target: 'Page' }, { action: 'find', target: 'Submit button' }], keys), 'PLAYBOOK_FORBIDDEN');
  throwsCode(() => validatePlaybook([{ action: 'open', target: 'Page' }, { action: 'find', target: 'point 120,340' }], keys), 'PLAYBOOK_TARGET');
  throwsCode(() => validatePlaybook([{ action: 'open', target: 'Page' }, { action: 'fill', target: 'Name', value_from: 'password' }], keys), 'PLAYBOOK_VALUE');
  throwsCode(() => validatePlaybook([{ action: 'find', target: 'Name' }], keys), 'PLAYBOOK_OPEN');
  throwsCode(() => validatePlaybook([{ action: 'open', target: 'P' }, { action: 'stop_before_submit', target: 'Stop' }, { action: 'find', target: 'Name' }], keys), 'PLAYBOOK_STOP');
  const run = rehearsePlaybook(defaultPlaybook('CIPC'), { site: 'CIPC', query: 'SYN Funerals' });
  assert.equal(run.at(-1)!.state, 'stopped_before_submit');
  assert.equal(run.find((s) => s.action === 'fill')!.value, 'SYN Funerals');
});

test('insurer bots: limits, no autonomy, no full-access level, OSINT alone, templates are valid', () => {
  const base = { name: 'Screener', purpose: 'Screens funeral claims for gaps.', tools: ['claim_brief'], roles_allowed: ['head_of_forensics'] };
  assert.equal(validateBotSpec(base).approval_mode, 'ask_every_step');
  throwsCode(() => validateBotSpec({ ...base, name: 'Two\nlines' }), 'BOT_FIELD');
  throwsCode(() => validateBotSpec({ ...base, approval_mode: 'full' }), 'BOT_APPROVAL');
  throwsCode(() => validateBotSpec({ ...base, instructions: 'Auto-submit the form when done.' }), 'BOT_AUTONOMY');
  throwsCode(() => validateBotSpec({ ...base, purpose: 'Approve claims without a person checking.' }), 'BOT_AUTONOMY');
  throwsCode(() => validateBotSpec({ ...base, tools: ['osint_request', 'claim_brief'] }), 'BOT_TOOLS');
  throwsCode(() => validateBotSpec({ ...base, tools: ['claim_brief', 'evidence_lookup', 'draft_note', 'public_research', 'browser_fill'] }), 'BOT_TOOLS');
  throwsCode(() => validateBotSpec({ ...base, roles_allowed: ['root'] }), 'BOT_ROLES');
  throwsCode(() => validateBotSpec({ ...base, playbook: [] }), 'BOT_PLAYBOOK');
  throwsCode(() => validateBotSpec({ ...base, shell: 'rm -rf' }), 'BOT_UNKNOWN_FIELD');
  assert.equal(validateBotSpec({ ...base, tools: ['browser_fill'] }).playbook!.at(-1)!.action, 'stop_before_submit');
  for (const t of BOT_TEMPLATES) assert.doesNotThrow(() => validateBotSpec(t.spec), t.key);
});

test('summaries count by status and queue', () => {
  const a = createTask({ id: 'A', agent: agent(), inputs: { case_ref: 'C' }, actor: 'u', role: 'head_of_forensics', now: NOW, hash });
  const b = createTask({ id: 'B', agent: agent({ tools: ['browser_fill'], approval_mode: 'ask_every_step' }), inputs: { site: 'CIPC', query: 'q' }, actor: 'u', role: 'head_of_forensics', now: NOW, hash });
  const s = summarise([a, b]);
  assert.equal(s.total, 2); assert.equal(s.awaiting_approval, 1); assert.equal(s.by_queue.background, 1); assert.equal(s.by_status.queued, 1);
});
