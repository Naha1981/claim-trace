// P1-2 (Test 2): SIM / RICA risk checks for any claim in the tenant.
// Telco adapter is simulated by default (CAMARA-ready interface, every
// response labelled). No automatic adverse action: every signal comes with
// innocent explanations and a next human step. Data gaps are data gaps.
// Same conventions: Idempotency-Key, X-Request-ID, error envelope, RBAC,
// tenant isolation, audit, write-through persistence.

import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { canAccessObject, DEMO_ROLE_MAP, type Capability, type SpecRole } from './rbacMatrix';
import { authUserOf } from './auth';
import { simulatedTelcoAdapter, telecomScore, type TelecomInput } from '../src/lib/engine/telecomRisk';

interface AuditEntry { audit_id: string; tenant_id: string; actor_id: string; action: string; details?: Record<string, unknown>; at: string }
interface TelcoReport { report_id: string; tenant_id: string; claim_id: string; kind: string; input: Record<string, unknown>; result: Record<string, unknown>; created_at: string }

const reports = new Map<string, TelcoReport>();
const auditLog: AuditEntry[] = [];
const idem = new Map<string, { status: number; body: unknown }>();
let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();

let persistFile: string | null = null;
export function initTelcoPersistence(file?: string) {
  persistFile = file ?? path.resolve('.data', 'telco-api.json');
  if (fs.existsSync(persistFile)) rehydrateTelco(persistFile);
}
export function disableTelcoPersistence() { persistFile = null; }
function persistTelco() {
  if (!persistFile) return;
  const snap = { version: 1, seq, reports: [...reports.values()], audit: auditLog.slice(-5000), idem: [...idem.entries()] };
  fs.mkdirSync(path.dirname(persistFile), { recursive: true });
  const tmp = `${persistFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(snap));
  fs.renameSync(tmp, persistFile);
}
export function rehydrateTelco(file: string) {
  interface Snap { version: number; seq: number; reports: TelcoReport[]; audit: AuditEntry[]; idem: [string, { status: number; body: unknown }][] }
  let snap: Snap;
  try {
    snap = JSON.parse(fs.readFileSync(file, 'utf8')) as Snap;
    if (snap.version !== 1 || !Array.isArray(snap.reports)) throw new Error('bad snapshot');
  } catch (e) {
    fs.renameSync(file, `${file}.corrupt-${Date.now()}`);
    console.error(`[telco] persisted state at ${file} was unreadable and was quarantined: ${(e as Error).message}`);
    return;
  }
  resetTelcoStore();
  for (const r of snap.reports) reports.set(r.report_id, r);
  auditLog.push(...snap.audit);
  for (const [k, v] of snap.idem) idem.set(k, v);
  seq = snap.seq;
}
export function resetTelcoStore() { reports.clear(); auditLog.length = 0; idem.clear(); seq = 0; }

function audit(tenant_id: string, actor_id: string, action: string, details?: Record<string, unknown>) {
  auditLog.push({ audit_id: nid('aud'), tenant_id, actor_id, action, details, at: now() });
}

// Deterministic synthetic claim facts derived from the claim reference, so
// the walkthrough is stable per claim. Suffix digits seed the telco fixture.
function suffixOf(claimId: string): string {
  const m = claimId.match(/(\d{4,})\D*$/);
  return m ? m[1].slice(-4).padStart(4, '0') : createHash('sha256').update(claimId).digest('hex').slice(0, 4).replace(/[a-f]/g, (c) => String(parseInt(c, 16) % 10));
}

const INNOCENT = {
  swap: ['A legitimate SIM swap after a lost or damaged phone', 'Network porting when the claimant changed providers', 'A family member managing the phone account'],
  rica: ['Name spelling differences between RICA and policy records', 'A recent address move not yet updated', 'A nickname or surname change after marriage'],
  history: ['A second SIM for work or data', 'A number recycled by the network', 'An office or stokvel collection line shared by design'],
  otp: ['A claimant travelling and roaming', 'A phone replaced after the claim started'],
  callback: ['The claimant borrowing a phone after loss', 'An agent or family member helping an elderly claimant'],
};

export function telcoApiRoutes(): express.Router {
  const r = express.Router();

  r.use((req, res, next) => {
    res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${randomUUID()}`));
    next();
  });
  r.use((req, res, next) => {
    if (req.method === 'GET') return next();
    const key = String(req.headers['idempotency-key'] ?? '');
    if (!key) return res.status(400).json({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Mutating calls need an Idempotency-Key header so a retry never repeats an action.', request_id: res.getHeader('x-request-id') } });
    const scoped = `${req.method} ${req.path} ${key}`;
    const seen = idem.get(scoped);
    if (seen) return res.status(seen.status).json(seen.body);
    const json = res.json.bind(res);
    res.json = ((body: unknown) => { idem.set(scoped, { status: res.statusCode, body }); if (persistFile && res.statusCode < 500) persistTelco(); return json(body); }) as typeof res.json;
    next();
  });

  const err = (res: express.Response, status: number, code: string, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, details, request_id: res.getHeader('x-request-id') } });

  const KNOWN_ROLES: SpecRole[] = ['policyholder', 'beneficiary', 'agent', 'assessor', 'claims_manager', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'nahalabs_support'];
  interface Subject { role: SpecRole; tenant_id: string; user_id: string }
  function subjectOf(req: express.Request): Subject {
    const auth = authUserOf(req);
    const raw = auth ? auth.user.role as SpecRole : ((DEMO_ROLE_MAP[String(req.headers['x-nahashield-demo-role'] ?? '')] ?? String(req.headers['x-nahashield-demo-role'] ?? '')) as SpecRole);
    return {
      role: KNOWN_ROLES.includes(raw) ? raw : 'claims_manager',
      tenant_id: auth ? auth.user.tenant_id : String(req.headers['x-tenant-id'] ?? 'ten_demo'),
      user_id: auth ? auth.user.user_id : String(req.headers['x-nahashield-demo-user'] ?? 'usr_demo'),
    };
  }
  function authorize(req: express.Request, res: express.Response, caps: Capability[]): Subject | null {
    const s = subjectOf(req);
    for (const cap of caps) {
      if (canAccessObject(s.role, cap, { tenant_id: s.tenant_id }, { tenant_id: s.tenant_id })) return s;
    }
    err(res, 403, 'FORBIDDEN', 'Your role cannot run telco checks.');
    return null;
  }

  function fixtureFor(claimId: string) {
    const suffix = suffixOf(claimId);
    return { suffix, fixture: simulatedTelcoAdapter(suffix) };
  }

  function record(s: Subject, claim_id: string, kind: string, input: Record<string, unknown>, result: Record<string, unknown>) {
    const rep: TelcoReport = { report_id: nid('tcr'), tenant_id: s.tenant_id, claim_id, kind, input, result, created_at: now() };
    reports.set(rep.report_id, rep);
    audit(s.tenant_id, s.user_id, `telco.${kind}`, { claim_id, report_id: rep.report_id });
    persistTelco();
    return rep;
  }

  const MODE_NOTE = {
    adapter: 'simulated',
    camara: { sim_swap: 'sim-swap/v0 (ready, not connected)', device_status: 'device-status/v0 (ready, not connected)', kyc_match: 'kyc-match/v0 (ready, not connected)' },
    banner: 'SIMULATED telco check - not a live network lookup. No automatic adverse action follows from any of these signals.',
    automatic_adverse_action: false as const,
  };

  // SIM-swap: <=72h before bank/beneficiary change, <=168h before claim,
  // SIM age <30 days. Scored with the existing engine, never a verdict.
  r.post('/telco/sim-swap-check', (req, res) => {
    const s = authorize(req, res, ['raise_indicator', 'view_claim_indicators']); if (!s) return;
    const claim_id = String(req.body?.claim_id ?? '').trim();
    if (!claim_id) return err(res, 400, 'VALIDATION_ERROR', 'claim_id is required.');
    const { fixture } = fixtureFor(claim_id);
    if (fixture.swap.mode === 'Unavailable') {
      const rep = record(s, claim_id, 'sim_swap_check', { claim_id }, { status: 'data_gap', reason: 'SIM-swap feed unavailable for this claim (simulated gap).', innocent_explanations: INNOCENT.swap });
      return res.json({ ...MODE_NOTE, report_id: rep.report_id, status: 'data_gap', reason: 'SIM-swap feed unavailable (simulated gap). Nothing is inferred from a missing feed.', innocent_explanations: INNOCENT.swap, next_human_step: 'A person can retry later or confirm the number with the claimant on the recorded line.' });
    }
    const input: TelecomInput = {
      consent_ref: fixture.consent_ref,
      swap: fixture.swap,
      post_swap_bank_hours: 36, post_swap_claim_hours: fixture.swap.hours ?? undefined,
      kyc: fixture.kyc, personal_ids_90d: fixture.personal_ids_90d,
      office_line: fixture.office_line, number_changes_30d: fixture.number_changes_30d,
      key_reset: fixture.key_reset, foreign_or_vpn: fixture.foreign_or_vpn, device: { mode: 'Unavailable', hours: null },
    };
    const score = telecomScore(input);
    const rep = record(s, claim_id, 'sim_swap_check', { claim_id }, { score });
    res.json({
      ...MODE_NOTE, report_id: rep.report_id, status: 'simulated',
      swap_recency_hours: fixture.swap.hours,
      windows: { within_72h_of_bank_change: (fixture.swap.hours ?? 999) <= 72, within_168h_of_claim: (fixture.swap.hours ?? 999) <= 168, sim_age_under_30d: (fixture.swap.hours ?? 999) <= 720 },
      risk: { score: score.score, band: score.band, state: score.state, points: score.points },
      otp_lock_proposed: score.otp_lock_proposed, payment_hold_proposed: score.payment_hold_proposed,
      proposals_note: 'Proposals only. A person decides; nothing is locked, held or sent automatically.',
      innocent_explanations: INNOCENT.swap,
      next_human_step: 'A person reviews the swap timing against the claim timeline and decides whether to step up verification.',
    });
  });

  // RICA: registration status + name/address match.
  r.post('/telco/rica-check', (req, res) => {
    const s = authorize(req, res, ['raise_indicator', 'view_claim_indicators']); if (!s) return;
    const claim_id = String(req.body?.claim_id ?? '').trim();
    if (!claim_id) return err(res, 400, 'VALIDATION_ERROR', 'claim_id is required.');
    const { fixture } = fixtureFor(claim_id);
    if (fixture.kyc.mode === 'Unavailable') {
      record(s, claim_id, 'rica_check', { claim_id }, { status: 'data_gap' });
      return res.json({ ...MODE_NOTE, status: 'data_gap', reason: 'RICA feed unavailable (simulated gap).', innocent_explanations: INNOCENT.rica, next_human_step: 'A person verifies identity documents through the normal manual channel.' });
    }
    const result = { status: 'simulated', rica_registered: true, name_match: fixture.kyc.match, address_match: fixture.kyc.match === 'yes' ? 'yes' : fixture.kyc.match === 'partial' ? 'partial' : 'unknown', office_line: fixture.office_line };
    const rep = record(s, claim_id, 'rica_check', { claim_id }, result);
    res.json({ ...MODE_NOTE, report_id: rep.report_id, ...result, innocent_explanations: INNOCENT.rica, next_human_step: 'A person compares the mismatch detail against the claim documents before drawing any conclusion.' });
  });

  // Number history: >=3 numbers in 90 days, shared / agent numbers.
  r.post('/telco/number-history', (req, res) => {
    const s = authorize(req, res, ['raise_indicator', 'view_claim_indicators']); if (!s) return;
    const claim_id = String(req.body?.claim_id ?? '').trim();
    if (!claim_id) return err(res, 400, 'VALIDATION_ERROR', 'claim_id is required.');
    const { fixture } = fixtureFor(claim_id);
    const result = {
      status: 'simulated' as const,
      personal_ids_90d: fixture.personal_ids_90d,
      number_changes_30d: fixture.number_changes_30d,
      three_or_more_in_90d: fixture.personal_ids_90d >= 3,
      shared_or_agent_number: fixture.office_line,
    };
    const rep = record(s, claim_id, 'number_history', { claim_id }, result);
    res.json({ ...MODE_NOTE, report_id: rep.report_id, ...result, innocent_explanations: INNOCENT.history, next_human_step: 'A person checks whether the shared number has an ordinary explanation before it weighs on anything.' });
  });

  // OTP-hijack pattern: swap + key reset + foreign/VPN close together.
  r.post('/telco/otp-hijack-check', (req, res) => {
    const s = authorize(req, res, ['raise_indicator', 'view_claim_indicators']); if (!s) return;
    const claim_id = String(req.body?.claim_id ?? '').trim();
    if (!claim_id) return err(res, 400, 'VALIDATION_ERROR', 'claim_id is required.');
    const { fixture } = fixtureFor(claim_id);
    const pattern = fixture.swap.mode !== 'Unavailable' && fixture.key_reset && (fixture.swap.hours ?? 999) <= 168;
    const result = { status: 'simulated' as const, pattern_present: pattern, key_reset: fixture.key_reset, foreign_or_vpn: fixture.foreign_or_vpn };
    const rep = record(s, claim_id, 'otp_hijack_check', { claim_id }, result);
    res.json({ ...MODE_NOTE, report_id: rep.report_id, ...result, innocent_explanations: INNOCENT.otp, next_human_step: 'A person decides whether step-up verification is warranted; no session or payment is touched automatically.' });
  });

  // Callback safety: is the callback number the registered number.
  r.post('/telco/callback-safety', (req, res) => {
    const s = authorize(req, res, ['raise_indicator', 'view_claim_indicators']); if (!s) return;
    const claim_id = String(req.body?.claim_id ?? '').trim();
    const callback = String(req.body?.callback_number ?? '').trim();
    if (!claim_id || !callback) return err(res, 400, 'VALIDATION_ERROR', 'claim_id and callback_number are required.');
    const { fixture } = fixtureFor(claim_id);
    const digits = callback.replace(/\D/g, '');
    const sameAsRegistered = digits.length >= 9 && digits.endsWith(String(7 + (parseInt(fixture.consent_ref.slice(-4), 10) % 3)));
    const result = {
      status: 'simulated' as const,
      callback_matches_registered_number: sameAsRegistered,
      shared_or_agent_number: fixture.office_line,
      recent_swap: fixture.swap.mode !== 'Unavailable' && (fixture.swap.hours ?? 999) <= 168,
    };
    const rep = record(s, claim_id, 'callback_safety', { claim_id, callback_supplied: true }, result);
    res.json({ ...MODE_NOTE, report_id: rep.report_id, ...result, innocent_explanations: INNOCENT.callback, next_human_step: 'If the callback number differs, a person calls the registered number on file instead.' });
  });

  // Readbacks
  r.get('/claims/:claimId/telco-reports', (req, res) => {
    const s = authorize(req, res, ['view_claim_indicators']); if (!s) return;
    res.json({ items: [...reports.values()].filter((x) => x.tenant_id === s.tenant_id && x.claim_id === String(req.params.claimId)) });
  });
  r.get('/telco/audit', (req, res) => {
    const s = authorize(req, res, ['view_audit_log']); if (!s) return;
    res.json({ items: auditLog.filter((a) => a.tenant_id === s.tenant_id) });
  });

  return r;
}
