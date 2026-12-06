/** Startup-only diagnostics. Never format a driver/config/filesystem error.
 * WeakMap branding keeps arbitrary messages, getters, forged fields and causes
 * out of the terminal startup log. Internal restore callers retain their error.
 */
export type DurableStartupStep = 'config' | 'connect' | 'tls' | 'query' | 'restore_integrity' | 'restore_io';
const steps = new WeakMap<object, DurableStartupStep>();
const TLS_CODES = new Set(['ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'CERT_REVOKED', 'ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED', 'ERR_SSL_TLSV1_ALERT_PROTOCOL_VERSION', 'ERR_SSL_WRONG_VERSION_NUMBER']);
const IO_CODES = new Set(['EACCES', 'EPERM', 'EIO', 'ENOSPC', 'EROFS', 'EMFILE', 'ENFILE', 'ENOTDIR']);
function ownString(error: unknown, key: string): string | undefined {
  try {
    if ((typeof error !== 'object' || error === null) && typeof error !== 'function') return;
    const property = Object.getOwnPropertyDescriptor(error, key);
    return property && 'value' in property && typeof property.value === 'string' ? property.value : undefined;
  } catch { return; }
}
export function recordDurableStartupFailure(error: unknown, phase: Exclude<DurableStartupStep, 'tls'>): unknown {
  let step: DurableStartupStep = phase;
  // Only classify transport failures while acquiring the actual pg connection.
  // No arbitrary driver code, message or cause is ever emitted.
  if (phase === 'connect' && (TLS_CODES.has(ownString(error, 'code') ?? '') || ownString(error, 'message') === 'The server does not support SSL connections')) step = 'tls';
  if (phase === 'restore_integrity' && IO_CODES.has(ownString(error, 'code') ?? '')) step = 'restore_io';
  const recorded = (typeof error === 'object' && error !== null) || typeof error === 'function' ? error as object : new Error('Durable mirror startup failed');
  steps.set(recorded, step);
  return recorded;
}
export function durableMirrorStartupError(error: unknown): Error {
  const step = ((typeof error === 'object' && error !== null) || typeof error === 'function') ? steps.get(error as object) : undefined;
  return new Error(`POSTGRES_STARTUP_FAILED: configured mirror step=${step ?? 'unknown'}; local fallback refused`);
}
