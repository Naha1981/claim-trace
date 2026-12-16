// Which data this server holds, decided in one place.
//
//   CLAIMTRACE_DATA_MODE=synthetic (default)  made-up sample data. Sample accounts,
//       the signed-out visitor view and the sample scenario book are available.
//   CLAIMTRACE_DATA_MODE=insurer               the insurer's own claims (test or real
//       data, the insurer's choice). Every feature runs on it. Sample accounts, the
//       signed-out visitor view and every sample seed are switched off.
//
// Any other value stops the server: a typo must never fall back to a mode
// nobody chose.
//
// Insurer mode starts only when the hosting controls that protect insurers'
// data are in place (insurerModeProblems). These are security checks, not a
// release gate: when they pass, the server starts and everything is unlocked.
// After the database is ready, server/rlsStartupCheck.ts also confirms row-level security is
// forced on every tenant table before the first request is served.
import { loginRequired } from './loginPolicy';

export type DataMode = 'synthetic' | 'insurer';

export function dataMode(env: NodeJS.ProcessEnv = process.env): DataMode {
  const raw = String(env.CLAIMTRACE_DATA_MODE ?? '').trim().toLowerCase();
  if (raw === '' || raw === 'synthetic') return 'synthetic';
  if (raw === 'insurer') return 'insurer';
  throw Error('DATA_MODE_INVALID: CLAIMTRACE_DATA_MODE must be synthetic or insurer');
}

/** True when the server holds an insurer's own data (test or real). */
export const insurerData = (env: NodeJS.ProcessEnv = process.env): boolean => {
  try { return dataMode(env) === 'insurer'; } catch { return false; }
};

/** True only on a sample-data server. An invalid mode is never treated as sample data. */
export const syntheticData = (env: NodeJS.ProcessEnv = process.env): boolean => {
  try { return dataMode(env) === 'synthetic'; } catch { return false; }
};

/**
 * The database link must be verified end to end: the server checks the database's certificate, so
 * nobody in between can read or change insurer data. Accepted: sslmode=verify-full, or
 * sslmode=verify-ca together with the database's CA certificate in CLAIMTRACE_CORE_DB_CA_PEM.
 * Refused: no sslmode, require, prefer, allow, disable and anything else. The address itself is
 * never echoed (it holds the database password).
 */
export function databaseTlsProblem(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!env.DATABASE_URL) return null; // reported separately
  let mode: string | null;
  try { mode = new URL(env.DATABASE_URL).searchParams.get('sslmode'); }
  catch { return 'DATABASE_URL is not a valid PostgreSQL address: copy the full connection string from your database host and add ?sslmode=verify-full at the end.'; }
  const hasCa = /-----BEGIN CERTIFICATE-----/.test(String(env.CLAIMTRACE_CORE_DB_CA_PEM ?? ''));
  if (mode === 'verify-full') return null;
  if (mode === 'verify-ca' && hasCa) return null;
  if (mode === 'verify-ca') return 'DATABASE_URL uses sslmode=verify-ca but CLAIMTRACE_CORE_DB_CA_PEM is empty: paste your database CA certificate into CLAIMTRACE_CORE_DB_CA_PEM, or change DATABASE_URL to end with ?sslmode=verify-full.';
  const what = mode === null ? 'has no sslmode setting' : `uses sslmode=${mode}`;
  return `DATABASE_URL ${what}, so the database's certificate is not checked: change DATABASE_URL to end with ?sslmode=verify-full, or paste your database CA certificate into CLAIMTRACE_CORE_DB_CA_PEM and use ?sslmode=verify-ca.`;
}

const WEAK_SECRET = /^(changeme|change-me|secret|password|test|dev|development|example|sample)/i;

/**
 * What stops insurer mode from starting safely. Empty when every control is in place.
 * Plain sentences for the operator; no secret value is ever echoed.
 */
export function insurerModeProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = [];
  if (!env.DATABASE_URL) out.push('DATABASE_URL is not set. Insurer data must live in PostgreSQL with row-level security, not in local files.');
  const tls = databaseTlsProblem(env);
  if (tls) out.push(tls);
  if (env.CLAIMTRACE_DEV_PGLITE_DIR) out.push('CLAIMTRACE_DEV_PGLITE_DIR is set. The local development database is not allowed for insurer data.');
  if (!loginRequired(env)) out.push('Sign-in is off (NAHASHIELD_LOGIN). Insurer data always needs sign-in.');
  const secret = String(env.NAHASHIELD_AUTH_SECRET ?? '');
  if (secret.length < 32 || WEAK_SECRET.test(secret) || new Set(secret).size < 10) out.push('NAHASHIELD_AUTH_SECRET is missing or weak. Set a random value of at least 32 characters, so sign-ins survive restarts and cannot be forged.');
  if (env.NODE_ENV !== 'production') out.push('NODE_ENV is not production. Insurer data runs on a production build only.');
  if (String(env.NAHASHIELD_SAMPLE_ROLES ?? '').trim().toLowerCase() === 'on') out.push('NAHASHIELD_SAMPLE_ROLES=on. Shared sample accounts are never allowed next to insurer data.');
  // Evidence originals, investigations and look-back jobs are kept in files under this folder. On a
  // host without a persistent disk they vanish on every deploy and restart (16 Dec 2026 staging
  // rehearsal), so insurer mode needs the folder named explicitly: the persistent disk's mount path.
  if (!String(env.NAHASHIELD_DATA_DIR ?? '').trim().startsWith('/')) out.push('NAHASHIELD_DATA_DIR is not set to an absolute path. Attach a persistent disk and set NAHASHIELD_DATA_DIR to its mount path (render.insurer.yaml: /var/data); without it, evidence originals and investigations are lost on every deploy.');
  return out;
}

/** Start-up check. Throws one plain message listing everything to fix. */
export function assertDataModeStartable(env: NodeJS.ProcessEnv = process.env): DataMode {
  const mode = dataMode(env);
  if (mode === 'insurer') {
    const problems = insurerModeProblems(env);
    if (problems.length) throw Error(`INSURER_MODE_NOT_SAFE: ${problems.join(' ')}`);
  }
  return mode;
}
