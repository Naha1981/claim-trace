// Shared agent task / result contract (Agent Operations Hub).
//
// Every agent in ClaimTrace — the 6 claims roles, the specialists, insurer-built
// bots, public research, the OSINT worker, the browser agent and the
// scheduler — is described and run through this one shape:
//   id, inputs, permissions, tools, queue, status, result, evidence refs,
//   approval and an append-only, hash-chained audit trail.
//
// Pure module: no I/O, no clock and no crypto. Callers pass `now` and a hash
// function, so the client, the server and tests share the same rules.
// Agents never decide, pay, send or submit. Anything beyond reading needs a
// named person's approval; OSINT needs a second person (four-eyes).

export const AGENT_KINDS = ['claims_role', 'specialist', 'custom_bot', 'research', 'osint_worker', 'document_worker', 'browser', 'scheduler'] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];

export const TASK_STATUSES = ['queued', 'running', 'awaiting_approval', 'completed', 'blocked', 'rejected', 'failed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TERMINAL_STATUSES: readonly TaskStatus[] = ['completed', 'blocked', 'rejected', 'failed'];

export const QUEUES = ['interactive', 'background', 'scheduled', 'remote_worker'] as const;
export type Queue = (typeof QUEUES)[number];

export type DataClass = 'public' | 'internal' | 'personal';
const DATA_RANK: Record<DataClass, number> = { public: 0, internal: 1, personal: 2 };

/** What a tool may do. Only `read_only` can ever run without a person. */
export type ToolEffect = 'read_only' | 'draft' | 'browser_fill' | 'four_eyes';

/**
 * Approval levels, adapted from OpenMausBot's ask / auto ladder (Apache-2.0)
 * but capped: there is no "full access" level in ClaimTrace.
 *  - ask_every_step: a person approves every task before it runs.
 *  - auto_read_only: read-only tools run straight away; drafts, browser
 *    fills and OSINT still wait for a person.
 */
export const APPROVAL_MODES = ['ask_every_step', 'auto_read_only'] as const;
export type ApprovalMode = (typeof APPROVAL_MODES)[number];

export const APPROVER_ROLES = ['head_of_forensics', 'legal_recoveries', 'compliance_dpo'] as const;

export interface InputSpec { label: string; required?: boolean; max: number; options?: readonly string[] }

export const TOOL_IDS = ['claim_brief', 'evidence_lookup', 'public_research', 'osint_request', 'browser_fill', 'draft_note'] as const;
export type ToolId = (typeof TOOL_IDS)[number];

export interface ToolSpec {
  id: ToolId; label: string; summary: string; effect: ToolEffect; data_class: DataClass; queue: Queue;
  inputs: Record<string, InputSpec>;
  /** Roles that may approve this tool's effect (four-eyes adds "a different person"). */
  approvers: readonly string[];
}

export const RESEARCH_REPOSITORIES = ['findme', 'last30days', 'sdk'] as const;
export const BROWSER_SITES = ['CIPC', 'HPCSA'] as const;

export const TOOL_CATALOG: Record<ToolId, ToolSpec> = {
  claim_brief: {
    id: 'claim_brief', label: 'Claim brief', summary: 'Reads the claim, clocks, evidence and policies; returns findings with evidence classes.',
    effect: 'read_only', data_class: 'personal', queue: 'interactive', approvers: APPROVER_ROLES,
    inputs: { case_ref: { label: 'Claim reference', required: true, max: 40 }, question: { label: 'Question', max: 400 } },
  },
  evidence_lookup: {
    id: 'evidence_lookup', label: 'Evidence lookup', summary: 'Lists the claim\'s sealed evidence items with their SHA-256 references.',
    effect: 'read_only', data_class: 'personal', queue: 'interactive', approvers: APPROVER_ROLES,
    inputs: { case_ref: { label: 'Claim reference', required: true, max: 40 } },
  },
  public_research: {
    id: 'public_research', label: 'Public technology research', summary: 'Last30Days date window over a fixed public GitHub repository. No people, no claim text.',
    effect: 'read_only', data_class: 'public', queue: 'interactive', approvers: APPROVER_ROLES,
    inputs: { repository: { label: 'Repository', required: true, max: 20, options: RESEARCH_REPOSITORIES } },
  },
  osint_request: {
    id: 'osint_request', label: 'OSINT search request', summary: 'Prepares a public-footprint search for the OSINT worker. Runs only after the Claim Intelligence four-eyes approval.',
    effect: 'four_eyes', data_class: 'personal', queue: 'remote_worker', approvers: ['head_of_forensics', 'compliance_dpo'],
    inputs: { case_ref: { label: 'Claim reference', required: true, max: 40 }, subject: { label: 'Subject', required: true, max: 10, options: ['deceased', 'claimant'] }, reason: { label: 'Reason', required: true, max: 500 } },
  },
  browser_fill: {
    id: 'browser_fill', label: 'Browser form fill', summary: 'Opens an approved public register, fills the lookup form and stops before submit.',
    effect: 'browser_fill', data_class: 'internal', queue: 'background', approvers: ['head_of_forensics', 'legal_recoveries'],
    inputs: { site: { label: 'Register', required: true, max: 10, options: BROWSER_SITES }, query: { label: 'Search text', required: true, max: 120 } },
  },
  draft_note: {
    id: 'draft_note', label: 'Draft a note', summary: 'Drafts an internal note or letter for a person to edit. Never sent by the agent.',
    effect: 'draft', data_class: 'internal', queue: 'interactive', approvers: APPROVER_ROLES,
    inputs: { case_ref: { label: 'Claim reference', required: true, max: 40 }, audience: { label: 'Audience', required: true, max: 10, options: ['internal', 'claimant', 'provider'] } },
  },
};

export interface Finding { summary: string; evidence_class: string }
export type ResultProvenance = 'rules' | 'public_source' | 'remote_worker' | 'sample';
export interface TaskResult { summary: string; findings: Finding[]; provenance: ResultProvenance; next_human_step: string; steps?: BrowserStepRun[] }
export interface EvidenceRef { kind: 'evidence_item' | 'source_url' | 'sha256' | 'audit' | 'osint_search' | 'claim'; ref: string; label?: string }
export interface Approval {
  required: boolean; state: 'not_required' | 'pending' | 'approved' | 'rejected'; four_eyes: boolean;
  reason: string; approvers: string[]; decided_by?: string; decided_role?: string; decided_at?: string; note?: string;
}
export interface AuditEvent { seq: number; at: string; actor: string; action: string; detail?: string; prev: string; hash: string }
export interface BrowserStepRun { action: BrowserAction; target: string; state: 'rehearsed' | 'stopped_before_submit' | 'not_run'; value?: string }

export interface AgentTask {
  id: string;
  agent_id: string; agent_kind: AgentKind; agent_name: string;
  title: string;
  inputs: Record<string, string>;
  permissions: { data_class: DataClass; roles_allowed: string[]; approval_mode: ApprovalMode; requested_by_role: string };
  tools: ToolId[];
  queue: Queue;
  status: TaskStatus;
  status_reason?: string;
  result: TaskResult | null;
  evidence_refs: EvidenceRef[];
  approval: Approval;
  audit: AuditEvent[];
  created_by: string; created_at: string; updated_at: string;
}

export class ContractError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export type Hasher = (text: string) => string;
export const GENESIS = '0'.repeat(64);

// ---------------------------------------------------------------- browser use
/**
 * Browser playbook steps, shaped after OpenMausBot's verification-skill rules:
 * drive by stable accessible names, never by recorded screen coordinates,
 * capture evidence, and stop. ClaimTrace adds a hard floor: there is no click,
 * press or submit action, and every playbook ends at `stop_before_submit`.
 */
export const BROWSER_ACTIONS = ['open', 'find', 'fill', 'read', 'capture', 'stop_before_submit'] as const;
export type BrowserAction = (typeof BROWSER_ACTIONS)[number];
export interface BrowserStep { action: BrowserAction; target: string; value_from?: string }

const FORBIDDEN_WORDS = /\b(submit|send|pay|purchase|confirm|approve|reject|repudiate|delete|sign|transfer)\b/i;
const COORDINATES = /\b\d{1,4}\s*[,x]\s*\d{1,4}\b|[#.][a-z][\w-]*\s*[>{[]|xpath|nth-child/i;

export function validatePlaybook(raw: unknown, inputKeys: readonly string[]): BrowserStep[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 12) throw new ContractError(400, 'PLAYBOOK_INVALID', 'A browser playbook needs 1 to 12 steps.');
  const steps: BrowserStep[] = raw.map((s, i) => {
    if (!s || typeof s !== 'object') throw new ContractError(400, 'PLAYBOOK_INVALID', `Step ${i + 1} is not a step.`);
    const { action, target, value_from } = s as Record<string, unknown>;
    if (!BROWSER_ACTIONS.includes(action as BrowserAction)) throw new ContractError(400, 'PLAYBOOK_ACTION', `Step ${i + 1}: actions are ${BROWSER_ACTIONS.join(', ')}. There is no click or submit.`);
    if (typeof target !== 'string' || !target.trim() || target.length > 80 || !fitsOnOneLine(target)) throw new ContractError(400, 'PLAYBOOK_TARGET', `Step ${i + 1}: give the field or page by its visible name (1-80 characters).`);
    if (FORBIDDEN_WORDS.test(target)) throw new ContractError(400, 'PLAYBOOK_FORBIDDEN', `Step ${i + 1}: agents never submit, send, pay or decide. Remove "${target}".`);
    if (COORDINATES.test(target)) throw new ContractError(400, 'PLAYBOOK_TARGET', `Step ${i + 1}: use the visible label, not screen coordinates or CSS selectors.`);
    if (action === 'fill') {
      if (typeof value_from !== 'string' || !inputKeys.includes(value_from)) throw new ContractError(400, 'PLAYBOOK_VALUE', `Step ${i + 1}: a fill step takes its value from a task input (${inputKeys.join(', ')}).`);
      return { action, target: target.trim(), value_from };
    }
    if (value_from !== undefined) throw new ContractError(400, 'PLAYBOOK_VALUE', `Step ${i + 1}: only fill steps take a value.`);
    return { action: action as BrowserAction, target: target.trim() };
  });
  const stops = steps.filter((s) => s.action === 'stop_before_submit').length;
  if (stops > 1 || (stops === 1 && steps[steps.length - 1].action !== 'stop_before_submit')) throw new ContractError(400, 'PLAYBOOK_STOP', 'Stop before submit must be the last step.');
  if (steps[0].action !== 'open') throw new ContractError(400, 'PLAYBOOK_OPEN', 'The first step opens the approved register.');
  if (!stops) steps.push({ action: 'stop_before_submit', target: 'Final button (not pressed)' });
  return steps;
}

export function defaultPlaybook(site: string): BrowserStep[] {
  return [
    { action: 'open', target: `${site} public search page` },
    { action: 'find', target: 'Search field' },
    { action: 'fill', target: 'Search field', value_from: 'query' },
    { action: 'capture', target: 'Filled form screenshot' },
    { action: 'stop_before_submit', target: 'Search button (not pressed)' },
  ];
}

/** Rehearse a playbook: every step is recorded, nothing is pressed or submitted. */
export function rehearsePlaybook(steps: BrowserStep[], inputs: Record<string, string>): BrowserStepRun[] {
  return steps.map((s) => s.action === 'stop_before_submit'
    ? { action: s.action, target: s.target, state: 'stopped_before_submit' as const }
    : { action: s.action, target: s.target, state: 'rehearsed' as const, ...(s.value_from ? { value: inputs[s.value_from] ?? '' } : {}) });
}

// ---------------------------------------------------------------- helpers
/** One-line check adapted from OpenMausBot shared/bot-profile.ts (Apache-2.0). */
export function fitsOnOneLine(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029) return false;
  }
  return true;
}

