/** Applied only at NEW write boundaries; never used to rewrite stored history. */
import { createHash } from 'node:crypto';
const EMAIL = /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
export function auditReference(value: string): string {
  return value.includes('@') ? 'actor_' + createHash('sha256').update(value.toLowerCase()).digest('hex').slice(0, 24) : value;
}
export function auditMetadata(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(EMAIL, '[email omitted]');
  if (Array.isArray(value)) return value.map(auditMetadata);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => !/email|(?:^|_)name$|_name$|display.?name|tenant.?name|full.?name|password|secret|token|api.?key|mfa/i.test(k)).map(([k,v]) => [k, auditMetadata(v)]));
  return value;
}
