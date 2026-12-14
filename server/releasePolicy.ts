import { assertDataModeStartable } from './dataMode';

/**
 * The data-mode gate used at start-up and by each feature before it runs.
 * Sample data (synthetic) and the insurer's own data (insurer) are both allowed.
 * Insurer mode needs the hosting controls in server/dataMode.ts (PostgreSQL,
 * sign-in on, a strong sign-in secret, a production build). Any other mode
 * name is refused, so a typo never opens a mode nobody chose.
 */
export function assertEvaluationRelease(env: NodeJS.ProcessEnv = process.env) {
  try { assertDataModeStartable(env); }
  catch (e) {
    const msg = String((e as Error).message ?? '');
    throw Error(msg.startsWith('INSURER_MODE_NOT_SAFE') ? msg : 'LIVE_DATA_RELEASE_BLOCKED: CLAIMTRACE_DATA_MODE must be synthetic or insurer.');
  }
}
