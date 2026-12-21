// The organisation name the server sent with the app state (/api/state), kept here so the v2
// frame shows the same name on every page, including pages that do not load the app state.
import React from 'react';

let name: string | null = null;
const listeners = new Set<() => void>();

export function setV2OrgName(next: string | null | undefined): void {
  const v = next && next.trim() ? next.trim() : null;
  if (v === name) return;
  name = v;
  listeners.forEach((l) => l());
}

export function useV2OrgName(): string | null {
  return React.useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => name,
    () => name,
  );
}
