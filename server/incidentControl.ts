// Kill switch + incident log, executing docs/false-flag-incident-response.md
// (Thabiso's spec 1 section 3). The kill switch disables a rule, model, agent or
// integration; the incident log records the response workflow steps with
// hash-chained entries. Notifications are recorded, never sent (no external contact).
// Saved state (16 Dec 2026 staging rehearsal): switches, incidents and the audit chain are
// saved after every change (initIncidentPersistence; a PostgreSQL app_state row on an insurer
// server), so a restart or deploy never quietly re-enables a rule someone switched off.

import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { accessOf, DEMO_ROLE_MAP, type Access, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';
import { RULE_IDS } from '../src/lib/engine/collisionRules';
import { LOG_CAPS, pushBounded } from './boundedLog';
import { quarantineState, readState, stateExists, writeState } from './stateDb';

type Severity = 'S1' | 'S2' | 'S3' | 'S4';
type KillTargetType = 'rule' | 'model' | 'agent' | 'integration';
interface KillSwitch { tenant_id: string; target_type: KillTargetType; target_id: string; disabled: boolean; disabled_by?: string; reason?: string; incident_id?: string; disabled_at?: string; history: { at: string; by: string; action: 'disabled' | 're_enabled'; reason?: string }[] }
interface Incident {
  incident_id: string; tenant_id: string; severity: Severity; trigger: string; status: 'open' | 'mitigating' | 'resolved' | 'closed';
  affected_claim_ids: string[]; affected_target?: { type: KillTargetType; id: string };
  steps: { step: string; at: string; by: string; notes?: string }[];
  notifications: { to_role: string; at: string; dispatched: false }[];
  root_cause?: string; correction?: string; created_at: string; closed_at?: string;
}
export interface AuditEntry { seq: number; at: string; tenant_id: string; actor: string; action: string; details: Record<string, unknown>; prev_hash: string; hash: string }

// Keyed per organisation: `${tenant_id}:${target_type}:${target_id}`. One insurer's switch never
// affects, or is visible to, another insurer (Phase 2 F-01/F-02).
const switches = new Map<string, KillSwitch>();
const switchKey = (tenant: string, type: string, id: string) => `${tenant}:${type}:${id}`;
const incidents = new Map<string, Incident>();
const auditLog: AuditEntry[] = [];
let auditSeq = 0; // numbering keeps counting when the oldest entries are dropped
let auditCap: number = LOG_CAPS.incidentAudit;
/** Test hook: a smaller cap so a test can pass it quickly. */
export function setIncidentAuditCapForTest(n?: number): void { auditCap = n ?? LOG_CAPS.incidentAudit; }
let seq = 0;
const now = () => new Date().toISOString();
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export const SEVERITY_RESPONSE_HOURS: Record<Severity, number> = { S1: 1, S2: 4, S3: 24, S4: 72 };
export const WORKFLOW_STEPS = ['detect', 'classify_severity', 'freeze_automated_action', 'preserve_evidence', 'assess_claimant_impact', 'correct_claim_status', 'notify_claimant_if_affected', 'root_cause_analysis', 'correct_rule_model_or_data', 'test_fix', 'resume_workflow', 'report_and_close'];

// One hash chain for the whole process (so a removed entry is detectable), but every entry names its
// organisation and each organisation only ever reads its own entries (Phase 2 F-03).
const entryHash = (e: AuditEntry) => sha(JSON.stringify([e.prev_hash, e.seq, e.at, e.tenant_id, e.actor, e.action, e.details]));
/** True when every entry links to the one before it and its hash matches its content. Once the
 *  oldest entries are dropped (memory cap), the chain is checked from the first kept entry, whose
 *  number must then be above 1. */
export function incidentChainValid(log: readonly AuditEntry[]): boolean {
  if (!log.length) return true;
  if (log[0].prev_hash === 'GENESIS' ? log[0].seq !== 1 : log[0].seq <= 1) return false;
  let prev = log[0].prev_hash;
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (e.prev_hash !== prev || e.hash !== entryHash(e)) return false;
    if (i > 0 && e.seq !== log[i - 1].seq + 1) return false;
    prev = e.hash;
  }
  return true;
}
/** Test hook: a copy of the whole chain, every organisation. */
export const incidentAuditForTest = (): AuditEntry[] => auditLog.map((e) => ({ ...e }));
function audit(tenant_id: string, actor: string, action: string, details: Record<string, unknown>) {
  const prev = auditLog[auditLog.length - 1];
  const prev_hash = prev ? prev.hash : 'GENESIS';
  const e: AuditEntry = { seq: ++auditSeq, at: now(), tenant_id, actor, action, details, prev_hash, hash: '' };
  e.hash = entryHash(e);
  pushBounded(auditLog, auditCap, e);
}

