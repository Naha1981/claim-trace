import crypto from 'node:crypto';
import express from 'express';
import { cleanExtraRoles, type ExtraRole, type SpecRole } from './rbacMatrix';
import { insurerData } from './dataMode';

// Self-contained bearer-token authentication, free and open-source (Node
// crypto only): scrypt password hashing, HMAC-SHA256 signed tokens. This
// covers the spec's OAuth 2.0 bearer-token requirement without an external
// identity provider or spend; an insurer's own IdP can replace the login
// endpoint at integration time.
//
// Users are seeded from the NAHASHIELD_USERS_JSON environment variable:
//   [{"user_id":"usr_1","email":"a@b.c","password":"...","role":"compliance","tenant_id":"ten_x"}]
// or with a pre-hashed password:
//   [{"user_id":"usr_1","email":"a@b.c","password_hash":"scrypt:N:salt:hash",...}]
// No existing account or password is ever changed by this module: it only
// reads what the environment provides.

/** `extra_roles`: grants held on top of `role` (only an organisation's creator has one, view-only routing_viewer; see rbacMatrix.ts). */
export type AuthUser = { user_id: string; email: string; role: SpecRole; tenant_id: string; session_id?: string; extra_roles?: ExtraRole[] };

type SeedUser = { user_id: string; email: string; password?: string; password_hash?: string; role: SpecRole; tenant_id: string };

