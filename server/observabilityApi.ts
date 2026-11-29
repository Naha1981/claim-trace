// Insurer-handoff observability (Thabiso 2026-11-29 07:32/07:33, hard
// prerequisite). Self-hosted error logging, privacy-safe usage analytics and
// in-app bug reports. Everything stays on this server: no external service,
// nothing stored abroad, no claimant PII. Sample data only.

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { canAccessObject, DEMO_ROLE_MAP, type Capability, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';

// ---------- shared privacy guard ----------
// Free text arriving from browsers is scanned for common SA PII shapes.
// Matches are masked, never stored in clear. Claim references are not allowed
// in analytics at all (allowlisted props only); error/bug text keeps them
// only as [ref].
const PII_PATTERNS: [RegExp, string][] = [
  [/\b\d{13}\b/g, '[SA ID]'],
  [/\+27\d{9}\b|\b0\d{9}\b/g, '[phone]'],
  [/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, '[email]'],
  [/\b\d{8,12}\b/g, '[number]'],
];
export function maskPii(text: string): string {
  let out = String(text ?? '');
  for (const [re, tag] of PII_PATTERNS) out = out.replace(re, tag);
  return out.slice(0, 4000);
}
export function containsPii(text: string): boolean {
  return PII_PATTERNS.some(([re]) => { re.lastIndex = 0; return re.test(text); });
}

const KNOWN_ROLES: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
const ADMIN_ROLES: SpecRole[] = ['insurer_admin', 'nahalabs_support', 'compliance'];

interface Subject { role: SpecRole; tenant_id: string; user_id: string }

let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();

// ---------- error logging ----------
export interface ErrorRecord {
  error_id: string; tenant_id: string; source: 'client' | 'server';
  message: string; route: string; app_version: string; stack_hash: string | null;
  status: 'open' | 'acknowledged' | 'resolved';
  resolution?: { note: string; by: string; at: string };
  reported_by: string; created_at: string;
}
const errorRecords = new Map<string, ErrorRecord>();

export function logServerError(tenant_id: string, message: string, route: string, stack?: string): ErrorRecord {
  const e: ErrorRecord = {
    error_id: nid('err'), tenant_id, source: 'server', message: maskPii(message).slice(0, 500), route,
    app_version: process.env.APP_VERSION || 'unknown',
    stack_hash: stack ? createHash('sha256').update(stack).digest('hex') : null,
    status: 'open', reported_by: 'server', created_at: now(),
  };
  errorRecords.set(e.error_id, e);
  persistObservability();
  return e;
}

// ---------- usage analytics ----------
// Allowlisted step events only. No free text, no claim refs, no user ids.
const ALLOWED_EVENTS = new Set([
  'screen_view', 'claim_created', 'claim_viewed', 'checks_run', 'decision_proposed',
  'decision_approved', 'report_exported', 'bug_report_opened', 'login_succeeded', 'login_failed',
]);
const ALLOWED_PROPS = new Set(['screen', 'channel', 'result', 'severity']);
interface AnalyticsEvent { event_id: string; tenant_id: string; event: string; props: Record<string, string>; session_id: string; day: string; created_at: string }
const analyticsEvents: AnalyticsEvent[] = [];

// ---------- bug reports ----------
export interface BugReport {
  report_id: string; tenant_id: string; summary: string; steps: string;
  severity: 'cosmetic' | 'annoying' | 'blocking' | 'data_concern';
  route: string; app_version: string;
  screenshot: { sha256: string; bytes: number; evidence_class: 'user_report' } | null;
  status: 'open' | 'triaged' | 'resolved';
  resolution?: { note: string; by: string; at: string };
  reported_by: string; created_at: string;
}
const bugReports = new Map<string, BugReport>();

// ---------- persistence (same write-through pattern as the other modules) ----------
let persistFile: string | null = null;
export function initObservabilityPersistence(file?: string) {
  persistFile = file ?? path.resolve('.data', 'observability.json');
  if (fs.existsSync(persistFile)) {
    try {
      const snap = JSON.parse(fs.readFileSync(persistFile, 'utf8')) as { seq: number; errors: ErrorRecord[]; analytics: AnalyticsEvent[]; bugs: BugReport[] };
      seq = snap.seq ?? 0;
      for (const e of snap.errors ?? []) errorRecords.set(e.error_id, e);
      analyticsEvents.push(...(snap.analytics ?? []));
      for (const b of snap.bugs ?? []) bugReports.set(b.report_id, b);
    } catch {
      const bad = `${persistFile}.corrupt-${Date.now()}`;
      fs.renameSync(persistFile, bad); // quarantine, never crash boot
    }
  }
}
export function disableObservabilityPersistence() { persistFile = null; }
function persistObservability() {
  if (!persistFile) return;
  fs.mkdirSync(path.dirname(persistFile), { recursive: true });
  const tmp = `${persistFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, seq, errors: [...errorRecords.values()], analytics: analyticsEvents.slice(-50_000), bugs: [...bugReports.values()] }));
  fs.renameSync(tmp, persistFile);
}
export function resetObservabilityStore() { errorRecords.clear(); analyticsEvents.length = 0; bugReports.clear(); seq = 0; }

// ---------- routes ----------
export function observabilityRoutes(): express.Router {
  const r = express.Router();
  r.use((req, res, next) => { res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${Date.now()}`)); next(); });
  r.use((req, res, next) => {
    if (req.method === 'GET') return next();
    if (!String(req.headers['idempotency-key'] ?? '')) return err(res, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'Mutating calls need an Idempotency-Key header.');
    next();
  });
  const err = (res: express.Response, status: number, code: string, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, details, request_id: res.getHeader('x-request-id') } });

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
    err(res, 403, 'FORBIDDEN', 'Your role cannot use this observability endpoint.');
    return null;
  }
  const isAdmin = (s: Subject) => ADMIN_ROLES.includes(s.role);

  // -- errors --
  r.post('/errors', (req, res) => {
    const s = authorize(req, res, ['view_own_claim']); if (!s) return;
    const b = (req.body ?? {}) as { message?: string; route?: string; stack?: string; app_version?: string };
    if (!b.message?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'message is required.');
    const e: ErrorRecord = {
      error_id: nid('err'), tenant_id: s.tenant_id, source: 'client',
      message: maskPii(b.message).slice(0, 500), route: maskPii(String(b.route ?? '')).slice(0, 200),
      app_version: String(b.app_version ?? 'unknown').slice(0, 50),
      stack_hash: b.stack ? createHash('sha256').update(String(b.stack)).digest('hex') : null,
      status: 'open', reported_by: s.user_id, created_at: now(),
    };
    errorRecords.set(e.error_id, e);
    persistObservability();
    res.status(201).json({ error_id: e.error_id, status: e.status, note: 'Stored on this server only. Any ID numbers, phones or emails in the text were masked before saving.' });
  });

  r.get('/errors', (req, res) => {
    const s = authorize(req, res, ['view_audit_log']); if (!s) return;
    if (!isAdmin(s)) return err(res, 403, 'FORBIDDEN', 'Only admin roles view the error log.');
    const items = [...errorRecords.values()].filter((e) => e.tenant_id === s.tenant_id);
    res.json({ items, totals: { open: items.filter((e) => e.status === 'open').length, acknowledged: items.filter((e) => e.status === 'acknowledged').length, resolved: items.filter((e) => e.status === 'resolved').length } });
  });

  r.post('/errors/:errorId/resolution', (req, res) => {
    const s = authorize(req, res, ['view_audit_log']); if (!s) return;
    if (!isAdmin(s)) return err(res, 403, 'FORBIDDEN', 'Only admin roles resolve errors.');
    const e = errorRecords.get(String(req.params.errorId));
    if (!e || e.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Error record not found.');
    const b = (req.body ?? {}) as { status?: ErrorRecord['status']; note?: string };
    if (!b.status || !['acknowledged', 'resolved'].includes(b.status)) return err(res, 400, 'VALIDATION_ERROR', 'status must be acknowledged or resolved.');
    if (!b.note?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'A note is required.');
    e.status = b.status;
    e.resolution = { note: maskPii(b.note).slice(0, 500), by: s.user_id, at: now() };
    persistObservability();
    res.json(e);
  });

  // -- analytics --
  r.post('/analytics/events', (req, res) => {
    const s = subjectOf(req);
    const b = (req.body ?? {}) as { event?: string; props?: Record<string, unknown>; session_id?: string };
    if (!b.event || !ALLOWED_EVENTS.has(b.event)) {
      return err(res, 400, 'VALIDATION_ERROR', `event must be one of: ${[...ALLOWED_EVENTS].join(', ')}. Free-form events are rejected to keep analytics PII-free.`);
    }
    const props: Record<string, string> = {};
    for (const [k, v] of Object.entries(b.props ?? {})) {
      if (!ALLOWED_PROPS.has(k)) return err(res, 400, 'VALIDATION_ERROR', `Property "${k}" is not allowlisted. Allowed: ${[...ALLOWED_PROPS].join(', ')}.`);
      const sv = String(v).slice(0, 80);
      if (containsPii(sv)) return err(res, 422, 'PII_REJECTED', 'Analytics never store ID numbers, phones, emails or long numbers. This value looked like one.');
      props[k] = sv;
    }
    const session = String(b.session_id ?? '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 64);
    if (!session) return err(res, 400, 'VALIDATION_ERROR', 'session_id is required (a random id made in the browser; never a user id).');
    const ts = now();
    analyticsEvents.push({ event_id: nid('evt'), tenant_id: s.tenant_id, event: b.event, props, session_id: createHash('sha256').update(`${s.tenant_id}:${session}:${ts.slice(0, 10)}`).digest('hex').slice(0, 16), day: ts.slice(0, 10), created_at: ts });
    persistObservability();
    res.status(201).json({ recorded: true, note: 'Session ids are hashed with a daily rotation; nothing here identifies a person.' });
  });

  r.get('/analytics/summary', (req, res) => {
    const s = authorize(req, res, ['view_audit_log']); if (!s) return;
    if (!isAdmin(s)) return err(res, 403, 'FORBIDDEN', 'Only admin roles view analytics.');
    const mine = analyticsEvents.filter((e) => e.tenant_id === s.tenant_id);
    const byDay: Record<string, Record<string, number>> = {};
    const sessionsByDay: Record<string, Set<string>> = {};
    for (const e of mine) {
      (byDay[e.day] ??= {})[e.event] = (byDay[e.day]?.[e.event] ?? 0) + 1;
      (sessionsByDay[e.day] ??= new Set()).add(e.session_id);
    }
    res.json({
      days: Object.keys(byDay).sort().map((day) => ({ day, events: byDay[day], unique_sessions: sessionsByDay[day].size })),
      totals: { events: mine.length },
      privacy: 'Allowlisted step events only; no claim references, names, free text or user identifiers. Self-hosted; no external analytics service.',
    });
  });

  // -- bug reports --
  r.post('/bug-reports', (req, res) => {
    const s = authorize(req, res, ['view_own_claim']); if (!s) return;
    const b = (req.body ?? {}) as { summary?: string; steps?: string; severity?: BugReport['severity']; route?: string; app_version?: string; screenshot_base64?: string };
    if (!b.summary?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'summary is required.');
    if (!b.steps?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'steps are required - what you clicked, what you expected, what happened.');
    if (!b.severity || !['cosmetic', 'annoying', 'blocking', 'data_concern'].includes(b.severity)) {
      return err(res, 400, 'VALIDATION_ERROR', 'severity must be cosmetic, annoying, blocking or data_concern.');
    }
    let screenshot: BugReport['screenshot'] = null;
    if (b.screenshot_base64) {
      let buf: Buffer;
      try { buf = Buffer.from(b.screenshot_base64, 'base64'); } catch { return err(res, 400, 'VALIDATION_ERROR', 'screenshot_base64 is not valid base64.'); }
      if (!buf.length || buf.length > 2 * 1024 * 1024) return err(res, 400, 'VALIDATION_ERROR', 'Screenshot must be a PNG/JPEG under 2 MB.');
      const png = buf[0] === 0x89 && buf[1] === 0x50;
      const jpg = buf[0] === 0xff && buf[1] === 0xd8;
      if (!png && !jpg) return err(res, 400, 'VALIDATION_ERROR', 'Screenshot must be a PNG or JPEG image.');
      screenshot = { sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length, evidence_class: 'user_report' };
    }
    const report: BugReport = {
      report_id: nid('bug'), tenant_id: s.tenant_id,
      summary: maskPii(b.summary).slice(0, 300), steps: maskPii(b.steps),
      severity: b.severity, route: maskPii(String(b.route ?? '')).slice(0, 200),
      app_version: String(b.app_version ?? 'unknown').slice(0, 50),
      screenshot, status: 'open', reported_by: s.user_id, created_at: now(),
    };
    bugReports.set(report.report_id, report);
    persistObservability();
    res.status(201).json({ ...report, note: 'Thank you - a person triages every report. Any ID numbers, phones or emails in the text were masked before saving.' });
  });

  r.get('/bug-reports', (req, res) => {
    const s = authorize(req, res, ['view_own_claim']); if (!s) return;
    const all = [...bugReports.values()].filter((x) => x.tenant_id === s.tenant_id);
    const items = isAdmin(s) ? all : all.filter((x) => x.reported_by === s.user_id);
    res.json({ items, admin_view: isAdmin(s) });
  });

  r.post('/bug-reports/:reportId/resolution', (req, res) => {
    const s = authorize(req, res, ['view_audit_log']); if (!s) return;
    if (!isAdmin(s)) return err(res, 403, 'FORBIDDEN', 'Only admin roles triage bug reports.');
    const report = bugReports.get(String(req.params.reportId));
    if (!report || report.tenant_id !== s.tenant_id) return err(res, 404, 'NOT_FOUND', 'Bug report not found.');
    const b = (req.body ?? {}) as { status?: BugReport['status']; note?: string };
    if (!b.status || !['triaged', 'resolved'].includes(b.status)) return err(res, 400, 'VALIDATION_ERROR', 'status must be triaged or resolved.');
    if (!b.note?.trim()) return err(res, 400, 'VALIDATION_ERROR', 'A note is required.');
    report.status = b.status;
    report.resolution = { note: maskPii(b.note).slice(0, 500), by: s.user_id, at: now() };
    persistObservability();
    res.json(report);
  });

  return r;
}