export function dataClassOf(tools: readonly ToolId[]): DataClass {
  return tools.reduce<DataClass>((max, t) => (DATA_RANK[TOOL_CATALOG[t].data_class] > DATA_RANK[max] ? TOOL_CATALOG[t].data_class : max), 'public');
}

export function queueOf(tools: readonly ToolId[]): Queue {
  const qs = tools.map((t) => TOOL_CATALOG[t].queue);
  return qs.includes('remote_worker') ? 'remote_worker' : qs.includes('background') ? 'background' : 'interactive';
}

export function planApproval(tools: readonly ToolId[], mode: ApprovalMode): Approval {
  const effects = tools.map((t) => TOOL_CATALOG[t].effect);
  const fourEyes = effects.includes('four_eyes');
  const nonRead = effects.filter((e) => e !== 'read_only');
  const required = mode === 'ask_every_step' || nonRead.length > 0;
  const approvers = APPROVER_ROLES.filter((r) => tools.every((t) => TOOL_CATALOG[t].approvers.includes(r)));
  const reason = fourEyes ? 'OSINT on a person needs a second named approver (four-eyes) and a recorded lawful basis.'
    : effects.includes('browser_fill') ? 'The browser agent fills the form and stops; a person approves before anything else happens.'
      : effects.includes('draft') ? 'Drafts are reviewed by a person and never sent by the agent.'
        : required ? 'This bot asks before every task.' : 'Read-only checks run without approval.';
  return { required, state: required ? 'pending' : 'not_required', four_eyes: fourEyes, reason, approvers: [...approvers] };
}