const KNOWN_ROLES: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
/**
 * Who is operating the incident controls. A verified sign-in always wins. The demo
 * headers (x-nahashield-demo-role / x-tenant-id) are honoured ONLY when the factory
 * was mounted with allowDemoHeaders (sample/demo mode, wired in server.ts); mounted
 * bare, an unauthenticated caller gets null and the routes answer 401 — a future
 * mount can never silently inherit demo trust (Prompt 1 NEW-01).
 */
function subjectOf(req: express.Request, allowDemoHeaders: boolean): { role: SpecRole; tenant_id: string; user_id: string } | null {
  const auth = authUserOf(req);
  if (auth) return { role: auth.user.role as SpecRole, tenant_id: auth.user.tenant_id, user_id: auth.user.user_id };
  if (!allowDemoHeaders) return null;
  const demoHeader = String(req.headers['x-nahashield-demo-role'] ?? '');
  const role = (DEMO_ROLE_MAP[demoHeader] ?? demoHeader) as SpecRole;
  return { role: KNOWN_ROLES.includes(role) ? role : 'compliance', tenant_id: String(req.headers['x-tenant-id'] ?? 'ten_demo'), user_id: 'usr_demo' };
}

// The engine and APIs consult this before acting on a rule/model/integration.
export function isDisabled(target_type: KillTargetType, target_id: string, tenant_id: string): boolean {
  return switches.get(switchKey(tenant_id, target_type, target_id))?.disabled === true;
}

// Where the switch is actually enforced today. The reply names this so nobody is told a target is
// stopped when no engine checks it (Phase 2 F-04).
export const ENFORCED_TARGETS = `Collision rules: rule ids ${RULE_IDS.map((r) => `collision-${r}`).join(', ')}, or collision-rules for all of them.`;
const enforced = (type: string, id: string) => type === 'rule' && (id === 'collision-rules' || RULE_IDS.some((r) => id === `collision-${r}`));
const switchMessage = (type: string, id: string) => enforced(type, id)
  ? `${type} ${id} is disabled. The collision rules skip it until a human re-enables it.`
  : `${type} ${id} is recorded as disabled, but no ClaimTrace engine checks this id yet, so nothing has been stopped automatically. Stop it by hand. Enforced today: ${ENFORCED_TARGETS}`;

let persistFile: string | null = null;
interface IncidentSnapshot { version: 1; seq: number; auditSeq: number; switches: KillSwitch[]; incidents: Incident[]; audit: AuditEntry[] }
/** Load the saved state (if any) and save after every change from now on. */
export function initIncidentPersistence(file: string): void {
  persistFile = file;
  if (!stateExists(file)) return;
  try {
    const snap = JSON.parse(readState(file) ?? '') as IncidentSnapshot;
    if (snap.version !== 1 || !Array.isArray(snap.switches) || !Array.isArray(snap.incidents) || !Array.isArray(snap.audit)) throw new Error('bad snapshot');
    if (!incidentChainValid(snap.audit)) throw new Error('audit chain does not verify');
    resetIncidentStore();
    for (const k of snap.switches) switches.set(switchKey(k.tenant_id, k.target_type, k.target_id), k);
    for (const i of snap.incidents) incidents.set(i.incident_id, i);
    pushBounded(auditLog, auditCap, ...snap.audit);
    seq = snap.seq; auditSeq = snap.auditSeq;
  } catch (e) {
    quarantineState(file);
    console.error(`[incidents] saved state at ${file} was unreadable and was quarantined: ${(e as Error).message}`);
  }
}
export function disableIncidentPersistence(): void { persistFile = null; }
function persist(): void {
  if (persistFile) writeState(persistFile, JSON.stringify({ version: 1, seq, auditSeq, switches: [...switches.values()], incidents: [...incidents.values()], audit: auditLog } satisfies IncidentSnapshot));
}

