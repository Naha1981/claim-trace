// Recover from a stale chunk after a release, or a host that is still waking:
// reload with backoff, a bounded number of times, never loop.
const KEY = 'claimtrace-chunk-reload-at';
const WINDOW_MS = 60_000;

export function isChunkLoadError(input: unknown): boolean {
  const msg = typeof input === 'string' ? input : (input as { message?: string } | null)?.message ?? '';
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed|ChunkLoadError|Expected a JavaScript module script|Failed to load module script|module script.*MIME|Unable to preload|dynamically imported module/i.test(msg);
}

export interface ReloadDeps {
  get: (k: string) => string | null;
  set: (k: string, v: string) => void;
  reload: () => void;
  now: () => number;
}

/** Returns true when a reload was triggered. At most one reload per minute. */
export function reloadOnceForChunkError(deps: ReloadDeps): boolean {
  let last = 0;
  try { last = Number(deps.get(KEY) ?? 0); } catch { last = 0; }
  const now = deps.now();
  if (last && now - last < WINDOW_MS) return false;
  try { deps.set(KEY, String(now)); } catch { /* storage blocked: still reload once */ }
  deps.reload();
  return true;
}

// After a quiet spell the host can answer 502 for a few seconds while it wakes.
// Retry with growing gaps instead of giving up after one reload.
const BACKOFF_KEY = 'claimtrace-chunk-retries';
export const BACKOFF_DELAYS_MS = [0, 2_000, 5_000, 10_000, 15_000];
const BACKOFF_WINDOW_MS = 3 * 60_000;

export interface BackoffDeps extends ReloadDeps { schedule: (fn: () => void, ms: number) => void }

/** Schedules a reload with backoff. Returns the delay used, or null once the retries are spent (no loop). */
export function reloadWithBackoff(deps: BackoffDeps): number | null {
  const now = deps.now();
  let hits: number[] = [];
  try { hits = (JSON.parse(deps.get(BACKOFF_KEY) ?? '[]') as number[]).filter((t) => typeof t === 'number' && now - t < BACKOFF_WINDOW_MS); } catch { hits = []; }
  if (hits.length >= BACKOFF_DELAYS_MS.length) return null;
  const delay = BACKOFF_DELAYS_MS[hits.length];
  hits.push(now);
  try { deps.set(BACKOFF_KEY, JSON.stringify(hits)); } catch { /* storage blocked: retry once only */ if (hits.length > 1) return null; }
  deps.schedule(() => deps.reload(), delay);
  return delay;
}

export function browserBackoffDeps(): BackoffDeps {
  return {
    get: (k) => sessionStorage.getItem(k),
    set: (k, v) => sessionStorage.setItem(k, v),
    reload: () => location.reload(),
    now: () => Date.now(),
    schedule: (fn, ms) => { window.setTimeout(fn, ms); },
  };
}

let pending = false;
export function installChunkReload(): void {
  const deps = browserBackoffDeps();
  const retry = () => { if (pending) return; pending = reloadWithBackoff(deps) !== null; };
  window.addEventListener('vite:preloadError', (e) => { e.preventDefault(); retry(); });
  window.addEventListener('unhandledrejection', (e) => { if (isChunkLoadError(e.reason)) retry(); });
  window.addEventListener('error', (e) => { if (isChunkLoadError(e.message)) retry(); });
}
