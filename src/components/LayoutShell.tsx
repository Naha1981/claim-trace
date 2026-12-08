import {BUILD_COMMIT} from '../buildInfo';
import { ModuleCommandSearch } from './ModuleCommandSearch';
import { VoiceMic } from './VoiceMic';
import { storedAuth } from '../lib/auth/clientAuth';
import { getSession } from '../lib/engine/tenantAccess';
import {ScreenGuide} from './ScreenGuide';
import {WorkspaceNotice} from './WorkspaceNotice';
import { clearLedgerAlerts, getLedgerAlerts } from '../lib/engine/ledgerAlerts';
import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCheck,
  FileSearch,
  FileSpreadsheet,
  FolderLock,
  Lock,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  LogIn,
  Settings,
  MapPin,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
  Sun,
  Moon,
  Receipt,
} from 'lucide-react';
import type { AnomalyAlertRecord } from '../lib/engine/anomaly';
import type { RoleId } from '../lib/engine/types';
import { formatZarCompact, ROLE_LABELS } from '../utils/format';

import type { NavRoute } from '../routes';
import { ReportBugButton } from './ReportBug';
export type { NavRoute };

interface LayoutShellProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  activeRole: RoleId;
  onChangeRole: (role: RoleId) => void;
  orgName: string;
  vaultValid: boolean;
  anomalyAlerts: AnomalyAlertRecord[];
  anomalyThresholdPct: number;
  onAcknowledgeAlert: (alertId: string) => Promise<void>;
  onInspectHeatmap?: () => void;
  onOpenReadout: () => void;
  children: React.ReactNode;
}

type NavItem = {
  route: NavRoute;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ className?: string }>;
};

