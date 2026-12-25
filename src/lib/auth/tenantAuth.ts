/**
 * P0-7 client for the ClaimTrace organisation accounts (server/identity.ts):
 * signup, login with TOTP MFA step, refresh, users, roles. Sessions map onto
 * the same AuthSession shape the rest of the app already uses, plus a stored
 * refresh token. Visitor sample mode stays separate: nothing here runs
 * unless a person explicitly signs up or logs in.
 */

import { saveAuth, type AuthSession, type StorageLike } from './clientAuth';
import { SettingsRequestError } from './settingsMessages';

export interface TenantUser {
  user_id: string; tenant_id: string; email: string; role: string;
  /** Present only for an organisation's creator: roles held on top of `role` (server/rbacMatrix.ts). */
  extra_roles?: string[];
  mfa_enabled: boolean; erased_at?: string; profile_hold?: boolean; status: string; created_at: string;
  /** A role waiting for a SECOND admin's approval (server/identity.ts separation of duties). */
  pending_role?: PendingRoleRequest;
}
export interface PendingRoleRequest {
  request_id: string; role: string; from: string | null; requested_by: string; requested_at: string; expires_at: string;
  /** True when the account was created with this role and stays switched off until approved. */
  activate: boolean; state: 'pending' | 'refused' | 'expired';
}
/** What a create or role change did: applied now, or saved as a request for a second admin. */
export interface RoleChangeResult { user: TenantUser; awaitingSecondAdmin: boolean; message?: string }
export interface TenantInfo { tenant_id: string; name: string; created_at: string }

const REFRESH_KEY = 'nahashield-refresh-token';

function store(s?: StorageLike): StorageLike | null {
  return s ?? (typeof localStorage !== 'undefined' ? localStorage : null);
}
export function saveRefreshToken(token: string, s?: StorageLike): void { store(s)?.setItem(REFRESH_KEY, token); }
export function storedRefreshToken(s?: StorageLike): string | null { return store(s)?.getItem(REFRESH_KEY) ?? null; }
export function clearRefreshToken(s?: StorageLike): void { store(s)?.removeItem(REFRESH_KEY); }

interface ApiError { error?: { code?: string; message?: string } | string }
async function api<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as T & ApiError;
  if (!r.ok) throw new SettingsRequestError(r.status, j);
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
  return (await tenantCreateUserResult(session, email, password, role)).user;
}
export async function tenantCreateUserResult(session: AuthSession, email: string, password: string, role: string): Promise<RoleChangeResult> {
  const j = await api<{ user: TenantUser; awaiting_second_admin?: boolean; message?: string }>('POST', '/api/v1/auth/users', { email, password, role }, session.token);
  return { user: j.user, awaitingSecondAdmin: j.awaiting_second_admin === true, message: j.message };
}

export async function tenantAssignRole(session: AuthSession, userId: string, role: string): Promise<TenantUser> {
  return (await tenantAssignRoleResult(session, userId, role)).user;
}
export async function tenantAssignRoleResult(session: AuthSession, userId: string, role: string): Promise<RoleChangeResult> {
  const j = await api<{ user: TenantUser; awaiting_second_admin?: boolean; message?: string }>('POST', `/api/v1/auth/users/${encodeURIComponent(userId)}/role`, { role }, session.token);
  return { user: j.user, awaitingSecondAdmin: j.awaiting_second_admin === true, message: j.message };
}
/** A different admin approves a pending role. The server refuses the admin who asked and the person it is for. */
export async function tenantApproveRole(session: AuthSession, userId: string, requestId: string): Promise<TenantUser> {
  const j = await api<{ user: TenantUser }>('POST', `/api/v1/auth/users/${encodeURIComponent(userId)}/role/approve`, { request_id: requestId }, session.token);
  return j.user;
}
/** Any admin (including the one who asked) refuses or withdraws a pending role. */
export async function tenantRefuseRole(session: AuthSession, userId: string, requestId: string): Promise<TenantUser> {
  const j = await api<{ user: TenantUser }>('POST', `/api/v1/auth/users/${encodeURIComponent(userId)}/role/refuse`, { request_id: requestId }, session.token);
  return j.user;
}
export async function tenantSetStatus(session: AuthSession, userId: string, status: 'active' | 'disabled'): Promise<TenantUser> {
  const j = await api<{ user: TenantUser }>('POST', `/api/v1/auth/users/${encodeURIComponent(userId)}/status`, { status }, session.token);
  return j.user;
}
/** Roles that need a second admin (mirrors server/rbacMatrix.ts FOUR_EYES_ROLES; the server decides). */
export const SECOND_ADMIN_ROLES = ['claims_manager', 'senior_investigator', 'head_of_recoveries', 'finance', 'legal'] as const;

export async function mfaSetup(session: AuthSession): Promise<{ secret_base32: string; otpauth_url: string }> {
  return api('POST', '/api/v1/auth/mfa/setup', {}, session.token);
}
export async function mfaEnable(session: AuthSession, code: string): Promise<void> {
  await api('POST', '/api/v1/auth/mfa/enable', { code }, session.token);
}
export async function mfaDisable(session: AuthSession, code: string): Promise<void> {
  await api('POST', '/api/v1/auth/mfa/disable', { code }, session.token);
}

export const ASSIGNABLE_ROLES = ['claims_manager', 'assessor', 'investigator', 'head_of_forensics', 'senior_investigator', 'head_of_recoveries', 'finance', 'compliance', 'legal', 'executive', 'insurer_admin', 'agent', 'policyholder', 'beneficiary'] as const;

export async function tenantResetLink(session: AuthSession, userId: string): Promise<{ url: string; email: string; minutes: number }> {
  const j = await api<{ reset_token: string; email: string; expires_in_minutes: number }>('POST', `/api/v1/auth/users/${encodeURIComponent(userId)}/reset-link`, {}, session.token);
  return { url: `${location.origin}/login?reset=${encodeURIComponent(j.reset_token)}`, email: j.email, minutes: j.expires_in_minutes };
}
export async function tenantResetPassword(token: string, password: string): Promise<void> {
  await api('POST', '/api/v1/auth/reset', { token, password });
}

export async function tenantEraseProfile(session: AuthSession, userId: string): Promise<void> {
  await api('POST', `/api/v1/auth/users/${encodeURIComponent(userId)}/erase-profile`, { confirmation: 'ERASE DISABLED PROFILE', hold_review_confirmed: true }, session.token);
}
export async function tenantExport(session: AuthSession): Promise<void> {
  const response = await fetch('/api/settings/offboarding/export', { headers: { authorization: `Bearer ${session.token}` } });
  if (!response.ok) throw new SettingsRequestError(response.status, await response.json().catch(() => ({})));
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a'); link.href = url; link.download = 'claimtrace-tenant-review.json.gz'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