export function validateInputs(tools: readonly ToolId[], raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ContractError(400, 'INPUTS_INVALID', 'Inputs must be an object.');
  const specs: Record<string, InputSpec> = {};
  for (const t of tools) Object.assign(specs, TOOL_CATALOG[t].inputs);
  const input = raw as Record<string, unknown>;
  for (const k of Object.keys(input)) if (!Object.hasOwn(specs, k)) throw new ContractError(400, 'INPUTS_UNKNOWN', `Unknown input "${k}".`);
  const out: Record<string, string> = {};
  for (const [k, s] of Object.entries(specs)) {
    const v = input[k];
    if (v === undefined || v === null || v === '') { if (s.required) throw new ContractError(400, 'INPUTS_MISSING', `${s.label} is required.`); continue; }
    if (typeof v !== 'string') throw new ContractError(400, 'INPUTS_INVALID', `${s.label} must be text.`);
    const t = v.trim();
    if (t.length > s.max) throw new ContractError(400, 'INPUTS_TOO_LONG', `${s.label} is limited to ${s.max} characters.`);
    if (s.options && !s.options.includes(t)) throw new ContractError(400, 'INPUTS_OPTION', `${s.label} must be one of ${s.options.join(', ')}.`);
    out[k] = t;
  }
  return out;
}