// Keep every existing destination; group by operational versus governance work.
const NAV_GROUPS: Array<{ group: string; items: NavItem[] }> = [
  { group: 'Operations & Intel', items: [
    { route: '/', label: 'Value', sublabel: 'Executive · Claims manager · Investigator', icon: FileSpreadsheet },
    { route: '/risk-radar', label: 'Risk Radar', sublabel: 'Source-linked signals · Provider review', icon: ShieldAlert },
    { route: '/inquiries', label: 'Inquiries & WhatsApp', sublabel: 'Draft requests · Content review', icon: FileSearch },
    { route: '/intake', label: 'Intake', sublabel: 'Files · APIs · Webhooks', icon: FileSpreadsheet },
    { route: '/ops', label: 'Ops', sublabel: 'Scheduled checks · Drafts only', icon: ShieldCheck },
    { route: '/needs-ok', label: 'Needs Your OK', sublabel: 'Review queue · Human decisions', icon: ShieldAlert },
    { route: '/claims', label: 'Claims queue', sublabel: 'Timing and payment checks', icon: ShieldAlert },
    { route: '/case-workspace', label: 'Claims Workspace', sublabel: 'Evidence · Investigation workbench', icon: FileSearch },
    { route: '/claim-intelligence', label: 'ClaimTrace Intelligence', sublabel: 'Claimant · Deceased · Leads for review', icon: FileSearch },
    { route: '/external-research', label: 'External Intelligence & Evidence Research', sublabel: 'Courts · Regulators · Public sources', icon: FileSearch },
    { route: '/forensic-desk', label: 'Forensic Intelligence Desk', sublabel: 'Evidence · Public leads · Encrypted field capture', icon: FileSearch },
    { route: '/finding-reviews', label: 'Finding reviews', sublabel: 'Signed workspace · Citations · Draft worksheet', icon: FileSearch },
    { route: '/network', label: 'Syndicate & Network Graph', sublabel: 'Fictional relationships · Review leads', icon: ShieldAlert },
    { route: '/recovery', label: 'Recovery Desk & NRV', sublabel: 'Assess recovery options', icon: Scale },
    { route: '/ai-ops', label: 'Agent activity', sublabel: 'What ran · Needs your OK', icon: ShieldCheck },
    { route: '/ai-agents', label: 'AI agents', sublabel: 'Workforce · Bots · Tasks · Approvals', icon: ShieldCheck },
    { route: '/manager', label: 'Manager view', sublabel: 'Five areas · Sample book', icon: ShieldCheck },
    { route: '/leakage', label: 'Leakage scan', sublabel: 'Past claims · Review leads', icon: FileSearch },
    { route: '/address-verification', label: 'Address check', sublabel: 'Verify an address · Sample', icon: MapPin },
    { route: '/checks', label: 'Risk scores & forensics', sublabel: 'Claim · Agent · Provider · Statements', icon: ShieldAlert },
    { route: '/rule-checks', label: 'SIM, RICA, mule rules', sublabel: 'SIM · Mule · Estate · Identity · Timeline', icon: ShieldCheck },
    { route: '/case-desk', label: 'Case and recovery desk', sublabel: 'Assign · Recover · Death · Consent', icon: ShieldCheck },
    { route: '/acceptance', label: 'Acceptance map', sublabel: '50 tests · Where to see each', icon: ShieldCheck },
    { route: '/retro-audit', label: 'Six-month audit', sublabel: '5,000-row chunks · Class A, B, C', icon: ShieldCheck },
    { route: '/document-forensics', label: 'Document forensics', sublabel: 'PDF · Dates · ID · Signatures', icon: ShieldCheck },
    { route: '/value-board', label: 'Finance sign-off', sublabel: 'Two-person sign-off · Bank match · PPR', icon: ShieldCheck },
    { route: '/tenant', label: 'Sample sign-in', sublabel: 'Roles · MFA · Tenants', icon: ShieldCheck },
    { route: '/connected-agents', label: 'Connected apps', sublabel: '13 sample agents · Approval gates', icon: ShieldCheck },
    { route: '/browser-agent', label: 'Browser agent', sublabel: 'Sample · Approval gates', icon: ShieldCheck },
    { route: '/sim-rica', label: 'SIM swap & RICA check', sublabel: 'Sample signals · Human decision', icon: ShieldAlert },
    { route: '/ai-chat', label: 'AI team chat', sublabel: '12 specialists · Evidence · Your OK', icon: ShieldCheck },
    { route: '/see-worked-case-example', label: 'Example', sublabel: 'Worked case · Sample data', icon: FileSearch },
  ] },
  { group: 'Governance & Finance', items: [
    { route: '/value-evidence', label: 'Evidence & value', sublabel: 'CFO proof trail · Investigation · IT assurance', icon: FileSearch },
    { route: '/bank-reconciliation', label: 'Bank Reconciliation', sublabel: 'CSV imports · Match proposals', icon: FileSpreadsheet },
    { route: '/legal-escalation', label: 'Legal Escalation', sublabel: 'NRV scenarios · Counsel packs', icon: Scale },
    { route: '/dispatch', label: 'Dispatch Centre', sublabel: 'Reviewed packs · Delivery readiness', icon: FileSearch },
    { route: '/finance', label: 'Finance & Invoices', sublabel: 'Contract lines · Draft arithmetic', icon: FileSpreadsheet },
    { route: '/document-studio', label: 'Document Studio', sublabel: 'Board snapshots · Draft PDFs', icon: FileSpreadsheet },
    { route: '/savings-ledger', label: 'Savings Ledger', sublabel: 'Money states · Reconciliation', icon: FileSpreadsheet },
    { route: '/rand-found', label: 'Rand found', sublabel: 'Sealed savings statement', icon: FileSpreadsheet },
    { route: '/verification-costs', label: 'Verification costs', sublabel: 'Home Affairs checks · Savings ledger', icon: FileSpreadsheet },
    { route: '/reports', label: 'Board ROI & Reports', sublabel: 'Briefings · Forensic · Finance', icon: FileSpreadsheet },
    { route: '/compliance', label: 'POPIA & Audit Trail', sublabel: 'Review actions and safeguards', icon: ShieldCheck },
    { route: '/vault', label: 'Evidence', sublabel: 'Sources and evidence history', icon: FolderLock },
    { route: '/consent', label: 'Consent', sublabel: 'Review consent evidence', icon: UserCheck },
    { route: '/tools', label: 'Connected Apps', sublabel: 'Your accounts · Connection status', icon: ShieldCheck },
    { route: '/settings', label: 'Settings', sublabel: 'Users · Roles · MFA', icon: Settings },
    { route: '/login', label: 'Sign in', sublabel: 'Google · Email', icon: LogIn },
  ] },

];

const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

