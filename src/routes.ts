// Single route registry: the URL parser and the navigation shell both read
// this list. Add a route here, never in two places.
export type NavRoute =
  | '/'
  | '/executive'
  | '/risk-radar'
  | '/inquiries'
  | '/bank-reconciliation'
  | '/legal-escalation'
  | '/dispatch'
  | '/finance'
  | '/document-studio'
  | '/document-intelligence'
  | '/needs-ok'
  | '/claim-report'
  | '/case-workspace'
  | '/finding-reviews'
  | '/forensic-desk'
  | '/external-research'
  | '/claim-intelligence'
  | '/ai-ops'
  | '/reports'
  | '/value-evidence'
  | '/savings-ledger'
  | '/rand-found'
  | '/verification-costs'
  | '/data-sources'
  | '/integrations'
  | '/settings/integrations'
  | '/recovery'
  | '/vault'
  | '/intake-snapshot'
  | '/reconcile'
  | '/proposed-internal-controls'
  | '/consent'
  | '/claims'
  | '/compliance'
  | '/workforce'
  | '/regulator-proof'
  | '/ai-agents'
  | '/tools'
  | '/login'
  | '/settings'
  | '/address-verification'
  | '/sim-rica'
  | '/rooms'
  | '/hub'
  | '/agent-operations'
  | '/checks'
  | '/tenant'
  | '/rule-checks'
  | '/map-preview'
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
  | '/workbench'
  | '/six-month-check'
  | '/before-payout'
  | '/claimant-portal'
  | '/ai-governance'
  | '/manager'
  | '/intake'
  | '/ops'
  | '/investigator'
  | '/owner'
  | '/see-worked-case-example'
  | '/not-found';

export const ROUTE_REGISTRY: Array<{ route: NavRoute; prefix?: boolean }> = [
  { route: '/' },
  { route: '/executive' },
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
  { route: '/claim-report' },
  { route: '/case-workspace' },
  { route: '/finding-reviews' },
  { route: '/forensic-desk' },
  { route: '/external-research' },
  { route: '/claim-intelligence' },
  { route: '/ai-ops' },
  { route: '/reports' },
  { route: '/value-evidence' },
  { route: '/savings-ledger' },
  { route: '/rand-found' },
  { route: '/verification-costs' },
  { route: '/data-sources' },
  { route: '/claims' },
  { route: '/investigator' },
  { route: '/network' },
  { route: '/annotate' },
  { route: '/leakage' },
  { route: '/workbench' },
  { route: '/six-month-check' },
  { route: '/before-payout' },
  { route: '/claimant-portal' },
  { route: '/ai-governance' },
  { route: '/manager' },
  { route: '/recovery' },
  { route: '/vault' },
  { route: '/intake-snapshot' },
  { route: '/reconcile' },
  { route: '/proposed-internal-controls' },
  { route: '/consent' },
  { route: '/compliance' },
  { route: '/workforce' },
  { route: '/regulator-proof' },
  { route: '/tools' },
  { route: '/login' },
  { route: '/settings' },
  { route: '/settings/integrations' },
  { route: '/integrations' },
  { route: '/address-verification' },
  { route: '/sim-rica' },
  { route: '/rooms', prefix: true },
  { route: '/hub' },
  { route: '/agent-operations' },
  { route: '/checks' },
  { route: '/tenant' },
  { route: '/rule-checks' },
  { route: '/map-preview' },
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
  return '/not-found';
}

/** Retired paths and where they now live. Destinations are fixed here, never read from a URL. */
const LEGACY_ALIASES: Partial<Record<NavRoute, NavRoute>> = {
  '/data-sources': '/settings/integrations',
  '/integrations': '/settings/integrations',
  '/workforce': '/ai-agents/team' as NavRoute,
  '/regulator-proof': '/proposed-internal-controls',
};

/** Resolve the retired workspace entry without losing the chosen tool.
 * Only this known local alias redirects; query values are never destinations.
 * Keeping search/hash verbatim preserves existing bookmarks and command links.
 */
export function legacyWorkforceRedirectHref(
  route: NavRoute,
  search: string,
  hash: string,
  baseUrl = '/',
): string | null {
  const destination = LEGACY_ALIASES[route];
  if (!destination) return null;
  // Vite may supply a deployment subpath. Never build a protocol-relative or
  // external redirect from configuration or a query-string value.
  if (!baseUrl.startsWith('/') || baseUrl.startsWith('//') || /[?#\\]/.test(baseUrl)) throw Error('Expected a local application base path');
  if ((search && !search.startsWith('?')) || (hash && !hash.startsWith('#'))) throw Error('Expected URL search and hash components');
  return baseUrl.replace(/\/$/, '') + destination + search + hash;
}
