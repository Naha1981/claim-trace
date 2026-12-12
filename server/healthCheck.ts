/**
 * Why /api/health should answer 503, or null when the server is fit to serve.
 * - With a database, it must answer a ping within the time limit. A dead
 *   database reads as unavailable so the platform holds traffic, instead of ok
 *   with stale memory behind it.
 * - Saved state (server/stateDb.ts) that cannot be written, or that another
 *   server has changed, is also unavailable.
 * Messages are plain words; no connection details or error codes.
 */
export interface SavedStateHealth { attached: boolean; healthy: boolean; conflict: boolean }

export async function healthProblem(opts: {
  ping?: () => Promise<unknown>;
  saved: SavedStateHealth;
  timeoutMs?: number;
}): Promise<string | null> {
  if (opts.ping) {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_r, reject) => { timer = setTimeout(() => reject(Error('timeout')), opts.timeoutMs ?? 3000); timer.unref(); });
    try { await Promise.race([opts.ping(), timeout]); }
    catch { return 'The database is not answering. No data is served until it is back.'; }
    finally { clearTimeout(timer); }
  }
  if (opts.saved.attached && !opts.saved.healthy) {
    return opts.saved.conflict
      ? 'Another server is writing the same data. This server has stopped saving.'
      : 'Recent changes are not yet saved to the database. Retrying.';
  }
  return null;
}
