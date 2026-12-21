// UX v2 switch, read by the browser. The hosting owner turns it on for everyone with
// CLAIMTRACE_UI_V2=on (server/uiSettings.ts, GET /api/ui-flags). One person can preview the new
// screens in their own browser with ?ui=v2 and go back with ?ui=v1. The switch changes only how
// screens look: who may see or do what is decided by the server on every request.
import React from 'react';

export type UiVersion = 'v1' | 'v2';
const KEY = 'claimtrace-ui-preview';

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

/** A ?ui=v2 or ?ui=v1 in the address is remembered for this browser only. */
export function previewFromSearch(search: string, s: StorageLike | null): UiVersion | null {
  const q = new URLSearchParams(search).get('ui');
  if (q === 'v2' || q === 'v1') { try { s?.setItem(KEY, q); } catch { /* storage unavailable */ } return q; }
  try { const v = s?.getItem(KEY); return v === 'v2' || v === 'v1' ? v : null; } catch { return null; }
}

/** The browser's own preview wins; otherwise the server's switch; otherwise the screens as before. */
export function resolveUi(preview: UiVersion | null, server: 'on' | 'off' | null): UiVersion {
  if (preview) return preview;
  return server === 'on' ? 'v2' : 'v1';
}

const store = (): StorageLike | null => (typeof localStorage !== 'undefined' ? localStorage : null);
const SERVER_KEY = 'claimtrace-ui-server';
// The last answer this browser saw, so a page load does not flash the old screens first.
let serverFlag: 'on' | 'off' | null = (() => { try { const v = store()?.getItem(SERVER_KEY); return v === 'on' || v === 'off' ? v : null; } catch { return null; } })();
let started = false;
const listeners = new Set<() => void>();
const preview = typeof window !== 'undefined' ? previewFromSearch(window.location.search, store()) : null;

function load() {
  if (started || typeof fetch !== 'function') return;
  started = true;
  fetch('/api/ui-flags', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { ui_v2?: string } | null) => {
      serverFlag = j?.ui_v2 === 'on' ? 'on' : 'off';
      try { store()?.setItem(SERVER_KEY, serverFlag); } catch { /* storage unavailable */ }
      listeners.forEach((l) => l());
    })
    .catch(() => { /* keep the last known answer */ });
}

/** 'v1' until the server says otherwise, unless this browser asked for a preview. */
export function useUiVersion(): UiVersion {
  React.useEffect(load, []);
  return React.useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => resolveUi(preview, serverFlag),
    () => resolveUi(preview, serverFlag),
  );
}
