// One navigation model for the shell, search, voice and tests.
// Eight primary sections in the rail; every page belongs to exactly one section
// and shows up in that section's tab row. Demo and admin pages live in Help.
import type { NavRoute } from './routes';

export type SectionId =
  | 'home' | 'claims' | 'lookback' | 'investigate' | 'recovery' | 'value' | 'agents' | 'compliance'
  | 'settings' | 'help';

export interface NavPage {
  route: NavRoute;
  label: string;
  /** One plain sentence shown under the page title. */
  intro: string;
  /** Reached from the section's tab row (true) or only from search/links. */
  tab?: boolean;
}

export interface NavSection {
  id: SectionId;
  label: string;
  /** Where the rail item lands. */
  home: NavRoute;
  placement: 'primary' | 'footer' | 'help';
  pages: NavPage[];
}

export const NAV_SECTIONS: NavSection[] = [
  { id: 'home', label: 'Home', home: '/', placement: 'primary', pages: [
    { route: '/', label: 'Home', intro: 'What needs you today, and the money protected so far.', tab: true },
    // "Needs your OK" is a panel on Home now. The page stays reachable by URL and by
    // search; it is no longer a second menu item beside Home.
    { route: '/needs-ok', label: 'Needs your OK', intro: 'Claims waiting for a person to decide, nearest deadline first.' },
  ] },
  { id: 'claims', label: 'Claims', home: '/claims', placement: 'primary', pages: [
    { route: '/claims', label: 'Claims queue', intro: 'Every open claim, ranked by deadline and amount.', tab: true },
    { route: '/before-payout', label: 'Before payout', intro: 'Check open claims against your whole book before you pay, inside 48 hours.', tab: true },
    { route: '/finding-reviews', label: 'Finding reviews', intro: 'Signed reviews of findings, with sources attached.', tab: true },
    { route: '/inquiries', label: 'Inquiries & WhatsApp', intro: 'Draft requests to claimants and providers, sent only by a person.', tab: true },
    { route: '/claimant-portal', label: 'Claimant portal', intro: 'What a family sees when they claim, on the web or on WhatsApp.', tab: true },
    { route: '/intake', label: 'Intake', intro: 'Bring claims in from files, systems or webhooks.', tab: true },
    { route: '/intake-snapshot', label: 'Intake snapshot', intro: 'What each claim said at first notice, field by field, sealed.', tab: true },
    { route: '/reconcile', label: 'Close & reconcile', intro: 'Record the outcome and see what intake got right and wrong.', tab: true },
  ] },
  { id: 'lookback', label: 'Look-back', home: '/leakage', placement: 'primary', pages: [
    { route: '/leakage', label: 'Look-back scan', intro: 'Upload claims you already paid and see what slipped through.', tab: true },
    { route: '/six-month-check', label: 'Six-month check', intro: 'Check six months of claims for patterns across claims, with column mapping and board-ready results.', tab: true },
    { route: '/retro-audit', label: 'Six-month audit', intro: 'Run a large historic file in chunks and sort leads by strength.', tab: true },
  ] },
  { id: 'investigate', label: 'Investigate', home: '/case-workspace', placement: 'primary', pages: [
    { route: '/case-workspace', label: 'Case workspace', intro: 'Everything about one claim: evidence, timeline and findings.', tab: true },
    { route: '/rooms', label: 'Investigation rooms', intro: 'People and AI agents in one live room.', tab: true },
    { route: '/risk-radar', label: 'Risk Radar', intro: 'Signals across providers and parlours, each linked to its source.', tab: true },
    { route: '/network', label: 'Relationship map', intro: 'Shared people, accounts and addresses across claims.', tab: true },
    { route: '/document-forensics', label: 'Document forensics', intro: 'Check documents for date, ID and signature problems.', tab: true },
    { route: '/address-verification', label: 'Address check', intro: 'Check an address five ways, then a person records the review.', tab: true },
    { route: '/sim-rica', label: 'SIM swap & RICA check', intro: 'Phone-number signals for a claim, for a person to weigh.', tab: true },
    { route: '/checks', label: 'Risk scores & forensics', intro: 'Scores for claims, agents and providers, with the reasons.', tab: true },
  ] },
  { id: 'recovery', label: 'Recovery', home: '/recovery', placement: 'primary', pages: [
    { route: '/recovery', label: 'Recovery desk', intro: 'Cases worth recovering, sorted by expected net recovery.', tab: true },
    { route: '/legal-escalation', label: 'Legal escalation', intro: 'Compare legal routes and prepare a draft pack for counsel.', tab: true },
    { route: '/case-desk', label: 'Case and recovery desk', intro: 'Assign cases and track recovery, death and consent steps.', tab: true },
    { route: '/bank-reconciliation', label: 'Bank reconciliation', intro: 'Match bank lines to recoveries before anything counts as cash.', tab: true },
    { route: '/dispatch', label: 'Dispatch centre', intro: 'Reviewed packs that are ready to deliver.', tab: true },
  ] },
  { id: 'value', label: 'Value & Reports', home: '/savings-ledger', placement: 'primary', pages: [
    { route: '/savings-ledger', label: 'Savings ledger', intro: 'Every Rand protected, saved, found and recovered, with its evidence.', tab: true },
    { route: '/executive', label: 'Executive board', intro: 'Net value for the board, with costs taken off.', tab: true },
    { route: '/value-evidence', label: 'Evidence & value', intro: 'The evidence trail behind each value figure.', tab: true },
    { route: '/rand-found', label: 'Rand found', intro: 'A sealed statement of savings found.', tab: true },
    { route: '/verification-costs', label: 'Verification costs', intro: 'What each check costs and what it saved.', tab: true },
    { route: '/value-board', label: 'Finance sign-off', intro: 'Two people sign off each figure before it counts.', tab: true },
    { route: '/finance', label: 'Finance & invoices', intro: 'Contract lines and draft invoice arithmetic.', tab: true },
    { route: '/reports', label: 'Board reports', intro: 'Board, forensic and finance reports, every number linked to its source.', tab: true },
    { route: '/document-studio', label: 'Document studio', intro: 'Board snapshots and draft PDFs.', tab: true },
  ] },
  { id: 'agents', label: 'AI agents', home: '/ai-agents', placement: 'primary', pages: [
    { route: '/ai-agents', label: 'AI agents', intro: 'Describe the task or pick an assistant; you approve every step.', tab: true },
    { route: '/ai-agents/hub' as NavRoute, label: 'Agent operations hub', intro: 'Every agent, what it is doing, and what needs you.', tab: true },
    { route: '/ops', label: 'Scheduled checks', intro: 'Checks that run on a timetable and only prepare drafts.', tab: true },
    { route: '/connected-agents', label: 'Agent connections', intro: 'Sample apps the agents can reach, each behind an approval.', tab: true },
  ] },
  { id: 'compliance', label: 'Compliance', home: '/compliance', placement: 'primary', pages: [
    { route: '/compliance', label: 'POPIA & audit trail', intro: 'Who did what, when, and the safeguards behind it.', tab: true },
    { route: '/vault', label: 'Evidence vault', intro: 'Every piece of evidence, sealed and in order.', tab: true },
    { route: '/proposed-internal-controls', label: 'Proposed internal controls', intro: 'Our proposed controls for intake checks, overrides and variance, measured on your files.', tab: true },
    { route: '/ai-governance', label: 'AI governance', intro: 'Where AI is used, who decides, and how it is checked.', tab: true },
    { route: '/consent', label: 'Consent', intro: 'Consent records for each policy, and what they allow.', tab: true },
  ] },
  { id: 'settings', label: 'Settings', home: '/settings', placement: 'footer', pages: [
    { route: '/settings', label: 'Settings', intro: 'Users, roles and sign-in security.', tab: true },
    { route: '/data-sources', label: 'Data sources', intro: 'Home Affairs, bank, phone and register checks: off, synthetic or live.', tab: true },
    { route: '/tools', label: 'Connected accounts', intro: 'Your accounts and whether each one is connected.', tab: true },
    { route: '/login', label: 'Sign in', intro: 'Sign in to work under your own name.', tab: true },
    { route: '/owner', label: 'Platform owner', intro: 'Platform settings for the owner only.' },
  ] },
  { id: 'help', label: 'Help', home: '/see-worked-case-example', placement: 'help', pages: [
    { route: '/see-worked-case-example', label: 'Example', intro: 'One fictional claim, start to finish.', tab: true },
    { route: '/acceptance', label: 'Acceptance map', intro: 'Each acceptance test and where to see it.', tab: true },
    { route: '/tenant', label: 'Sample sign-in', intro: 'Try roles, sign-in security and tenants.', tab: true },
    { route: '/voice', label: 'Voice commands', intro: 'Say or type where you want to go.' },
    // Working and developer screens that used to sit in the Investigate tab row.
    // They stay reachable by search and by URL; they are no longer menu tabs.
    { route: '/rule-checks', label: 'SIM, RICA, mule rules', intro: 'The rules behind phone, account and identity checks.', tab: true },
    { route: '/claim-intelligence', label: 'ClaimTrace Intelligence', intro: 'Approved public-record searches about a claim, for review.' },
    { route: '/external-research', label: 'External Intelligence & Evidence Research', intro: 'Courts, regulators and other public sources.' },
    { route: '/forensic-desk', label: 'Forensic Intelligence Desk', intro: 'Evidence, public leads and encrypted field capture.' },
    { route: '/map-preview', label: 'Map check', intro: 'An open map of one address, with building outlines.' },
    { route: '/document-intelligence', label: 'Document intelligence', intro: 'Read a claim document and list what it says.' },
    { route: '/annotate', label: 'Evidence annotation', intro: 'Mark up an evidence image for the case file.' },
    { route: '/claim-report', label: 'Evidence report', intro: 'One claim: why it landed on its light, the evidence behind it, and the decision.' },
  ] },
];

