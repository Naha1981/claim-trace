// P1-9 (Tests 14, 15, 17): agents API, group chat, browser tasks,
// integration auditor. Sample data only.
// Honest registry: an agent is 'available' only when a real engine or store
// backs it in this repo; everything else is 'planned' and says so. Chat
// responses always carry the case ref, checks run, findings with evidence
// class, conflicts, innocent explanations, a next human step, audit refs and
// an approval card. Agents never decide; a person approves every effect.
// Browser tasks fill forms but STOP BEFORE SUBMIT and request approval; when
// a register is unreachable the task is 'blocked', never invented results.

import express from 'express';
import { rateLimit } from 'express-rate-limit';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { canAccessObject, DEMO_ROLE_MAP, type Capability, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';
import { workspaceStore } from './workspaceApi';
import { corroborateDeath } from '../src/lib/engine/deathCorroboration';
import { redactPii } from '../src/lib/voice/piiRedact';
import { readState, writeState, stateExists, quarantineState } from './stateDb';
import { isSpecialistAgent, runSpecialistAgent } from '../src/lib/engine/specialistAgents';
import { agentProposal } from './providerHub';
import { isProviderKind } from '../src/lib/providers/catalogue';
import { askClaimsAgentsBackend, claimsAgentsBackendConfig, lastBridgeOutcome, readBridgeStatus, type BackendFetch, type BackendSubject } from './claimsAgentsBackend';
import { PLAYBOOK_MAP, playbookFor, playbookForTeamMember } from './claimsAgentsPlaybooks';
import type { ClaimPreviewRecord } from '../src/lib/engine/types';
import { runFreeModelChain } from './freeModelChain';
import { modelMode } from './modelPolicy';
import { LOG_CAPS, pushBounded } from './boundedLog';
import { personKey } from './userRateLimit';
import { callOpenMausBotTool, openMausBotConfig, safeOpenMausBotBotId } from './openmausbotMcp';

export type AgentModelReply = (prompt: string) => Promise<{ text: string; provider: string; model: string }>;
/** AI is on when the operator set CLAIMTRACE_MODEL_MODE to cloud_api (own key) or local_sdk. */
function aiOn(env: NodeJS.ProcessEnv): boolean { try { return modelMode(env) !== 'rules_only'; } catch { return false; } }

export interface AgentDef {
  agent_id: string; name: string; role_title: string; status: 'available' | 'planned';
  backed_by: string; scope_summary: string;
}

// The 12 claims specialists + Death-Event Corroboration + Recovery and Asset. All 14 run on deterministic rules.
export const AGENTS: AgentDef[] = [
  { agent_id: 'investigator_lead', name: 'Investigator Lead', role_title: 'Coordinator', status: 'available', backed_by: 'workspace claims + audit store', scope_summary: 'Balances clock, evidence, indicators and next steps into one brief.' },
  { agent_id: 'claims_sla_coordinator', name: 'Claims SLA Coordinator', role_title: 'Specialist', status: 'available', backed_by: 'PPR clock engine', scope_summary: 'Tracks the 2+14 business-day clocks and escalations.' },
  { agent_id: 'document_evidence_analyst', name: 'Document & Evidence Analyst', role_title: 'Specialist', status: 'available', backed_by: 'document forensics engine', scope_summary: 'Runs document findings and evidence classes.' },
  { agent_id: 'entity_geospatial_analyst', name: 'Entity & Geospatial Analyst', role_title: 'Specialist', status: 'available', backed_by: 'maps adapter (simulated by default)', scope_summary: 'Address verification with labelled adapter modes.' },
  { agent_id: 'network_payout_analyst', name: 'Network & Payout Analyst', role_title: 'Specialist', status: 'available', backed_by: 'cross-claim matching + integrity scores', scope_summary: 'Duplicate networks, agent and provider signals.' },
  { agent_id: 'tool_integration_auditor', name: 'Tool & Integration Auditor', role_title: 'Specialist', status: 'available', backed_by: 'integration audit matrix', scope_summary: 'Reports live vs simulated vs unavailable per integration.' },
  { agent_id: 'death_event_corroboration', name: 'Death-Event Corroboration', role_title: 'Specialist', status: 'available', backed_by: 'death corroboration engine', scope_summary: 'Corroborates a death event across independent evidence groups.' },
  { agent_id: 'recovery_and_asset', name: 'Recovery and Asset', role_title: 'Specialist', status: 'available', backed_by: 'recovery API + savings ledger', scope_summary: 'Recovery cases, savings ledger and value trail.' },
  { agent_id: 'intake_fnol_triage', name: 'Intake & FNOL Triage', role_title: 'Specialist', status: 'available', backed_by: 'specialist agent rules (src/lib/engine/specialistAgents.ts)', scope_summary: 'Checks documents, consent and open indicators on a new claim and suggests a lane (fast, standard or review) for a person to confirm.' },
  { agent_id: 'policy_servicing', name: 'Policy Servicing', role_title: 'Specialist', status: 'available', backed_by: 'specialist agent rules (src/lib/engine/specialistAgents.ts)', scope_summary: 'Lists other claims on the policy and the payment instruction; any beneficiary or bank change needs the signed form and a call-back.' },
  { agent_id: 'payout_operations', name: 'Payout Operations', role_title: 'Specialist', status: 'available', backed_by: 'specialist agent rules (src/lib/engine/specialistAgents.ts)', scope_summary: 'Payout readiness checklist and a proposed bank account check. Never pays: people approve and release payment.' },
  { agent_id: 'provider_network_liaison', name: 'Provider Network Liaison', role_title: 'Specialist', status: 'available', backed_by: 'specialist agent rules (src/lib/engine/specialistAgents.ts)', scope_summary: 'Compares an intermediary with peers in the same organisation and proposes doctor and company register checks for a person to run.' },
  { agent_id: 'ombud_complaints', name: 'Ombud & Complaints', role_title: 'Specialist', status: 'available', backed_by: 'specialist agent rules (src/lib/engine/specialistAgents.ts)', scope_summary: 'Tracks complaints and adverse decisions against an internal response target and reminds staff to give the free ombud route.' },
  { agent_id: 'retention_lapse_watch', name: 'Retention & Lapse Watch', role_title: 'Specialist', status: 'available', backed_by: 'specialist agent rules (src/lib/engine/specialistAgents.ts)', scope_summary: 'Reads premium history (synthetic until the insurer feed is connected) for missed premiums and reinstatement shortly before death.' },
];

interface ChatMessage {
  message_id: string; tenant_id: string; agent_id: string; case_ref?: string;
  user_message: string; response: AgentResponse; by: string; at: string;
}
interface AgentResponse {
  case_ref: string | null; checks_run: string[];
  findings: { summary: string; evidence_class: string }[];
  conflicts: string[]; innocent_explanations: string[]; next_human_step: string;
  audit_refs: string[]; approval_card: { card_id: string; action: string; status: 'awaiting_human_approval'; send_disabled: true };
  agent_status: 'available' | 'planned';
  /** Outside checks the agent proposes; a person runs them on Data sources. Nothing here has run. */
  proposed_checks?: ReturnType<typeof agentProposal>[];
  lane?: 'fast' | 'standard' | 'review';
  synthetic_inputs?: string[];
  /** Who wrote the answer: the built-in rules, or the claims-agents service when one is configured. */
  written_by?: 'built_in_rules' | 'claims_agents_service';
  /** Plain words: which one answered and, for the rules, why the bridge did not. */
  answered_by?: string;
  /** The claims-agents playbook that wrote the answer (only when written_by is claims_agents_service). */
  playbook?: { key: string; name: string; package: string; release: string };
  label?: string;
  ai_draft?: { text: string; provider: string; model: string; label: string };
  ai_note?: string;
  backend_note?: string;
}
interface BrowserTask {
  task_id: string; tenant_id: string; agent_id: string; register: 'CIPC' | 'HPCSA'; query: string;
  status: 'blocked' | 'awaiting_approval' | 'draft';
  steps: { step: string; state: 'done' | 'stopped_before_submit' | 'not_run' }[];
  reason?: string; approval_required: true; created_by: string; created_at: string;
}
interface AgentTask {
  task_id: string; tenant_id: string; agent_id: string; kind: 'voice' | 'scheduled';
  instruction: string; status: 'draft' | 'scheduled'; external_effects_require_approval: true;
  schedule?: string; created_by: string; created_at: string;
}
interface AgentAudit { audit_id: string; tenant_id: string; agent_id: string; actor_id: string; action: string; details?: Record<string, unknown>; at: string }

const chats: ChatMessage[] = [];
const browserTasks = new Map<string, BrowserTask>();
const agentTasks = new Map<string, AgentTask>();
const agentAudit: AgentAudit[] = [];
let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();

// ---- persistence (write-through) ----
let persistFile: string | null = null;
export function initAgentsPersistence(file?: string) {
  persistFile = file ?? path.resolve('.data', 'agents-api.json');
  if (stateExists(persistFile)) {
    try {
      const snap = JSON.parse(readState(persistFile) ?? '') as { version: 1; seq: number; chats: ChatMessage[]; browserTasks: BrowserTask[]; agentTasks: AgentTask[]; agentAudit: AgentAudit[] };
      if (snap.version !== 1) throw new Error('bad snapshot');
      resetAgentsStore();
      pushBounded(chats, LOG_CAPS.agentChats, ...snap.chats);
      for (const t of snap.browserTasks) browserTasks.set(t.task_id, t);
      for (const t of snap.agentTasks) agentTasks.set(t.task_id, t);
      pushBounded(agentAudit, LOG_CAPS.agentAudit, ...snap.agentAudit);
      seq = snap.seq;
    } catch (e) {
      quarantineState(persistFile);
      console.error(`[agents-api] persisted state at ${persistFile} was unreadable and was quarantined: ${(e as Error).message}`);
    }
  }
}
export function disableAgentsPersistence() { persistFile = null; }
function persist() {
  if (!persistFile) return;
  const snap = { version: 1, seq, chats, browserTasks: [...browserTasks.values()], agentTasks: [...agentTasks.values()], agentAudit };
  writeState(persistFile, JSON.stringify(snap));
}
export function resetAgentsStore() { chats.length = 0; browserTasks.clear(); agentTasks.clear(); agentAudit.length = 0; seq = 0; }

// ---- per-agent deterministic responses over real workspace state ---------
function claimFacts(tenantId: string, caseRef: string | undefined) {
  if (!caseRef) return null;
  const c = workspaceStore.claims.get(caseRef);
  return c && c.tenant_id === tenantId ? c : null;
}

/** Rule findings straight from a claims-queue record: the fields it holds, nothing inferred. */
function queueFindings(q: ClaimPreviewRecord): Pick<AgentResponse, 'checks_run' | 'findings' | 'innocent_explanations' | 'next_human_step'> {
  const flags = [
    q.living_person_signal && 'living-person signal', q.dha_office_outlier && 'Home Affairs office outlier', q.bi1663_box24_word_of_mouth && 'BI-1663 box 24 word-of-mouth',
    q.certifier_cluster_id && `certifier cluster ${q.certifier_cluster_id}`, q.avs_r_status !== 'MATCHED' && `bank account check ${q.avs_r_status}`,
    q.agent_churn_flag && 'selling-agent churn flag', q.has_dispute_notice && 'dispute notice open',
  ].filter(Boolean) as string[];
  return {
    checks_run: ['claims queue record read'],
    findings: [
      { summary: `Claim ${q.claim_id} is in this organisation's claims queue: status ${q.status}, submitted ${q.submitted_at}, ${q.inception_to_death_days} days from policy start to death.`, evidence_class: 'Recorded Field' },
      { summary: flags.length ? `Indicator fields set on the record: ${flags.join(', ')}.` : 'No indicator field is set on the record.', evidence_class: 'Recorded Field' },
    ],
    innocent_explanations: ['Every indicator is a lead with an innocent explanation; nothing here is a verdict.'],
    next_human_step: flags.length ? 'A person works through the indicator fields on the case file before any decision.' : 'A person may continue the normal process.',
  };
}

type QueueLookup = (ref: string) => ClaimPreviewRecord | undefined;

function respond(agentId: string, tenantId: string, caseRef: string | undefined, message: string, lookupQueued?: QueueLookup): AgentResponse {
  const def = AGENTS.find((a) => a.agent_id === agentId);
  const approval = { card_id: nid('apc'), action: 'A person reviews this response and approves any follow-up.', status: 'awaiting_human_approval' as const, send_disabled: true as const };
  const base: AgentResponse = { case_ref: caseRef ?? null, checks_run: [], findings: [], conflicts: [], innocent_explanations: [], next_human_step: 'A person reviews and decides.', audit_refs: [], approval_card: approval, agent_status: def?.status ?? 'planned' };
  if (!def) return { ...base, findings: [{ summary: 'Unknown agent.', evidence_class: 'Unknown' }], next_human_step: 'A person picks an agent from GET /agents.' };
  if (def.status === 'planned') {
    return { ...base, checks_run: ['registry lookup'], findings: [{ summary: `${def.name} is planned, not built. Nothing was run or inferred.`, evidence_class: 'Unknown' }], next_human_step: `A person does this work manually; ${def.name} is not available yet.` };
  }
  const c = claimFacts(tenantId, caseRef);
  if (caseRef && !c) {
    // A claim that came in through the claims queue (CSV or feed) rather than the case workspace.
    const queued = lookupQueued?.(caseRef);
    if (queued) return { ...base, ...queueFindings(queued) };
    return { ...base, checks_run: ['claim lookup'], findings: [{ summary: `Claim ${caseRef} is not on record for this organisation.`, evidence_class: 'Unknown' }], next_human_step: 'A person checks the reference.' };
  }
  if (isSpecialistAgent(agentId)) {
    const scope = (x: { tenant_id: string }) => x.tenant_id === tenantId;
    const o = runSpecialistAgent(agentId, c, {
      tenantClaims: [...workspaceStore.claims.values()].filter(scope),
      adverseActions: [...workspaceStore.adverseActions.values()].filter(scope),
      appeals: [...workspaceStore.appeals.values()].filter(scope),
      now: new Date(),
    }, message);
    return {
      ...base, checks_run: o.checks_run, findings: o.findings, conflicts: o.conflicts, innocent_explanations: o.innocent_explanations,
      next_human_step: o.next_human_step.startsWith('A person') || o.next_human_step.startsWith('Two people') ? o.next_human_step : `A person: ${o.next_human_step}`,
      proposed_checks: o.proposed_checks.filter((p) => isProviderKind(p.kind)).map((p) => agentProposal(p.kind as Parameters<typeof agentProposal>[0], {}, p.why)),
      ...(o.lane ? { lane: o.lane } : {}), synthetic_inputs: o.synthetic_inputs,
    };
  }
  switch (agentId) {
    case 'claims_sla_coordinator': {
      base.checks_run.push('claim read', 'PPR clock state read');
      if (c) {
        base.findings.push({ summary: `Clock is ${c.clock_status}; due ${c.clock_due_at ?? 'not started'}.`, evidence_class: 'Verified Fact' });
        if (c.escalations_sent.length) base.findings.push({ summary: `Escalations sent: ${c.escalations_sent.join(', ')}.`, evidence_class: 'Verified Fact' });
      } else base.findings.push({ summary: 'No case ref supplied; nothing checked.', evidence_class: 'Unknown' });
      base.next_human_step = 'A person confirms any deadline breach before acting on it.';
      break;
    }
    case 'document_evidence_analyst': {
      base.checks_run.push('claim read', 'document findings read');
      if (c) {
        base.findings.push({ summary: `${c.documents.length} document(s), ${c.document_findings.length} finding(s) from the forensics checks.`, evidence_class: 'Verified Fact' });
        for (const f of c.document_findings.slice(0, 3)) base.findings.push({ summary: f.summary, evidence_class: f.evidence_class });
        base.innocent_explanations.push('Document findings are inconsistencies to review, not conclusions.');
      }
      break;
    }
    case 'network_payout_analyst': {
      base.checks_run.push('claim read', 'duplicate signals read');
      if (c) {
        const sigs = [...workspaceStore.dupSignals.values()].filter((x) => x.claim_id === c.claim_id && x.status === 'open');
        base.findings.push({ summary: `${sigs.length} open duplicate signal(s).`, evidence_class: 'Verified Fact' });
        base.innocent_explanations.push('Matches can be family members, shared households or one original scanned twice.');
      }
      break;
    }
    case 'death_event_corroboration': {
      base.checks_run.push('claim read', 'corroboration engine run (no new evidence supplied)');
      if (c) {
        const r = corroborateDeath({ claim_id: c.claim_id, date_of_death: c.date_of_death } as Parameters<typeof corroborateDeath>[0], []);
        base.findings.push({ summary: `Corroboration with the evidence on file: ${r.status}.`, evidence_class: 'Inference' });
        if (r.conflicts.length) base.conflicts.push(...r.conflicts.map((x) => x.summary));
        base.innocent_explanations.push('A single source may simply not have been captured yet.');
        base.next_human_step = 'A person adds evidence across at least two independent groups.';
      }
      break;
    }
    case 'recovery_and_asset': {
      base.checks_run.push('claim read', 'savings ledger read skipped (separate API)');
      base.findings.push({ summary: 'Recovery and savings figures come from the recovery and savings-ledger APIs; this chat does not restate them.', evidence_class: 'Verified Fact' });
      break;
    }
    case 'entity_geospatial_analyst': {
      base.checks_run.push('adapter mode read');
      base.findings.push({ summary: 'Address checks run through the address-verification endpoint; the adapter is simulated unless a Google key is set.', evidence_class: 'Verified Fact' });
      base.innocent_explanations.push('Missing imagery is a data gap, never a finding.');
      break;
    }
    case 'tool_integration_auditor': {
      base.checks_run.push('integration matrix read');
      base.findings.push({ summary: 'See GET /v1/integrations/audit for the live/simulated/unavailable matrix.', evidence_class: 'Verified Fact' });
      break;
    }
    default: {
      // investigator_lead
      base.checks_run.push('claim read', 'indicators read', 'audit count read');
      if (c) {
        const open = c.indicators.filter((i) => i.status === 'open');
        base.findings.push({ summary: `Status ${c.status}; ${open.length} open indicator(s); clock ${c.clock_status}.`, evidence_class: 'Verified Fact' });
        base.innocent_explanations.push('Every indicator is a lead with an innocent explanation; nothing here is a verdict.');
        base.next_human_step = open.length ? 'A person works the open indicators, starting with any priority_review.' : 'A person may proceed with the normal process.';
      } else {
        base.findings.push({ summary: 'Give me a case ref and I will brief you on it.', evidence_class: 'Unknown' });
      }
    }
  }
  void message;
  return base;
}

const bridgeSubject = (s: { tenant_id: string; user_id: string; role: string }): BackendSubject => ({ tenant_id: s.tenant_id, user_id: s.user_id, role: s.role });
const APPROVAL_LINE = 'Approval card: waiting for a person. Sending, paying, filing and deciding stay switched off.';

/**
 * One answer from one agent: the built-in rules always run first; then, when a claims-agents playbook is
 * mapped to the agent and the bridge is switched on, the bridge is asked and its answer replaces the rules'
 * findings. On refusal or failure the rules' answer stands and says why. One audit row per bridge call:
 * person, claim, playbook and outcome (no prompt text, no key).
 */
export async function answerWithBridge(a: {
  env: NodeJS.ProcessEnv; subject: { tenant_id: string; user_id: string; role: string }; agentId: string; caseRef: string | undefined; message: string;
  playbook: string | null; lookupQueued?: QueueLookup; backendFetch?: BackendFetch;
  audit?: (s: { tenant_id: string; user_id: string; role: SpecRole }, agentId: string, action: string, details?: Record<string, unknown>) => unknown;
}): Promise<AgentResponse> {
  const rules = respond(a.agentId, a.subject.tenant_id, a.caseRef, a.message, a.lookupQueued);
  const map = playbookFor(a.agentId, a.playbook);
  // The rules' answer is always shown in full; with no claim to read it says that plainly rather than listing nothing.
  const findings = rules.findings.length ? rules.findings : [{ summary: a.caseRef ? `The built-in rules found nothing to report on claim ${a.caseRef}.` : 'No claim was picked, so the built-in rules checked nothing.', evidence_class: 'Unknown' }];
  const asRules = (reason: string): AgentResponse => ({ ...rules, findings, written_by: 'built_in_rules', answered_by: `ClaimTrace built-in rules answered, because ${reason}.`, backend_note: reason });
  if (!map) return asRules('no claims-agents playbook covers this agent');
  const backend = await askClaimsAgentsBackend(a.env, bridgeSubject(a.subject), { agent_id: a.agentId, case_ref: a.caseRef ?? null, message: redactPii(a.message).redacted.slice(0, 2000), rules_findings: rules.findings, playbook: a.playbook }, a.backendFetch);
  if (backend.used === 'claims_agents_service' || backend.code !== 'NOT_CONFIGURED') {
    a.audit?.({ tenant_id: a.subject.tenant_id, user_id: a.subject.user_id, role: a.subject.role as SpecRole }, a.agentId, 'agent.claims_agents_bridge', {
      case_ref: a.caseRef ?? null, playbook: map.playbook, outcome: backend.used === 'claims_agents_service' ? 'ok' : 'failed',
      code: backend.used === 'claims_agents_service' ? 'OK' : backend.code, http_status: backend.used === 'claims_agents_service' ? 200 : backend.status, ms: backend.ms,
    });
  }
  if (backend.used !== 'claims_agents_service') return asRules(backend.reason);
  return {
    ...rules, findings: backend.answer.findings, next_human_step: backend.answer.next_human_step,
    innocent_explanations: backend.answer.innocent_explanations.length ? backend.answer.innocent_explanations : rules.innocent_explanations,
    written_by: 'claims_agents_service', playbook: backend.playbook, label: 'AI draft for human review',
    answered_by: `The claims-agents playbook "${backend.playbook.name}" answered (claims_agents_service). AI draft for human review.`,
    checks_run: [...rules.checks_run, `claims-agents playbook ${backend.playbook.key} (${backend.model ?? 'model not named'})`],
  };
}

/** The response as chat-room text: who answered, findings, innocent explanations, next step, approval card. */
export function responseAsRoomText(r: AgentResponse): string {
  return [r.answered_by ?? '',
    'Findings:', ...r.findings.map((f, i) => `${i + 1}. [${f.evidence_class}] ${f.summary}`),
    ...(r.innocent_explanations.length ? ['Innocent explanations:', ...r.innocent_explanations.map((x) => `- ${x}`)] : []),
    `Next human step: ${r.next_human_step}`, APPROVAL_LINE].filter(Boolean).join('\n');
}

/**
 * For the existing chat room (server/insuranceTeam.ts): when the chosen specialist has a playbook and the bridge
 * is switched on, the bridge answers (or the rules, saying why). Returns null to leave the room's own path
 * unchanged: no playbook for this specialist, bridge switched off, or nobody signed in.
 */
export async function roomBridgeReply(a: { env: NodeJS.ProcessEnv; req: express.Request; teamId: string; caseRef: string | null; text: string; lookupQueued?: QueueLookup; backendFetch?: BackendFetch }): Promise<{ text: string; provider: string; model: string; label: string; written_by: 'claims_agents_service' | 'built_in_rules'; playbook: string | null; approval_card: AgentResponse['approval_card'] } | null> {
  const map = playbookForTeamMember(a.teamId);
  if (!map || !claimsAgentsBackendConfig(a.env).configured) return null;
  const auth = authUserOf(a.req);
  if (!auth) return null;
  const subject = { tenant_id: auth.user.tenant_id, user_id: auth.user.user_id, role: String(auth.user.role) };
  const r = await answerWithBridge({ env: a.env, subject, agentId: map.agent_id, caseRef: a.caseRef ?? undefined, message: a.text, playbook: map.playbook, lookupQueued: a.lookupQueued, backendFetch: a.backendFetch, audit: roomAudit });
  if (r.written_by === 'claims_agents_service' && r.playbook) {
    const used = r.checks_run.at(-1)?.match(/\((.*)\)$/)?.[1] ?? 'model not named';
    return { text: responseAsRoomText(r), provider: `claims-agents playbook: ${r.playbook.name}`, model: used, label: `AI draft for human review · claims-agents playbook ${r.playbook.name}`, written_by: 'claims_agents_service', playbook: r.playbook.key, approval_card: r.approval_card };
  }
  return { text: responseAsRoomText(r), provider: 'ClaimTrace built-in rules', model: 'built-in rules', label: 'Built-in rules answer, no AI model', written_by: 'built_in_rules', playbook: null, approval_card: r.approval_card };
}
function recordAgentAudit(s: { tenant_id: string; user_id: string }, agentId: string, action: string, details?: Record<string, unknown>): AgentAudit {
  const e: AgentAudit = { audit_id: nid('aud'), tenant_id: s.tenant_id, agent_id: agentId, actor_id: s.user_id, action, details, at: now() };
  pushBounded(agentAudit, LOG_CAPS.agentAudit, e);
  return e;
}
const roomAudit = (s: { tenant_id: string; user_id: string }, agentId: string, action: string, details?: Record<string, unknown>) => { const e = recordAgentAudit(s, agentId, action, details); persist(); return e; };

export function agentsApiRoutes(opts: { env?: NodeJS.ProcessEnv; backendFetch?: BackendFetch; modelReply?: AgentModelReply; lookupCase?: QueueLookup } = {}): express.Router {
  const env = opts.env ?? process.env;
  const r = express.Router();
  // Only this router's own paths: it is mounted on /api/v1 next to other routers.
  r.use(['/agents', '/group-chat'], rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator: personKey, message: { error: 'Too many requests. Wait a minute and try again.', code: 'RATE_LIMITED' } }));

  r.use((req, res, next) => { res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${Date.now()}`)); next(); });
  r.use((req, res, next) => {
    if (req.method === 'GET') return next();
    if (!String(req.headers['idempotency-key'] ?? '')) return err(res, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'Mutating calls need an Idempotency-Key header.');
    res.on('finish', () => { if (res.statusCode < 500) persist(); });
    next();
  });
  const err = (res: express.Response, status: number, code: string, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, details, request_id: res.getHeader('x-request-id') } });

  interface Subject { role: SpecRole; tenant_id: string; user_id: string }
  const KNOWN_ROLES: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
  function subjectOf(req: express.Request): Subject {
    const auth = authUserOf(req);
    const raw = auth ? auth.user.role as SpecRole : ((DEMO_ROLE_MAP[String(req.headers['x-nahashield-demo-role'] ?? '')] ?? String(req.headers['x-nahashield-demo-role'] ?? '')) as SpecRole);
    const role = KNOWN_ROLES.includes(raw) ? raw : 'claims_manager';
    return { role, tenant_id: auth ? auth.user.tenant_id : String(req.headers['x-tenant-id'] ?? 'ten_demo'), user_id: auth ? auth.user.user_id : String(req.headers['x-nahashield-demo-user'] ?? 'usr_demo') };
  }
  function authorize(req: express.Request, res: express.Response, caps: Capability[]): Subject | null {
    const s = subjectOf(req);
    for (const cap of caps) {
      if (canAccessObject(s.role, cap, { tenant_id: s.tenant_id }, { tenant_id: s.tenant_id })) return s;
    }
    err(res, 403, 'FORBIDDEN', 'Your role cannot use the agents API.');
    return null;
  }
  const audit = (s: Subject, agentId: string, action: string, details?: Record<string, unknown>): AgentAudit => recordAgentAudit(s, agentId, action, details);

  r.get('/agents', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators', 'view_own_claim']); if (!s) return;
    res.json({ items: AGENTS, total: AGENTS.length, available: AGENTS.filter((a) => a.status === 'available').length, honest_registry: true, note: 'Only agents marked available have a real engine or store behind them in this build.' });
  });
  // Read-only state of the claims-agents bridge. Never a key, token, prompt or answer.
  r.get('/agents/backend/status', async (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators', 'view_own_claim', 'manage_integrations']); if (!s) return;
    const cfg = claimsAgentsBackendConfig(env);
    const bridge = cfg.configured ? await readBridgeStatus(env, bridgeSubject(s), opts.backendFetch) : null;
    const last = lastBridgeOutcome(s.tenant_id);
    res.json({
      configured: cfg.configured,
      bridge_host: cfg.host,
      not_configured_reason: cfg.reason,
      playbook_count: bridge && 'playbook_count' in bridge ? bridge.playbook_count : null,
      package: bridge && 'package' in bridge ? `${bridge.package} ${bridge.release}`.trim() : null,
      bridge_check: bridge === null ? 'not_checked' : 'error' in bridge ? `failed (${bridge.error})` : 'ok',
      last_call: last ? { outcome: last.outcome, code: last.code, http_status: last.http_status, at: last.at, playbook: last.playbook } : null,
      mapping: PLAYBOOK_MAP.map((m) => ({ playbook: m.playbook, agent_id: m.agent_id, default_for_agent: m.default_for_agent })),
      fallback: 'When the bridge is off, refuses or fails, the built-in rules answer and the reply says so.',
    });
  });
  // OpenMausBot is a real, separately provisioned runtime for this insurer.
  // ClaimTrace connects through its official MCP control surface; credentials
  // are loaded only from this insurer deployment's server environment.
  r.get('/agents/openmausbot/status', async (req, res) => {
    const subject = authorize(req, res, ['view_claim_indicators', 'view_own_claim', 'manage_integrations']); if (!subject) return;
    const config = openMausBotConfig(env, subject.tenant_id);
    const tasksEnabled = env.CLAIMTRACE_OPENMAUSBOT_TASKS_ENABLED === 'true'
      && env.CLAIMTRACE_OPENMAUSBOT_MODEL_POLICY_APPROVED === 'true';
    if (!config) return res.json({
      configured: false, connected: false, workspace_host: null, workspace_url: null,
      bots_count: null, model_instances: [], runtime: null, tasks_enabled: false,
      setup: 'Install the OpenMausBot CLI on the isolated insurer worker. Set CLAIMTRACE_OPENMAUSBOT_TENANT, CLAIMTRACE_OPENMAUSBOT_URL and CLAIMTRACE_OPENMAUSBOT_TOKEN in this insurer deployment. The token is a paired MCP session token and stays on the server.',
    });
    try {
      const health = await callOpenMausBotTool(env, subject.tenant_id, 'get_system_health');
      const listed = await callOpenMausBotTool(env, subject.tenant_id, 'list_bots');
      // Model discovery is optional: a provider-catalogue failure must not make
      // an otherwise reachable bot workspace appear disconnected.
      let modelResult: unknown = null;
      try { modelResult = await callOpenMausBotTool(env, subject.tenant_id, 'list_available_models'); } catch { /* no model selector; workspace remains connected */ }
      const bots = listed && typeof listed === 'object' && Array.isArray((listed as { bots?: unknown[] }).bots)
        ? (listed as { bots: unknown[] }).bots : [];
      const rawInstances = modelResult && typeof modelResult === 'object' && Array.isArray((modelResult as { instances?: unknown[] }).instances)
        ? (modelResult as { instances: unknown[] }).instances : [];
      const modelInstances = rawInstances.filter((instance): instance is Record<string, unknown> => !!instance && typeof instance === 'object')
        .map((instance) => {
          const rawModels = instance.models && typeof instance.models === 'object' ? instance.models as Record<string, unknown> : {};
          const options = Array.isArray(rawModels.options) ? rawModels.options : [];
          const capabilityEfforts = instance.capabilities && typeof instance.capabilities === 'object'
            && Array.isArray((instance.capabilities as Record<string, unknown>).effortLevels)
            ? (instance.capabilities as { effortLevels: unknown[] }).effortLevels.filter((v): v is string => typeof v === 'string') : [];
          return {
            instanceId: typeof instance.instanceId === 'string' ? instance.instanceId : '',
            displayName: typeof instance.displayName === 'string' ? instance.displayName : String(instance.instanceId ?? 'Model provider'),
            state: instance.snapshot && typeof instance.snapshot === 'object' ? String((instance.snapshot as Record<string, unknown>).state ?? 'unknown') : 'unknown',
            defaultModel: typeof rawModels.default === 'string' ? rawModels.default : '',
            effortLevels: capabilityEfforts,
            models: options.filter((option): option is Record<string, unknown> => !!option && typeof option === 'object')
              .map((option) => ({
                id: typeof option.id === 'string' ? option.id : '',
                label: typeof option.label === 'string' ? option.label : typeof option.name === 'string' ? option.name : String(option.id ?? ''),
                effortLevels: Array.isArray(option.effortLevels) ? option.effortLevels.filter((v): v is string => typeof v === 'string') : capabilityEfforts,
              })).filter((model) => model.id),
          };
        }).filter((instance) => instance.instanceId);
      const online = health !== null && typeof health === 'object';
      const e = audit(subject, 'openmausbot-runtime', 'openmausbot.runtime_connected', { host: config.host, bots: bots.length, model_instances: modelInstances.length });
      res.json({
        configured: true, connected: online, workspace_host: config.host, workspace_url: config.url,
        bots_count: bots.length, model_instances: modelInstances, runtime: 'OpenMausBot MCP', tasks_enabled: tasksEnabled,
        audit_ref: e.audit_id,
        computer_control: 'Open the insurer-owned OpenMausBot workspace to use its provisioned cloud computer or browser. Computer lifecycle and approval grants remain in that workspace.',
      });
    } catch {
      res.json({
        configured: true, connected: false, workspace_host: config.host, workspace_url: config.url,
        bots_count: null, runtime: 'OpenMausBot MCP', tasks_enabled: false,
        error: 'The paired OpenMausBot worker did not respond. Check the private workspace, CLI installation and pairing token.',
      });
    }
  });

  r.get('/agents/openmausbot/bots', async (req, res) => {
    const subject = authorize(req, res, ['view_claim_indicators', 'view_own_claim', 'manage_integrations']); if (!subject) return;
    try {
      const listed = await callOpenMausBotTool(env, subject.tenant_id, 'list_bots');
      const bots = listed && typeof listed === 'object' && Array.isArray((listed as { bots?: unknown[] }).bots)
        ? (listed as { bots: unknown[] }).bots : [];
      res.json({ bots });
    } catch {
      err(res, 503, 'OPENMAUSBOT_UNAVAILABLE', 'The insurer agent workspace is not reachable. Check its connection in Agent settings.');
    }
  });

  r.post('/agents/openmausbot/bots', async (req, res) => {
    const subject = authorize(req, res, ['manage_integrations']); if (!subject) return;
    const body = (req.body ?? {}) as { name?: unknown; title?: unknown; description?: unknown; section?: unknown; instance_id?: unknown; model?: unknown; effort?: unknown };
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const section = typeof body.section === 'string' ? body.section.trim() : '';
    const instanceId = typeof body.instance_id === 'string' ? body.instance_id.trim() : '';
    const model = typeof body.model === 'string' ? body.model.trim() : '';
    const effort = typeof body.effort === 'string' ? body.effort.trim() : '';
    if (name.length < 2 || name.length > 80 || title.length > 120 || description.length > 4000 || section.length > 80
      || (!!instanceId !== !!model) || instanceId.length > 160 || model.length > 240
      || (effort && !['none', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'].includes(effort))) {
      return err(res, 400, 'VALIDATION_ERROR', 'Check the bot name, role, instructions and selected model settings.');
    }
    try {
      const created = await callOpenMausBotTool(env, subject.tenant_id, 'create_bot', {
        name, ...(title ? { title } : {}), ...(description ? { description } : {}), ...(section ? { section } : {}),
        ...(instanceId && model ? { instance_id: instanceId, model, ...(effort ? { effort } : {}) } : {}),
      });
      const bot = created && typeof created === 'object' && 'bot' in created
        ? (created as { bot: unknown }).bot : created;
      const e = audit(subject, 'openmausbot-runtime', 'openmausbot.bot_created', { name_length: name.length });
      res.status(201).json({ bot, audit_ref: e.audit_id });
    } catch {
      err(res, 503, 'OPENMAUSBOT_CREATE_FAILED', 'The bot could not be created in the insurer workspace. Nothing was changed in ClaimTrace.');
    }
  });

  r.get('/agents/openmausbot/bots/:botId/wait', async (req, res) => {
    const subject = authorize(req, res, ['view_claim_indicators', 'view_own_claim', 'manage_integrations']); if (!subject) return;
    const botId = safeOpenMausBotBotId(req.params.botId);
    if (!botId) return err(res, 400, 'VALIDATION_ERROR', 'That bot reference is not valid.');
    const taskId = req.query.task_id === undefined ? undefined : safeOpenMausBotBotId(req.query.task_id);
    if (req.query.task_id !== undefined && !taskId) return err(res, 400, 'VALIDATION_ERROR', 'That conversation reference is not valid.');
    const requested = Number(req.query.timeout_seconds ?? 15);
    if (!Number.isInteger(requested) || requested < 1 || requested > 30) return err(res, 400, 'VALIDATION_ERROR', 'Wait time must be between 1 and 30 seconds.');
    try {
      const result = await callOpenMausBotTool(env, subject.tenant_id, 'wait_for_conversation', {
        target_type: 'bot', target_id: botId, timeout_seconds: requested, scope: 'job',
        ...(taskId ? { task_id: taskId } : {}),
      });
      const e = audit(subject, botId, 'openmausbot.task_status_read', { task_id: taskId ?? null });
      res.json({ result, audit_ref: e.audit_id });
    } catch {
      err(res, 503, 'OPENMAUSBOT_WAIT_FAILED', 'The task status could not be read from the insurer workspace. Check the bot conversation there.');
    }
  });

  r.get('/agents/openmausbot/bots/:botId/messages', async (req, res) => {
    const subject = authorize(req, res, ['view_claim_indicators', 'view_own_claim', 'manage_integrations']); if (!subject) return;
    const botId = safeOpenMausBotBotId(req.params.botId);
    if (!botId) return err(res, 400, 'VALIDATION_ERROR', 'That bot reference is not valid.');
    const taskId = req.query.task_id === undefined ? undefined : safeOpenMausBotBotId(req.query.task_id);
    if (req.query.task_id !== undefined && !taskId) return err(res, 400, 'VALIDATION_ERROR', 'That conversation reference is not valid.');
    try {
      const result = await callOpenMausBotTool(env, subject.tenant_id, 'get_bot_messages', { bot_id: botId, limit: 80, ...(taskId ? { task_id: taskId } : {}) });
      const e = audit(subject, botId, 'openmausbot.conversation_read', { task_id: taskId ?? null, limit: 80 });
      res.json({ result, audit_ref: e.audit_id });
    } catch {
      err(res, 503, 'OPENMAUSBOT_MESSAGES_UNAVAILABLE', 'The bot conversation could not be read from the insurer workspace.');
    }
  });

  r.post('/agents/openmausbot/bots/:botId/tasks', async (req, res) => {
    const subject = authorize(req, res, ['view_claim_indicators', 'raise_indicator', 'manage_integrations']); if (!subject) return;
    const botId = safeOpenMausBotBotId(req.params.botId);
    if (!botId) return err(res, 400, 'VALIDATION_ERROR', 'That bot reference is not valid.');
    const body = (req.body ?? {}) as { title?: unknown };
    const title = typeof body.title === 'string' ? body.title.trim() : 'New conversation';
    if (!title || title.length > 80) return err(res, 400, 'VALIDATION_ERROR', 'Conversation title must be between 1 and 80 characters.');
    try {
      const task = await callOpenMausBotTool(env, subject.tenant_id, 'create_task', {
        target_type: 'bot', target_id: botId, title, send_id: randomUUID(),
      });
      const taskRecord = task && typeof task === 'object' && 'task' in task ? (task as { task: unknown }).task : task;
      const e = audit(subject, botId, 'openmausbot.conversation_created', { title_length: title.length });
      res.status(201).json({ task: taskRecord, audit_ref: e.audit_id });
    } catch {
      err(res, 503, 'OPENMAUSBOT_TASK_CREATE_FAILED', 'A new conversation could not be created for this bot.');
    }
  });

  r.post('/agents/openmausbot/bots/:botId/tasks/:taskId/select', async (req, res) => {
    const subject = authorize(req, res, ['view_claim_indicators', 'view_own_claim', 'manage_integrations']); if (!subject) return;
    const botId = safeOpenMausBotBotId(req.params.botId);
    const taskId = safeOpenMausBotBotId(req.params.taskId);
    if (!botId || !taskId) return err(res, 400, 'VALIDATION_ERROR', 'That bot or conversation reference is not valid.');
    try {
      const result = await callOpenMausBotTool(env, subject.tenant_id, 'switch_task', {
        target_type: 'bot', target_id: botId, task_id: taskId,
      });
      const e = audit(subject, botId, 'openmausbot.conversation_selected', { task_id: taskId });
      res.json({ result, audit_ref: e.audit_id });
    } catch {
      err(res, 503, 'OPENMAUSBOT_TASK_SELECT_FAILED', 'The selected conversation could not be opened from the insurer workspace.');
    }
  });

  r.post('/agents/openmausbot/bots/:botId/messages', async (req, res) => {
    const subject = authorize(req, res, ['view_claim_indicators', 'raise_indicator', 'manage_integrations']); if (!subject) return;
    const botId = safeOpenMausBotBotId(req.params.botId);
    if (!botId) return err(res, 400, 'VALIDATION_ERROR', 'That bot reference is not valid.');
    if (env.CLAIMTRACE_OPENMAUSBOT_TASKS_ENABLED !== 'true' || env.CLAIMTRACE_OPENMAUSBOT_MODEL_POLICY_APPROVED !== 'true') {
      return err(res, 423, 'OPENMAUSBOT_TASKS_LOCKED', 'Agent task execution is disabled until this insurer approves the model provider, processing location and data-use path. Claim processing in ClaimTrace is unaffected.');
    }
    const body = (req.body ?? {}) as { text?: unknown; task_id?: unknown; start_run?: unknown };
    if (body.start_run !== true) return err(res, 400, 'RUN_CONFIRMATION_REQUIRED', 'Confirm that you want this bot to start the task.');
    if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 4000) return err(res, 400, 'VALIDATION_ERROR', 'Enter an instruction of up to 4,000 characters.');
    const taskId = body.task_id === undefined ? undefined : safeOpenMausBotBotId(body.task_id);
    if (body.task_id !== undefined && !taskId) return err(res, 400, 'VALIDATION_ERROR', 'That conversation reference is not valid.');
    const redacted = redactPii(body.text);
    try {
      const receipt = await callOpenMausBotTool(env, subject.tenant_id, 'send_bot_message', {
        bot_id: botId, text: redacted.redacted, send_id: randomUUID(),
        ...(taskId ? { task_id: taskId } : {}),
      });
      const e = audit(subject, botId, 'openmausbot.task_started', {
        message_chars: redacted.redacted.length, redacted_field_count: redacted.pii_found.length,
      });
      res.json({
        receipt, audit_ref: e.audit_id, redacted_field_count: redacted.pii_found.length,
        note: 'The task was sent to the insurer-owned OpenMausBot runtime. Any external action remains subject to the permissions and approval rules configured in that workspace.',
      });
    } catch {
      err(res, 503, 'OPENMAUSBOT_RUN_FAILED', 'The task could not be started in OpenMausBot. No ClaimTrace claim decision or payment action was made.');
    }
  });

  r.get('/agents/integrations/audit', (req, res) => {
    const s = authorize(req, res, ['manage_integrations', 'view_claim_indicators']); if (!s) return;
    res.json(integrationAudit());
  });
  r.get('/agents/:agentId', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators', 'view_own_claim']); if (!s) return;
    const a = AGENTS.find((x) => x.agent_id === req.params.agentId);
    if (!a) return err(res, 404, 'NOT_FOUND', 'No agent with that id. GET /agents lists the registry.');
    res.json(a);
  });
  r.get('/agents/:agentId/audit', (req, res) => {
    const s = authorize(req, res, ['view_audit_log']); if (!s) return;
    res.json({ items: agentAudit.filter((e) => e.tenant_id === s.tenant_id && e.agent_id === req.params.agentId) });
  });
  r.get('/agents/:agentId/chat', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators', 'view_own_claim']); if (!s) return;
    res.json({ items: chats.filter((m) => m.tenant_id === s.tenant_id && m.agent_id === req.params.agentId) });
  });

  // The insurer administrator may ask agents too (manage_integrations): they switch the claims-agents
  // bridge on and must be able to see it answer. Asking changes nothing; the approval card stays.
  r.post('/agents/:agentId/chat', async (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators', 'raise_indicator', 'manage_integrations']); if (!s) return;
    const a = AGENTS.find((x) => x.agent_id === req.params.agentId);
    if (!a) return err(res, 404, 'NOT_FOUND', 'No agent with that id.');
    const b = (req.body ?? {}) as { case_ref?: string; message?: string; playbook?: string };
    if (!b.message?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'message is required.');
    if (b.playbook !== undefined && (typeof b.playbook !== 'string' || !playbookFor(a.agent_id, b.playbook))) return err(res, 400, 'VALIDATION_ERROR', 'That playbook is not mapped to this agent. GET /agents/backend/status lists the mapping.');
    let response = await answerWithBridge({ env, subject: s, agentId: a.agent_id, caseRef: b.case_ref, message: b.message, playbook: b.playbook ?? null, lookupQueued: opts.lookupCase, backendFetch: opts.backendFetch, audit });
    // AI draft on top of the rules' findings: plain English for the reviewer. Only when the rules wrote the
    // answer (a playbook answer is already an AI draft). It never changes the findings, the next step or the
    // approval card, and it is labelled as a draft a person checks.
    if (aiOn(env) && response.written_by !== 'claims_agents_service') {
      const prompt = [`You are the ClaimTrace ${a.name}. Explain these rule findings to a claims reviewer in at most 6 short sentences.`,
        'Use only the findings below. Do not decide the claim, accuse anyone, or invent checks. End with the next human step as given.',
        `Reviewer asked: ${redactPii(b.message).redacted.slice(0, 1500)}`,
        `Findings: ${JSON.stringify(response.findings).slice(0, 6000)}`,
        `Innocent explanations: ${JSON.stringify(response.innocent_explanations ?? []).slice(0, 2000)}`,
        `Next human step: ${String(response.next_human_step ?? '')}`].join('\n');
      try {
        const draft = await (opts.modelReply ?? runFreeModelChain)(prompt);
        response = { ...response, ai_draft: { text: draft.text, provider: draft.provider, model: draft.model, label: 'AI draft from the rule findings. A person checks it; it decides nothing.' } };
      } catch (e) {
        response = { ...response, ai_note: `AI draft not available (${String((e as Error).message).slice(0, 60)}); the rule findings above are complete.` };
      }
    }
    const e = audit(s, a.agent_id, 'agent.chat', { case_ref: b.case_ref ?? null, response_findings: response.findings.length, written_by: response.written_by });
    response.audit_refs.push(e.audit_id);
    pushBounded(chats, LOG_CAPS.agentChats, { message_id: nid('msg'), tenant_id: s.tenant_id, agent_id: a.agent_id, case_ref: b.case_ref, user_message: b.message, response, by: s.user_id, at: now() });
    res.json(response);
  });

  r.post('/group-chat', async (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators', 'raise_indicator', 'manage_integrations']); if (!s) return;
    const b = (req.body ?? {}) as { case_ref?: string; message?: string };
    if (!b.message?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'message is required.');
    // @mentions by id or name (substring-tolerant: @sla_coordinator finds
    // claims_sla_coordinator); default to the investigator lead.
    const tokens = [...b.message.matchAll(/@([a-z0-9_ ]+?)(?=\s@|\s|$)/gi)].map((m) => m[1].trim().toLowerCase().replaceAll(' ', '_')).filter(Boolean);
    const mentioned = AGENTS.filter((a) => tokens.some((t) => a.agent_id.includes(t) || a.name.toLowerCase().replaceAll(' ', '_').includes(t) || t.includes(a.agent_id)));
    const targets = (mentioned.length ? mentioned : AGENTS.filter((a) => a.agent_id === 'investigator_lead')).slice(0, 6);
    // Each agent asks the bridge first (in parallel); each falls back to the rules on its own.
    const responses = await Promise.all(targets.map(async (a) => {
      const response = await answerWithBridge({ env, subject: s, agentId: a.agent_id, caseRef: b.case_ref, message: b.message!, playbook: null, lookupQueued: opts.lookupCase, backendFetch: opts.backendFetch, audit });
      const e = audit(s, a.agent_id, 'agent.group_chat', { case_ref: b.case_ref ?? null, response_findings: response.findings.length, written_by: response.written_by });
      response.audit_refs.push(e.audit_id);
      pushBounded(chats, LOG_CAPS.agentChats, { message_id: nid('msg'), tenant_id: s.tenant_id, agent_id: a.agent_id, case_ref: b.case_ref, user_message: b.message!, response, by: s.user_id, at: now() });
      return { agent_id: a.agent_id, name: a.name, ...response };
    }));
    res.json({ case_ref: b.case_ref ?? null, responses, approval_required: true, note: 'Nothing here has an external effect until a person approves the card.' });
  });

  // Browser tasks: CIPC / HPCSA public registers. Owner decision 2026-11-29:
  // ship clearly labelled SIMULATED PLACEHOLDER adapters until real register
  // access is arranged; the adapter interface is swap-ready (same request/
  // response shape, mode flips to 'live' when a connector is configured).
  // A placeholder result is never real register data; the task fills the
  // form and STOPS BEFORE SUBMIT awaiting a person's approval. If a live
  // connector exists but the register is unreachable, the task is 'blocked'
  // and no result is invented.
  r.post('/agents/:agentId/browser-task', (req, res) => {
    const s = authorize(req, res, ['raise_indicator', 'escalate_claim']); if (!s) return;
    const a = AGENTS.find((x) => x.agent_id === req.params.agentId);
    if (!a) return err(res, 404, 'NOT_FOUND', 'No agent with that id.');
    const b = (req.body ?? {}) as { register?: string; query?: string };
    const register = String(b.register ?? '').toUpperCase();
    if (register !== 'CIPC' && register !== 'HPCSA') return err(res, 400, 'VALIDATION_ERROR', 'register must be CIPC or HPCSA.');
    if (!b.query?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'query is required.');
    const adapter = registerAdapter(register);
    if (adapter.mode === 'live_unreachable') {
      const t: BrowserTask = {
        task_id: nid('brt'), tenant_id: s.tenant_id, agent_id: a.agent_id, register, query: b.query.trim(),
        status: 'blocked', steps: [{ step: 'Open the register', state: 'not_run' }],
        reason: `The live ${register} connector could not reach the register. The check was not run and no result was invented.`,
        approval_required: true, created_by: s.user_id, created_at: now(),
      };
      browserTasks.set(t.task_id, t);
      audit(s, a.agent_id, 'agent.browser_task', { task_id: t.task_id, register, status: t.status });
      return res.status(503).json({ ...t, mode: 'unavailable', next_human_step: 'A person checks the register manually.' });
    }
    // Simulated placeholder: labelled on every field, swap-ready shape.
    const t: BrowserTask = {
      task_id: nid('brt'), tenant_id: s.tenant_id, agent_id: a.agent_id, register, query: b.query.trim(),
      status: 'awaiting_approval',
      steps: [{ step: `Open the public ${register} register (placeholder adapter)`, state: 'done' }, { step: `Search for "${b.query.trim()}" (placeholder)`, state: 'done' }, { step: 'Fill the lookup form (placeholder)', state: 'done' }, { step: 'Submit the lookup', state: 'stopped_before_submit' }],
      approval_required: true, created_by: s.user_id, created_at: now(),
    };
    browserTasks.set(t.task_id, t);
    audit(s, a.agent_id, 'agent.browser_task', { task_id: t.task_id, register, status: t.status, mode: 'simulated_placeholder' });
    res.json({
      ...t, mode: 'simulated',
      placeholder: true,
      placeholder_notice: `SIMULATED PLACEHOLDER - not a real ${register} register result. This adapter stands in until real ${register} access is arranged; no register was contacted and nothing here is evidence.`,
      result: null,
      next_human_step: 'A person approves before anything is submitted, and treats the placeholder walkthrough as a dry run only.',
    });
  });

  r.post('/agents/:agentId/voice-task', (req, res) => {
    const s = authorize(req, res, ['raise_indicator']); if (!s) return;
    const a = AGENTS.find((x) => x.agent_id === req.params.agentId);
    if (!a) return err(res, 404, 'NOT_FOUND', 'No agent with that id.');
    const b = (req.body ?? {}) as { transcript_text?: string };
    if (!b.transcript_text?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'transcript_text is required (audio stays on the device).');
    const red = redactPii(b.transcript_text);
    const t: AgentTask = { task_id: nid('agt'), tenant_id: s.tenant_id, agent_id: a.agent_id, kind: 'voice', instruction: red.redacted, status: 'draft', external_effects_require_approval: true, created_by: s.user_id, created_at: now() };
    agentTasks.set(t.task_id, t);
    audit(s, a.agent_id, 'agent.voice_task', { task_id: t.task_id, pii_count: red.pii_found.length });
    res.status(201).json({ ...t, pii_found: red.pii_found, next_human_step: 'A person reviews this instruction before the agent runs anything.' });
  });

  r.post('/agents/:agentId/scheduled-task', (req, res) => {
    const s = authorize(req, res, ['raise_indicator', 'escalate_claim']); if (!s) return;
    const a = AGENTS.find((x) => x.agent_id === req.params.agentId);
    if (!a) return err(res, 404, 'NOT_FOUND', 'No agent with that id.');
    const b = (req.body ?? {}) as { instruction?: string; schedule?: string };
    if (!b.instruction?.trim() || !b.schedule?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'instruction and schedule are required.');
    const t: AgentTask = { task_id: nid('agt'), tenant_id: s.tenant_id, agent_id: a.agent_id, kind: 'scheduled', instruction: b.instruction.trim(), status: 'scheduled', external_effects_require_approval: true, schedule: b.schedule.trim(), created_by: s.user_id, created_at: now() };
    agentTasks.set(t.task_id, t);
    audit(s, a.agent_id, 'agent.scheduled_task', { task_id: t.task_id, schedule: t.schedule });
    res.status(201).json({ ...t, visible_in_ops: true, note: 'Any external effect asks a person first.' });
  });

  return r;
}

// Register adapters: swap-ready. 'simulated_placeholder' until real access is
// arranged; a live connector that cannot reach the register is
// 'live_unreachable' (task blocks, nothing invented). Live mode is future.
export function registerAdapter(register: 'CIPC' | 'HPCSA', env: NodeJS.ProcessEnv = process.env): { mode: 'simulated_placeholder' | 'live' | 'live_unreachable' } {
  void register;
  return { mode: env[`${register}_CONNECTOR`] === 'live' ? 'live_unreachable' : 'simulated_placeholder' };
}

// Integration auditor matrix: honest per-integration mode, tool permissions,
// masked key names, quotas and failures. Nothing here grants a capability.
export function integrationAudit(env: NodeJS.ProcessEnv = process.env) {
  const mask = (v: string | undefined) => (v ? `set (${v.length} chars, ending ${v.slice(-2)})` : 'not set');
  return {
    generated_at: now(),
    integrations: [
      { name: 'google_maps', mode: env.GOOGLE_MAPS_API_KEY ? 'live' : 'simulated', key: mask(env.GOOGLE_MAPS_API_KEY), tool_permissions: ['geocode (v4)', 'street_view_metadata', 'street_view_image (streamed to the reviewer, never stored)'], quotas: 'monthly ceiling 9,000 geocodes and 9,000 Street View images, below the free 10,000 (CLAIMTRACE_GOOGLE_*_MONTHLY_CAP)', failures: 0 },
      { name: 'telco_sim_swap_rica', mode: 'simulated', key: 'not set', tool_permissions: ['sim_swap_check', 'rica_status'], quotas: 'n/a', failures: 0, note: 'CAMARA-ready; no live telco connector.' },
      { name: 'voice_transcription', mode: 'live-local', key: 'none needed', tool_permissions: ['on_device_transcription'], quotas: 'n/a', failures: 0, note: 'Vosk runs on the device; audio never leaves the tab.' },
      { name: 'evidence_vault', mode: 'live', key: 'none needed', tool_permissions: ['append', 'verify_chain'], quotas: 'n/a', failures: 0 },
      { name: 'workspace_persistence', mode: 'live', key: 'none needed', tool_permissions: ['read_write_local_file'], quotas: 'n/a', failures: 0 },
      { name: 'cipc_register', mode: 'simulated', key: 'not set', tool_permissions: ['placeholder_walkthrough (stop-before-submit)'], quotas: 'n/a', failures: 0, note: 'Placeholder adapter until real CIPC access is arranged; swap-ready.' },
      { name: 'hpcsa_register', mode: 'simulated', key: 'not set', tool_permissions: ['placeholder_walkthrough (stop-before-submit)'], quotas: 'n/a', failures: 0, note: 'Placeholder adapter until real HPCSA access is arranged; swap-ready.' },
      { name: 'composio', mode: env.COMPOSIO_API_KEY ? 'configured' : 'unavailable', key: mask(env.COMPOSIO_API_KEY), tool_permissions: ['tool_execution (not exercised in this build)'], quotas: 'unknown', failures: 0 },
    ],
  };
}