export function incidentControlRoutes(opts: { allowDemoHeaders?: boolean } = {}): express.Router {
  const allowDemoHeaders = opts.allowDemoHeaders === true;
  const r = express.Router();
  // Every change is saved once its reply has gone out (unchanged state is not rewritten).
  r.use((req, res, next) => { if (req.method !== 'GET' && req.method !== 'HEAD') res.on('finish', persist); next(); });
  r.use((req, res, next) => { res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${randomUUID()}`)); next(); });

  const needKillSwitchRight = (req: express.Request, res: express.Response): { role: SpecRole; tenant_id: string; user_id: string } | null => {
    const s = subjectOf(req, allowDemoHeaders);
    if (!s) { res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Sign in to use the incident controls.' } }); return null; }
    if (accessOf(s.role, 'kill_switch') === 'no') { res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only compliance or an insurer administrator can operate the kill switch.' } }); return null; }
    return s;
  };

  // Disable a rule, model, agent or integration immediately (S1 first action).
  r.post('/kill-switch/:type/:id/disable', (req, res) => {
    const s = needKillSwitchRight(req, res); if (!s) return;
    const type = String(req.params.type) as KillTargetType;
    if (!['rule', 'model', 'agent', 'integration'].includes(type)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'type must be rule, model, agent or integration.' } });
    const incidentId = req.body?.incident_id === undefined ? undefined : String(req.body.incident_id);
    if (incidentId !== undefined) {
      const inc = incidents.get(incidentId);
      if (!inc || inc.tenant_id !== s.tenant_id) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Incident not found.' } });
    }
    const key = switchKey(s.tenant_id, type, String(req.params.id));
    const ks = switches.get(key) ?? { tenant_id: s.tenant_id, target_type: type, target_id: String(req.params.id), disabled: false, history: [] };
    ks.disabled = true;
    ks.disabled_by = s.user_id;
    ks.reason = req.body?.reason;
    ks.incident_id = incidentId;
    ks.disabled_at = now();
    ks.history.push({ at: ks.disabled_at, by: s.user_id, action: 'disabled', reason: ks.reason });
    switches.set(key, ks);
    audit(s.tenant_id, s.user_id, 'kill_switch.disabled', { target_type: type, target_id: ks.target_id, reason: ks.reason ?? null, incident_id: ks.incident_id ?? null });
    res.json({ ...ks, enforced: enforced(type, ks.target_id), message: switchMessage(type, ks.target_id) });
  });

  // Re-enable only after the incident workflow records test_fix + resume_workflow.
  r.post('/kill-switch/:type/:id/enable', (req, res) => {
    const s = needKillSwitchRight(req, res); if (!s) return;
    const ks = switches.get(switchKey(s.tenant_id, String(req.params.type), String(req.params.id)));
    if (!ks || !ks.disabled) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No disabled target found under that id.' } });
    if (ks.incident_id) {
      const inc = incidents.get(ks.incident_id);
      const done = new Set(inc?.steps.map((st) => st.step) ?? []);
      if (!done.has('test_fix') || !done.has('resume_workflow')) {
        return res.status(422).json({ error: { code: 'BUSINESS_RULE_VIOLATION', message: 'The linked incident must record test_fix and resume_workflow before re-enabling. The response plan requires a tested fix first.' } });
      }
    }
    ks.disabled = false;
    ks.history.push({ at: now(), by: s.user_id, action: 're_enabled', reason: req.body?.reason });
    audit(s.tenant_id, s.user_id, 'kill_switch.re_enabled', { target_type: ks.target_type, target_id: ks.target_id });
    res.json(ks);
  });

  r.get('/kill-switch', (req, res) => {
    const s = needKillSwitchRight(req, res); if (!s) return;
    res.json({ items: [...switches.values()].filter((k) => k.tenant_id === s.tenant_id), enforced_targets: ENFORCED_TARGETS });
  });

  // Open an incident: classify severity, freeze the affected automation, start the workflow.
  r.post('/incidents', (req, res) => {
    const s = needKillSwitchRight(req, res); if (!s) return;
    const b = req.body ?? {};
    if (!b.severity || !['S1', 'S2', 'S3', 'S4'].includes(b.severity)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'severity must be S1, S2, S3 or S4.' } });
    if (!b.trigger) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'trigger is required.' } });
    if (b.affected_target !== undefined && (!['rule', 'model', 'agent', 'integration'].includes(b.affected_target?.type) || !b.affected_target?.id)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'affected_target needs type (rule, model, agent or integration) and id.' } });
    const inc: Incident = {
      incident_id: `inc_${(++seq).toString(36).padStart(8, '0')}`, tenant_id: s.tenant_id, severity: b.severity, trigger: String(b.trigger), status: 'open',
      affected_claim_ids: b.affected_claim_ids ?? [], affected_target: b.affected_target,
      steps: [
        { step: 'detect', at: now(), by: s.user_id, notes: b.trigger },
        { step: 'classify_severity', at: now(), by: s.user_id, notes: `${b.severity}: respond within ${SEVERITY_RESPONSE_HOURS[b.severity as Severity]} hour(s)` },
      ],
      notifications: [
        { to_role: 'incident_commander', at: now(), dispatched: false },
        { to_role: 'claims_owner', at: now(), dispatched: false },
      ],
      created_at: now(),
    };
    incidents.set(inc.incident_id, inc);
    audit(s.tenant_id, s.user_id, 'incident.opened', { incident_id: inc.incident_id, severity: inc.severity, trigger: inc.trigger });
    // Freeze the affected automated action (response workflow step 3).
    if (b.affected_target?.type && b.affected_target?.id) {
      const key = switchKey(s.tenant_id, String(b.affected_target.type), String(b.affected_target.id));
      const ks = switches.get(key) ?? { tenant_id: s.tenant_id, target_type: b.affected_target.type as KillTargetType, target_id: String(b.affected_target.id), disabled: false, history: [] };
      ks.disabled = true;
      ks.disabled_by = s.user_id;
      ks.incident_id = inc.incident_id;
      ks.disabled_at = now();
      ks.history.push({ at: ks.disabled_at, by: s.user_id, action: 'disabled', reason: `incident ${inc.incident_id}` });
      switches.set(key, ks);
      inc.steps.push({ step: 'freeze_automated_action', at: now(), by: s.user_id, notes: `${b.affected_target.type} ${b.affected_target.id} disabled` });
      audit(s.tenant_id, s.user_id, 'kill_switch.disabled', { target_type: b.affected_target.type, target_id: b.affected_target.id, incident_id: inc.incident_id });
    }
    res.status(201).json({ ...inc, response_due_within_hours: SEVERITY_RESPONSE_HOURS[inc.severity], note: 'Notifications are recorded for the on-call process; ClaimTrace never sends messages itself.' });
  });

  // Record a workflow step (preserve evidence, assess impact, correct, test, resume...).
  r.post('/incidents/:id/steps', (req, res) => {
    const s = needKillSwitchRight(req, res); if (!s) return;
    const inc = incidents.get(String(req.params.id));
    // F-09: another insurer's incident answers exactly like a missing one.
    if (!inc || inc.tenant_id !== s.tenant_id) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Incident not found.' } });
    const b = req.body ?? {};
    if (!b.step || !WORKFLOW_STEPS.includes(b.step)) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: `step must be one of: ${WORKFLOW_STEPS.join(', ')}` } });
    inc.steps.push({ step: String(b.step), at: now(), by: s.user_id, notes: b.notes });
    if (b.step === 'root_cause_analysis') inc.root_cause = b.notes;
    if (b.step === 'correct_rule_model_or_data') inc.correction = b.notes;
    if (b.step === 'report_and_close') { inc.status = 'closed'; inc.closed_at = now(); }
    else if (inc.status === 'open') inc.status = 'mitigating';
    audit(s.tenant_id, s.user_id, 'incident.step', { incident_id: inc.incident_id, step: b.step });
    res.json(inc);
  });

  r.get('/incidents', (req, res) => {
    const s = needKillSwitchRight(req, res); if (!s) return;
    res.json({ items: [...incidents.values()].filter((i) => i.tenant_id === s.tenant_id) });
  });

  r.get('/incidents/:id', (req, res) => {
    const s = needKillSwitchRight(req, res); if (!s) return;
    const inc = incidents.get(String(req.params.id));
    if (!inc || inc.tenant_id !== s.tenant_id) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Incident not found.' } });
    res.json(inc);
  });

  // Hash-chained incident + kill-switch audit trail.
  r.get('/incident-audit', (req, res) => {
    const s = needKillSwitchRight(req, res); if (!s) return;
    const valid = incidentChainValid(auditLog);
    // The chain is checked across every organisation's entries; only this organisation's are returned.
    res.json({ chain_valid: valid, entries: auditLog.filter((e) => e.tenant_id === s.tenant_id) });
  });

  return r;
}

export function resetIncidentStore() { switches.clear(); incidents.clear(); auditLog.length = 0; auditSeq = 0; seq = 0; }