/** Append one hash-chained audit event (exported for read projections). */
export function appendAudit(task: AgentTask, at: string, actor: string, action: string, hash: Hasher, detail?: string) {
  const prev = task.audit.length ? task.audit[task.audit.length - 1].hash : GENESIS;
  const seq = task.audit.length + 1;
  const body = { seq, at, actor, action, ...(detail ? { detail } : {}), prev, task: task.id };
  task.audit.push({ seq, at, actor, action, ...(detail ? { detail } : {}), prev, hash: hash(JSON.stringify(body)) });
}

export function verifyAudit(task: AgentTask, hash: Hasher): boolean {
  let prev = GENESIS;
  return task.audit.every((e, i) => {
    const body = { seq: e.seq, at: e.at, actor: e.actor, action: e.action, ...(e.detail ? { detail: e.detail } : {}), prev: e.prev, task: task.id };
    const ok = e.seq === i + 1 && e.prev === prev && e.hash === hash(JSON.stringify(body));
    prev = e.hash;
    return ok;
  });
}

export interface AgentRef { agent_id: string; agent_kind: AgentKind; agent_name: string; tools: ToolId[]; approval_mode: ApprovalMode; roles_allowed: string[] }

export function createTask(p: { id: string; agent: AgentRef; inputs: unknown; title?: string; actor: string; role: string; now: string; hash: Hasher }): AgentTask {
  const { agent } = p;
  if (!agent.tools.length) throw new ContractError(400, 'NO_TOOLS', 'This agent has no tools to run.');
  if (!agent.roles_allowed.includes(p.role)) throw new ContractError(403, 'ROLE_NOT_ALLOWED', 'Your role cannot run this agent.');
  const inputs = validateInputs(agent.tools, p.inputs);
  const approval = planApproval(agent.tools, agent.approval_mode);
  const title = (p.title ?? '').trim() || `${agent.agent_name}${inputs.case_ref ? ` · ${inputs.case_ref}` : ''}`;
  if (title.length > 120 || !fitsOnOneLine(title)) throw new ContractError(400, 'TITLE_INVALID', 'Title must be one line of up to 120 characters.');
  const task: AgentTask = {
    id: p.id, agent_id: agent.agent_id, agent_kind: agent.agent_kind, agent_name: agent.agent_name, title, inputs,
    permissions: { data_class: dataClassOf(agent.tools), roles_allowed: [...agent.roles_allowed], approval_mode: agent.approval_mode, requested_by_role: p.role },
    tools: [...agent.tools], queue: queueOf(agent.tools),
    status: approval.required ? 'awaiting_approval' : 'queued', result: null, evidence_refs: [], approval, audit: [],
    created_by: p.actor, created_at: p.now, updated_at: p.now,
  };
  appendAudit(task, p.now, p.actor, 'task.created', p.hash, `${task.tools.join('+')} on ${task.queue}`);
  if (approval.required) appendAudit(task, p.now, 'system', 'approval.requested', p.hash, approval.reason);
  return task;
}

