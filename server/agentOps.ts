// Agent Operations Hub: one registry, one task queue and one approval/audit
// trail for every agent, using the shared contract in
// src/lib/agent/taskContract.ts.
//
//  - Workforce: claims roles, specialists, insurer bots, research, the OSINT
//    worker, the document worker, the browser agent and scheduled jobs.
//  - Orchestrator: POST /tasks routes a request to an agent and runs it.
//  - Research & evidence: Last30Days public research runs here; OSINT worker
//    searches are projected (read-only, no identifier values) from the Claim
//    Intelligence store into the same contract.
//  - Execution: queues and the browser rehearsal (stops before submit).
//  - Approval & audit: approve / reject with four-eyes, hash-chained audit.
//
// Synthetic data only. Agents never decide, pay, send or submit.

import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  APPROVER_ROLES, ContractError, GENESIS, TOOL_CATALOG, appendAudit, createTask, defaultPlaybook, rehearsePlaybook, summarise, transition, verifyAudit,
  type AgentKind, type AgentRef, type AgentTask, type ApprovalMode, type EvidenceRef, type Finding, type TaskResult, type TaskStatus, type ToolId,
} from '../src/lib/agent/taskContract';
import { BOT_BUILDER_ROLES, BOT_ROLES, BOT_TEMPLATES, validateBotSpec, type BotStatus, type CustomBot, type ClaimLens } from '../src/lib/agent/customBots';
import { CLAIM_AGENT_REGISTRY, buildDeterministicClaimAnalysis } from '../src/lib/engine/claimsAgents';
import type { ClaimAgentId, RoleId } from '../src/lib/engine/types';
import { AGENTS as SPECIALISTS } from './agentsApi';
import { isSpecialistAgent, runSpecialistAgent, specialistInputsFromPreview } from '../src/lib/engine/specialistAgents';
import { JOBS } from './scheduler';
import { recentTechnicalResearch } from './recentResearch';
import type { NahaShieldStore } from './store';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const ALL_ROLES = [...BOT_ROLES] as string[];

export type AgentStatus = 'available' | 'planned' | 'not_connected' | 'sign_in_required' | 'draft' | 'paused';
export interface AgentEntry extends AgentRef {
  status: AgentStatus; summary: string; backed_by: string; queue: string; runnable: boolean; area: 'workforce' | 'research' | 'execution';
  bot?: CustomBot; cadence?: string;
}