// Shorter menu: the same pages, grouped. Everything stays reachable (each group opens in one tap, and the group
// holding the current page is open). Voice opens any of them by name. The Voice page itself is opened from the mic.
const MENU_SECTIONS: Array<{ group: string; routes: string[] }> = [
  { group: 'Main', routes: ['/', '/value-evidence', '/needs-ok', '/claims', '/case-workspace', '/finding-reviews', '/investigator', '/intake', '/risk-radar', '/inquiries', '/ai-agents'] },
  { group: 'Recovery', routes: ['/leakage', '/retro-audit', '/recovery', '/legal-escalation', '/case-desk', '/savings-ledger', '/rand-found', '/verification-costs', '/bank-reconciliation', '/value-board', '/finance', '/dispatch', '/reports', '/document-studio'] },
  { group: 'Evidence', routes: ['/vault', '/document-forensics', '/checks', '/rule-checks', '/address-verification', '/map-check', '/network'] },
  { group: 'Consent', routes: ['/consent', '/sim-rica'] },
  { group: 'Audit & Governance', routes: ['/compliance', '/settings', '/ops', '/connected-agents', '/tools', '/tenant', '/acceptance', '/see-worked-case-example', '/login'] },
];
const MENU_GROUPS: Array<{ group: string; items: NavItem[] }> = MENU_SECTIONS.map((sec) => ({ group: sec.group, items: sec.routes.map((r) => NAV_ITEMS.find((i) => i.route === r)).filter(Boolean) as NavItem[] }));
export const MENU_ROUTE_COUNT = MENU_GROUPS.reduce((n, g) => n + g.items.length, 0);
export const NAV_ROUTE_COUNT = NAV_ITEMS.length;
export const VOICE_PAGES = [...NAV_ITEMS.map((i) => ({ route: i.route as string, label: i.label })), { route: '/voice', label: 'Voice commands' }];

