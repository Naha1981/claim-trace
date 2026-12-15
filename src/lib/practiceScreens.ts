// Practice-only screens: the three screens that run only on built-in made-up data and are not part of an
// insurer's workflow. Per the app's own feature inventory (78 features), only these three are practice-only.
// They stay on the sample/demo site exactly as they are. Inside an insurer's own workspace they are
// unreachable: no menu entry, no tile, no search or voice result, and a direct address shows the calm
// "not for your role" page. One flag decides it: the existing data mode (server/dataMode.ts), never a
// separate setting. Everything else, including the whole AI agents section, stays visible.
// PR #93 review, 15 Dec 2026.
import React from 'react';
import { useDataMode, type DataMode } from './uiSettings';

/** The only practice-only screens. Nothing else is hidden from an insurer. */
export const PRACTICE_ROUTES: readonly string[] = [
  '/acceptance',              // Acceptance map: "All figures are fictional sample data"
  '/tenant',                  // Sample sign-in: fictional accounts on a sample tenant
  '/see-worked-case-example', // Worked case example: one fictional claim, seeded on a demo tenant
];

/** The one flag: practice-only screens are hidden whenever the server holds an insurer's own data. */
export const practiceHidden = (mode: DataMode): boolean => mode === 'insurer';

/** True for a practice-only screen, including sub-pages of the worked example (/see-worked-case-example/...). */
export function isPracticeRoute(path: string): boolean {
  const p = (path.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/';
  return PRACTICE_ROUTES.some((r) => p === r || p.startsWith(r + '/'));
}

/** True when this route may be shown: always on sample data; never a practice-only screen on insurer data. */
export const routeShown = (mode: DataMode, path: string): boolean => !(practiceHidden(mode) && isPracticeRoute(path));

/** The calm page a direct address to a practice-only screen shows inside an insurer's workspace. */
export const NOT_FOR_ROLE_TEXT = 'This page is a practice screen that runs on built-in made-up data, so it is not part of your organisation\u2019s workspace. Everything for your own claims is in the menu.';
export function PracticeNotForRole({ onHome }: { onHome: () => void }) {
  return React.createElement('section', { className: 'ct-card', 'aria-labelledby': 'not-for-role-title', 'data-testid': 'practice-not-for-role' },
    React.createElement('h1', { id: 'not-for-role-title' }, 'Not for your role'),
    React.createElement('p', { className: 'ct-sub', role: 'status' }, NOT_FOR_ROLE_TEXT),
    React.createElement('button', { type: 'button', className: 'ct-btn-primary', onClick: onHome }, 'Go to Home'),
  );
}

/** Shows a link or tile only when its destination is part of this workspace (always, on sample data). */
export function ShownIf({ route, children }: { route: string; children: React.ReactNode }) {
  const mode = useDataMode();
  return routeShown(mode, route) ? React.createElement(React.Fragment, null, children) : null;
}
