// Independently pinned navigation contract. Do not derive at runtime from
// src/navigation.ts: that would hide accidental menu removals.
// Dec 2026 redesign: eight primary sections (plus Settings and Help) replace the
// five long groups. Every one of the previous 41 destinations is still in the
// menu under a plainer name, and /executive holds the former Value overview.
export const EXPECTED_MENU = [
  { label: 'Home', path: '/' },
  // 19 Dec 2026: "Needs your OK" is a panel on Home, not a menu item, and the
  // developer screens left the Investigate tab row. Both pages still open by
  // URL and are still found by search; PRESERVED_ROUTES below is unchanged.
  { label: 'Claims queue', path: '/claims' },
  { label: 'Before payout', path: '/before-payout' },
  { label: 'Finding reviews', path: '/finding-reviews' },
  { label: 'Inquiries & WhatsApp', path: '/inquiries' },
  { label: 'Claimant portal', path: '/claimant-portal' },
  { label: 'Intake', path: '/intake' },
  { label: 'Intake snapshot', path: '/intake-snapshot' },
  { label: 'Close & reconcile', path: '/reconcile' },
  { label: 'Look-back scan', path: '/leakage' },
  { label: 'Six-month check', path: '/six-month-check' },
  { label: 'Six-month audit', path: '/retro-audit' },
  { label: 'Case workspace', path: '/case-workspace' },
  { label: 'Investigation rooms', path: '/rooms' },
  { label: 'Risk Radar', path: '/risk-radar' },
  { label: 'Relationship map', path: '/network' },
  { label: 'Document forensics', path: '/document-forensics' },
  { label: 'Address check', path: '/address-verification' },
  { label: 'SIM swap & RICA check', path: '/sim-rica' },
  { label: 'Risk scores & forensics', path: '/checks' },
  { label: 'Recovery desk', path: '/recovery' },
  { label: 'Legal escalation', path: '/legal-escalation' },
  { label: 'Case and recovery desk', path: '/case-desk' },
  { label: 'Bank reconciliation', path: '/bank-reconciliation' },
  { label: 'Dispatch centre', path: '/dispatch' },
  { label: 'Savings ledger', path: '/savings-ledger' },
  { label: 'Executive board', path: '/executive' },
  { label: 'Evidence & value', path: '/value-evidence' },
  { label: 'Rand found', path: '/rand-found' },
  { label: 'Verification costs', path: '/verification-costs' },
  { label: 'Finance sign-off', path: '/value-board' },
  { label: 'Finance & invoices', path: '/finance' },
  { label: 'Board reports', path: '/reports' },
  { label: 'Document studio', path: '/document-studio' },
  { label: 'AI agents', path: '/ai-agents' },
  { label: 'Agent operations hub', path: '/ai-agents/hub' },
  { label: 'Scheduled checks', path: '/ops' },
  { label: 'Agent connections', path: '/connected-agents' },
  { label: 'POPIA & audit trail', path: '/compliance' },
  { label: 'Evidence vault', path: '/vault' },
  { label: 'Proposed internal controls', path: '/proposed-internal-controls' },
  { label: 'AI governance', path: '/ai-governance' },
  { label: 'Consent', path: '/consent' },
  { label: 'Settings', path: '/settings' },
  { label: 'Data sources', path: '/data-sources' },
  { label: 'Connected accounts', path: '/tools' },
  { label: 'Sign in', path: '/login' },
  { label: 'Example', path: '/see-worked-case-example' },
  { label: 'Acceptance map', path: '/acceptance' },
  { label: 'Sample sign-in', path: '/tenant' },
] as const;

/** The eight primary rail sections, in order. */
export const EXPECTED_SECTIONS = ['Home', 'Claims', 'Look-back', 'Investigate', 'Recovery', 'Value & Reports', 'AI agents', 'Compliance'] as const;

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
