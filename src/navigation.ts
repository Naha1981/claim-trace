// One navigation model for the shell, search, voice and tests.
// Five claims/operations destinations; Admin & Connections remains a separate lower group.
import type { NavRoute } from './routes';

export type SectionId = 'daily' | 'case' | 'portfolio' | 'recovery' | 'board' | 'admin' | 'help';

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
  /**
   * Shorter words for the sidebar row only, when the full label would be cut off
   * there. The full `label` stays the section's name everywhere else (tooltip,
   * tab-row heading, search, contracts).
   */
  railLabel?: string;
  /** Where the rail item lands. */
  home: NavRoute;
  placement: 'primary' | 'footer' | 'help';
  pages: NavPage[];
}

export const NAV_SECTIONS: NavSection[] = [
  { id: 'daily', label: 'Daily Triage', home: '/', placement: 'primary', pages: [
    { route: '/', label: 'Daily Triage', intro: 'What needs attention today across your insurer’s claims.', tab: true },
    { route: '/needs-ok', label: 'Needs Your OK', intro: 'Claims waiting for a person to make the next decision.', tab: true },
    { route: '/claims', label: 'Claims queue', intro: 'All open claims with their current route and supporting reasons.', tab: true },
    { route: '/before-payout', label: 'Before payout', intro: 'Claims that need a person to review before payout.', tab: true },
    { route: '/finding-reviews', label: 'Finding reviews', intro: 'Signed reviews of findings, with sources attached.', tab: true },
    { route: '/inquiries', label: 'Inquiries & WhatsApp', intro: 'Draft requests to claimants and providers, sent only by a person.' },
    { route: '/claimant-portal', label: 'Claimant portal', intro: 'What a family sees when they claim, on the web or on WhatsApp.' },
    { route: '/intake', label: 'Intake', intro: 'Bring claims in from files, systems or webhooks.' },
    { route: '/intake-snapshot', label: 'Intake snapshot', intro: 'What each claim said at first notice, field by field, sealed.' },
    { route: '/reconcile', label: 'Close & reconcile', intro: 'Record the outcome and see what intake got right and wrong.' },
  ] },
  { id: 'case', label: 'Claims & Case Workspace', railLabel: 'Claims & cases', home: '/case-workspace', placement: 'primary', pages: [
    { route: '/case-workspace', label: 'Case Workspace', intro: 'One claim, its signals, evidence, decisions and audit trail.', tab: true },
    { route: '/claim-report', label: 'Evidence report', intro: 'One claim: the triggers, evidence, innocent explanations and decision.' },
    { route: '/document-forensics', label: 'Document forensics', intro: 'Inspect source documents, extracted fields and file provenance.', tab: true },
    { route: '/address-verification', label: 'Address check', intro: 'Check an address and record what the source can establish.' },
    { route: '/sim-rica', label: 'SIM swap & RICA check', intro: 'Phone-number signals for a claim, for a person to weigh.', tab: true },
    { route: '/checks', label: 'Risk scores & forensics', intro: 'Rule-based signals for claims, agents and providers, with reasons.' },
    { route: '/document-intelligence', label: 'Document intelligence', intro: 'Read a claim document and list what it says.' },
    { route: '/annotate', label: 'Evidence annotation', intro: 'Mark up an evidence image for the case file.' },
    { route: '/vault', label: 'Evidence vault', intro: 'Every piece of evidence, sealed and in order.', tab: true },
    { route: '/forensic-desk', label: 'Forensic Intelligence Desk', intro: 'Review evidence, public leads and encrypted field capture.' },
    { route: '/claim-intelligence', label: 'ClaimTrace Intelligence', intro: 'Approved public-record searches about a claim, for review.' },
    { route: '/external-research', label: 'External Intelligence & Evidence Research', intro: 'Courts, regulators and other public sources.' },
    { route: '/map-preview', label: 'Map check', intro: 'An open map of one address, with building outlines.' },
    { route: '/rule-checks', label: 'SIM, RICA, mule rules', intro: 'The rules behind phone, account and identity checks.' },
  ] },
  { id: 'portfolio', label: 'Portfolio Intelligence', home: '/leakage', placement: 'primary', pages: [
    { route: '/leakage', label: 'Portfolio Intelligence', intro: 'Look back across paid claims and find linked patterns.', tab: true },
    { route: '/six-month-check', label: 'Six-month check', intro: 'Check six months of claims for patterns across your book.', tab: true },
    { route: '/retro-audit', label: 'Six-month audit', intro: 'Run a historic file in chunks and sort leads by strength.' },
    { route: '/risk-radar', label: 'Risk Radar', intro: 'Signals across providers and parlours, each linked to its source.', tab: true },
    { route: '/network', label: 'Relationship map', intro: 'Shared people, accounts and addresses across claims.', tab: true },
    { route: '/rooms', label: 'Investigation rooms', intro: 'People and AI agents in one live investigation room.', tab: true },
  ] },
  { id: 'recovery', label: 'Recovery', home: '/recovery', placement: 'primary', pages: [
    { route: '/recovery', label: 'Recovery', intro: 'Cases worth recovering, sorted by expected net recovery.', tab: true },
    { route: '/legal-escalation', label: 'Legal escalation', intro: 'Compare legal routes and prepare a draft pack for counsel.', tab: true },
    { route: '/case-desk', label: 'Case and recovery desk', intro: 'Assign cases and track recovery, death and consent steps.', tab: true },
    { route: '/bank-reconciliation', label: 'Bank reconciliation', intro: 'Match bank lines to recoveries before anything counts as cash.', tab: true },
    { route: '/dispatch', label: 'Dispatch centre', intro: 'Reviewed packs that are ready to deliver.', tab: true },
  ] },
  { id: 'board', label: 'Board & Finance', home: '/savings-ledger', placement: 'primary', pages: [
    { route: '/savings-ledger', label: 'Board & Finance', intro: 'Every rand protected, saved, found and recovered, tied to evidence.', tab: true },
    { route: '/executive', label: 'Executive board', intro: 'Net value for the board, with costs taken off.', tab: true },
    { route: '/value-evidence', label: 'Evidence & value', intro: 'The evidence trail behind each value figure.' },
    { route: '/rand-found', label: 'Rand found', intro: 'A sealed statement of savings found.' },
    { route: '/verification-costs', label: 'Verification costs', intro: 'What each check costs and what it saved.' },
    { route: '/value-board', label: 'Financial Ledger & Sign-off', intro: 'Two people sign off each figure before it counts.', tab: true },
    { route: '/finance', label: 'Finance & invoices', intro: 'Contract lines and draft invoice arithmetic.' },
    { route: '/reports', label: 'Board & Assurance Pack', intro: 'Board, forensic and finance reports, every number linked to its source.', tab: true },
    { route: '/document-studio', label: 'Document studio', intro: 'Board snapshots and draft PDFs.' },
  ] },
  { id: 'admin', label: 'Admin & Connections', home: '/settings', placement: 'footer', pages: [
    { route: '/settings', label: 'Admin & Connections', intro: 'Manage users, roles, data sources and connected services.', tab: true },
    { route: '/connected-agents', label: 'Connections', intro: 'Apps and services connected to the workspace, each behind approval.', tab: true },
    { route: '/data-sources', label: 'Data sources', intro: 'Home Affairs, bank, phone and register checks: off, synthetic or live.', tab: true },
    { route: '/ai-agents', label: 'AI agents', intro: 'Describe a task or pick an assistant; you approve every step.', tab: true },
    { route: '/compliance', label: 'POPIA & audit', intro: 'Who did what, when, and the safeguards behind it.', tab: true },
    { route: '/ai-agents/hub' as NavRoute, label: 'Agent operations hub', intro: 'Every agent, what it is doing, and what needs you.' },
    { route: '/ops', label: 'Scheduled checks', intro: 'Checks that run on a timetable and only prepare drafts.' },
    { route: '/tools', label: 'Connected accounts', intro: 'Your accounts and whether each one is connected.' },
    { route: '/proposed-internal-controls', label: 'Proposed internal controls', intro: 'Proposed controls for intake checks, overrides and variance.' },
    { route: '/ai-governance', label: 'AI governance', intro: 'Where AI is used, who decides, and how it is checked.' },
    { route: '/consent', label: 'Consent', intro: 'Consent records for each policy, and what they allow.' },
    { route: '/login', label: 'Sign in', intro: 'Sign in to work under your own name.' },
    { route: '/owner', label: 'Platform owner', intro: 'Platform settings for the owner only.' },
  ] },
  { id: 'help', label: 'Help', home: '/see-worked-case-example', placement: 'help', pages: [
    { route: '/see-worked-case-example', label: 'Worked example', intro: 'One fictional claim, start to finish.', tab: true },
    { route: '/acceptance', label: 'Acceptance map', intro: 'Each acceptance test and where to see it.', tab: true },
    { route: '/tenant', label: 'Sample sign-in', intro: 'Try roles, sign-in security and tenants.', tab: true },
    { route: '/voice', label: 'Voice commands', intro: 'Say or type where you want to go.' },
  ] },
];

export const PRIMARY_SECTIONS = NAV_SECTIONS.filter((s) => s.placement === 'primary');
export const ALL_PAGES: NavPage[] = NAV_SECTIONS.flatMap((s) => s.pages);

/** Pages a person can open from the rail, a section tab or the Help menu. */
export const MENU_PAGES: NavPage[] = NAV_SECTIONS.flatMap((s) => s.pages.filter((p) => p.tab && p.route !== s.home));

const ALIASES: Record<string, NavRoute> = {
  '/workforce': '/ai-agents', '/ai-ops': '/ai-agents', '/ai-chat': '/ai-agents', '/browser-agent': '/ai-agents',
  '/investigator': '/case-workspace', '/map-check': '/address-verification', '/manager': '/',
  '/hub': '/ai-agents/hub' as NavRoute, '/agent-operations': '/ai-agents/hub' as NavRoute,
};

export function canonicalRoute(route: string): string {
  if (route === '/settings/integrations') return '/settings';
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
