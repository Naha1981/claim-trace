// Light or dark, shared with the older frame (same storage key, same html attributes), so a page shown
// inside the new frame follows the same choice. Light is the default; nothing is guessed from the OS.
import React from 'react';

export type Theme = 'light' | 'dark';
export const THEME_KEY = 'nahashield-theme';

export function readTheme(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): Theme {
  try { return storage?.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
}

export function applyTheme(theme: Theme, root: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null): void {
  if (!root) return;
  root.classList.toggle('dark', theme === 'dark');
  root.dataset.theme = theme;
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = React.useState<Theme>(() => readTheme());
  React.useEffect(() => {
    applyTheme(theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* storage unavailable */ }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))];
}
