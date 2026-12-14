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

const WEAK_SECRET = /^(changeme|change-me|secret|password|test|dev|development|example|sample)/i;

/**
 * What stops insurer mode from starting safely. Empty when every control is in place.
 * Plain sentences for the operator; no secret value is ever echoed.
 */
export function insurerModeProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = [];
  if (!env.DATABASE_URL) out.push('DATABASE_URL is not set. Insurer data must live in PostgreSQL with row-level security, not in local files.');
  if (env.CLAIMTRACE_DEV_PGLITE_DIR) out.push('CLAIMTRACE_DEV_PGLITE_DIR is set. The local development database is not allowed for insurer data.');
  if (!loginRequired(env)) out.push('Sign-in is off (NAHASHIELD_LOGIN). Insurer data always needs sign-in.');
  const secret = String(env.NAHASHIELD_AUTH_SECRET ?? '');
  if (secret.length < 32 || WEAK_SECRET.test(secret) || new Set(secret).size < 10) out.push('NAHASHIELD_AUTH_SECRET is missing or weak. Set a random value of at least 32 characters, so sign-ins survive restarts and cannot be forged.');
  if (env.NODE_ENV !== 'production') out.push('NODE_ENV is not production. Insurer data runs on a production build only.');
  if (String(env.NAHASHIELD_SAMPLE_ROLES ?? '').trim().toLowerCase() === 'on') out.push('NAHASHIELD_SAMPLE_ROLES=on. Shared sample accounts are never allowed next to insurer data.');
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
