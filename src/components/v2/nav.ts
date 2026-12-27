// The main places in the UX v2 sidebar, in the insurers' order. Each opens a page that already
// exists; the new menu only changes how people get there.

export interface V2NavItem { id: string; label: string; route: string; short: string; match: (route: string) => boolean }

export const V2_NAV: readonly V2NavItem[] = [
  { id: 'triage', label: 'Daily Triage', route: '/', short: 'Triage', match: (r) => r === '/' },
  { id: 'needs-ok', label: 'Needs your OK', route: '/needs-ok', short: 'OK', match: (r) => r === '/needs-ok' },
  { id: 'claims', label: 'Claims & cases', route: '/claims', short: 'Claims', match: (r) => r === '/claims' || r === '/intake' || r === '/case-workspace' || r === '/claim-report' },
  { id: 'recoveries', label: 'Recoveries', route: '/recovery', short: 'Recover', match: (r) => r === '/recovery' },
  { id: 'savings', label: 'Savings ledger', route: '/savings-ledger', short: 'Savings', match: (r) => r === '/savings-ledger' || r === '/rand-found' },
  { id: 'reports', label: 'Reports', route: '/reports', short: 'Reports', match: (r) => r === '/reports' },
  { id: 'vault', label: 'Evidence vault', route: '/vault', short: 'Vault', match: (r) => r === '/vault' },
  { id: 'ai', label: 'AI workforce', route: '/ai-agents', short: 'AI', match: (r) => r.startsWith('/ai-agents') },
  { id: 'consent', label: 'Consent review', route: '/consent', short: 'Consent', match: (r) => r === '/consent' },
  { id: 'audit', label: 'Audit controls', route: '/compliance', short: 'Audit', match: (r) => r === '/compliance' },
];

// The sidebar reads as four sections, not ten peers (ruling: group headers now, Reports folds
// into Savings-ledger tabs before pilot one). Every item stays in V2_NAV; this only groups them.
export const V2_NAV_GROUPS: ReadonlyArray<{ id: string; label: string; items: ReadonlyArray<string> }> = [
  { id: 'work', label: 'Work', items: ['triage', 'needs-ok', 'claims'] },
  { id: 'risk', label: 'Risk and value', items: ['recoveries', 'savings', 'reports'] },
  { id: 'assurance', label: 'Assurance', items: ['vault', 'consent', 'audit'] },
  { id: 'platform', label: 'Platform', items: ['ai'] },
];

/** Pages that open with the collapsed rail so the claim gets the full width (screens 07 to 09). */
export const RAIL_ROUTES: readonly string[] = ['/case-workspace'];

/** Pages drawn with the new v2 screens; every other page keeps its current content inside the new shell. */
export const V2_SCREENS: readonly string[] = ['/', '/claims', '/intake', '/case-workspace'];
