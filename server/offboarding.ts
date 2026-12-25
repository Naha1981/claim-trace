/** A deliberately projected review archive, never a database dump or deletion authority. */
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { personKey } from './userRateLimit';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { identityUserFromBearer, identityAuditForTenant } from './identity';
import type { AppStateSnapshot, NahaShieldStore } from './store';
import { claimRoutingState } from './claimRouting';

import { LEGACY_AUDIT_NOTICE, RETENTION_NOTICE } from '../src/lib/privacy/retention';
const ref = (v: unknown): string | null => typeof v === 'string' && v ? 'ref_' + createHash('sha256').update(v).digest('hex').slice(0,32) : null;
const date = (input: unknown) => { const v = input instanceof Date ? input.toISOString() : input; return typeof v === 'string' && /^\d{4}-\d\d-\d\dT[\d:.+-]+Z?$/.test(v) && Number.isFinite(Date.parse(v)) ? v : null; };
const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null;
const bool = (v: unknown) => typeof v === 'boolean' ? v : null;
const label = (v: unknown) => typeof v === 'string' && /^[a-zA-Z][a-zA-Z_. -]{0,70}$/.test(v) ? v : '[omitted]';
type Row = Record<string, unknown>;
const auditRow = (a: Row) => ({ id: ref(a.audit_id), actor: ref(a.actor_id), role: label(a.actor_role), action: label(a.action), object: ref(a.object_id), at: date(a.created_at ?? a.at) });

export function tenantReviewArchive(tenant: string, snapshot: AppStateSnapshot, routing: ReturnType<typeof claimRoutingState>, identityAudit: Row[], coreAudit: Row[] = snapshot.audit_log as unknown as Row[]) {
  const ws = snapshot.org_id;
  // Even trusted repositories are checked again before projecting rows. No spreading source objects.
  const inOrg = (a: { org_id?: string }) => a.org_id === ws;
  const claims = snapshot.claims_preview.map(c => ({ id: ref(c.claim_id), policy: ref(c.policy_ref), submitted_at: date(c.submitted_at), amount: number(c.claim_amount), status: label(c.status), sample: bool(c.sample_book) }));
  const data = {
    claims,
    routing: {
      assessments: routing.assessments.filter(a => a.workspace_id === ws).map(a => ({ id: ref(a.assessment_id), claim: ref(a.claim_ref), at: date(a.assessed_at), route: label(a.recommended_route) })),
      reviews: routing.reviews.filter(a => a.workspace_id === ws).map(a => ({ id: ref(a.review_id), claim: ref(a.claim_ref), status: label(a.status), created_at: date(a.created_at), deadline_at: date(a.deadline_at), amount_cents: number(a.amount_cents) })),
      payments: routing.payments.filter(a => a.workspace_id === ws).map(a => ({ claim: ref(a.claim_ref), paid_at: date(a.paid_at), amount_paid_cents: number(a.amount_paid_cents) })),
    },
    decisions: snapshot.decisions.filter(inOrg).map(d => ({ id: ref(d.decision_id), target: ref(d.target_ref), type: label(d.target_type), action: label(d.selected_action), reviewer: ref(d.reviewer_id), role: label(d.reviewer_role), at: date(d.decided_at) })),
    evidence_metadata: snapshot.evidence_items.filter(inOrg).map(e => ({ id: ref(e.evidence_id), claim: ref(e.case_ref), tag: label(e.evidence_tag), created_at: date(e.created_at), original_stored: bool(e.original_stored) })),
    savings_ledger: snapshot.ledger_entries.map(e => ({ id: ref(e.entry_id), claim: ref(e.case_ref), basis: label(e.basis), amount_at_stake: number(e.amount_at_stake), human_confirmed: bool(e.human_confirmed), bank_reconciled: bool(e.bank_reconciled), forensics_signoff: bool(e.forensics_signoff), finance_signoff: bool(e.finance_signoff) })),
    audit_trail: {
      operational: coreAudit.filter(a => a.org_id === ws).map(auditRow),
      identity: identityAudit.filter(a => a.tenant_id === tenant).map(auditRow),
      routing: routing.audit.filter(a => a.workspace_id === ws).map(a => auditRow(a as unknown as Row)),
    },
  };
  return {
    format: 'claimtrace-tenant-review-v1', generated_at: new Date().toISOString(), tenant: ref(tenant),
    manifest: {
      purpose: 'Secret-free pre-offboarding review archive. Not a restorable backup, legal clearance or permission to delete.',
      included: ['claims', 'routing', 'decisions', 'evidence_metadata', 'savings_ledger', 'audit_trail'],
      counts: { claims: claims.length, assessments: data.routing.assessments.length, reviews: data.routing.reviews.length, payments: data.routing.payments.length, decisions: data.decisions.length, evidence_metadata: data.evidence_metadata.length, savings_ledger: data.savings_ledger.length, operational_audit: data.audit_trail.operational.length, identity_audit: data.audit_trail.identity.length, routing_audit: data.audit_trail.routing.length },
      omitted: ['Passwords and password hashes', 'MFA secrets', 'Access, refresh and reset tokens', 'API keys and connection configuration', 'Personal profiles, raw names, emails and contact values', 'Free-text notes, document titles, raw audit details, rule evidence and source payloads', 'Original evidence files, content hashes and attachments', 'Other tenant data', 'Separate SQLite stores, reconciliation/party values, worker stores, backups and provider-side copies'],
      coverage: 'Allowlisted metadata projection only. The core audit_log table is read in full when used; workspace snapshots, including SQL-backed snapshots, may be bounded. Identity audit is complete in PostgreSQL, bounded on synthetic file hosts. Routing includes the current persisted workspace state. No cross-store atomic snapshot is claimed.',
      identifiers: 'Identifiers are replaced with stable pseudonymous references to preserve joins. Personal values and unrestricted text are omitted, not unmasked.',
      legal_notice: RETENTION_NOTICE, legacy_audit_notice: LEGACY_AUDIT_NOTICE,
      destructive_offboarding: 'blocked',
    }, data,
  };
}

