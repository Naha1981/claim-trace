// Practice screens: they run on built-in made-up data and say so on screen. They stay on the sample
// site so a prospect sees the whole product, but inside an insurer's own workspace they are not shown
// at all: no menu entry, no tab, no tile, no search or voice result, and a direct address shows the
// calm "not for your role" page. One flag decides it: the existing data mode (server/dataMode.ts),
// never a separate setting. PR #93 review, 15 Dec 2026.
import React from 'react';
import { useDataMode, type DataMode } from './uiSettings';

/** Whole screens that only run on built-in made-up data. */
export const PRACTICE_ROUTES: readonly string[] = [
  '/retro-audit',          // Six-month audit: scans a built-in fictional paid-claims file
  '/network',              // Relationship map: fictional records
  '/checks',               // Risk scores & forensics: sample data, fictional
  '/rule-checks',          // SIM, RICA, mule rules: fictional inputs
  '/case-desk',            // Case and recovery desk: fictional cases
  '/bank-reconciliation',  // Bank reconciliation: SYN- example statement; its store reports synthetic_only (server/enterpriseOperations.ts)
  '/value-evidence',       // Evidence & value: sample workspace, not live evidence
  '/verification-costs',   // Verification costs: fictional policy book, simulated providers
  '/tenant',               // Sample sign-in: fictional accounts on a sample tenant
  '/document-intelligence',// Document intelligence: fictional test copy
  '/forensic-desk',        // Forensic Intelligence Desk: fictional training exercises
  '/external-research',    // External research: synthetic evaluation
  '/annotate',             // Evidence annotation: sample research preview
  '/acceptance',           // Acceptance map (Help): "All figures are fictional sample data"
];

/** Practice parts inside a real screen, and the old addresses that open them. */
export const PRACTICE_HUB_AREAS: readonly string[] = ['workforce']; // AI agents "Pick a task": built-in fictional files
const PRACTICE_PREFIXES: readonly string[] = [
  '/ai-agents/team',            // AI agents "Pick a task"
  '/see-worked-case-example',   // Example (Help): one fictional claim at "Sample Insurer", seeded on a demo tenant
];
export const PRACTICE_OLD_ADDRESSES: readonly string[] = [
  '/workforce', // old address of AI agents "Pick a task"
  '/manager',   // old address of the Executive board's sample "Six-month book" view
];
/** Six-month check tabs that run on a generated made-up book, not the insurer's file. */
export const PRACTICE_LAB_TABS: readonly string[] = ['blind', 'plant', 'story', 'fairness', 'proves'];
/** The Executive board view that shows the sample six-month book (ManagerWorkspace). */
export const PRACTICE_VALUE_VIEW = 'claims';

/** The one flag: practice screens are hidden whenever the server holds an insurer's own data. */
export const practiceHidden = (mode: DataMode): boolean => mode === 'insurer';

export function isPracticeRoute(path: string): boolean {
  const p = (path.split(/[?#]/)[0] || '/').replace(/\/+$/, '') || '/';
  if (PRACTICE_ROUTES.includes(p) || PRACTICE_OLD_ADDRESSES.includes(p)) return true;
  return PRACTICE_PREFIXES.some((x) => p === x || p.startsWith(x + '/'));
}

/** True when this route may be shown: always on sample data; never a practice screen on insurer data. */
export const routeShown = (mode: DataMode, path: string): boolean => !(practiceHidden(mode) && isPracticeRoute(path));

export function usePracticeHidden(): boolean { return practiceHidden(useDataMode()); }

/** The calm page a direct address to a practice screen shows inside an insurer's workspace. */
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
