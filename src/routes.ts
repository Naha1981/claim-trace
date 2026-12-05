// Single route registry: the URL parser and the navigation shell both read
// this list. Add a route here, never in two places.
export type NavRoute =
  | '/'
  | '/risk-radar'
  | '/inquiries'
  | '/bank-reconciliation'
  | '/legal-escalation'
  | '/dispatch'
  | '/finance'
  | '/document-studio'
  | '/document-intelligence'
  | '/needs-ok'
  | '/case-workspace'
  | '/ai-ops'
  | '/reports'
  | '/savings-ledger'
  | '/rand-found'
  | '/recovery'
  | '/vault'
  | '/consent'
  | '/claims'
  | '/compliance'
  | '/workforce'
  | '/ai-agents'
  | '/tools'
  | '/login'
  | '/settings'
  | '/address-verification'
  | '/sim-rica'
  | '/checks'
  | '/tenant'
  | '/rule-checks'
  | '/case-desk'
  | '/acceptance'
  | '/retro-audit'
  | '/document-forensics'
  | '/value-board'
  | '/browser-agent'
  | '/connected-agents'
  | '/voice'
  | '/ai-chat'
  | '/map-check'
  | '/network'
  | '/annotate'
  | '/leakage'
  | '/manager'
  | '/intake'
  | '/ops'
  | '/investigator'
  | '/owner'
  | '/see-worked-case-example';

export const ROUTE_REGISTRY: Array<{ route: NavRoute; prefix?: boolean }> = [
  { route: '/' },
  { route: '/risk-radar' },
  { route: '/inquiries' },
  { route: '/bank-reconciliation' },
  { route: '/legal-escalation' },
  { route: '/dispatch' },
  { route: '/finance' },
  { route: '/document-studio' },
  { route: '/document-intelligence' },

  { route: '/intake' },
  { route: '/ops' },
  { route: '/needs-ok' },
  { route: '/case-workspace' },
  { route: '/ai-ops' },
  { route: '/reports' },
  { route: '/savings-ledger' },
  { route: '/rand-found' },
  { route: '/claims' },
  { route: '/investigator' },
  { route: '/network' },
  { route: '/annotate' },
  { route: '/leakage' },
  { route: '/manager' },
  { route: '/recovery' },
  { route: '/vault' },
  { route: '/consent' },
  { route: '/compliance' },
  { route: '/workforce' },
  { route: '/tools' },
  { route: '/login' },
  { route: '/settings' },
  { route: '/address-verification' },
  { route: '/sim-rica' },
  { route: '/checks' },
  { route: '/tenant' },
  { route: '/rule-checks' },
  { route: '/case-desk' },
  { route: '/acceptance' },
  { route: '/retro-audit' },
  { route: '/document-forensics' },
  { route: '/value-board' },
  { route: '/browser-agent' },
  { route: '/connected-agents' },
  { route: '/voice' },
  { route: '/ai-chat' },
  { route: '/map-check' },
  { route: '/see-worked-case-example', prefix: true },
  { route: '/owner' },
  { route: '/ai-agents', prefix: true },
];

export function parseRouteFromLocation(): NavRoute {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/$/, '');
  const raw = window.location.pathname;
  const path = (base && raw.startsWith(base) ? raw.slice(base.length) : raw) || '/';
  for (const entry of ROUTE_REGISTRY) {
    if (path === entry.route) return path as NavRoute;
    if (entry.prefix && path.startsWith(entry.route + '/')) return path as NavRoute;
  }
  return import.meta.env?.VITE_STATIC_PREVIEW ? '/leakage' : '/';
}
