// P2: POPIA view. Sample data only.
// One read model for: consent capture state, retention by record category,
// breach alerts (drafts; sending stays disabled), data-subject rights
// requests, and PII masking by role. Nothing here deletes or exports real
// personal information; rights requests are tracked work for people.

import express from 'express';
import { accessOf, canAccessObject, DEMO_ROLE_MAP, type Capability, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';
import { workspaceStore } from './workspaceApi';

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
}
interface BreachAlert {
  alert_id: string; tenant_id: string; summary: string; severity: 'review' | 'priority_review';
  status: 'draft'; send_disabled: true; created_by: string; created_at: string;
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
    const d: DsrRequest = { request_id: nid('dsr'), tenant_id: s.tenant_id, subject_ref: b.subject_ref.trim(), request_type: b.request_type, detail: String(b.detail ?? ''), status: 'received', created_by: s.user_id, created_at: now() };
    dsrRequests.set(d.request_id, d);
    res.status(201).json({ ...d, next_human_step: 'A person verifies the requester and works the request within the POPIA window. Nothing is exported or deleted automatically.' });
  });

  r.get('/popia/requests', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    res.json({ items: [...dsrRequests.values()].filter((d) => d.tenant_id === s.tenant_id) });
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
    const b = (req.body ?? {}) as { summary?: string; severity?: 'review' | 'priority_review' };
    if (!b.summary?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'summary is required.');
    const a: BreachAlert = { alert_id: nid('bra'), tenant_id: s.tenant_id, summary: b.summary.trim(), severity: b.severity ?? 'review', status: 'draft', send_disabled: true, created_by: s.user_id, created_at: now() };
    breachAlerts.set(a.alert_id, a);
    res.status(201).json({ ...a, next_human_step: 'A person assesses the alert. Notification to the Information Regulator or data subjects is a human decision; nothing is sent.' });
  });

  return r;
}