export function offboardingRoutes(deps: { store: NahaShieldStore; workspace: () => string; workspaceForTenant: (tenant: string) => string }) {
  const r = express.Router();
  r.use((req, res, next) => {
    res.setHeader('Cache-Control','private, no-store'); res.setHeader('X-Content-Type-Options','nosniff');
    const user = identityUserFromBearer(req.headers.authorization);
    if (!user) return res.status(401).json({ error: 'Sign in with an organisation account first.' });
    if (user.role !== 'insurer_admin') return res.status(403).json({ error: 'Only an organisation administrator can export tenant data or review offboarding.' });
    if (deps.workspace() !== deps.workspaceForTenant(user.tenant_id)) return res.status(403).json({ error: 'The signed-in organisation does not match this workspace.' });
    res.locals.offboardingUser = user; next();
  });
  r.get('/export', rateLimit({ windowMs: 60_000, limit: 10, keyGenerator: personKey, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many export requests. Wait a minute before downloading again.' } }), async (_req, res) => {
    try {
      const user = res.locals.offboardingUser;
      const snap = deps.store.getSnapshot();
      if (snap.org_id !== deps.workspace()) return res.status(503).json({ error: 'The tenant workspace could not be verified. No archive was created.' });
      const archive = tenantReviewArchive(user.tenant_id, snap, claimRoutingState(deps.workspace()), await identityAuditForTenant(user.tenant_id) as unknown as Row[], await deps.store.auditForExport() as unknown as Row[]);
      await deps.store.logAudit({ actor_id: user.user_id, actor_role: 'compliance_dpo', action: 'TENANT_REVIEW_EXPORTED', object_type: 'organisation', object_id: snap.org_id, details: { format_version: 1 } });
      res.setHeader('Content-Disposition','attachment; filename="claimtrace-tenant-review.json.gz"');
      res.type('application/gzip').send(gzipSync(JSON.stringify(archive, null, 2)));
    } catch { res.status(503).json({ error: 'The tenant export could not be completed. No deletion is enabled. Try again after the database is checked.' }); }
  });
  r.all('/organisation', (_req,res) => res.status(409).json({ error: RETENTION_NOTICE }));
  return r;
}
