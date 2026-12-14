// Work analytics for one insurer: what its people did in ClaimTrace over the last
// 7, 30 or 90 days, counted from that insurer's own audit trail. Admin roles only.
//
// Privacy: counts only. No claim reference, name, free text or user id leaves this
// function; "people active" is a number, never a list. Computed on this server from
// the signed-in organisation's own store; no external analytics service.
import express from 'express';
import { authUserOf } from './auth';
import { slidingLimiter } from './slidingLimiter';

export type AuditRow = { action: string; actor_id?: string; created_at?: string; timestamp?: string; ts?: string };
export type ClaimRow = { claim_id: string; status?: string; submitted_at?: string };

/** Activity groups. Order matters: the first match wins. Anything else counts as "other". */
export const ACTIVITY_GROUPS: ReadonlyArray<{ id: string; label: string; match: RegExp }> = [
  { id: 'claims_uploaded', label: 'Claim files uploaded', match: /^UPLOAD_STORED/ },
  { id: 'human_decisions', label: 'Decisions recorded by a person', match: /^(HUMAN_DECISION_RECORDED|LEDGER_ENTRY_VERIFIED|STAKEHOLDER_DIGITAL_SIGNATURE_APPLIED|ANOMALY_ALERT_ACKNOWLEDGED)/ },
  { id: 'ai_drafts', label: 'AI drafts for human review', match: /^(LOCAL_SDK_DRAFT_AUDIT|AI_|CLAIM_AGENT_ANALYSIS_RUN|CLAIMS_AGENTS_BRIDGE_CALL|CLAIM_VIDEO_SUMMARY_GENERATED)/ },
  { id: 'evidence', label: 'Evidence added or read', match: /^EVIDENCE_/ },
  { id: 'exports', label: 'Reports and exports', match: /_EXPORTED$/ },
  { id: 'access_refused', label: 'Actions refused by role rules', match: /^RBAC_DENIED/ },
];
export const ALLOWED_DAYS = [7, 30, 90] as const;
const ADMIN_ROLES = new Set(['insurer_admin', 'compliance', 'executive', 'claims_manager']);

const when = (r: AuditRow): number => Date.parse(String(r.created_at ?? r.timestamp ?? r.ts ?? ''));

export function activitySummary(audit: readonly AuditRow[], claims: readonly ClaimRow[], now: Date, days: number) {
  const end = now.getTime();
  const start = end - days * 86400000;
  const inWindow = audit.filter((r) => { const t = when(r); return Number.isFinite(t) && t >= start && t <= end; });
  const counts = new Map<string, number>(ACTIVITY_GROUPS.map((g) => [g.id, 0]));
  let other = 0;
  const perDay = new Map<string, number>();
  const people = new Set<string>();
  for (const r of inWindow) {
    const g = ACTIVITY_GROUPS.find((x) => x.match.test(String(r.action ?? '')));
    if (g) counts.set(g.id, (counts.get(g.id) ?? 0) + 1); else other += 1;
    const day = new Date(when(r)).toISOString().slice(0, 10);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    if (r.actor_id && !/^(system|seed|visitor)/i.test(r.actor_id)) people.add(r.actor_id);
  }
  const added = claims.filter((c) => { const t = Date.parse(String(c.submitted_at ?? '')); return Number.isFinite(t) && t >= start && t <= end; }).length;
  return {
    window_days: days,
    from: new Date(start).toISOString(),
    to: now.toISOString(),
    claims_in_queue: claims.length,
    claims_added_in_window: added,
    people_active: people.size,
    activity: [...ACTIVITY_GROUPS.map((g) => ({ id: g.id, label: g.label, count: counts.get(g.id) ?? 0 })), { id: 'other', label: 'Other recorded actions', count: other }],
    daily: [...perDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, total]) => ({ day, total })),
    total_actions: inWindow.length,
    privacy: 'Counts from your organisation\'s own audit trail only. No claim references, names, free text or user identifiers. Computed on this server; no external analytics service.',
  };
}

/** GET /activity?days=7|30|90 for the signed-in organisation. */
export function activityAnalyticsRoutes(deps: { snapshot: () => { audit_log: AuditRow[]; claims_preview: ClaimRow[] }; now?: () => Date }) {
  const r = express.Router();
  const limiter = slidingLimiter({ max: 30, windowMs: 60_000, maxKeys: 5000 });
  r.get('/activity', (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const auth = authUserOf(req);
    if (!auth || auth.via !== 'token') return res.status(401).json({ error: 'Sign in to see your organisation\'s activity.', code: 'SIGN_IN_REQUIRED' });
    if (!limiter.allow(`${auth.user.tenant_id}:${auth.user.user_id}`)) return res.status(429).json({ error: 'Too many requests. Try again in a minute.', code: 'RATE_LIMITED' });
    if (!ADMIN_ROLES.has(String(auth.user.role))) return res.status(403).json({ error: 'Administrators, compliance, executives and claims managers see activity analytics.', code: 'ROLE_NOT_ALLOWED' });
    const days = Number(req.query.days ?? 30);
    if (!(ALLOWED_DAYS as readonly number[]).includes(days)) return res.status(400).json({ error: 'days must be 7, 30 or 90.', code: 'VALIDATION_ERROR' });
    const snap = deps.snapshot();
    res.json(activitySummary(snap.audit_log ?? [], snap.claims_preview ?? [], (deps.now ?? (() => new Date()))(), days));
  });
  return r;
}
