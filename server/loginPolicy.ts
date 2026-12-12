/**
 * Is sign-in required on /api? One rule, used everywhere:
 * - NAHASHIELD_LOGIN=on  -> yes
 * - NAHASHIELD_LOGIN=off -> no (allowed only on a synthetic-data host; see below)
 * - unset                -> yes in production (NODE_ENV=production), no on a developer machine.
 * A deploy that forgets the variable is therefore closed, not open.
 */
export function loginRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = String(env.NAHASHIELD_LOGIN ?? '').trim().toLowerCase();
  if (v === 'on') return true;
  if (v === 'off') return false;
  return env.NODE_ENV === 'production';
}

/** Sign-in must be on for anything but synthetic sample data. Refuse to start otherwise. */
export function assertLoginForRealData(env: NodeJS.ProcessEnv = process.env): void {
  const mode = env.CLAIMTRACE_DATA_MODE || 'synthetic';
  if (mode !== 'synthetic' && !loginRequired(env)) {
    throw Error('LOGIN_REQUIRED_FOR_REAL_DATA: sign-in cannot be switched off (NAHASHIELD_LOGIN=off) in any data mode other than synthetic.');
  }
}
