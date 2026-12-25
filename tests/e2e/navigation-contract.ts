// Independently pinned navigation contract. Do not derive at runtime from
// src/navigation.ts: that would hide accidental menu removals.
// Dec 2026 screen redesign: five operating areas replace the eight-item rail.
// Legacy destinations remain in routes and search even when they are not primary tabs.
export const EXPECTED_MENU = [
  { label: 'Needs Your OK', path: '/needs-ok' },
  { label: 'Claims queue', path: '/claims' },
  { label: 'Before payout', path: '/before-payout' },
  { label: 'Finding reviews', path: '/finding-reviews' },
  { label: 'Document forensics', path: '/document-forensics' },
  { label: 'SIM swap & RICA check', path: '/sim-rica' },
  { label: 'Evidence vault', path: '/vault' },
  { label: 'Six-month check', path: '/six-month-check' },
  { label: 'Risk Radar', path: '/risk-radar' },
  { label: 'Relationship map', path: '/network' },
  { label: 'Investigation rooms', path: '/rooms' },
  { label: 'Legal escalation', path: '/legal-escalation' },
  { label: 'Case and recovery desk', path: '/case-desk' },
  { label: 'Bank reconciliation', path: '/bank-reconciliation' },
  { label: 'Dispatch centre', path: '/dispatch' },
  { label: 'Executive board', path: '/executive' },
  { label: 'Financial Ledger & Sign-off', path: '/value-board' },
  { label: 'Board & Assurance Pack', path: '/reports' },
  { label: 'Connections', path: '/connected-agents' },
  { label: 'Data sources', path: '/data-sources' },
  { label: 'AI agents', path: '/ai-agents' },
  { label: 'POPIA & audit', path: '/compliance' },
  { label: 'Acceptance map', path: '/acceptance' },
  { label: 'Sample sign-in', path: '/tenant' },
] as const;

/** UX v2 primary sidebar, kept separate from the legacy destination menu above. */
export const EXPECTED_V2_MENU = [
  { id: 'triage', label: 'Daily Triage', path: '/' },
  { id: 'needs-ok', label: 'Needs your OK', path: '/needs-ok' },
  { id: 'claims', label: 'Claims & cases', path: '/claims' },
  { id: 'recoveries', label: 'Recoveries', path: '/recovery' },
  { id: 'savings', label: 'Savings ledger', path: '/savings-ledger' },
  { id: 'reports', label: 'Reports', path: '/reports' },
  { id: 'vault', label: 'Evidence vault', path: '/vault' },
  { id: 'ai', label: 'AI workforce', path: '/ai-agents' },
  { id: 'consent', label: 'Consent review', path: '/consent' },
  { id: 'audit', label: 'Audit controls', path: '/compliance' },
] as const;

/** Five primary operating areas, in order. */
export const EXPECTED_SECTIONS = [
  'Daily Triage',
  'Claims & Case Workspace',
  'Portfolio Intelligence',
  'Recovery',
  'Board & Finance',
] as const;

/** Every URL that worked before the redesign must still open a page (bookmarks, links in emails, tests). */
export const PRESERVED_ROUTES = [
  '/', '/risk-radar', '/inquiries', '/bank-reconciliation', '/legal-escalation', '/dispatch', '/finance', '/document-studio',
  '/document-intelligence', '/intake', '/ops', '/needs-ok', '/case-workspace', '/finding-reviews', '/forensic-desk',
  '/external-research', '/claim-intelligence', '/ai-ops', '/reports', '/value-evidence', '/savings-ledger', '/rand-found',
  '/verification-costs', '/claims', '/investigator', '/network', '/annotate', '/leakage', '/six-month-check', '/manager', '/recovery', '/vault',
  '/consent', '/compliance', '/workforce', '/tools', '/login', '/settings', '/address-verification', '/sim-rica', '/checks',
  '/tenant', '/rule-checks', '/map-preview', '/case-desk', '/acceptance', '/retro-audit', '/document-forensics', '/value-board',
  '/browser-agent', '/connected-agents', '/voice', '/ai-chat', '/map-check', '/see-worked-case-example', '/owner', '/ai-agents',
] as const;

/** Settings inventory is a footer destination, not a new primary sidebar entry. */
export const SETTINGS_INVENTORY_CONTRACT = {
  path: '/settings/integrations',
  canonicalPath: '/settings',
  section: 'admin',
  readOnlyRole: 'head_of_forensics',
  deniedPaths: ['/settings', '/settings/users', '/settings/roles', '/settings/billing', '/settings/mfa'],
} as const;
