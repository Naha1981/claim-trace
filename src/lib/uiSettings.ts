// Reads the hosting owner's menu settings once per page load (see server/uiSettings.ts).
// The starting value is worked out when the site is built, by the same rule the server uses, so
// the menu does not flicker; the live answer only changes it if the switch was flipped since.
// If the live settings cannot be read, the starting value stays.
import React from 'react';
import type { SectionId } from '../navigation';

export type AgentsMenu = 'loading' | 'on' | 'off';

/** Kept for compatibility; the switch now filters agent pages without hiding workspace administration. */
export const AGENTS_SWITCH_SECTIONS: readonly SectionId[] = [];

declare const __CT_AGENTS_MENU_DEFAULT__: string | undefined;
const BUILD_DEFAULT: AgentsMenu = typeof __CT_AGENTS_MENU_DEFAULT__ === 'string' && __CT_AGENTS_MENU_DEFAULT__ === 'off' ? 'off' : 'on';

let state: AgentsMenu = BUILD_DEFAULT;

/** Which data the screens show: sample data, or the insurer's own claims (server/dataMode.ts). */
export type DataMode = 'synthetic' | 'insurer';
declare const __CT_DATA_MODE_DEFAULT__: string | undefined;
let dataModeState: DataMode = typeof __CT_DATA_MODE_DEFAULT__ === 'string' && __CT_DATA_MODE_DEFAULT__ === 'insurer' ? 'insurer' : 'synthetic';
let started = false;
const listeners = new Set<() => void>();
const set = (s: AgentsMenu) => { state = s; listeners.forEach((l) => l()); };

function load() {
  if (started) return;
  started = true;
  if (typeof fetch !== 'function') return;
  fetch('/api/ui-settings', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j: { ai_agents_menu?: string; data_mode?: string }) => {
      if (j.data_mode === 'insurer' || j.data_mode === 'synthetic') dataModeState = j.data_mode;
      if (j.ai_agents_menu === 'on' || j.ai_agents_menu === 'off') set(j.ai_agents_menu); else set(state);
    })
    .catch(() => { /* keep the starting value */ });
}

export function useAgentsMenu(): AgentsMenu {
  React.useEffect(load, []);
  return React.useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => state,
    () => state,
  );
}

/** 'insurer' when the screens show the insurer's own claims: sample-data labels are then hidden. */
export function useDataMode(): DataMode {
  React.useEffect(load, []);
  return React.useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => dataModeState,
    () => dataModeState,
  );
}

/** For tests only. */
export function __setDataModeForTest(m: DataMode) { started = true; dataModeState = m; set(state); }

/** For tests only. */
export function __setAgentsMenuForTest(s: AgentsMenu) { started = true; set(s); }