export const PRIMARY_SECTIONS = NAV_SECTIONS.filter((s) => s.placement === 'primary');
export const ALL_PAGES: NavPage[] = NAV_SECTIONS.flatMap((s) => s.pages);

/** Pages a person can open from the rail, a section tab or the Help menu. */
export const MENU_PAGES: NavPage[] = NAV_SECTIONS.flatMap((s) => s.pages.filter((p) => p.tab));

const ALIASES: Record<string, NavRoute> = {
  '/workforce': '/ai-agents', '/ai-ops': '/ai-agents', '/ai-chat': '/ai-agents', '/browser-agent': '/ai-agents',
  '/investigator': '/case-workspace', '/map-check': '/address-verification', '/manager': '/',
  '/hub': '/ai-agents/hub' as NavRoute, '/agent-operations': '/ai-agents/hub' as NavRoute,
};

export function canonicalRoute(route: string): string {
  if (route === '/ai-agents/hub') return '/ai-agents/hub';
  if (route.startsWith('/ai-agents')) return '/ai-agents';
  if (route.startsWith('/rooms')) return '/rooms';
  if (route.startsWith('/see-worked-case-example')) return '/see-worked-case-example';
  return ALIASES[route] ?? route;
}

export function sectionFor(route: string): NavSection {
  const r = canonicalRoute(route);
  return NAV_SECTIONS.find((s) => s.pages.some((p) => p.route === r)) ?? NAV_SECTIONS[0];
}

export function pageFor(route: string): NavPage | undefined {
  const r = canonicalRoute(route);
  return ALL_PAGES.find((p) => p.route === r);
}
