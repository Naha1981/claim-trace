// Signed assertion for the claims-agents bridge.
//
// ClaimTrace mints it on the server for the signed-in person (tenant, user and
// role come from their verified sign-in, never from a request body or header)
// and sends it in the x-claimtrace-assertion header. The bridge verifies it
// with the same CLAIMTRACE_CLAIMS_AGENTS_KEY and answers 401 when it is
// missing, unsigned, signed with another key, for another audience, or expired.
// The key itself is never sent.

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export const ASSERTION_HEADER = 'x-claimtrace-assertion';
export const ASSERTION_AUDIENCE = 'claims-agents-bridge';
export const ASSERTION_ISSUER = 'claimtrace';
export const ASSERTION_TTL_SECONDS = 60;
const MIN_KEY_LENGTH = 32;
const ID = /^[A-Za-z0-9_.:@-]{1,120}$/;

export interface AssertionClaims { iss: string; aud: string; tenant_id: string; user_id: string; role: string; iat: number; exp: number; jti: string }
export type AssertionCheck = { ok: true; claims: AssertionClaims } | { ok: false; code: 'ASSERTION_MISSING' | 'ASSERTION_INVALID' | 'ASSERTION_EXPIRED' | 'BRIDGE_KEY_NOT_SET' };

/** The signing key, or null when it is not set or too short to be safe. */
export function assertionKey(env: NodeJS.ProcessEnv): string | null {
  const key = String(env.CLAIMTRACE_CLAIMS_AGENTS_KEY ?? '').trim();
  return key.length >= MIN_KEY_LENGTH && !/\s/.test(key) ? key : null;
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');
const mac = (key: string, body: string) => createHmac('sha256', key).update(`v1.${body}`).digest();

export function mintAssertion(key: string, who: { tenant_id: string; user_id: string; role: string }, nowMs = Date.now()): string {
  if (!ID.test(who.tenant_id) || !ID.test(who.user_id) || !ID.test(who.role)) throw Error('ASSERTION_SUBJECT_INVALID');
  const iat = Math.floor(nowMs / 1000);
  const claims: AssertionClaims = { iss: ASSERTION_ISSUER, aud: ASSERTION_AUDIENCE, tenant_id: who.tenant_id, user_id: who.user_id, role: who.role, iat, exp: iat + ASSERTION_TTL_SECONDS, jti: randomUUID() };
  const body = b64(JSON.stringify(claims));
  return `v1.${body}.${b64(mac(key, body))}`;
}

export function verifyAssertion(env: NodeJS.ProcessEnv, header: unknown, nowMs = Date.now()): AssertionCheck {
  const key = assertionKey(env);
  if (!key) return { ok: false, code: 'BRIDGE_KEY_NOT_SET' };
  const token = typeof header === 'string' ? header.trim() : '';
  if (!token) return { ok: false, code: 'ASSERTION_MISSING' };
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || !/^[A-Za-z0-9_-]{10,2000}$/.test(parts[1]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[2])) return { ok: false, code: 'ASSERTION_INVALID' };
  const given = Buffer.from(parts[2], 'base64url');
  const expected = mac(key, parts[1]);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, code: 'ASSERTION_INVALID' };
  let c: AssertionClaims;
  try { c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as AssertionClaims; } catch { return { ok: false, code: 'ASSERTION_INVALID' }; }
  if (!c || c.iss !== ASSERTION_ISSUER || c.aud !== ASSERTION_AUDIENCE || !ID.test(String(c.tenant_id)) || !ID.test(String(c.user_id)) || !ID.test(String(c.role))
    || !Number.isInteger(c.iat) || !Number.isInteger(c.exp) || c.exp - c.iat > 2 * ASSERTION_TTL_SECONDS || typeof c.jti !== 'string') return { ok: false, code: 'ASSERTION_INVALID' };
  const now = Math.floor(nowMs / 1000);
  if (c.iat > now + 30) return { ok: false, code: 'ASSERTION_INVALID' };
  if (c.exp <= now) return { ok: false, code: 'ASSERTION_EXPIRED' };
  return { ok: true, claims: c };
}
