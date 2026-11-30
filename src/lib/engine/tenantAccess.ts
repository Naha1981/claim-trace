// Sample-tenant sign-in, roles, MFA and tenant isolation. Fictional accounts only; runs in the browser.
export type Role = 'handler' | 'manager' | 'auditor' | 'admin' | 'finance';
export type Perm = 'view_claims' | 'add_note' | 'approve_savings' | 'freeze_month' | 'view_audit' | 'manage_users';
export const ROLE_PERMS: Record<Role, Perm[]> = {
  handler: ['view_claims', 'add_note'],
  manager: ['view_claims', 'add_note', 'approve_savings', 'freeze_month', 'view_audit'],
  auditor: ['view_claims', 'view_audit'],
  admin: ['view_claims', 'view_audit', 'manage_users'],
  finance: ['view_claims', 'approve_savings', 'view_audit'],
};
export interface SampleUser { email: string; name: string; tenant: 'A' | 'B'; role: Role }
export const SAMPLE_PASSWORD = 'Sample#2026';
export const MFA_SECRET = 'JBSWY3DPEHPK3PXP';
export const USERS: SampleUser[] = [
  { email: 'maria@sample-insurer-a.test', name: 'Maria (claims handler)', tenant: 'A', role: 'handler' },
  { email: 'sipho@sample-insurer-a.test', name: 'Sipho (claims manager)', tenant: 'A', role: 'manager' },
  { email: 'thandi@sample-insurer-a.test', name: 'Thandi (auditor, read only)', tenant: 'A', role: 'auditor' },
  { email: 'finance@sample-insurer-a.test', name: 'Fatima (finance)', tenant: 'A', role: 'finance' },
  { email: 'admin@sample-insurer-a.test', name: 'Admin A', tenant: 'A', role: 'admin' },
  { email: 'lerato@sample-insurer-b.test', name: 'Lerato (claims manager)', tenant: 'B', role: 'manager' },
];
export const TENANT_CLAIMS: Record<'A' | 'B', { id: string; note: string }[]> = {
  A: [{ id: 'A-CLM-001', note: 'Funeral claim, 9 days after start' }, { id: 'A-CLM-002', note: 'Duplicate document fingerprint' }, { id: 'A-CLM-003', note: 'Third-party proposer' }],
  B: [{ id: 'B-CLM-101', note: 'Lapsed policy reinstated' }, { id: 'B-CLM-102', note: 'Shared bank account' }],
};
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function b32decode(s: string): Uint8Array<ArrayBuffer> {
  let bits = 0, val = 0; const out: number[] = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) { const i = B32.indexOf(ch); if (i < 0) continue; val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out) as Uint8Array<ArrayBuffer>;
}
export async function totp(secret: string, atMs: number): Promise<string> {
  const step = Math.floor(atMs / 30000); const msg = new Uint8Array(8); let c = step;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
  const key = await crypto.subtle.importKey('raw', b32decode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg)); const o = h[19] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
export async function verifyTotp(code: string, atMs: number): Promise<boolean> {
  for (const d of [-1, 0, 1]) if (code === await totp(MFA_SECRET, atMs + d * 30000)) return true;
  return false;
}
export interface Audit { at: string; who: string; action: string; result: 'allowed' | 'denied' | 'ok' | 'failed' }
export function can(u: SampleUser, p: Perm) { return ROLE_PERMS[u.role].includes(p); }
export function openClaim(u: SampleUser, id: string): { ok: boolean; reason: string } {
  const tenant = id.startsWith('B-') ? 'B' : id.startsWith('A-') ? 'A' : null;
  if (!tenant || !TENANT_CLAIMS[tenant].some(c => c.id === id)) return { ok: false, reason: 'No such claim' };
  if (tenant !== u.tenant) return { ok: false, reason: 'Denied: that claim belongs to another tenant' };
  if (!can(u, 'view_claims')) return { ok: false, reason: 'Denied: role cannot view claims' };
  return { ok: true, reason: 'Opened' };
}
export function login(email: string, password: string, fails: number): { ok: boolean; user?: SampleUser; reason: string } {
  if (fails >= 3) return { ok: false, reason: 'Locked after 3 failed attempts. Reload to reset the sample.' };
  const u = USERS.find(x => x.email === email.trim().toLowerCase());
  if (!u || password !== SAMPLE_PASSWORD) return { ok: false, reason: 'Wrong email or password' };
  return { ok: true, user: u, reason: 'Password accepted, enter the 6-digit code' };
}

const KEY = 'ct-sample-session';
export function getSession(): SampleUser | null { try { const v = sessionStorage.getItem(KEY); return v ? JSON.parse(v) as SampleUser : null; } catch { return null; } }
export function setSession(u: SampleUser | null) { try { if (u) sessionStorage.setItem(KEY, JSON.stringify(u)); else sessionStorage.removeItem(KEY); window.dispatchEvent(new Event('ct-session')); } catch { /* storage unavailable */ } }

const TKEY = 'ct-sample-token';
export function getToken(): string { try { return sessionStorage.getItem(TKEY) ?? ''; } catch { return ''; } }
export function setToken(t: string | null) { try { if (t) sessionStorage.setItem(TKEY, t); else sessionStorage.removeItem(TKEY); } catch { /* storage unavailable */ } }
