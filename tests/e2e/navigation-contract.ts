// Independently pinned navigation contract. Do not derive at runtime from
// src/navigation.ts: that would hide accidental menu removals.
// Dec 2026 screen redesign: five operating areas replace the eight-item rail.
// Legacy destinations remain in routes and search even when they are not primary tabs.
export const EXPECTED_MENU = [
  { label: 'Claims queue', path: '/claims' },
  { label: 'Before payout', path: '/before-payout' },
  { label: 'Finding reviews', path: '/finding-reviews' },
  { label: 'Needs Your OK', path: '/needs-ok' },
  { label: 'SIM swap & RICA check', path: '/sim-rica' },
  { label: 'Six-month check', path: '/six-month-check' },
  { label: 'Risk Radar', path: '/risk-radar' },
  { label: 'Relationship map', path: '/network' },
  { label: 'Investigation rooms', path: '/rooms' },
  { label: 'Recovery desk', path: '/recovery' },
  { label: 'Board & Assurance Pack', path: '/reports' },
  { label: 'Connections', path: '/connected-agents' },
  { label: 'Data sources', path: '/data-sources' },
  { label: 'AI agents', path: '/ai-agents' },
  { label: 'POPIA & audit', path: '/compliance' },
  { label: 'Acceptance map', path: '/acceptance' },
  { label: 'Sample sign-in', path: '/tenant' },
] as const;

/** Five primary operating areas, in order. */
export const EXPECTED_SECTIONS = [
  'Daily Triage',
  'Case Workspace',
  'Portfolio Intelligence',
  'Board & Finance',
  'Admin & Connections',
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