export const LayoutShell: React.FC<LayoutShellProps> = ({
  activeRoute,
  onNavigate,
  activeRole,
  orgName,
  vaultValid,
  anomalyAlerts,
  anomalyThresholdPct,
  onAcknowledgeAlert,
  onInspectHeatmap,
  onOpenReadout,
  children,
}) => {
  const [utilOpen, setUtilOpen] = React.useState(false);
  const [theme, setTheme] = React.useState<'dark' | 'light'>(() => {
    try { return localStorage.getItem('nahashield-theme') === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  });
  React.useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('nahashield-theme', theme); } catch { /* Storage may be unavailable. */ }
  }, [theme]);
  const [collapsed,setCollapsed]=React.useState(false);
  const [sample, setSample] = React.useState(getSession());
  React.useEffect(() => { const f = () => setSample(getSession()); window.addEventListener('ct-session', f); return () => window.removeEventListener('ct-session', f); }, []);
  const [identity, setIdentity] = React.useState(storedAuth);
  React.useEffect(() => {
    const update = () => setIdentity(storedAuth());
    window.addEventListener('claimtrace-auth-changed', update);
    window.addEventListener('storage', update);
    return () => { window.removeEventListener('claimtrace-auth-changed', update); window.removeEventListener('storage', update); };
  }, []);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [alertsOpen, setAlertsOpen] = React.useState(false);
  const [ledgerAlerts, setLedgerAlerts] = React.useState<string[]>(() => getLedgerAlerts());
  React.useEffect(() => { const f = () => setLedgerAlerts(getLedgerAlerts()); window.addEventListener('ct-ledger-alerts', f); return () => window.removeEventListener('ct-ledger-alerts', f); }, []);
  const [ackBusyId, setAckBusyId] = React.useState<string | null>(null);
  const alertMenuRef = React.useRef<HTMLDivElement | null>(null);

  const unacknowledgedAlerts = React.useMemo(
    () => anomalyAlerts.filter((a) => !a.acknowledged),
    [anomalyAlerts],
  );
  const unacknowledgedCount = unacknowledgedAlerts.length;
  const bellCount = unacknowledgedCount + ledgerAlerts.length;

  React.useEffect(() => {
    if (!alertsOpen) return;
    function onDocMouseDown(e: MouseEvent) {
      if (
        alertMenuRef.current &&
        !alertMenuRef.current.contains(e.target as Node)
      ) {
        setAlertsOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setAlertsOpen(false);
    }
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [alertsOpen]);

  async function handleAck(alertId: string) {
    setAckBusyId(alertId);
    try {
      await onAcknowledgeAlert(alertId);
    } finally {
      setAckBusyId(null);
    }
  }

  // Pages reached from a link rather than the menu still get a proper title and section.
  const LINKED_PAGES: Record<string, { title: string; group: string }> = {
    '/map-preview': { title: 'Map check', group: 'Evidence' },
    '/document-intelligence': { title: 'Document intelligence', group: 'Evidence' },
    '/annotate': { title: 'Evidence annotation', group: 'Evidence' },
    '/voice': { title: 'Voice commands', group: 'Main' },
    '/owner': { title: 'Platform owner', group: 'Audit & Governance' },
  };
  const sectionOf = (r: string) => MENU_SECTIONS.find((sec) => sec.routes.includes(r))?.group ?? LINKED_PAGES[r]?.group ?? 'Workspace';
  // Page titles that read better than the short menu label.
  const PAGE_TITLES: Record<string, string> = { '/rule-checks': 'Rule checks', '/workforce': 'AI agents', '/investigator': 'Claims Workspace' };
  const currentTitle =
    PAGE_TITLES[activeRoute] ?? NAV_ITEMS.find((n) => n.route === activeRoute)?.label ?? LINKED_PAGES[activeRoute]?.title ?? 'ClaimTrace';

  return (
    <div className="enterprise-shell min-h-screen bg-[#0B1120] text-slate-100 flex flex-col overflow-x-clip">
      {/* Environment marker: one honest pill, approved Screen Designs borrow (28 Nov) */}

      {/* Top Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 bg-[#0F172A]/95 backdrop-blur border-b border-slate-800 px-3 sm:px-4 lg:px-6 min-h-12 sm:h-14 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4 py-1 sm:py-0">
        {/* Zone 1: Single-line Wordmark + Mobile toggle */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 lg:min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="lg:hidden shrink-0 p-1.5 sm:p-2 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <a
            href="#/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2 font-display text-sm sm:text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <span
              aria-hidden="true"
              className="claimtrace-mark w-9 h-9 sm:w-10 sm:h-10 shrink-0"
            />
            ClaimTrace
          </a>
          <span className="hidden md:inline text-slate-600" aria-hidden="true">
            /
          </span>
          <span className="hidden md:inline text-sm text-slate-300 truncate">
            {currentTitle}
          </span>
          <span
            className="demo-pill"
            title="Sample workspace: sample data only, no live actions or payments"
          >
            SAMPLE<span className="hidden sm:inline"> · fictional data</span>
          </span>
        </div>

        
        <ModuleCommandSearch destinations={NAV_ITEMS} onNavigate={onNavigate} />
        <VoiceMic pages={VOICE_PAGES} onGo={(href) => { const [path, hash] = href.split('#'); onNavigate(path as NavRoute); if (hash) setTimeout(() => { window.location.hash = hash; }, 60); }} />
        {/* Zone 3: Persistent Anomaly Alert Badge + Primary Action */}
        <button type="button" className="util-toggle" aria-label="More options" aria-expanded={utilOpen} onClick={() => setUtilOpen((v) => !v)}>⋯</button>
        <div className={`util-zone flex items-center gap-1.5 sm:gap-3 shrink-0${utilOpen ? ' is-open' : ''}`}>
          <ReportBugButton />
          <button
            type="button"
            onClick={() => setTheme((value) => value === 'dark' ? 'light' : 'dark')}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <span data-testid="ledger-alert-badge" title={ledgerAlerts.join(' | ') || 'No ledger alerts'} className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 text-[13px] sm:text-xs text-slate-300 shrink-0"><Receipt className="w-3.5 h-3.5" aria-hidden="true" /><span className="sr-only">Ledger alerts</span><span className="font-bold tabular-nums">{ledgerAlerts.length}</span></span>
          <div ref={alertMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setAlertsOpen((v) => !v)}
              aria-expanded={alertsOpen}
              aria-haspopup="dialog"
              title="Unacknowledged anomaly alerts"
              data-testid="header-anomaly-alert-button"
              className={`relative inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-md border text-[13px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                bellCount > 0
                  ? 'bg-red-950/70 border-red-500/60 text-red-200 hover:bg-red-900/70'
                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Bell
                className={`w-3.5 h-3.5 shrink-0 ${
                  bellCount > 0 ? 'text-red-400' : 'text-slate-400'
                }`}
              />
              <span className="hidden lg:inline">Alerts</span>
              <span
                data-testid="header-anomaly-alert-badge"
                className={`font-mono text-[10px] sm:text-[13px] font-bold tabular-nums px-1.5 py-0.5 rounded-xs leading-none ${
                  bellCount > 0
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {bellCount}
              </span>
            </button>

            {alertsOpen && (
              <div
                role="dialog"
                aria-label="Anomaly Threshold Alerts"
                className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-14 sm:top-full sm:mt-2 sm:w-[400px] z-50 rounded-md bg-[#0F172A] border border-slate-700 shadow-2xl overflow-hidden"
              >
                <div className="px-3.5 py-3 border-b border-slate-800 flex items-center justify-between gap-2 bg-[#131C31]">
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>Anomaly Threshold Alerts</span>
                    </div>
                    <div className="text-[13px] text-slate-400 font-mono mt-0.5 tabular-nums">
                      Trigger threshold: ≥{anomalyThresholdPct}% ·{' '}
                      {unacknowledgedCount} unacknowledged
                    </div>
                  </div>
                  {unacknowledgedCount > 0 && (
                    <button
                      type="button"
                      disabled={ackBusyId === 'all'}
                      onClick={() => handleAck('all')}
                      className="px-2 py-1 text-[13px] font-medium rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <CheckCheck className="w-3 h-3 text-emerald-400" />
                      Ack All
                    </button>
                  )}
                </div>

                {ledgerAlerts.length > 0 && (
                  <div data-testid="bell-ledger-alerts" className="px-3.5 py-2 border-b border-slate-800 text-xs text-amber-200">
                    <div className="font-semibold mb-1">Ledger alerts ({ledgerAlerts.length})</div>
                    <ul className="list-disc pl-4">{ledgerAlerts.map((t, i) => <li key={i}>{t}</li>)}</ul>
                    <button type="button" className="mt-1 px-2 py-0.5 rounded border border-slate-700 text-slate-200" onClick={() => clearLedgerAlerts()}>Clear ledger alerts</button>
                  </div>
                )}
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-800/80">
                  {anomalyAlerts.length === 0 ? (
                    <div className="p-4 text-xs text-slate-400">
                      No product segments currently meet or exceed the{' '}
                      <span className="font-mono text-slate-200">
                        {anomalyThresholdPct}%
                      </span>{' '}
                      anomaly density threshold.
                    </div>
                  ) : (
                    anomalyAlerts.map((alert) => (
                      <div
                        key={alert.alert_id}
                        className={`p-3 text-xs flex items-start justify-between gap-3 ${
                          alert.acknowledged
                            ? 'bg-[#0F172A] opacity-75'
                            : 'bg-red-950/20'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-xs border ${
                                alert.severity === 'critical'
                                  ? 'bg-red-950/80 border-red-500/60 text-red-300'
                                  : 'bg-amber-950/70 border-amber-600/60 text-amber-300'
                              }`}
                            >
                              {alert.severity}
                            </span>
                            <span className="font-semibold text-slate-100 truncate">
                              {alert.product_type}
                            </span>
                          </div>
                          <div className="text-slate-300 font-medium">
                            {alert.pattern_label}
                          </div>
                          <div className="text-[13px] font-mono text-slate-400 tabular-nums">
                            {alert.density_pct}% density ({alert.affected_count}/
                            {alert.total_in_segment}) ·{' '}
                            {formatZarCompact(alert.exposure_zar)} scope
                          </div>
                        </div>

                        <div className="shrink-0">
                          {alert.acknowledged ? (
                            <span className="text-[10px] font-mono text-emerald-400 whitespace-nowrap">
                              Acked
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={ackBusyId === alert.alert_id}
                              onClick={() => handleAck(alert.alert_id)}
                              aria-label={`Acknowledge ${alert.product_type} ${alert.pattern_label} alert`}
                              className="px-2 py-1 text-[13px] font-medium rounded border border-emerald-500/40 bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 whitespace-nowrap"
                            >
                              {ackBusyId === alert.alert_id
                                ? 'Saving...'
                                : 'Acknowledge'}
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="px-3.5 py-2.5 border-t border-slate-800 bg-[#131C31] flex items-center justify-between gap-2">
                  <span className="text-[13px] text-slate-400">
                    PEPUDA age-free rules · Audit logged
                  </span>
                  {onInspectHeatmap && (
                    <button
                      type="button"
                      onClick={() => {
                        setAlertsOpen(false);
                        onInspectHeatmap();
                      }}
                      className="text-[13px] font-semibold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Inspect Heatmap
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <button type="button" className="enterprise-profile" onClick={() => onNavigate('/login')} title="Open sign-in and account">
            <UserCheck size={18} aria-hidden="true" /><span><strong>{identity?.name || sample?.name || 'Visitor'}</strong><small>{identity ? 'Signed-in session' : sample ? `Sample tenant ${sample.tenant} · ${sample.role}` : 'Synthetic workspace'}</small></span>
          </button>
          <button
            type="button"
            onClick={onOpenReadout}
            hidden={activeRoute==='/network'}
            className="enterprise-primary hidden sm:inline-flex px-2 sm:px-4 py-1 sm:py-1.5 text-[13px] sm:text-xs font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <span>Export overview</span>
          </button>
        </div>
      </header>

      <nav className="mock-topnav" aria-label="Quick modules">{[['/network','Relationships'],['/leakage','Leakage'],['/intake','Intake'],['/investigator','Investigate'],['/see-worked-case-example','Example'],['/','Overview'],['/claims','Claims'],['/workforce','AI team'],['/recovery','Recovery'],['/vault','Evidence'],['/compliance','Audit']].map(([route,label])=><button key={route} onClick={()=>onNavigate(route as NavRoute)}>{label}</button>)}</nav>
      <div className="flex-1 flex relative">
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          />
        )}

        {/* Sidebar Navigation */}
        <aside
          data-collapsed={collapsed}
          className={`${
            mobileMenuOpen ? 'fixed inset-y-0 left-0 z-40 overflow-y-auto' : 'hidden'
          } lg:block lg:static ${collapsed?'lg:w-[52px]':'lg:w-60'} ns-sidebar w-72 shrink-0 bg-[#0F172A] border-r border-slate-800 flex flex-col justify-between`}
        >
          <div className="p-4 space-y-6">
            <div className="lg:hidden pb-3 mb-3 border-b border-slate-800 space-y-3">
              
              {activeRoute!=='/network' && (
                <button
                  type="button"
                  onClick={() => { setMobileMenuOpen(false); onOpenReadout(); }}
                  className="enterprise-primary w-full px-3 py-2 text-[13px] font-semibold rounded-md bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                >
                  Export overview
                </button>
              )}
            </div>
            <div className="flex items-center justify-between lg:hidden pb-3 border-b border-slate-800">
              <span className="font-display text-sm font-bold text-white">
                ClaimTrace Navigation
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="-m-1 p-2.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/60"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={()=>setCollapsed(!collapsed)}
              aria-expanded={!collapsed}
              aria-label={collapsed?'Expand navigation':'Collapse navigation'}
              title={collapsed?'Expand navigation':'Collapse navigation'}
              className={`ns-collapse hidden lg:flex items-center gap-3 w-full min-h-[44px] px-3 py-2.5 mb-3 rounded-md border border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 hover:border-slate-700 transition-colors ${collapsed?'lg:justify-center lg:px-0':''}`}
            >
              {collapsed?<PanelLeftOpen className="w-5 h-5 shrink-0"/>:<PanelLeftClose className="w-5 h-5 shrink-0"/>}
              <span className={`text-sm font-medium ${collapsed?'lg:hidden':''}`}>Collapse navigation</span>
            </button><nav aria-label="Primary modules" className="space-y-4">
              {MENU_GROUPS.map((section, si) => { const hasActive = section.items.some((i) => i.route === activeRoute); return (
                <details className="menu-section" key={section.group} open={si === 0 || hasActive || undefined}>
                  <summary className={`menu-section-title text-[11px] font-semibold tracking-widest uppercase text-slate-500 px-2 mb-1 ${collapsed?'lg:hidden':''}`}>
                    {section.group}
                  </summary>
                  <div className="space-y-1">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const active = activeRoute === item.route;
                      return (
                        <button
                          key={item.route}
                          aria-current={active ? 'page' : undefined}
                          title={item.label+": "+item.sublabel}
                          aria-label={item.label}
                          type="button"
                          onClick={() => {
                            onNavigate(item.route);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2.5 rounded-md flex items-start gap-3 transition-colors ${
                            active
                              ? 'enterprise-nav-active'
                              : 'text-slate-300 hover:bg-slate-800/60 border border-transparent'
                          }`}
                        >
                          <span className="visual-nav-icon"><Icon className="w-6 h-6 shrink-0" /></span>
                          <div className={collapsed?'lg:hidden min-w-0':'min-w-0'}>
                            <div className="text-sm font-semibold whitespace-normal">
                              {item.label}
                            </div>
                            <div className="nav-description text-[13px] text-slate-400 whitespace-normal">
                              {item.sublabel}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </details>
              ); })}
            </nav><a href="/map-preview" aria-current={activeRoute === '/map-preview' ? 'page' : undefined} className={`ct-side-link mt-2 items-center gap-2 rounded-md px-3 min-h-[40px] text-sm font-medium ${collapsed ? 'lg:hidden' : 'flex'}`}><MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />Map check</a>

            {/* Vault Integrity & Phase 3 Locked Status */}
            <details className={`group ${collapsed ? 'lg:hidden' : ''}`}><summary className="flex items-center justify-between gap-2 text-sm font-medium text-slate-400 cursor-pointer rounded-md px-3 min-h-[44px] hover:bg-slate-800/60 hover:text-slate-200 transition-colors [&::-webkit-details-marker]:hidden list-none">Evidence &amp; safeguards<ChevronDown className="w-4 h-4 shrink-0 transition-transform group-open:rotate-180"/></summary><div className="pt-4 border-t border-slate-800 space-y-3">
              <div className="px-3 py-2.5 rounded-md bg-slate-900/80 border border-slate-800">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Evidence hash chain</span>
                  <span
                    className={`font-mono font-semibold ${
                      vaultValid ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {vaultValid ? 'CHAIN VALID' : 'CHAIN CHECK FAILED'}
                  </span>
                </div>
              </div>

              <div className="px-3 py-2.5 rounded-md bg-slate-900/50 border border-slate-800/80">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-300">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>Phase 3 Cross-Insurer PSI</span>
                </div>
                <p className="text-[13px] text-slate-400 mt-1 leading-relaxed">
                  LOCKED. Owner: designated compliance/legal reviewer, not assigned in this sample. Activation requires case-specific legal review of POPIA s57/58, lawful basis, agreements and tested security controls. No authorisation is recorded.
                </p>
              </div>
            </div></details>
          </div>

          <div className={`enterprise-sidebar-footer p-4 border-t border-slate-800 text-[13px] text-slate-500 break-words leading-snug ${collapsed ? 'lg:hidden' : ''}`}>
            <span className="enterprise-chip">Human review required</span>
            <p className="mt-2">NahaLabs (Pty) Ltd</p>
            <p className="mt-1" data-testid="build-commit">Build {BUILD_COMMIT}</p>
          </div>
        </aside>

        {/* Main Viewport */}
        <main className="ns-main flex-1 min-w-0 p-4 lg:p-8 max-w-[1840px]">
          <div className="enterprise-page-heading"><div><p>CLAIMTRACE / {sectionOf(activeRoute).toUpperCase()}</p><h1>{currentTitle}</h1></div>
            <details className="enterprise-account"><summary>Workspace and account</summary><p>{orgName}. {identity ? `Session: ${identity.name}.` : 'Visitor session.'} View role: {ROLE_LABELS[activeRole]}. Server authorization controls access; navigation and view roles do not grant permissions. Synthetic data only.</p></details>
          </div>{/* The Browser agent tab carries its own 'About this screen and safety' side panel. */}{typeof location !== 'undefined' && /^\/ai-agents\/(browser|execution)$/.test(location.pathname) ? null : <ScreenGuide route={activeRoute}/>}<React.Fragment key={activeRoute}>{children}</React.Fragment>
        </main>
        <nav className="cs-tabbar" aria-label="Main tabs">
          {([['/', 'Overview'], ['/claims', 'Claims'], ['/vault', 'Evidence']] as const).map(([r, l]) => (
            <a key={r} role="link" href={r} className={activeRoute === r ? 'on' : ''} aria-current={activeRoute === r ? 'page' : undefined} onClick={(e) => { e.preventDefault(); onNavigate(r as NavRoute); }}>{l}</a>
          ))}
          <a role="link" href="#voice" className="cs-tab-mic" onClick={(e) => { e.preventDefault(); (document.querySelector('.voice-mic-btn') as HTMLButtonElement | null)?.click(); }}><span className="sr-only">Speak</span></a>
          <a role="link" href="/recovery" className={activeRoute === '/recovery' ? 'on' : ''} onClick={(e) => { e.preventDefault(); onNavigate('/recovery' as NavRoute); }}>Recovery</a>
          <a role="link" href="#menu" onClick={(e) => { e.preventDefault(); setMobileMenuOpen((v) => !v); }}>More</a>
        </nav>
      </div>
    </div>
  );
};
