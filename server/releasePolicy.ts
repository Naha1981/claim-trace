/** Not a production certificate. The current persistence/RBAC/Finance stack
 * has not passed insurer release acceptance, so this build refuses live mode.
 * A purported approval reference must not bypass missing technical controls.
 */
export function assertEvaluationRelease(env: NodeJS.ProcessEnv = process.env) {
  const mode = env.CLAIMTRACE_DATA_MODE || 'synthetic';
  if (mode !== 'synthetic') throw Error('LIVE_DATA_RELEASE_BLOCKED: this build supports synthetic evaluation only. Insurer RLS, portfolio authorisation, privacy, Finance and disaster-recovery acceptance remain outstanding.');
}
