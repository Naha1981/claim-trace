/**
 * P0-7 client for the ClaimTrace organisation accounts (server/identity.ts):
 * signup, login with TOTP MFA step, refresh, users, roles. Sessions map onto
 * the same AuthSession shape the rest of the app already uses, plus a stored
 * refresh token. Visitor sample mode stays separate: nothing here runs
 * unless a person explicitly signs up or logs in.
 */

import { saveAuth, type AuthSession, type StorageLike } from './clientAuth';
import { friendlyMessage } from '../friendlyError';

export interface TenantUser {
  user_id: string; tenant_id: string; email: string; role: string;
  /** Present only for an organisation's creator: roles held on top of `role` (server/rbacMatrix.ts). */
  extra_roles?: string[];
  mfa_enabled: boolean; status: string; created_at: string;
}
export interface TenantInfo { tenant_id: string; name: string; created_at: string }

const REFRESH_KEY = 'nahashield-refresh-token';

function store(s?: StorageLike): StorageLike | null {
  return s ?? (typeof localStorage !== 'undefined' ? localStorage : null);
}
export function saveRefreshToken(token: string, s?: StorageLike): void { store(s)?.setItem(REFRESH_KEY, token); }
export function storedRefreshToken(s?: StorageLike): string | null { return store(s)?.getItem(REFRESH_KEY) ?? null; }
export function clearRefreshToken(s?: StorageLike): void { store(s)?.removeItem(REFRESH_KEY); }

interface ApiError { error?: { code?: string; message?: string } | string }
function messageOf(j: ApiError, fallback: string): string {
  if (typeof j.error === 'string') return j.error;
  return j.error?.message ?? fallback;
}

async function api<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as T & ApiError;
  if (!r.ok) throw Error(r.status === 401 || r.status >= 500 ? friendlyMessage(r.status, j) : messageOf(j, friendlyMessage(r.status, j)));
  return j;
}

interface TokenBundle {
  access_token: string; refresh_token: string; expires_in: number;
  user: TenantUser;
}

function toSession(b: TokenBundle): AuthSession {
  return {
    token: b.access_token,
    userId: b.user.user_id,
    email: b.user.email,
    name: b.user.email,
    role: b.user.role,
    ...(Array.isArray(b.user.extra_roles) && b.user.extra_roles.length ? { extraRoles: b.user.extra_roles.filter((r) => typeof r === 'string') } : {}),
    expiresAt: Date.now() + b.expires_in * 1000,
  };
}
function keep(b: TokenBundle): AuthSession {
  saveRefreshToken(b.refresh_token);
  const s = toSession(b);
  saveAuth(s);
  return s;
}

export type LoginResult = { kind: 'session'; session: AuthSession } | { kind: 'mfa'; mfaToken: string };

export async function tenantSignup(email: string, password: string, tenantName: string, setupCode?: string): Promise<AuthSession> {
  const b = await api<TokenBundle>('POST', '/api/v1/auth/signup', { email, password, tenant_name: tenantName, ...(setupCode ? { setup_code: setupCode } : {}) });
  return keep(b);
}

export async function tenantLogin(email: string, password: string): Promise<LoginResult> {
  const j = await api<TokenBundle & { mfa_required?: boolean; mfa_token?: string }>('POST', '/api/v1/auth/login', { email, password });
  if (j.mfa_required && j.mfa_token) return { kind: 'mfa', mfaToken: j.mfa_token };
  return { kind: 'session', session: keep(j) };
}

export async function tenantLoginMfa(mfaToken: string, code: string): Promise<AuthSession> {
  const b = await api<TokenBundle>('POST', '/api/v1/auth/login/mfa', { mfa_token: mfaToken, code });
  return keep(b);
}

export async function tenantLogout(session: AuthSession): Promise<void> {
  const rt = storedRefreshToken();
  try { await api('POST', '/api/v1/auth/logout', { refresh_token: rt }, session.token); } catch { /* logout is best-effort */ }
  clearRefreshToken();
}

export async function tenantMe(session: AuthSession): Promise<{ user: TenantUser; tenant: TenantInfo | null }> {
  return api('GET', '/api/v1/auth/me', undefined, session.token);
}

export async function tenantUsers(session: AuthSession): Promise<TenantUser[]> {
  const j = await api<{ users: TenantUser[] }>('GET', '/api/v1/auth/users', undefined, session.token);
  return j.users;
}

export async function tenantCreateUser(session: AuthSession, email: string, password: string, role: string): Promise<TenantUser> {
  const j = await api<{ user: TenantUser }>('POST', '/api/v1/auth/users', { email, password, role }, session.token);
  return j.user;
}

export async function tenantAssignRole(session: AuthSession, userId: string, role: string): Promise<TenantUser> {
  const j = await api<{ user: TenantUser }>('POST', `/api/v1/auth/users/${encodeURIComponent(userId)}/role`, { role }, session.token);
  return j.user;
}

export async function mfaSetup(session: AuthSession): Promise<{ secret_base32: string; otpauth_url: string }> {
  return api('POST', '/api/v1/auth/mfa/setup', {}, session.token);
}
export async function mfaEnable(session: AuthSession, code: string): Promise<void> {
  await api('POST', '/api/v1/auth/mfa/enable', { code }, session.token);
}
export async function mfaDisable(session: AuthSession, code: string): Promise<void> {
  await api('POST', '/api/v1/auth/mfa/disable', { code }, session.token);
}

export const ASSIGNABLE_ROLES = ['claims_manager', 'assessor', 'investigator', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'agent', 'policyholder', 'beneficiary'] as const;

export async function tenantResetLink(session: AuthSession, userId: string): Promise<{ url: string; email: string; minutes: number }> {
  const j = await api<{ reset_token: string; email: string; expires_in_minutes: number }>('POST', `/api/v1/auth/users/${encodeURIComponent(userId)}/reset-link`, {}, session.token);
  return { url: `${location.origin}/login?reset=${encodeURIComponent(j.reset_token)}`, email: j.email, minutes: j.expires_in_minutes };
}
export async function tenantResetPassword(token: string, password: string): Promise<void> {
  await api('POST', '/api/v1/auth/reset', { token, password });
}
