// P2: POPIA view. Sample data only.
// One read model for: consent capture state, retention by record category,
// breach alerts (drafts; sending stays disabled), data-subject rights
// requests, and PII masking by role. Nothing here deletes or exports real
// personal information; rights requests are tracked work for people.

import express from 'express';
import { accessOf, canAccessObject, DEMO_ROLE_MAP, type Capability, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';
import { workspaceStore } from './workspaceApi';
import { readState, writeState, stateExists, quarantineState } from './stateDb';

// Retention by record category (per category, purpose-bound; never a blanket
// seven-year lock on everything).
const RETENTION: { category: string; retention: string; basis: string; on_expiry: string }[] = [
  { category: 'claim_records', retention: '5 years after the claim closes', basis: 'Policyholder Protection Rules record-keeping', on_expiry: 'A person reviews for deletion or restriction.' },
  { category: 'evidence_vault_entries', retention: 'life of the claim + 5 years', basis: 'Evidence integrity for dispute and ombud windows', on_expiry: 'Hash chain stays; payloads reviewed for deletion.' },
  { category: 'audit_events', retention: '5 years', basis: 'Accountability (POPIA s23 conditions)', on_expiry: 'A person reviews for deletion or anonymisation.' },
  { category: 'voice_transcripts', retention: 'redacted text only, life of the claim', basis: 'Raw audio is never stored; transcripts are redacted before preview', on_expiry: 'Deleted with the claim record.' },
  { category: 'consent_records', retention: 'life of the policy + 5 years', basis: 'Proof of consent', on_expiry: 'A person reviews for deletion or restriction.' },
  { category: 'notification_drafts', retention: '90 days', basis: 'Working records; sending is disabled', on_expiry: 'Auto-flagged for deletion review.' },
];

export type DsrType = 'access' | 'correction' | 'deletion' | 'objection';
interface DsrRequest {
  request_id: string; tenant_id: string; subject_ref: string; request_type: DsrType;
  detail: string; status: 'received' | 'in_progress' | 'completed' | 'rejected_with_reason';
  resolution?: { outcome: string; by: string; at: string };
  created_by: string; created_at: string;
  /** Respond by: 30 days (the PAIA s25 period POPIA s23 points to; the insurer's information officer confirms). */
  due_at?: string;
}
interface BreachAlert {
  alert_id: string; tenant_id: string; summary: string; severity: 'review' | 'priority_review';
  status: 'draft'; send_disabled: true; created_by: string; created_at: string;
  /** When the compromise was found. POPIA s22: notify as soon as reasonably possible; 72 hours is an illustrative internal target. */
  discovered_at?: string;
}

export const DSR_DAYS = 30;
export const BREACH_TARGET_HOURS = 72;
const DAY = 86_400_000;
/** Days left on a rights request (negative = overdue). Completed and rejected requests stop the clock. */
export function dsrClock(d: { created_at: string; due_at?: string; status: string }, at: Date) {
  const due = Date.parse(d.due_at ?? new Date(Date.parse(d.created_at) + DSR_DAYS * DAY).toISOString());
  const open = d.status === 'received' || d.status === 'in_progress';
  const left = Math.ceil((due - at.getTime()) / DAY);
  return { due_at: new Date(due).toISOString(), days_left: open ? left : null, overdue: open && left < 0 };
}
export function breachClock(a: { discovered_at?: string; created_at: string }, at: Date) {
  const hours = Math.floor((at.getTime() - Date.parse(a.discovered_at ?? a.created_at)) / 3_600_000);
  return { hours_since_discovery: hours, target_hours: BREACH_TARGET_HOURS, past_target: hours > BREACH_TARGET_HOURS };
}

// ---- persistence (write-through, same pattern as the agents API) ----
let persistFile: string | null = null;
export function initPopiaPersistence(file: string) {
  persistFile = file;
  if (!stateExists(file)) return;
  try {
    const snap = JSON.parse(readState(file) ?? '') as { version: 1; seq: number; dsr: DsrRequest[]; breach: BreachAlert[] };
    if (snap.version !== 1) throw new Error('bad snapshot');
    resetPopiaStore();
    for (const d of snap.dsr) dsrRequests.set(d.request_id, d);
    for (const a of snap.breach) breachAlerts.set(a.alert_id, a);
    seq = snap.seq;
  } catch (e) {
    quarantineState(file);
    console.error(`[popia] saved state at ${file} was unreadable and was quarantined: ${(e as Error).message}`);
  }
}
export function disablePopiaPersistence() { persistFile = null; }
function persist() { if (persistFile) writeState(persistFile, JSON.stringify({ version: 1, seq, dsr: [...dsrRequests.values()], breach: [...breachAlerts.values()] })); }

/** Records held about a subject in this organisation, for a person to review. Never exported or deleted automatically. */
function recordsFor(tenantId: string, ref: string) {
  const hits = [...workspaceStore.claims.values()].filter((c) => c.tenant_id === tenantId && [c.claim_id, c.policy_id, c.deceased_person_id, c.claimant_person_id].includes(ref));
  return hits.map((c) => ({ claim_id: c.claim_id, status: c.status, documents: c.documents.length, notes: c.notes.length, evidence_links: c.evidence_links.length, closed: Boolean(c.decided_at) }));
}

const dsrRequests = new Map<string, DsrRequest>();
const breachAlerts = new Map<string, BreachAlert>();
let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();
export function resetPopiaStore() { dsrRequests.clear(); breachAlerts.clear(); seq = 0; }

// Fields a role may see in full. Everything else renders masked.
const CLEAR_TEXT_BY_ROLE: Partial<Record<SpecRole, string[]>> = {
  claims_manager: ['claim_id', 'status', 'amounts', 'dates'],
  investigator: ['claim_id', 'status', 'amounts', 'dates', 'indicators'],
  compliance: ['claim_id', 'status', 'amounts', 'dates', 'indicators', 'audit'],
  finance: ['claim_id', 'amounts'],
  executive: ['claim_id', 'amounts', 'dates'],
  agent: ['claim_id', 'status'],
  beneficiary: ['claim_id', 'status'],
};
const SENSITIVE_FIELDS = ['sa_id_number', 'phone', 'bank_account', 'email', 'full_address'];

export function maskingForRole(role: SpecRole) {
  const clear = CLEAR_TEXT_BY_ROLE[role] ?? ['claim_id', 'status'];
  return { role, visible_in_clear: clear, always_masked: SENSITIVE_FIELDS, rule: 'Sensitive personal fields render masked ([SA ID], [phone], [bank account], [email], [address]) unless a person opens them with a reason, which is audited.' };
}

export function popiaRoutes(): express.Router {
  const r = express.Router();
  r.use((req, res, next) => { res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${Date.now()}`)); next(); });
  r.use((req, res, next) => {
    if (req.method === 'GET') return next();
    if (!String(req.headers['idempotency-key'] ?? '')) return err(res, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'Mutating calls need an Idempotency-Key header.');
    res.on('finish', () => { if (res.statusCode < 400) persist(); });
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
      // These responses contain case details, not limited/summary projections.
      if (accessOf(s.role, cap) === 'yes' && canAccessObject(s.role, cap, { tenant_id: s.tenant_id }, { tenant_id: s.tenant_id })) return s;
    }
    err(res, 403, 'FORBIDDEN', 'Your role cannot use the POPIA view.');
    return null;
  }

  r.get('/popia/view', (req, res) => {
    // Tenant-wide administrative read model: own-claim access is insufficient.
    // Subject/portfolio scoping for authorised reviewers remains a separate gate.
    const s = authorize(req, res, ['view_claim_indicators', 'manage_users']); if (!s) return;
    const claims = [...workspaceStore.claims.values()].filter((c) => c.tenant_id === s.tenant_id);
    const withConsent = claims.filter((c) => c.consent_ids.length).length;
    res.json({
      consent: { claims_total: claims.length, claims_with_consent: withConsent, coverage_note: 'A claim without consent is a data gap, never a pass.' },
      retention_by_category: RETENTION,
      breach_alerts: [...breachAlerts.values()].filter((a) => a.tenant_id === s.tenant_id),
      data_subject_requests: [...dsrRequests.values()].filter((d) => d.tenant_id === s.tenant_id),
      pii_masking: maskingForRole(s.role),
    });
  });

  r.get('/popia/masking', (req, res) => {
    const s = authorize(req, res, ['view_own_claim']); if (!s) return;
    res.json(maskingForRole(s.role));
  });

  r.post('/popia/requests', (req, res) => {
    const s = authorize(req, res, ['view_own_claim', 'submit_claim']); if (!s) return;
    const b = (req.body ?? {}) as { subject_ref?: string; request_type?: DsrType; detail?: string };
    if (!b.subject_ref?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'subject_ref is required (a claim, policy or person reference).');
    if (!b.request_type || !['access', 'correction', 'deletion', 'objection'].includes(b.request_type)) {
      return err(res, 400, 'VALIDATION_ERROR', 'request_type must be access, correction, deletion or objection.');
    }
    const created = now();
    const d: DsrRequest = { request_id: nid('dsr'), tenant_id: s.tenant_id, subject_ref: b.subject_ref.trim(), request_type: b.request_type, detail: String(b.detail ?? ''), status: 'received', created_by: s.user_id, created_at: created, due_at: new Date(Date.parse(created) + DSR_DAYS * DAY).toISOString() };
    dsrRequests.set(d.request_id, d);
    const records = recordsFor(s.tenant_id, d.subject_ref);
    // Deletion is limited by retention: an open claim, or one inside its retention period, is restricted, not deleted.
    const deletion = d.request_type === 'deletion' ? { can_delete_now: records.length > 0 && records.every((x) => x.closed) ? 'only after the retention period for closed claims (5 years); restrict use until then' : records.length ? 'no: at least one claim is open; restrict use and note the request' : 'nothing held under this reference' } : undefined;
    res.status(201).json({ ...d, ...dsrClock(d, new Date()), records_found: records, ...(deletion ? { deletion } : {}), next_human_step: 'A person verifies the requester and works the request within the POPIA window. Nothing is exported or deleted automatically.' });
  });

  r.get('/popia/requests', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    const at = new Date();
    const items = [...dsrRequests.values()].filter((d) => d.tenant_id === s.tenant_id).map((d) => ({ ...d, ...dsrClock(d, at) }));
    const alerts = [...breachAlerts.values()].filter((a) => a.tenant_id === s.tenant_id).map((a) => ({ ...a, ...breachClock(a, at) }));
    res.json({ items, overdue: items.filter((d) => d.overdue).length, breach_alerts: alerts });
  });

  r.post('/popia/requests/:requestId/resolution', (req, res) => {
    const s = authorize(req, res, ['manage_users', 'escalate_claim']); if (!s) return;
    const d = dsrRequests.get(String(req.params.requestId));
    if (!d || d.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Rights request not found.');
    const b = (req.body ?? {}) as { status?: DsrRequest['status']; outcome?: string };
    if (!b.status || !['in_progress', 'completed', 'rejected_with_reason'].includes(b.status)) {
      return err(res, 400, 'VALIDATION_ERROR', 'status must be in_progress, completed or rejected_with_reason.');
    }
    if (!b.outcome?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'An outcome reason is required.');
    d.status = b.status;
    d.resolution = { outcome: b.outcome.trim(), by: s.user_id, at: now() };
    res.json(d);
  });

  r.post('/popia/breach-alerts', (req, res) => {
    const s = authorize(req, res, ['escalate_claim', 'manage_users']); if (!s) return;
    const b = (req.body ?? {}) as { summary?: string; severity?: 'review' | 'priority_review'; discovered_at?: string };
    if (!b.summary?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'summary is required.');
    const created = now();
    const found = typeof b.discovered_at === 'string' && Number.isFinite(Date.parse(b.discovered_at)) && Date.parse(b.discovered_at) <= Date.parse(created) ? new Date(b.discovered_at).toISOString() : created;
    const a: BreachAlert = { alert_id: nid('bra'), tenant_id: s.tenant_id, summary: b.summary.trim(), severity: b.severity ?? 'review', status: 'draft', send_disabled: true, created_by: s.user_id, created_at: created, discovered_at: found };
    breachAlerts.set(a.alert_id, a);
    res.status(201).json({ ...a, ...breachClock(a, new Date()), next_human_step: 'A person assesses the alert. Notification to the Information Regulator or data subjects is a human decision; nothing is sent.' });
  });

  return r;
}