const SCRYPT_N = 16384;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32, { N: SCRYPT_N }).toString('hex');
  return `scrypt:${SCRYPT_N}:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, nStr, salt, hash] = stored.split(':');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 32, { N: Number(nStr) || SCRYPT_N });
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

export function signToken(user: AuthUser, secret: string, ttlSeconds = 8 * 3600): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(JSON.stringify({ sub: user.user_id, email: user.email, role: user.role, tenant: user.tenant_id, iat: now, exp: now + ttlSeconds, ...(user.session_id ? { sid: user.session_id } : {}), ...(user.extra_roles?.length ? { xr: cleanExtraRoles(user.extra_roles) } : {}) }));
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export function verifyToken(token: string, secret: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const head = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    if (head.alg !== 'HS256' || head.typ !== 'JWT') return null;
    const body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!body.sub || !body.role || !body.tenant) return null;
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(body.exp) || body.exp <= now || !Number.isSafeInteger(body.iat) || body.iat > now + 30 || body.exp <= body.iat) return null;
    if (typeof body.sub !== 'string' || typeof body.tenant !== 'string' || typeof body.role !== 'string' || (body.sid !== undefined && typeof body.sid !== 'string')) return null;
    if (body.xr !== undefined && !Array.isArray(body.xr)) return null;
    const extra = cleanExtraRoles(body.xr);
    return { user_id: String(body.sub), email: String(body.email ?? ''), role: body.role as SpecRole, tenant_id: String(body.tenant), ...(body.sid ? { session_id: body.sid } : {}), ...(extra.length ? { extra_roles: extra } : {}) };
  } catch {
    return null;
  }
}

export function loadSeedUsers(env: NodeJS.ProcessEnv = process.env): SeedUser[] {
  const raw = env.NAHASHIELD_USERS_JSON;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((u) => u && u.user_id && u.email && u.role && u.tenant_id && (u.password || u.password_hash));
  } catch {
    return [];
  }
}

// Fourteen fictional role accounts for synthetic-data hosts (sample workspace only),
// so a pitch or trial can sign in as each role without editing host settings.
// Never seeded when the host may hold insurer data, or when NAHASHIELD_SAMPLE_ROLES=off.
// The password is the published sample password (src/lib/engine/tenantAccess.ts).
export const SAMPLE_ROLE_PASSWORD = 'Sample#2026';
export const SAMPLE_ROLE_TENANT = 'ten_sample_roles';
const SAMPLE_ROLE_LABELS: Record<SpecRole, string> = {
  policyholder: 'Policyholder', beneficiary: 'Beneficiary', agent: 'Broker or agent', assessor: 'Assessor',
  claims_manager: 'Claims manager', investigator: 'Investigator', senior_investigator: 'Senior investigator', head_of_forensics: 'Head of forensics',
  head_of_recoveries: 'Head of recoveries', finance: 'Finance', compliance: 'Compliance', legal: 'Legal',
  executive: 'Executive', insurer_admin: 'Insurer admin', nahalabs_support: 'NahaLabs support',
};
export function sampleRolesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.CLAIMTRACE_DATA_MODE || 'synthetic') !== 'insurer' && env.NAHASHIELD_SAMPLE_ROLES !== 'off';
}
export function sampleRoleUsers(env: NodeJS.ProcessEnv = process.env): Array<SeedUser & { label: string }> {
  if (!sampleRolesEnabled(env)) return [];
  return (Object.keys(SAMPLE_ROLE_LABELS) as SpecRole[]).map((role) => ({
    user_id: `usr_sample_${role}`, email: `${role.replace(/_/g, '.')}@sample.claimtrace.test`, password: SAMPLE_ROLE_PASSWORD,
    role, tenant_id: SAMPLE_ROLE_TENANT, label: SAMPLE_ROLE_LABELS[role],
  }));
}

export type AuthContext = {
  user: AuthUser;
  via: 'token' | 'access-code';
};

// Resolves the HMAC secret: env first, otherwise a random per-boot secret
// (tokens issued since the last restart stay valid; restarts log everyone out).
export function authSecret(env: NodeJS.ProcessEnv = process.env): string {
  return env.NAHASHIELD_AUTH_SECRET || process.env.__NAHASHIELD_BOOT_SECRET || (process.env.__NAHASHIELD_BOOT_SECRET = crypto.randomBytes(32).toString('hex'));
}

// Wrong-password limits for this older named-user sign-in, matching the main sign-in: 8 failures per
// email or 50 per network address in 15 minutes, then 429. Successful sign-ins never count.
export const LEGACY_LOGIN_WINDOW_MS = 15 * 60_000;
export const LEGACY_LOGIN_EMAIL_MAX = 8;
export const LEGACY_LOGIN_ADDRESS_MAX = 50;
function failureLog(max: number, maxKeys = 50_000) {
  const hits = new Map<string, number[]>();
  const recent = (k: string, t: number) => (hits.get(k) ?? []).filter((x) => t - x < LEGACY_LOGIN_WINDOW_MS);
  return {
    blocked(k: string): boolean { const r = recent(k, Date.now()); if (r.length) hits.set(k, r); else hits.delete(k); return r.length >= max; },
    fail(k: string): void {
      const t = Date.now();
      if (!hits.has(k) && hits.size >= maxKeys) for (const [kk, v] of hits) if (!v.some((x) => t - x < LEGACY_LOGIN_WINDOW_MS)) hits.delete(kk);
      if (!hits.has(k) && hits.size >= maxKeys) return;
      hits.set(k, [...recent(k, t), t]);
    },
    clear(k: string): void { hits.delete(k); },
  };
}

export function authRoutes(env: NodeJS.ProcessEnv = process.env) {
  const r = express.Router();
  const emailFailures = failureLog(LEGACY_LOGIN_EMAIL_MAX);
  const addressFailures = failureLog(LEGACY_LOGIN_ADDRESS_MAX);
  const seeded = loadSeedUsers(env);
  const samples = sampleRoleUsers(env).filter((u) => !seeded.some((x) => x.email.toLowerCase() === u.email));
  const users: SeedUser[] = [...seeded, ...samples];
  r.get('/sample-roles', (_req, res) => {
    // Step 1 (corrections plan): this address is locked. It used to hand out the sample
    // accounts (and, originally, their working password); no endpoint may enumerate the
    // sample accounts or return a credential again. The seeded demo sign-ins themselves
    // stay available on synthetic hosts only, via /login — this listing does not.
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ error: 'Sample role sign-in is not available.' });
  });
  r.post('/login', (req, res) => {
    const email = String(req.body?.email ?? '').toLowerCase().trim();
    const password = String(req.body?.password ?? '');
    const address = String(req.ip ?? 'unknown');
    if (emailFailures.blocked(email) || addressFailures.blocked(address)) {
      res.setHeader('Retry-After', String(LEGACY_LOGIN_WINDOW_MS / 1000));
      return res.status(429).json({ error: 'Too many sign-in attempts. Wait 15 minutes and try again.' });
    }
    const found = users.find((u) => u.email.toLowerCase() === email);
    const stored = found?.password_hash ?? (found?.password ? hashPasswordPreview(found.password) : '');
    if (!found || !verifyPassword(password, stored)) {
      emailFailures.fail(email);
      addressFailures.fail(address);
      return res.status(401).json({ error: 'Email or password is wrong.' });
    }
    emailFailures.clear(email);
    const user: AuthUser = { user_id: found.user_id, email: found.email, role: found.role, tenant_id: found.tenant_id };
    res.json({ access_token: signToken(user, authSecret(env)), token_type: 'Bearer', expires_in: 8 * 3600, user });
  });
  return r;
}

// Plaintext seed passwords are hashed in memory at first login comparison;
// the plaintext never persists beyond the env seed itself.
const previewCache = new Map<string, string>();
function hashPasswordPreview(password: string): string {
  if (!previewCache.has(password)) previewCache.set(password, hashPassword(password));
  return previewCache.get(password)!;
}

/** Constant-time comparison so response timing does not reveal how much of the code matched. */
export function sameSecret(given: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b) && given.length === expected.length;
}

// Express middleware: accepts a Bearer token, or the bootstrap access code
// (x-nahashield-access-code) when one is configured. Attaches req.authUser.
export function requireAuth(env: NodeJS.ProcessEnv = process.env): express.RequestHandler {
  return (req, res, next) => {
    const header = String(req.headers.authorization ?? '');
    if (header.startsWith('Bearer ')) {
      const user = verifyToken(header.slice(7), authSecret(env));
      if (user) {
        (req as express.Request & { authUser?: AuthContext }).authUser = { user, via: 'token' };
        return next();
      }
      return res.status(401).json({ error: 'Invalid or expired session. No access-code fallback.' });
    }
    if (header) return res.status(401).json({ error: 'Unsupported authorization scheme.' });
    // F-26: the shared bootstrap access code is never accepted on an insurer-data server. There,
    // every person signs in with their own account, so every action has a named person behind it.
    const accessCode = insurerData(env) ? undefined : env.NAHASHIELD_ACCESS_CODE;
    if (accessCode && sameSecret(String(req.headers['x-nahashield-access-code'] ?? ''), accessCode)) {
      (req as express.Request & { authUser?: AuthContext }).authUser = {
        user: { user_id: 'usr_access_code', email: '', role: 'insurer_admin', tenant_id: 'ten_bootstrap' },
        via: 'access-code',
      };
      return next();
    }
    res.status(401).json({ error: 'Sign-in is required for this action.', login_on: true });
  };
}

export function authUserOf(req: express.Request): AuthContext | null {
  return (req as express.Request & { authUser?: AuthContext }).authUser ?? null;
}

/**
 * Signed-in scope for every /api route, whether or not LOGIN is enforced.
 * A valid Bearer token attaches the user, and the tenant header is then
 * overwritten from the token so no route can fall back to the shared sample
 * tenant or accept a client-chosen tenant for a signed-in user. Requests with
 * no token are untouched (visitor sample mode).
 */
export function attachSignedInScope(env: NodeJS.ProcessEnv = process.env): express.RequestHandler {
  return (req, res, next) => {
    const r = req as express.Request & { authUser?: AuthContext };
    if (!r.authUser) {
      const header = String(req.headers.authorization ?? '');
      if (header && !header.startsWith('Bearer ')) return res.status(401).json({ error: 'Unsupported authorization scheme.' });
      if (header.startsWith('Bearer ')) {
        const user = verifyToken(header.slice(7), authSecret(env));
        if (!user) return res.status(401).json({ error: 'Invalid or expired session. Sign in again.' });
        r.authUser = { user, via: 'token' };
      }
    }
    if (r.authUser && r.authUser.via === 'token') req.headers['x-tenant-id'] = r.authUser.user.tenant_id;
    next();
  };
}
