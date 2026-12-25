// P0-7: sign-up, tenant, user, role and MFA flows for authenticated tenants.
// The no-login visitor sample mode (demo headers) stays untouched and
// separate: a signed-in bearer token always wins over demo headers, and
// visitor mode never creates tenants or users.
//
// - scrypt password hashing and HMAC access tokens reuse server/auth.ts
// - TOTP (RFC 6238) is implemented here with node:crypto only, no new deps
// - write-through local persistence (same pattern as P0-5); tenants, users,
//   refresh sessions and the identity audit trail survive restarts
// - RBAC: user creation and role assignment are insurer_admin only; every
//   admin action is tenant-scoped and audited (hard rules 7 and 8)

import express from 'express';
import { auditMetadata } from './auditPrivacy';
import fs from 'node:fs';
import path from 'node:path';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { hashPassword, verifyPassword, signToken, verifyToken, authSecret, type AuthUser, authUserOf } from './auth';
import { SPEC_ROLES, CREATOR_EXTRA_ROLES, FOUR_EYES_ROLES, cleanExtraRoles, type ExtraRole, type SpecRole } from './rbacMatrix';
import type { ReconDb } from './reconciliation';
import { IdentityRepo, IdentityDiff, type IdSnapshot } from './identityDb';
import { slidingLimiter } from './slidingLimiter';
import { LOG_CAPS, pushBounded } from './boundedLog';
import { insurerData, syntheticData } from './dataMode';

// F-17: an insurer's administrator assigns insurer roles only. NahaLabs support is
// vendor staff: an insurer admin minting it let their own staff appear in the audit
// trail as the vendor. Support access is granted by NahaLabs, never self-service.
export const VENDOR_ONLY_ROLES: readonly SpecRole[] = ['nahalabs_support'];
export const ASSIGNABLE_ROLES: readonly SpecRole[] = SPEC_ROLES.filter((r) => !VENDOR_ONLY_ROLES.includes(r));

interface Tenant { tenant_id: string; name: string; created_at: string; profile_hold?: boolean }
interface MfaState { enabled: boolean; secret_base32?: string }
/** `extra_roles`: set only on an organisation's creator, at sign-up (view-only routing_viewer; see rbacMatrix.ts CREATOR_EXTRA_ROLES). Absent on every other account. */
/**
 * A role grant waiting for a second insurer admin (separation of duties). `activate`: the account was
 * created with this role and stays disabled until approved. `state: 'refused'`: cancelled or refused;
 * the account cannot be switched on with that role, so nobody can route around the approval.
 */
export interface PendingRole { request_id: string; role: SpecRole; from: SpecRole | null; requested_by: string; requested_at: string; expires_at: string; activate: boolean; state: 'pending' | 'refused' }
interface IdentityUser { user_id: string; tenant_id: string; email: string; password_hash: string; role: SpecRole; mfa: MfaState; status: 'active' | 'disabled'; created_at: string; extra_roles?: ExtraRole[]; pending_role?: PendingRole | null; display_name?: string | null; erased_at?: string | null; profile_hold?: boolean }
interface RefreshSession { session_id: string; token_hash: string; user_id: string; tenant_id: string; expires_at: string; created_at: string }
interface IdentityAudit { audit_id: string; tenant_id: string; actor_id: string; action: string; details?: Record<string, unknown>; at: string }

const tenants = new Map<string, Tenant>();
const users = new Map<string, IdentityUser>();
const sessions = new Map<string, RefreshSession>();
const identityAudit: IdentityAudit[] = [];
let seq = 0;
const nid = (p: string) => `${p}_${(++seq).toString(36).padStart(8, '0')}`;
const now = () => new Date().toISOString();

// ---- persistence -----------------------------------------------------------
// With a database: PostgreSQL only. Each change is written in one transaction
// and the response waits for it; a failed write stops identity changes (503)
// until a restart reloads from the database. Without a database: the local
// file, for fictional-data hosts only (see server/coreDb.ts).
let persistFile: string | null = null;
let repo: IdentityRepo | null = null;
const diff = new IdentityDiff();
let writeChain: Promise<void> = Promise.resolve();
let writeFailed = false;

function currentSnapshot(): IdSnapshot {
  return { seq, tenants: [...tenants.values()], users: [...users.values()], sessions: [...sessions.values()], audit: identityAudit };
}

/**
 * Load identity from PostgreSQL. On first start against an empty database an
 * existing identity file is imported in one transaction and renamed with an
 * .imported suffix (kept as a backup, never read again).
 */
export async function initIdentityDb(db: ReconDb, legacyFile?: string): Promise<{ imported: boolean }> {
  const next = new IdentityRepo(db);
  persistFile = null; writeFailed = false; writeChain = Promise.resolve();
  if (legacyFile && fs.existsSync(legacyFile) && await next.isEmpty()) {
    rehydrateIdentity(legacyFile);
    diff.baseline({ seq: 0, tenants: [], users: [], sessions: [], audit: [] });
    await next.write(diff.take(currentSnapshot()));
    fs.renameSync(legacyFile, `${legacyFile}.imported-${new Date().toISOString().slice(0, 10)}`);
    repo = next;
    return { imported: true };
  }
  const snap = await next.load();
  resetIdentityStore();
  for (const t of snap.tenants) tenants.set(t.tenant_id, t);
  for (const u of snap.users) users.set(u.user_id, u as IdentityUser);
  for (const x of snap.sessions) sessions.set(x.session_id, x);
  pushBounded(identityAudit, LOG_CAPS.identityAudit, ...snap.audit);
  seq = snap.seq;
  diff.baseline(snap);
  repo = next;
  return { imported: false };
}

/** Detach the database (tests). */
export function disableIdentityDb() { repo = null; writeFailed = false; writeChain = Promise.resolve(); }

