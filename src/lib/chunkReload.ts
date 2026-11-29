// Recover from a stale chunk after a release: reload once, never loop.
const KEY = 'claimtrace-chunk-reload-at';
const WINDOW_MS = 60_000;

export function isChunkLoadError(input: unknown): boolean {
  const msg = typeof input === 'string' ? input : (input as { message?: string } | null)?.message ?? '';
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed|ChunkLoadError/i.test(msg);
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

export function installChunkReload(): void {
  const deps: ReloadDeps = {
    get: (k) => sessionStorage.getItem(k),
    set: (k, v) => sessionStorage.setItem(k, v),
    reload: () => location.reload(),
    now: () => Date.now(),
  };
  window.addEventListener('vite:preloadError', (e) => { e.preventDefault(); reloadOnceForChunkError(deps); });
  window.addEventListener('unhandledrejection', (e) => { if (isChunkLoadError(e.reason)) reloadOnceForChunkError(deps); });
  window.addEventListener('error', (e) => { if (isChunkLoadError(e.message)) reloadOnceForChunkError(deps); });
}