// ------------------------------------------------------------------ storage
export class AgentOpsStore {
  private db: DatabaseSync;
  constructor(file: string) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS bots(workspace TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(workspace,id));
      CREATE TABLE IF NOT EXISTS tasks(workspace TEXT NOT NULL, id TEXT NOT NULL, updated_at TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(workspace,id));
      CREATE TABLE IF NOT EXISTS hub_audit(workspace TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(workspace,seq));`);
  }
  bots(ws: string): CustomBot[] { return (this.db.prepare('SELECT body FROM bots WHERE workspace=? ORDER BY id').all(ws) as { body: string }[]).map((r) => JSON.parse(r.body)); }
  bot(ws: string, id: string): CustomBot | null { const r = this.db.prepare('SELECT body FROM bots WHERE workspace=? AND id=?').get(ws, id) as { body: string } | undefined; return r ? JSON.parse(r.body) : null; }
  putBot(ws: string, b: CustomBot) { this.db.prepare('INSERT INTO bots VALUES (?,?,?) ON CONFLICT(workspace,id) DO UPDATE SET body=excluded.body').run(ws, b.id, JSON.stringify(b)); }
  tasks(ws: string, limit = 200): AgentTask[] { return (this.db.prepare('SELECT body FROM tasks WHERE workspace=? ORDER BY updated_at DESC, id DESC LIMIT ?').all(ws, limit) as { body: string }[]).map((r) => JSON.parse(r.body)); }
  task(ws: string, id: string): AgentTask | null { const r = this.db.prepare('SELECT body FROM tasks WHERE workspace=? AND id=?').get(ws, id) as { body: string } | undefined; return r ? JSON.parse(r.body) : null; }
  putTask(ws: string, t: AgentTask) { this.db.prepare('INSERT INTO tasks VALUES (?,?,?,?) ON CONFLICT(workspace,id) DO UPDATE SET updated_at=excluded.updated_at, body=excluded.body').run(ws, t.id, t.updated_at, JSON.stringify(t)); }
  hubAudit(ws: string): Array<{ seq: number; at: string; actor: string; action: string; ref: string; prev: string; hash: string }> {
    return (this.db.prepare('SELECT body FROM hub_audit WHERE workspace=? ORDER BY seq').all(ws) as { body: string }[]).map((r) => JSON.parse(r.body));
  }
  logHub(ws: string, at: string, actor: string, action: string, ref: string) {
    const rows = this.hubAudit(ws); const prev = rows.length ? rows[rows.length - 1].hash : GENESIS; const seq = rows.length + 1;
    const body = { seq, at, actor, action, ref, prev }; const hash = sha256(JSON.stringify(body));
    this.db.prepare('INSERT INTO hub_audit VALUES (?,?,?)').run(ws, seq, JSON.stringify({ ...body, hash }));
  }
  verifyHub(ws: string): boolean {
    let prev = GENESIS;
    return this.hubAudit(ws).every((e, i) => { const { hash, ...body } = e; const ok = e.seq === i + 1 && e.prev === prev && sha256(JSON.stringify(body)) === hash; prev = hash; return ok; });
  }
  close() { this.db.close(); }
}

// ------------------------------------------------------- OSINT projection
const OSINT_STATUS: Record<string, TaskStatus> = { PENDING_SUBMIT: 'queued', NOT_SUBMITTED: 'blocked', QUEUED: 'running', RUNNING: 'running', SUCCEEDED: 'completed', FAILED: 'failed', CANCELLED: 'failed' };

/**
 * Projects OSINT worker searches from the Claim Intelligence store into the
 * shared contract. Read-only and minimised: identifier values, names and
 * profile URLs are never copied; only tool, subject role, status, counts and
 * record hashes.
 */
export function osintTasksFromIntel(cases: Record<string, any>): AgentTask[] {
  const out: AgentTask[] = [];
  for (const [claimId, k] of Object.entries(cases ?? {})) {
    for (const s of (k?.searches ?? []) as any[]) {
      const ident = (k.identifiers ?? []).find((i: any) => i.id === s.identifier_id) ?? {};
      const items = (k.items ?? []).filter((it: any) => it.search_id === s.id);
      const status = OSINT_STATUS[s.status] ?? 'queued';
      const at = String(s.completed_at ?? s.submitted_at ?? ident.approved_at ?? k.created_at ?? '');
      const t: AgentTask = {
        id: `osint-${String(s.id).slice(0, 36)}`, agent_id: 'osint_worker', agent_kind: 'osint_worker', agent_name: 'OSINT worker',
        title: `${String(s.tool)} · ${String(s.subject)} · ${claimId}`,
        inputs: { case_ref: claimId, subject: String(s.subject), tool: String(s.tool), identifier_type: String(ident.type ?? 'unknown') },
        permissions: { data_class: 'personal', roles_allowed: ['head_of_forensics', 'compliance_dpo'], approval_mode: 'ask_every_step', requested_by_role: 'head_of_forensics' },
        tools: ['osint_request'], queue: 'remote_worker', status, ...(s.error ? { status_reason: String(s.error).slice(0, 200) } : {}),
        result: status === 'completed' ? {
          summary: `${s.leads_found ?? 0} possible profile lead(s), ${s.signals_found ?? 0} identifier signal(s). All unverified until a person reviews them.`,
          findings: [{ summary: `${s.sites_failed ?? 0} site(s) could not be checked; absence is not evidence.`, evidence_class: 'Unverified' }],
          provenance: 'remote_worker', next_human_step: 'Review each lead in Claim Intelligence before any use.',
        } : null,
        evidence_refs: items.slice(0, 20).map((it: any) => ({ kind: 'sha256' as const, ref: String(it.record_sha256), label: String(it.kind) })),
        approval: { required: true, state: ident.approved_by ? 'approved' : 'pending', four_eyes: true, reason: 'OSINT on a person needs a second named approver and a recorded lawful basis.', approvers: ['head_of_forensics', 'compliance_dpo'], ...(ident.approved_by ? { decided_by: String(ident.approved_by), decided_at: String(ident.approved_at ?? '') } : {}) },
        audit: [], created_by: String(ident.added_by ?? 'unknown'), created_at: String(ident.added_at ?? at), updated_at: at,
      };
      appendAudit(t, t.created_at, t.created_by, 'identifier.added', sha256);
      if (ident.approved_by) appendAudit(t, String(ident.approved_at ?? at), String(ident.approved_by), 'approval.granted', sha256, 'four-eyes');
      if (s.submitted_at) appendAudit(t, String(s.submitted_at), 'system', 'worker.submitted', sha256);
      if (s.completed_at) appendAudit(t, String(s.completed_at), 'osint_worker', status === 'completed' ? 'task.completed' : 'task.failed', sha256);
      out.push(t);
    }
  }
  return out;
}

// ------------------------------------------------------------------ deps
export interface AgentOpsDeps {
  ops: AgentOpsStore;
  store: () => NahaShieldStore;
  workspace: () => string;
  actor: (req: express.Request) => { role: RoleId; userId: string; displayName?: string };
  env?: NodeJS.ProcessEnv;
  osintCases?: (workspace: string) => Record<string, any>;
  documentWorkerSignedIn?: (req: express.Request) => boolean;
  research?: typeof recentTechnicalResearch;
  fetcher?: typeof fetch;
  now?: () => Date;
}

const JOB_WORDS: Record<string, string> = { ppr: 'PPR', popia: 'POPIA' };
/** "monthly_popia_review" -> "Monthly POPIA review". */
export function jobLabel(id: string): string {
  const words = id.split('_').map((w) => JOB_WORDS[w] ?? w);
  return words.length ? words[0].charAt(0).toUpperCase() + words[0].slice(1) + (words.length > 1 ? ' ' + words.slice(1).join(' ') : '') : id;
}

export function buildRegistry(deps: AgentOpsDeps, ws: string, req?: express.Request): AgentEntry[] {
  const env = deps.env ?? process.env;
  const claims: AgentEntry[] = CLAIM_AGENT_REGISTRY.map((a) => ({
    agent_id: a.id, agent_kind: 'claims_role', agent_name: a.name, tools: ['claim_brief', 'evidence_lookup'], approval_mode: 'auto_read_only', roles_allowed: ALL_ROLES,
    status: 'available', summary: a.scope_summary, backed_by: 'Deterministic claims-agent rules', queue: 'interactive', runnable: true, area: 'workforce',
  }));
  const claimIds = new Set<string>(CLAIM_AGENT_REGISTRY.map((a) => a.id));
  const specialists: AgentEntry[] = SPECIALISTS.filter((s) => !claimIds.has(s.agent_id)).map((s) => ({
    agent_id: s.agent_id, agent_kind: 'specialist', agent_name: s.name, tools: isSpecialistAgent(s.agent_id) ? ['claim_brief'] : [], approval_mode: isSpecialistAgent(s.agent_id) ? 'auto_read_only' : 'ask_every_step', roles_allowed: ALL_ROLES,
    status: s.status, summary: s.scope_summary, backed_by: s.backed_by, queue: 'interactive', runnable: isSpecialistAgent(s.agent_id) && s.status === 'available', area: 'workforce',
  }));
  const osintConnected = !!(env.CLAIMTRACE_OSINT_URL && env.CLAIMTRACE_OSINT_TOKEN_FILE);
  const research: AgentEntry[] = [
    { agent_id: 'public_research', agent_kind: 'research', agent_name: 'Public research (Last30Days)', tools: ['public_research'], approval_mode: 'auto_read_only', roles_allowed: ALL_ROLES,
      status: 'available', summary: 'Pinned Last30Days date window over fixed public technology repositories. Never people or claim text.', backed_by: 'vendor/last30days + GitHub public API', queue: 'interactive', runnable: true, area: 'research' },
    { agent_id: 'osint_worker', agent_kind: 'osint_worker', agent_name: 'OSINT worker', tools: ['osint_request'], approval_mode: 'ask_every_step', roles_allowed: ['head_of_forensics', 'legal_recoveries', 'compliance_dpo'],
      status: osintConnected ? 'available' : 'not_connected', summary: 'Maigret, SpiderFoot and Social Analyzer on a separate approved host. Four-eyes and a lawful basis first.', backed_by: 'osint-worker/ via Claim Intelligence', queue: 'remote_worker', runnable: true, area: 'research' },
    { agent_id: 'document_worker', agent_kind: 'document_worker', agent_name: 'Private document worker', tools: [], approval_mode: 'ask_every_step', roles_allowed: ['head_of_forensics'],
      status: req && deps.documentWorkerSignedIn?.(req) ? 'available' : 'sign_in_required', summary: 'Hosted sample-document arithmetic queue. Named reviewer sign-in only.', backed_by: 'Remote private queue (server/workforce.ts)', queue: 'remote_worker', runnable: false, area: 'research' },
  ];
  const execution: AgentEntry[] = [
    { agent_id: 'browser_agent', agent_kind: 'browser', agent_name: 'Browser agent', tools: ['browser_fill'], approval_mode: 'ask_every_step', roles_allowed: ['head_of_forensics', 'legal_recoveries'],
      status: 'available', summary: 'Fills a public register search from a playbook and stops before submit. Placeholder adapter until register access is arranged.', backed_by: 'Playbook rehearsal (no live register)', queue: 'background', runnable: true, area: 'execution' },
    ...JOBS.map((j): AgentEntry => ({
      agent_id: `job:${j.job_id}`, agent_kind: 'scheduler', agent_name: jobLabel(j.job_id), tools: [], approval_mode: 'ask_every_step', roles_allowed: ALL_ROLES,
      status: 'available', summary: j.description, backed_by: 'Scheduler (drafts only)', queue: 'scheduled', runnable: false, area: 'execution', cadence: j.cadence,
    })),
  ];
  const bots: AgentEntry[] = deps.ops.bots(ws).map((b) => ({
    agent_id: b.id, agent_kind: 'custom_bot', agent_name: b.name, tools: b.tools, approval_mode: b.approval_mode, roles_allowed: b.roles_allowed,
    status: b.status === 'active' ? 'available' : b.status, summary: b.purpose, backed_by: 'Insurer-built bot over reviewed tools', queue: TOOL_CATALOG[b.tools[0]].queue, runnable: b.status === 'active', area: 'workforce', bot: b,
  }));
  return [...claims, ...bots, ...specialists, ...research, ...execution];
}

// ------------------------------------------------------------------ runner
async function runTool(tool: ToolId, task: AgentTask, entry: AgentEntry, deps: AgentOpsDeps): Promise<{ result: TaskResult; refs: EvidenceRef[] }> {
  const store = deps.store();
  const context = () => {
    try { return store.getClaimAgentContext(task.inputs.case_ref); } catch { throw new ContractError(404, 'CLAIM_NOT_FOUND', `Claim ${task.inputs.case_ref} is not in this workspace. Nothing was run.`); }
  };
  switch (tool) {
    case 'claim_brief': {
      const ctx = context();
      if (entry.agent_kind === 'specialist' && isSpecialistAgent(entry.agent_id)) {
        const preview = store.getSnapshot().claims_preview;
        const { claim, ctx: sctx } = specialistInputsFromPreview(ctx.claim, preview, deps.now?.() ?? new Date());
        const o = runSpecialistAgent(entry.agent_id, claim, sctx, task.inputs.question ?? '');
        const findings: Finding[] = [...o.findings, ...o.conflicts.map((c) => ({ summary: c, evidence_class: 'Inference' })), ...o.proposed_checks.map((p) => ({ summary: `Proposed check for a person to run on Data sources: ${p.kind.replace(/_/g, ' ')}. ${p.why}`, evidence_class: 'Request' }))].slice(0, 12);
        return {
          result: { summary: `${entry.agent_name}: ${o.findings.length} finding(s)${o.lane ? `, suggested lane ${o.lane}` : ''}.${o.synthetic_inputs.length ? ` Uses ${o.synthetic_inputs.join('; ')}.` : ''} Could be innocent: ${o.innocent_explanations[0] ?? ''}`, findings, provenance: o.synthetic_inputs.length ? 'sample' : 'rules', next_human_step: o.next_human_step },
          refs: [{ kind: 'claim', ref: ctx.claim.claim_id }],
        };
      }
      const lens = (entry.agent_kind === 'claims_role' ? entry.agent_id : entry.bot?.lens ?? 'investigator_lead') as ClaimLens;
      const a = buildDeterministicClaimAnalysis({ claim: ctx.claim, agentId: lens as ClaimAgentId, userPrompt: task.inputs.question ?? '', relatedEvidence: ctx.related_evidence, relatedPolicies: ctx.related_policies, relatedRecoveryCases: ctx.related_recovery_cases, adapters: ctx.adapters, referenceNowIso: store.now().toISOString() });
      const findings: Finding[] = a.brief.findings.slice(0, 8).map((f) => ({ summary: f.summary, evidence_class: f.evidence_tag }));
      return {
        result: { summary: `${a.agent.name}: ${findings.length} finding(s), ${a.brief.conflicting_or_missing_info.length} gap(s).`, findings, provenance: 'rules', next_human_step: a.brief.suggested_next_human_step },
        refs: [{ kind: 'claim', ref: ctx.claim.claim_id }, ...a.brief.audit_references.slice(0, 5).map((r) => ({ kind: 'audit' as const, ref: r }))],
      };
    }
    case 'evidence_lookup': {
      const ctx = context();
      const ev = ctx.related_evidence.slice(0, 12);
      return {
        result: { summary: `${ctx.related_evidence.length} sealed evidence item(s) on ${ctx.claim.claim_id}.`, findings: ev.map((e) => ({ summary: e.title, evidence_class: e.evidence_tag })), provenance: 'rules', next_human_step: 'A person opens the Evidence Vault to inspect custody before relying on an item.' },
        refs: ev.map((e) => ({ kind: 'evidence_item' as const, ref: e.evidence_id, label: e.sha256_content })),
      };
    }
    case 'public_research': {
      const asOf = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
      let out: Awaited<ReturnType<typeof recentTechnicalResearch>>;
      try { out = await (deps.research ?? recentTechnicalResearch)(task.inputs.repository, asOf, deps.fetcher ?? fetch); }
      catch (e) { throw new ContractError(503, 'RESEARCH_UNAVAILABLE', e instanceof Error && e.message ? e.message : 'Public research source unavailable. No report fabricated.'); }
      return {
        result: { summary: `${out.results.length} public update(s) in ${out.repository} between ${out.window.from_date} and ${out.window.to_date}.`, findings: out.results.slice(0, 8).map((r) => ({ summary: r.title, evidence_class: 'Unverified public source' })), provenance: 'public_source', next_human_step: 'Treat as technology news only; verify before citing.' },
        refs: out.results.slice(0, 20).map((r) => ({ kind: 'source_url' as const, ref: r.url, label: r.published_at })),
      };
    }
    case 'osint_request':
      return {
        result: { summary: 'Approved request handed to Claim Intelligence. No search has run yet.', findings: [{ summary: `Subject: ${task.inputs.subject}. Reason recorded on this task.`, evidence_class: 'Request' }], provenance: 'rules', next_human_step: 'Record the lawful basis and identifiers in Claim Intelligence; a second person approves each identifier before the worker searches.' },
        refs: [{ kind: 'claim', ref: task.inputs.case_ref }],
      };
    case 'browser_fill': {
      const steps = rehearsePlaybook(entry.bot?.playbook ?? defaultPlaybook(task.inputs.site), task.inputs);
      return {
        result: { summary: `Rehearsal on the ${task.inputs.site} placeholder adapter: ${steps.length - 1} step(s), stopped before submit. No register was contacted.`, findings: [{ summary: 'Placeholder walkthrough only; not a register result.', evidence_class: 'Sample' }], provenance: 'sample', next_human_step: `A person runs the ${task.inputs.site} search and records what the register shows.`, steps },
        refs: [],
      };
    }
    case 'draft_note': {
      const ctx = context();
      const to = task.inputs.audience === 'claimant' ? 'the claimant' : task.inputs.audience === 'provider' ? 'the service provider' : 'the claims team';
      const draft = `Draft for ${to} on ${ctx.claim.claim_id}: we are reviewing this claim and need the outstanding documents listed in the file. Please contact the assessor with any questions.`;
      return { result: { summary: 'Draft prepared for a person to edit. Not sent.', findings: [{ summary: draft, evidence_class: 'Draft' }], provenance: 'rules', next_human_step: 'A person edits and sends the letter from the normal channel.' }, refs: [{ kind: 'claim', ref: ctx.claim.claim_id }] };
    }
  }
}

async function runTask(task: AgentTask, entry: AgentEntry, deps: AgentOpsDeps, ws: string): Promise<AgentTask> {
  const ctx = { actor: 'agent:' + entry.agent_id, role: 'system', now: (deps.now?.() ?? new Date()).toISOString(), hash: sha256 };
  let t = transition(task, { type: 'start' }, ctx);
  deps.ops.putTask(ws, t);
  try {
    const parts = [];
    for (const tool of t.tools) parts.push(await runTool(tool, t, entry, deps));
    const result: TaskResult = parts.length === 1 ? parts[0].result : {
      summary: parts.map((p) => p.result.summary).join(' '), findings: parts.flatMap((p) => p.result.findings).slice(0, 16),
      provenance: parts.some((p) => p.result.provenance === 'sample') ? 'sample' : parts[0].result.provenance, next_human_step: parts[parts.length - 1].result.next_human_step,
      ...(parts.find((p) => p.result.steps) ? { steps: parts.find((p) => p.result.steps)!.result.steps } : {}),
    };
    t = transition(t, { type: 'complete', result, evidence_refs: parts.flatMap((p) => p.refs) }, { ...ctx, now: (deps.now?.() ?? new Date()).toISOString() });
  } catch (e) {
    const reason = e instanceof ContractError ? e.message : 'The tool failed. No result was invented.';
    t = transition(t, { type: e instanceof ContractError && (e.status === 503 || e.status === 404) ? 'block' : 'fail', reason } as never, { ...ctx, now: (deps.now?.() ?? new Date()).toISOString() });
  }
  deps.ops.putTask(ws, t);
  return t;
}

// ------------------------------------------------------------------ routes
export function agentOpsRoutes(deps: AgentOpsDeps) {
  const r = express.Router();
  r.use((_q, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  const now = () => (deps.now?.() ?? new Date()).toISOString();
  const who = (req: express.Request) => { const a = deps.actor(req); return { ws: deps.workspace(), role: a.role as string, actor: a.userId }; };
  const wrap = (fn: (req: express.Request, res: express.Response) => unknown) => async (req: express.Request, res: express.Response) => {
    try { const out = await fn(req, res); if (out !== undefined && !res.headersSent) res.json(out); }
    catch (e) {
      if (e instanceof ContractError) res.status(e.status).json({ error: e.message, code: e.code });
      else { console.error('[agent-ops]', e); res.status(500).json({ error: 'Agent operations failed; nothing was run.', code: 'INTERNAL' }); }
    }
  };
  const osint = (ws: string) => { try { return osintTasksFromIntel(deps.osintCases?.(ws) ?? {}); } catch { return []; } };
  const entryOf = (req: express.Request, ws: string, id: string) => {
    const e = buildRegistry(deps, ws, req).find((a) => a.agent_id === id);
    if (!e) throw new ContractError(404, 'AGENT_NOT_FOUND', 'No agent with that id.');
    return e;
  };

  r.get('/overview', wrap((req) => {
    const w = who(req);
    const agents = buildRegistry(deps, w.ws, req);
    const own = deps.ops.tasks(w.ws);
    const projected = osint(w.ws);
    const tasks = [...own, ...projected].sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
    const claims = deps.store().getSnapshot().claims_preview.slice(0, 50).map((c) => ({ claim_id: c.claim_id, label: `${c.claim_id} · ${c.deceased_alias ?? ''}`.trim() }));
    return {
      actor_role: w.role, actor_id: w.actor,
      can_build_bots: (BOT_BUILDER_ROLES as readonly string[]).includes(w.role), can_approve: (APPROVER_ROLES as readonly string[]).includes(w.role),
      agents, tasks, summary: summarise(tasks), claims,
      connections: {
        osint_worker: agents.find((a) => a.agent_id === 'osint_worker')!.status, document_worker: agents.find((a) => a.agent_id === 'document_worker')!.status,
        public_research: 'available', model_mode: (deps.env ?? process.env).CLAIMTRACE_MODEL_MODE ?? 'rules_only',
      },
      audit: { tasks_verified: own.every((t) => verifyAudit(t, sha256)) && projected.every((t) => verifyAudit(t, sha256)), hub_verified: deps.ops.verifyHub(w.ws), hub: deps.ops.hubAudit(w.ws).slice(-50) },
      tool_catalog: Object.values(TOOL_CATALOG), templates: BOT_TEMPLATES,
    };
  }));

  r.get('/tasks/:id', wrap((req) => {
    const w = who(req);
    const t = deps.ops.task(w.ws, String(req.params.id)) ?? osint(w.ws).find((x) => x.id === req.params.id);
    if (!t) throw new ContractError(404, 'TASK_NOT_FOUND', 'No task with that id in this workspace.');
    return { task: t, audit_verified: verifyAudit(t, sha256) };
  }));

  r.post('/tasks', wrap(async (req, res) => {
    const w = who(req);
    const b = req.body ?? {};
    const entry = entryOf(req, w.ws, String(b.agent_id ?? ''));
    if (!entry.runnable) throw new ContractError(409, 'AGENT_NOT_RUNNABLE', entry.status === 'planned' ? `${entry.agent_name} is planned, not built.` : `${entry.agent_name} cannot take tasks here (${entry.status.replace(/_/g, ' ')}).`);
    const task = createTask({ id: `AT-${randomUUID().slice(0, 8)}`, agent: entry, inputs: b.inputs ?? {}, title: typeof b.title === 'string' ? b.title : undefined, actor: w.actor, role: w.role, now: now(), hash: sha256 });
    deps.ops.putTask(w.ws, task);
    const out = task.status === 'queued' ? await runTask(task, entry, deps, w.ws) : task;
    res.status(201);
    return { task: out };
  }));

  const decide = (type: 'approve' | 'reject') => wrap(async (req) => {
    const w = who(req);
    const t = deps.ops.task(w.ws, String(req.params.id));
    if (!t) throw new ContractError(404, 'TASK_NOT_FOUND', 'No task with that id in this workspace. OSINT searches are approved in Claim Intelligence.');
    const note = typeof req.body?.note === 'string' ? req.body.note : '';
    const next = transition(t, type === 'approve' ? { type, note } : { type, note }, { actor: w.actor, role: w.role, now: now(), hash: sha256 });
    deps.ops.putTask(w.ws, next);
    if (type === 'reject') return { task: next };
    const entry = entryOf(req, w.ws, next.agent_id);
    return { task: await runTask(next, entry, deps, w.ws) };
  });
  r.post('/tasks/:id/approve', decide('approve'));
  r.post('/tasks/:id/reject', decide('reject'));

  r.post('/bots', wrap((req, res) => {
    const w = who(req);
    if (!(BOT_BUILDER_ROLES as readonly string[]).includes(w.role)) throw new ContractError(403, 'ROLE_DENIED', 'Building bots needs Head of Forensics or Compliance.');
    const spec = validateBotSpec(req.body);
    const existing = deps.ops.bots(w.ws);
    if (existing.length >= 50) throw new ContractError(409, 'BOT_LIMIT', 'This workspace has 50 bots. Pause or retire one first.');
    if (existing.some((x) => x.name.toLowerCase() === spec.name.toLowerCase())) throw new ContractError(409, 'BOT_NAME_TAKEN', 'A bot with that name already exists.');
    const at = now();
    const bot: CustomBot = { ...spec, id: `bot-${randomUUID().slice(0, 8)}`, status: 'draft', version: 1, created_by: w.actor, created_at: at, updated_at: at };
    deps.ops.putBot(w.ws, bot);
    deps.ops.logHub(w.ws, at, w.actor, 'bot.created', bot.id);
    res.status(201);
    return { bot };
  }));

  r.post('/bots/:id/status', wrap((req) => {
    const w = who(req);
    if (!(BOT_BUILDER_ROLES as readonly string[]).includes(w.role)) throw new ContractError(403, 'ROLE_DENIED', 'Changing a bot needs Head of Forensics or Compliance.');
    const bot = deps.ops.bot(w.ws, String(req.params.id));
    if (!bot) throw new ContractError(404, 'BOT_NOT_FOUND', 'No bot with that id.');
    const status = req.body?.status as BotStatus;
    if (!['active', 'paused'].includes(status)) throw new ContractError(400, 'BOT_STATUS', 'Status is active or paused.');
    // Bots that act beyond reading (browser, drafts, OSINT) need a second person to switch on.
    const acts = bot.tools.some((t) => TOOL_CATALOG[t].effect !== 'read_only');
    if (status === 'active' && acts && bot.created_by === w.actor) throw new ContractError(403, 'FOUR_EYES', 'A different person must activate a bot that drafts, fills forms or requests OSINT.');
    const next: CustomBot = { ...bot, status, version: bot.version + 1, updated_at: now() };
    deps.ops.putBot(w.ws, next);
    deps.ops.logHub(w.ws, next.updated_at, w.actor, `bot.${status}`, bot.id);
    return { bot: next };
  }));

  return r;
}

export type { AgentKind, ApprovalMode };