/** Resolves once every change made so far is stored; rejects if a write failed. */
export function identityWritesSettled(): Promise<void> { return writeChain; }
export function identityWriteFailed(): boolean { return writeFailed; }

interface IdentitySnapshot { version: 1; seq: number; tenants: Tenant[]; users: IdentityUser[]; sessions: RefreshSession[]; audit: IdentityAudit[] }

export function initIdentityPersistence(file?: string) {
  persistFile = file ?? path.resolve('.data', 'identity.json');
  if (fs.existsSync(persistFile)) rehydrateIdentity(persistFile);
}
export function disableIdentityPersistence() { persistFile = null; }

function persistIdentity(erasureWorkspace?: string) {
  if (repo) {
    const target = repo;
    const changes = diff.take(currentSnapshot());
    if (erasureWorkspace) changes.erasureWorkspace = erasureWorkspace;
    writeChain = writeChain.then(() => target.write(changes)).catch((e) => { writeFailed = true; throw e; });
    writeChain.catch(() => undefined); // observed by identityWritesSettled
    return;
  }
  if (!persistFile) return;
  const snap: IdentitySnapshot = {
    version: 1, seq,
    tenants: [...tenants.values()], users: [...users.values()],
    sessions: [...sessions.values()], audit: identityAudit.slice(-5000),
  };
  fs.mkdirSync(path.dirname(persistFile), { recursive: true, mode: 0o700 });
  const tmp = `${persistFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(snap), { mode: 0o600 });
  fs.renameSync(tmp, persistFile);
}

export function rehydrateIdentity(file: string) {
  let snap: IdentitySnapshot;
  try {
    snap = JSON.parse(fs.readFileSync(file, 'utf8')) as IdentitySnapshot;
    if (snap.version !== 1 || !Array.isArray(snap.users)) throw new Error('bad snapshot');
  } catch (e) {
    throw new Error('Identity persistence unreadable. Startup refused; restore a verified backup.');
  }
  resetIdentityStore();
  for (const t of snap.tenants) tenants.set(t.tenant_id, t);
  for (const u of snap.users) users.set(u.user_id, u);
  for (const s of snap.sessions) sessions.set(s.session_id, s);
  pushBounded(identityAudit, LOG_CAPS.identityAudit, ...snap.audit);
  seq = snap.seq;
}

/** Complete durable identity trail for export, not just the bounded in-memory window. */
export async function identityAuditForTenant(tenant: string): Promise<IdAuditExport[]> {
  if (repo) return repo.auditFor(tenant);
  return identityAudit.filter(a => a.tenant_id === tenant);
}
type IdAuditExport = { audit_id: string; tenant_id: string; actor_id: string; action: string; details?: Record<string, unknown>; at: string };

export function identityTenantName(tenantId: string): string | null { return tenants.get(tenantId)?.name ?? null; }

/** Owner overview: organisations, users, dates and counts only. No claim contents, no password data. */
export function identityOverview() {
  const lastLogin = new Map<string, string>();
  for (const a of identityAudit) if (a.action === 'identity.login' || a.action === 'identity.signup' || a.action === 'identity.login_mfa_challenge') lastLogin.set(a.actor_id, a.at);
  return [...tenants.values()].map((t) => {
    const us = [...users.values()].filter((u) => u.tenant_id === t.tenant_id);
    const last = us.map((u) => lastLogin.get(u.user_id) ?? u.created_at).sort().pop() ?? t.created_at;
    return {
      tenant_id: t.tenant_id, name: t.name, signed_up_at: t.created_at, last_active_at: last,
      users: us.map((u) => ({ email: u.email, role: u.role, status: u.status, created_at: u.created_at, last_active_at: lastLogin.get(u.user_id) ?? u.created_at, mfa_enabled: Boolean(u.mfa?.enabled), awaiting_second_admin: Boolean(u.pending_role) })),
    };
  });
}

export function identityUserFromBearer(authorization: string | undefined): AuthUser | null {
  const m = /^Bearer (.+)$/.exec(String(authorization ?? ''));
  if (!m) return null;
  const auth = verifyToken(m[1], authSecret());
  return auth && sessionValid(auth) && users.has(auth.user_id) ? auth : null;
}

export function resetIdentityStore() {
  tenants.clear(); users.clear(); sessions.clear(); identityAudit.length = 0; seq = 0;
}

function audit(tenant_id: string, actor_id: string, action: string, details?: Record<string, unknown>) {
  pushBounded(identityAudit, LOG_CAPS.identityAudit, { audit_id: nid('aud'), tenant_id, actor_id, action, details: auditMetadata({ ...details, actor_role: users.get(actor_id)?.role ?? 'system' }) as Record<string, unknown>, at: now() });
}

// ---- TOTP (RFC 6238, HMAC-SHA1, 30s step, 6 digits) ----------------------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error('invalid base32 secret');
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export function hotp(secret: Buffer, counter: number, digits = 6): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', secret).update(msg).digest();
  const offset = h[h.length - 1] & 0xf;
  const code = ((h[offset] & 0x7f) << 24) | (h[offset + 1] << 16) | (h[offset + 2] << 8) | h[offset + 3];
  return String(code % 10 ** digits).padStart(digits, '0');
}
export function totp(secretBase32: string, atMs = Date.now()): string {
  return hotp(base32Decode(secretBase32), Math.floor(atMs / 1000 / 30));
}
export function totpMatches(secretBase32: string, code: string, atMs = Date.now()): boolean {
  const step = Math.floor(atMs / 1000 / 30);
  const secret = base32Decode(secretBase32);
  for (const w of [-1, 0, 1]) {
    const expected = hotp(secret, step + w);
    if (expected.length === code.length && timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return true;
  }
  return false;
}

// ---- tokens ---------------------------------------------------------------
const sha256 = (s: string) => createHmac('sha256', authSecret()).update(s).digest('hex');
const ACCESS_TTL = 3600; // 1 hour; refresh rotates
const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;

function issueTokens(user: IdentityUser) {
  const extra = cleanExtraRoles(user.extra_roles);
  const authUser: AuthUser = { user_id: user.user_id, email: user.email, role: user.role, tenant_id: user.tenant_id, ...(extra.length ? { extra_roles: extra } : {}) };

  const refresh_token = randomBytes(32).toString('base64url');
  const session: RefreshSession = {
    session_id: nid('ses'), token_hash: sha256(refresh_token), user_id: user.user_id, tenant_id: user.tenant_id,
    expires_at: new Date(Date.now() + REFRESH_TTL_MS).toISOString(), created_at: now(),
  };
  sessions.set(session.session_id, session);
  const access_token = signToken({ ...authUser, session_id: session.session_id }, authSecret(), ACCESS_TTL);
  persistIdentity();
  return { access_token, refresh_token, token_type: 'Bearer', expires_in: ACCESS_TTL, user: publicUser(user) };
}

const publicUser = (u: IdentityUser) => {
  const extra = cleanExtraRoles(u.extra_roles);
  return { user_id: u.user_id, tenant_id: u.tenant_id, email: u.email, role: u.role, ...(extra.length ? { extra_roles: extra } : {}), mfa_enabled: u.mfa.enabled, status: u.status, created_at: u.created_at, ...(u.erased_at ? { erased_at: u.erased_at } : {}), ...(u.profile_hold ? { profile_hold: true } : {}), ...(u.pending_role ? { pending_role: publicPending(u.pending_role) } : {}) };
};
const publicPending = (p: PendingRole) => ({ request_id: p.request_id, role: p.role, from: p.from, requested_by: p.requested_by, requested_at: p.requested_at, expires_at: p.expires_at, activate: p.activate, state: pendingState(p) });
const ROLE_REQUEST_DAYS = 7;
/** 'expired' is computed, never stored: an old request simply stops being approvable. */
function pendingState(p: PendingRole): 'pending' | 'refused' | 'expired' { return p.state === 'refused' ? 'refused' : p.expires_at <= now() ? 'expired' : 'pending'; }
export const needsSecondAdmin = (role: SpecRole) => FOUR_EYES_ROLES.includes(role);
const activeAdmins = (tenantId: string) => [...users.values()].filter((u) => u.tenant_id === tenantId && u.role === 'insurer_admin' && u.status === 'active');
/**
 * Does granting `role` in this organisation need a second admin? Money roles always do. A further
 * administrator does once the organisation already has two active admins; the very first co-admin is
 * how a new organisation gets its second approver, so it cannot need one.
 */
function grantNeedsApproval(tenantId: string, role: SpecRole): boolean {
  if (needsSecondAdmin(role)) return true;
  return role === 'insurer_admin' && activeAdmins(tenantId).length >= 2;
}

// MFA pending tokens: HMAC-signed, 5 minutes, purpose-bound
function signMfaToken(user: IdentityUser): string {
  const body = { sub: user.user_id, purpose: 'mfa', exp: Date.now() + 5 * 60 * 1000 };
  const payload = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = createHmac('sha256', authSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
function verifyMfaToken(token: string): IdentityUser | null {
  const [payload, sig] = token.split('.');
  if (!payload || !sig || token.split('.').length !== 2) return null;
  const expected = createHmac('sha256', authSecret()).update(payload).digest('base64url');
  if (sig.length !== expected.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (body.purpose !== 'mfa' || !Number.isSafeInteger(body.exp) || Date.now() >= body.exp) return null;
    const user = users.get(String(body.sub));
    return user?.status === 'active' && user.mfa.enabled ? user : null;
  } catch { return null; }
}

// Password reset: an organisation admin makes a one-time link for a person in
// the same organisation (no email service). The link is HMAC-signed, valid 30
// minutes, and bound to the current password hash, so it stops working the
// moment the password changes.
function resetFingerprint(u: IdentityUser): string { return sha256(u.password_hash).slice(0, 16); }
function signResetToken(u: IdentityUser): string {
  const body = { sub: u.user_id, purpose: 'reset', fp: resetFingerprint(u), exp: Date.now() + 30 * 60 * 1000 };
  const payload = Buffer.from(JSON.stringify(body)).toString('base64url');
  return `${payload}.${createHmac('sha256', authSecret()).update(payload).digest('base64url')}`;
}
function verifyResetToken(token: string): IdentityUser | null {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = createHmac('sha256', authSecret()).update(parts[0]).digest('base64url');
  if (parts[1].length !== expected.length || !timingSafeEqual(Buffer.from(parts[1]), Buffer.from(expected))) return null;
  try {
    const b = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (b.purpose !== 'reset' || !Number.isSafeInteger(b.exp) || Date.now() >= b.exp) return null;
    const u = users.get(String(b.sub));
    return u && u.status === 'active' && b.fp === resetFingerprint(u) ? u : null;
  } catch { return null; }
}

// ---- routes ---------------------------------------------------------------

// Sign-in attempt limits (torture test, 14 Dec 2026: 25 wrong passwords in a row were all answered,
// and the 6-digit authenticator step had no limit). Two layers, held in memory per server:
//  - per network address: failed sign-ins only (a busy office behind one line signs in freely), plus a
//    plain cap on sign-ups and password resets;
//  - per account: wrong passwords, and wrong authenticator codes. A blocked account is refused even
//    with the right password until the window passes, so guessing cannot continue slowly.
export const AUTH_WINDOW_MS = 15 * 60_000;
export const AUTH_IP_FAILURES_MAX = 50;
export const AUTH_IP_RARE_MAX = 30; // sign-ups and resets per address per window
export const AUTH_PASSWORD_FAILURES_MAX = 8;
export const AUTH_MFA_FAILURES_MAX = 5;
function failureCounter(max: number, windowMs: number, maxKeys = 50_000) {
  const hits = new Map<string, number[]>();
  const recent = (k: string, t: number) => (hits.get(k) ?? []).filter((x) => t - x < windowMs);
  return {
    blocked(k: string): boolean { const t = Date.now(); const r = recent(k, t); if (r.length) hits.set(k, r); else hits.delete(k); return r.length >= max; },
    fail(k: string): void {
      const t = Date.now();
      if (!hits.has(k) && hits.size >= maxKeys) for (const [kk, v] of hits) if (!v.some((x) => t - x < windowMs)) hits.delete(kk);
      if (!hits.has(k) && hits.size >= maxKeys) return; // the per-address limit still applies
      hits.set(k, [...recent(k, t), t]);
    },
    clear(k: string): void { hits.delete(k); },
  };
}
const TOO_MANY = 'Too many sign-in attempts. Wait 15 minutes and try again, or ask your administrator for a reset link.';

function newPending(admin: IdentityUser, role: SpecRole, from: SpecRole | null, activate: boolean): PendingRole {
  return { request_id: nid('rrq'), role, from, requested_by: admin.user_id, requested_at: now(), expires_at: new Date(Date.now() + ROLE_REQUEST_DAYS * 86_400_000).toISOString(), activate, state: 'pending' };
}
function approvalMessage(role: SpecRole): string {
  return role === 'insurer_admin'
    ? 'Saved as a request. A different administrator must approve a further administrator before it takes effect.'
    : 'Saved as a request. This role can record payments or money decisions, so a different administrator must approve it before it takes effect.';
}

export function identityRoutes(deps: { workspace?: () => string } = {}): express.Router {
  const rareLimit = slidingLimiter({ max: AUTH_IP_RARE_MAX, windowMs: AUTH_WINDOW_MS, maxKeys: 50_000 });
  const addressFailures = failureCounter(AUTH_IP_FAILURES_MAX, AUTH_WINDOW_MS);
  const passwordFailures = failureCounter(AUTH_PASSWORD_FAILURES_MAX, AUTH_WINDOW_MS);
  const mfaFailures = failureCounter(AUTH_MFA_FAILURES_MAX, AUTH_WINDOW_MS);
  const tooMany = (res: express.Response) => { res.setHeader('Retry-After', String(AUTH_WINDOW_MS / 1000)); return err(res, 429, 'TOO_MANY_ATTEMPTS', TOO_MANY); };
  const addressOf = (req: express.Request) => String(req.ip ?? 'unknown');
  // Refused while this address has too many recent failures; each 401 below counts one.
  const limitByAddress: express.RequestHandler = (req, res, next) => (addressFailures.blocked(addressOf(req)) ? tooMany(res) : next());
  const limitRare: express.RequestHandler = (req, res, next) => (rareLimit.allow(addressOf(req)) ? next() : tooMany(res));
  const r = express.Router();

  r.use((req, res, next) => {
    res.setHeader('x-request-id', String(req.headers['x-request-id'] ?? `req_${randomBytes(8).toString('hex')}`));
    if (writeFailed) return res.status(503).json({ error: { code: 'IDENTITY_STORE_PAUSED', message: 'Sign-in changes are paused while the database is checked. Nothing was changed. Try again shortly.', request_id: res.getHeader('x-request-id') } });
    if (repo) {
      // A response is sent only after every change it depends on is in PostgreSQL.
      const send = res.json.bind(res);
      res.json = ((body: unknown) => {
        writeChain.then(() => send(body), () => {
          if (res.headersSent) return;
          res.status(503);
          send({ error: { code: 'IDENTITY_STORE_PAUSED', message: 'That change could not be saved. Nothing was changed. Try again shortly.', request_id: res.getHeader('x-request-id') } });
        });
        return res;
      }) as typeof res.json;
    }
    next();
  });
  const err = (res: express.Response, status: number, code: string, message: string, details?: unknown) =>
    res.status(status).json({ error: { code, message, details, request_id: res.getHeader('x-request-id') } });

  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const validPassword = (p: unknown): p is string => typeof p === 'string' && p.length >= 10;

  function bearerUser(req: express.Request): IdentityUser | null {
    const m = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''));
    if (!m) return null;
    const auth = verifyToken(m[1], authSecret());
    if (!auth) return null;
    const u = users.get(auth.user_id);
    return u && sessionValid(auth) ? u : null;
  }
  function requireUser(req: express.Request, res: express.Response): IdentityUser | null {
    const u = bearerUser(req);
    if (!u) { err(res, 401, 'AUTH_REQUIRED', 'Sign in first. Visitor sample mode uses demo headers and never touches real tenants.'); return null; }
    return u;
  }
  function requireAdmin(req: express.Request, res: express.Response): IdentityUser | null {
    const u = requireUser(req, res);
    if (!u) return null;
    if (u.role !== 'insurer_admin') { err(res, 403, 'ADMIN_REQUIRED', 'Only an insurer admin manages users and roles.'); return null; }
    return u;
  }

  // Sign up: creates a tenant and its first insurer_admin user. That creator also holds the view-only
  // routing_viewer grant (CREATOR_EXTRA_ROLES), so the person who set the organisation up can see the
  // route text on its own claims queue at once. It cannot hold, decide or record payments; that stays
  // with the claims staff they invite. Set here only: invited admins, role changes and existing accounts never get it.
  // On a server holding insurer data, a new organisation also needs the setup code the operator set
  // (CLAIMTRACE_SIGNUP_CODE, generated by Render). Without it anyone on the internet could make an
  // admin account on the insurer's own server: no access to the insurer's claims, but a signed-in
  // foothold. No code set = sign-up closed. Sample servers are unchanged.
  r.post('/signup', limitRare, (req, res) => {
    const { email, password, tenant_name } = req.body ?? {};
    if (insurerData()) {
      const want = String(process.env.CLAIMTRACE_SIGNUP_CODE ?? '').trim();
      if (want.length < 16) return err(res, 403, 'SIGNUP_CLOSED', 'New organisations are set up by NahaLabs on this server. Ask your NahaLabs contact, or log in if your organisation already has an account.');
      const got = Buffer.from(String(req.body?.setup_code ?? '').trim());
      const exp = Buffer.from(want);
      if (got.length !== exp.length || !timingSafeEqual(got, exp)) return err(res, 403, 'SETUP_CODE_WRONG', 'That setup code is not right. Check it with your NahaLabs contact. Nothing was created.');
    }
    if (!EMAIL_RE.test(String(email ?? ''))) return err(res, 400, 'INVALID_EMAIL', 'A valid email address is required.');
    if (!validPassword(password)) return err(res, 400, 'WEAK_PASSWORD', 'Password must be at least 10 characters.');
    if (!tenant_name || String(tenant_name).trim().length < 2) return err(res, 400, 'TENANT_NAME_REQUIRED', 'Name the organisation (tenant).');
    const existing = [...users.values()].find((u) => u.email === String(email).toLowerCase());
    if (existing) return err(res, 409, 'EMAIL_TAKEN', 'An account with this email already exists. Log in instead.');
    const tenant: Tenant = { tenant_id: nid('ten'), name: String(tenant_name).trim(), created_at: now() };
    tenants.set(tenant.tenant_id, tenant);
    const user: IdentityUser = {
      user_id: nid('usr'), tenant_id: tenant.tenant_id, email: String(email).toLowerCase(),
      password_hash: hashPassword(password), role: 'insurer_admin', mfa: { enabled: false }, status: 'active', created_at: now(),
      extra_roles: [...CREATOR_EXTRA_ROLES],
    };
    users.set(user.user_id, user);
    audit(tenant.tenant_id, user.user_id, 'identity.signup', { extra_roles: [...CREATOR_EXTRA_ROLES], extra_roles_reason: 'organisation_creator' });
    persistIdentity();
    res.status(201).json({ tenant, ...issueTokens(user) });
  });

  // Login: step 1. With MFA enabled, returns a short-lived mfa_token.
  r.post('/login', limitByAddress, (req, res) => {
    const { email, password } = req.body ?? {};
    const accountKey = String(email ?? '').trim().toLowerCase().slice(0, 320);
    if (passwordFailures.blocked(accountKey)) return tooMany(res);
    const user = [...users.values()].find((u) => u.email === String(email ?? '').toLowerCase());
    if (user && user.status === 'disabled' && user.pending_role?.activate && pendingState(user.pending_role) === 'pending' && verifyPassword(String(password ?? ''), user.password_hash)) {
      passwordFailures.clear(accountKey);
      return err(res, 403, 'AWAITING_SECOND_ADMIN', 'Your account is ready but a second administrator still has to approve your role. Ask your administrator.');
    }
    if (!user || user.status !== 'active' || !verifyPassword(String(password ?? ''), user.password_hash)) {
      passwordFailures.fail(accountKey); addressFailures.fail(addressOf(req));
      if (user) audit(user.tenant_id, user.user_id, 'identity.login_failed', {});
      return err(res, 401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    passwordFailures.clear(accountKey);
    if (user.mfa.enabled) {
      audit(user.tenant_id, user.user_id, 'identity.login_mfa_challenge', {});
      persistIdentity();
      return res.json({ mfa_required: true, mfa_token: signMfaToken(user) });
    }
    audit(user.tenant_id, user.user_id, 'identity.login', {});
    persistIdentity();
    res.json(issueTokens(user));
  });

  // Login: step 2, TOTP code.
  r.post('/login/mfa', limitByAddress, (req, res) => {
    const { mfa_token, code } = req.body ?? {};
    const user = verifyMfaToken(String(mfa_token ?? ''));
    if (!user) return err(res, 401, 'MFA_TOKEN_INVALID', 'The sign-in challenge expired. Log in again.');
    if (mfaFailures.blocked(user.user_id)) return tooMany(res);
    if (!totpMatches(user.mfa.secret_base32 ?? '', String(code ?? ''))) {
      mfaFailures.fail(user.user_id); addressFailures.fail(addressOf(req));
      audit(user.tenant_id, user.user_id, 'identity.login_mfa_failed', {});
      return err(res, 401, 'MFA_CODE_INVALID', 'That authenticator code did not match.');
    }
    mfaFailures.clear(user.user_id);
    audit(user.tenant_id, user.user_id, 'identity.login', { mfa: true });
    persistIdentity();
    res.json(issueTokens(user));
  });

  r.post('/logout', (req, res) => {
    const u = bearerUser(req);
    const { refresh_token } = req.body ?? {};
    const bearer = /^Bearer (.+)$/.exec(String(req.headers.authorization || ''));
    const auth = bearer ? verifyToken(bearer[1], authSecret()) : null;
    if (auth?.session_id) sessions.delete(auth.session_id);
    if (refresh_token) {
      const hash = sha256(String(refresh_token));
      const session = [...sessions.values()].find((s) => s.token_hash === hash);
      if (session) sessions.delete(session.session_id);
    }
    if (u) audit(u.tenant_id, u.user_id, 'identity.logout', {});
    persistIdentity();
    res.json({ logged_out: true });
  });

  r.post('/refresh', limitByAddress, (req, res) => {
    const { refresh_token } = req.body ?? {};
    const hash = sha256(String(refresh_token ?? ''));
    const session = [...sessions.values()].find((s) => s.token_hash === hash);
    if (!session || session.expires_at < now()) { addressFailures.fail(addressOf(req)); return err(res, 401, 'REFRESH_INVALID', 'Refresh token is unknown or expired. Log in again.'); }
    const user = users.get(session.user_id);
    if (!user || user.status !== 'active') return err(res, 401, 'REFRESH_INVALID', 'Refresh token is unknown or expired. Log in again.');
    sessions.delete(session.session_id); // rotate: one use only
    persistIdentity();
    res.json(issueTokens(user));
  });

  r.get('/me', (req, res) => {
    const u = requireUser(req, res); if (!u) return;
    const t = tenants.get(u.tenant_id);
    res.json({ user: publicUser(u), tenant: t ?? null });
  });

  // Admin: create a user in the same tenant.
  r.post('/users', (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    const { email, password, role } = req.body ?? {};
    if (!EMAIL_RE.test(String(email ?? ''))) return err(res, 400, 'INVALID_EMAIL', 'A valid email address is required.');
    if (!validPassword(password)) return err(res, 400, 'WEAK_PASSWORD', 'Password must be at least 10 characters.');
    if (!ASSIGNABLE_ROLES.includes(role)) return err(res, 400, 'ROLE_UNKNOWN', `Role must be one of: ${ASSIGNABLE_ROLES.join(', ')}.`);
    if ([...users.values()].some((u) => u.email === String(email).toLowerCase())) return err(res, 409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    // A money role (or a third admin) starts switched off until a second admin approves it.
    const approval = grantNeedsApproval(admin.tenant_id, role);
    const user: IdentityUser = {
      user_id: nid('usr'), tenant_id: admin.tenant_id, email: String(email).toLowerCase(),
      password_hash: hashPassword(password), role, mfa: { enabled: false }, status: approval ? 'disabled' : 'active', created_at: now(),
    };
    if (approval) user.pending_role = newPending(admin, role, null, true);
    users.set(user.user_id, user);
    audit(admin.tenant_id, admin.user_id, 'identity.user_created', { created_user_id: user.user_id, role, ...(approval ? { awaiting_second_admin: true, request_id: user.pending_role!.request_id } : {}) });
    if (approval) audit(admin.tenant_id, admin.user_id, 'identity.role_requested', { target_user_id: user.user_id, from: null, to: role, request_id: user.pending_role!.request_id, activate: true });
    persistIdentity();
    res.status(201).json({ user: publicUser(user), ...(approval ? { awaiting_second_admin: true, message: approvalMessage(role) } : {}) });
  });

  // Admin: list users in the same tenant.
  r.get('/users', (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    res.json({ users: [...users.values()].filter((u) => u.tenant_id === admin.tenant_id).map(publicUser) });
  });

  // Admin: assign a role. Tenant-scoped: a user from another tenant is 404.
  r.post('/users/:id/role', (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    const { role } = req.body ?? {};
    if (!ASSIGNABLE_ROLES.includes(role)) return err(res, 400, 'ROLE_UNKNOWN', `Role must be one of: ${ASSIGNABLE_ROLES.join(', ')}.`);
    const target = users.get(String(req.params.id));
    if (!target || target.tenant_id !== admin.tenant_id) return err(res, 404, 'NOT_FOUND', 'User not found in this organisation.');
    if (target.erased_at) return err(res, 409, 'PROFILE_ERASED', 'This profile has been erased and cannot be changed.');
    // Nobody changes their own role (21 Dec acceptance P0: an admin made themselves finance).
    if (target.user_id === admin.user_id) {
      audit(admin.tenant_id, admin.user_id, 'identity.role_change_refused', { target_user_id: target.user_id, to: role, reason: 'self' });
      persistIdentity();
      return err(res, 409, 'SELF_ROLE_BLOCKED', 'You cannot change your own role. Another administrator must do it, and a second administrator approves any payment role.');
    }
    if (role === target.role && !target.pending_role) return res.json({ user: publicUser(target) });
    if (grantNeedsApproval(admin.tenant_id, role)) {
      // Asked, not granted: the current role stays until a different admin approves.
      const activate = target.pending_role?.activate === true;
      target.pending_role = newPending(admin, role, activate ? null : target.role, activate);
      audit(admin.tenant_id, admin.user_id, 'identity.role_requested', { target_user_id: target.user_id, from: target.role, to: role, request_id: target.pending_role.request_id, activate });
      persistIdentity();
      return res.status(202).json({ user: publicUser(target), awaiting_second_admin: true, message: approvalMessage(role) });
    }
    const supersededRequest = target.pending_role?.request_id;
    delete target.pending_role;
    const before = target.role;
    target.role = role;
    // The creator's extra role goes with the creator's original set-up; any role change ends it.
    // Narrowing only: a role change never adds an extra role.
    const removed = before !== role ? cleanExtraRoles(target.extra_roles) : [];
    if (before !== role) delete target.extra_roles;
    for (const [id, session] of sessions) if (session.user_id === target.user_id) sessions.delete(id);
    audit(admin.tenant_id, admin.user_id, 'identity.role_assigned', { target_user_id: target.user_id, from: before, to: role, ...(removed.length ? { extra_roles_removed: removed } : {}), ...(supersededRequest ? { superseded_request_id: supersededRequest } : {}) });
    persistIdentity();
    res.json({ user: publicUser(target) });
  });

  // A SECOND admin approves a pending role. Not the admin who asked, not the person it is for.
  r.post('/users/:id/role/approve', (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    const target = users.get(String(req.params.id));
    if (!target || target.tenant_id !== admin.tenant_id) return err(res, 404, 'NOT_FOUND', 'User not found in this organisation.');
    if (target.erased_at) return err(res, 409, 'PROFILE_ERASED', 'This profile has been erased and cannot be changed.');
    const p = target.pending_role;
    if (!p || String(req.body?.request_id ?? '') !== p.request_id) return err(res, 409, 'NO_PENDING_ROLE', 'There is no matching role request to approve. Refresh the list.');
    const state = pendingState(p);
    if (state !== 'pending') return err(res, 409, state === 'expired' ? 'ROLE_REQUEST_EXPIRED' : 'ROLE_REQUEST_REFUSED', state === 'expired' ? `This request is older than ${ROLE_REQUEST_DAYS} days. Ask for the role again.` : 'This request was refused. Ask for the role again.');
    if (admin.user_id === target.user_id) return err(res, 409, 'SELF_APPROVAL_BLOCKED', 'You cannot approve a role for yourself.');
    if (admin.user_id === p.requested_by) {
      audit(admin.tenant_id, admin.user_id, 'identity.role_approval_refused', { target_user_id: target.user_id, request_id: p.request_id, reason: 'same_admin' });
      persistIdentity();
      return err(res, 409, 'SECOND_ADMIN_REQUIRED', 'You asked for this role, so a different administrator must approve it.');
    }
    if (p.from !== null && target.role !== p.from) return err(res, 409, 'ROLE_CHANGED_SINCE_REQUEST', 'This person\'s role changed after the request. Ask again.');
    const before = target.role;
    target.role = p.role;
    const removed = before !== p.role ? cleanExtraRoles(target.extra_roles) : [];
    if (before !== p.role) delete target.extra_roles;
    if (p.activate) target.status = 'active';
    delete target.pending_role;
    for (const [id, session] of sessions) if (session.user_id === target.user_id) sessions.delete(id);
    audit(admin.tenant_id, admin.user_id, 'identity.role_approved', { target_user_id: target.user_id, request_id: p.request_id, requested_by: p.requested_by, from: p.activate ? null : before, to: p.role, activated: p.activate });
    audit(admin.tenant_id, admin.user_id, 'identity.role_assigned', { target_user_id: target.user_id, from: p.activate ? null : before, to: p.role, approved_request_id: p.request_id, requested_by: p.requested_by, ...(removed.length ? { extra_roles_removed: removed } : {}) });
    persistIdentity();
    res.json({ user: publicUser(target) });
  });

  // Any admin may refuse or withdraw a pending role, including the one who asked.
  r.post('/users/:id/role/refuse', (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    const target = users.get(String(req.params.id));
    if (!target || target.tenant_id !== admin.tenant_id) return err(res, 404, 'NOT_FOUND', 'User not found in this organisation.');
    if (target.erased_at) return err(res, 409, 'PROFILE_ERASED', 'This profile has been erased and cannot be changed.');
    const p = target.pending_role;
    if (!p || String(req.body?.request_id ?? '') !== p.request_id) return err(res, 409, 'NO_PENDING_ROLE', 'There is no matching role request. Refresh the list.');
    // A new account that never got its role stays switched off; otherwise the request just goes away.
    if (p.activate) target.pending_role = { ...p, state: 'refused' };
    else delete target.pending_role;
    audit(admin.tenant_id, admin.user_id, 'identity.role_refused', { target_user_id: target.user_id, request_id: p.request_id, to: p.role, by_requester: admin.user_id === p.requested_by });
    persistIdentity();
    res.json({ user: publicUser(target) });
  });

  // Disablement is explicit, tenant-scoped and immediately revokes sessions.
  r.post('/users/:id/status', (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    const target = users.get(String(req.params.id));
    if (!target || target.tenant_id !== admin.tenant_id) return err(res, 404, 'NOT_FOUND', 'User not found in this organisation.');
    if (target.erased_at) return err(res, 409, 'PROFILE_ERASED', 'This profile has been erased and cannot be changed.');
    const status = req.body?.status;
    if (!['active', 'disabled'].includes(status)) return err(res, 400, 'STATUS_INVALID', 'Choose active or disabled.');
    if (target.user_id === admin.user_id) return err(res, 409, 'SELF_STATUS_BLOCKED', 'Another authorised administrator must change your account status.');
    // An account created with a payment role switches on only through a second admin's approval.
    if (status === 'active' && target.pending_role?.activate) return err(res, 409, 'ROLE_APPROVAL_PENDING', 'This account is waiting for a second administrator to approve its role. Approve it, or give it a different role first.');
    target.status = status;
    for (const [id, session] of sessions) if (session.user_id === target.user_id) sessions.delete(id);
    audit(admin.tenant_id, admin.user_id, 'identity.user_status_changed', { target_user_id: target.user_id, status });
    persistIdentity();
    res.json({ user: publicUser(target) });
  });

  // Erasure is separate from disablement. Production is fail-closed pending formal legal verification.
  r.post('/users/:id/erase-profile', async (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    const target = users.get(String(req.params.id));
    if (!target || target.tenant_id !== admin.tenant_id) return err(res, 404, 'NOT_FOUND', 'User not found in this organisation.');
    if (target.role === 'insurer_admin' && ![...users.values()].some(u => u.tenant_id === target.tenant_id && u.user_id !== target.user_id && u.role === 'insurer_admin' && u.status === 'active' && !u.erased_at)) return err(res, 409, 'LAST_ADMIN', 'Keep another active organisation administrator before erasing this profile.');
    if (target.user_id === admin.user_id || target.status !== 'disabled') return err(res, 409, 'DISABLE_FIRST', 'Switch off this user first. You cannot erase your own profile.');
    if (target.erased_at) return res.json({ user: publicUser(target) });
    if (req.body?.confirmation !== 'ERASE DISABLED PROFILE' || req.body?.hold_review_confirmed !== true) return err(res, 400, 'CONFIRM_ERASURE', 'Confirm profile erasure and review retention and legal holds first.');
    try {
      if (!syntheticData()) return err(res, 409, 'LEGAL_REVIEW_REQUIRED', 'Production profile erasure is blocked until formal POPIA and retention hold verification is available. Legal review is required before production.');
      if (target.profile_hold || tenants.get(target.tenant_id)?.profile_hold || (repo && await repo.profileHeld(target.tenant_id, target.user_id))) return err(res, 409, 'PROFILE_HELD', 'This profile is under a legal hold. Erasure is blocked.');
      // Hold lookup awaited IO: re-check authority and disabled state before any mutation.
      if (!requireAdmin(req, res)) return;
      if (target.status !== 'disabled') return err(res, 409, 'DISABLE_FIRST', 'This account was switched on during the hold check. Switch it off and review again.');
      target.status = 'disabled';
      target.email = `erased-${target.user_id}@profile.invalid`; // unique non-personal tombstone, not a contact address
      target.display_name = null; target.password_hash = ''; target.mfa = { enabled: false };
      target.erased_at = now(); delete target.extra_roles; delete target.pending_role;
      for (const [id, session] of sessions) if (session.user_id === target.user_id) sessions.delete(id);
      audit(admin.tenant_id, admin.user_id, 'identity.profile_erased', { target_user_id: target.user_id });
      persistIdentity(deps.workspace?.());
      await identityWritesSettled();
      return res.json({ user: publicUser(target) });
    } catch { return err(res, 503, 'ERASURE_PAUSED', 'Profile erasure could not be completed. The account stays disabled. Ask your administrator to check the hold and database state.'); }
  });

  // Admin: one-time reset link for a person in the same organisation.
  r.post('/users/:id/reset-link', (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    const target = users.get(String(req.params.id));
    if (!target || target.tenant_id !== admin.tenant_id) return err(res, 404, 'NOT_FOUND', 'User not found in this organisation.');
    if (target.erased_at) return err(res, 409, 'PROFILE_ERASED', 'This profile has been erased and cannot be changed.');
    audit(admin.tenant_id, admin.user_id, 'identity.reset_link_created', { target_user_id: target.user_id });
    persistIdentity();
    res.json({ reset_token: signResetToken(target), expires_in_minutes: 30, email: target.email });
  });

  // Anyone holding a valid link sets a new password. One use only.
  r.post('/reset', limitRare, (req, res) => {
    const { token, password } = req.body ?? {};
    if (!validPassword(password)) return err(res, 400, 'WEAK_PASSWORD', 'Password must be at least 10 characters.');
    const u = verifyResetToken(String(token ?? ''));
    if (!u) return err(res, 400, 'RESET_LINK_INVALID', 'This reset link is used, expired or not valid. Ask your admin for a new one.');
    u.password_hash = hashPassword(password);
    for (const [id, session] of sessions) if (session.user_id === u.user_id) sessions.delete(id);
    audit(u.tenant_id, u.user_id, 'identity.password_reset', {});
    persistIdentity();
    res.json({ ok: true });
  });

  // MFA setup: generates a secret (not yet enabled until a code verifies).
  r.post('/mfa/setup', (req, res) => {
    const u = requireUser(req, res); if (!u) return;
    if (u.mfa.enabled) return err(res, 409, 'MFA_ALREADY_ENABLED', 'Confirm a current code to disable MFA before replacing the secret.');
    u.mfa.secret_base32 = base32Encode(randomBytes(20));
    persistIdentity();
    const issuer = 'ClaimTrace';
    res.json({
      secret_base32: u.mfa.secret_base32,
      otpauth_url: `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(u.email)}?secret=${u.mfa.secret_base32}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`,
      message: 'Add this to any RFC 6238 authenticator app, then confirm with a code via /mfa/enable. MFA is off until confirmed.',
    });
  });

  r.post('/mfa/enable', (req, res) => {
    const u = requireUser(req, res); if (!u) return;
    if (!u.mfa.secret_base32) return err(res, 400, 'MFA_SETUP_REQUIRED', 'Call /mfa/setup first.');
    if (!totpMatches(u.mfa.secret_base32, String(req.body?.code ?? ''))) return err(res, 401, 'MFA_CODE_INVALID', 'That authenticator code did not match.');
    u.mfa.enabled = true;
    audit(u.tenant_id, u.user_id, 'identity.mfa_enabled', {});
    persistIdentity();
    res.json({ mfa_enabled: true });
  });

  r.post('/mfa/disable', (req, res) => {
    const u = requireUser(req, res); if (!u) return;
    if (u.mfa.enabled && !totpMatches(u.mfa.secret_base32 ?? '', String(req.body?.code ?? ''))) {
      return err(res, 401, 'MFA_CODE_INVALID', 'Confirm with a current authenticator code to switch MFA off.');
    }
    u.mfa = { enabled: false };
    audit(u.tenant_id, u.user_id, 'identity.mfa_disabled', {});
    persistIdentity();
    res.json({ mfa_enabled: false });
  });

  // Tenant-scoped identity audit readback (hard rule 7).
  r.get('/audit', (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    res.json({ items: identityAudit.filter((a) => a.tenant_id === admin.tenant_id) });
  });

  return r;
}

function sessionValid(auth: AuthUser) {
  const user = users.get(auth.user_id);
  if (!user) return !auth.session_id; // independently provisioned static roster
  const session = auth.session_id ? sessions.get(auth.session_id) : undefined;
  const sameExtra = cleanExtraRoles(user.extra_roles).join(',') === cleanExtraRoles(auth.extra_roles).join(',');
  return Boolean(user.status === 'active' && user.tenant_id === auth.tenant_id && user.role === auth.role && sameExtra && session && session.user_id === user.user_id && session.tenant_id === user.tenant_id && session.expires_at > now());
}
export function enforceIdentitySession(): express.RequestHandler {
  return (req, res, next) => {
    const auth = authUserOf(req)?.user;
    if (auth && !sessionValid(auth)) return res.status(401).json({ error: 'Session revoked, expired or role changed. Sign in again.' });
    next();
  };
}