export type TaskEvent =
  | { type: 'start' }
  | { type: 'complete'; result: TaskResult; evidence_refs?: EvidenceRef[] }
  | { type: 'block'; reason: string }
  | { type: 'fail'; reason: string }
  | { type: 'approve'; note?: string }
  | { type: 'reject'; note: string };

const ALLOWED: Record<TaskEvent['type'], TaskStatus[]> = {
  start: ['queued'], complete: ['running'], block: ['queued', 'running', 'awaiting_approval'], fail: ['queued', 'running'],
  approve: ['awaiting_approval'], reject: ['awaiting_approval'],
};

/** Returns a new task; the input task is never mutated. */
export function transition(task: AgentTask, ev: TaskEvent, ctx: { actor: string; role: string; now: string; hash: Hasher }): AgentTask {
  if (!ALLOWED[ev.type].includes(task.status)) throw new ContractError(409, 'BAD_TRANSITION', `A ${task.status.replace('_', ' ')} task cannot ${ev.type}.`);
  const next: AgentTask = structuredClone(task);
  next.updated_at = ctx.now;
  switch (ev.type) {
    case 'start': next.status = 'running'; appendAudit(next, ctx.now, ctx.actor, 'task.started', ctx.hash); break;
    case 'complete':
      next.status = 'completed'; next.result = ev.result; next.evidence_refs = [...next.evidence_refs, ...(ev.evidence_refs ?? [])];
      appendAudit(next, ctx.now, ctx.actor, 'task.completed', ctx.hash, `${ev.result.findings.length} finding(s), ${next.evidence_refs.length} evidence ref(s)`);
      break;
    case 'block': next.status = 'blocked'; next.status_reason = ev.reason; appendAudit(next, ctx.now, ctx.actor, 'task.blocked', ctx.hash, ev.reason); break;
    case 'fail': next.status = 'failed'; next.status_reason = ev.reason; appendAudit(next, ctx.now, ctx.actor, 'task.failed', ctx.hash, ev.reason); break;
    case 'approve':
    case 'reject': {
      if (!next.approval.approvers.includes(ctx.role)) throw new ContractError(403, 'NOT_APPROVER', 'Your role cannot approve this task.');
      if (next.approval.four_eyes && ctx.actor === next.created_by) throw new ContractError(403, 'FOUR_EYES', 'A different person must approve (four-eyes).');
      const note = (ev.note ?? '').trim();
      if (ev.type === 'reject' && note.length < 5) throw new ContractError(400, 'NOTE_REQUIRED', 'Give a reason of at least 5 characters.');
      if (note.length > 500) throw new ContractError(400, 'NOTE_TOO_LONG', 'Notes are limited to 500 characters.');
      Object.assign(next.approval, { state: ev.type === 'approve' ? 'approved' : 'rejected', decided_by: ctx.actor, decided_role: ctx.role, decided_at: ctx.now, ...(note ? { note } : {}) });
      next.status = ev.type === 'approve' ? 'queued' : 'rejected';
      appendAudit(next, ctx.now, ctx.actor, ev.type === 'approve' ? 'approval.granted' : 'approval.rejected', ctx.hash, note || undefined);
      break;
    }
  }
  return next;
}

export interface TaskSummary { total: number; by_status: Record<TaskStatus, number>; by_queue: Record<Queue, number>; awaiting_approval: number }
export function summarise(tasks: readonly AgentTask[]): TaskSummary {
  const by_status = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0])) as Record<TaskStatus, number>;
  const by_queue = Object.fromEntries(QUEUES.map((q) => [q, 0])) as Record<Queue, number>;
  for (const t of tasks) { by_status[t.status] += 1; by_queue[t.queue] += 1; }
  return { total: tasks.length, by_status, by_queue, awaiting_approval: by_status.awaiting_approval };
}
