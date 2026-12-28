import React from 'react';
import { canOpenSettingsPage, SETTINGS_ADMIN_MESSAGE } from '../lib/auth/settingsAccess';
import {
  House, FileText, ChartColumn, HandCoins, Receipt, Settings, CircleHelp,
  Menu, X, PanelLeftClose, PanelLeftOpen, Info, Sun, Moon, Ellipsis, FileDown, ChevronRight,
} from 'lucide-react';
import { BUILD_COMMIT } from '../buildInfo';
import { ModuleCommandSearch } from './ModuleCommandSearch';
import { VoiceMic } from './VoiceMic';
import { storedAuth } from '../lib/auth/clientAuth';
import { isOrgAccount, roleLabel } from '../lib/auth/roleAccess';
import { getSession } from '../lib/engine/tenantAccess';
import { InfoDrawer } from './ScreenGuide';
import { getLedgerAlerts } from '../lib/engine/ledgerAlerts';
import { ReportBugButton } from './ReportBug';
import { AlertsMenu } from './shell/AlertsMenu';
import type { AnomalyAlertRecord } from '../lib/engine/anomaly';
import type { RoleId } from '../lib/engine/types';
import { ROLE_LABELS } from '../utils/format';
import type { NavRoute } from '../routes';
import { useAgentsMenu, useDataMode } from '../lib/uiSettings';
import { practiceHidden, routeShown } from '../lib/practiceScreens';
import { useUiVersion } from './v2/flag';
import { Shell as ShellV2 } from './v2/Shell';
import { useV2OrgName } from './v2/orgStore';
import { NAV_SECTIONS, PRIMARY_SECTIONS, ALL_PAGES, MENU_PAGES, sectionFor, pageFor, canonicalRoute, type NavSection, type SectionId } from '../navigation';
export type { NavRoute };

interface LayoutShellProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  activeRole: RoleId;
  onChangeRole: (role: RoleId) => void;
  /** false on pages that are not in the menu (for example "not for your role"): nothing is highlighted. */
  highlight?: boolean;
  orgName: string;
  vaultValid: boolean;
  anomalyAlerts: AnomalyAlertRecord[];
  anomalyThresholdPct: number;
  onAcknowledgeAlert: (alertId: string) => Promise<void>;
  onInspectHeatmap?: () => void;
  onOpenReadout: () => void;
  /** UX v2 sidebar: claims waiting in Needs your OK. */
  needsOkCount?: number;
  children: React.ReactNode;
}

const ICONS: Record<SectionId, React.ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>> = {
  daily: House, case: FileText, portfolio: ChartColumn, recovery: HandCoins, board: Receipt, admin: Settings, help: CircleHelp,
};

export const MENU_ROUTE_COUNT = MENU_PAGES.length;
export const NAV_ROUTE_COUNT = ALL_PAGES.length;
export const PRIMARY_SECTION_COUNT = PRIMARY_SECTIONS.length;
export const VOICE_PAGES = ALL_PAGES.map((p) => ({ route: p.route as string, label: p.label }));
/** Mobile bottom bar mirrors the five operating areas in the desktop rail. */
const MOBILE_TABS: Array<{ route: NavRoute; label: string; Icon: typeof House; match: (r: string) => boolean }> = [
  { route: '/', label: 'Triage', Icon: House, match: (r) => sectionFor(r).id === 'daily' },
  { route: '/case-workspace', label: 'Case', Icon: FileText, match: (r) => sectionFor(r).id === 'case' },
  { route: '/leakage', label: 'Portfolio', Icon: ChartColumn, match: (r) => sectionFor(r).id === 'portfolio' },
  { route: '/recovery', label: 'Recovery', Icon: HandCoins, match: (r) => sectionFor(r).id === 'recovery' },
  { route: '/savings-ledger', label: 'Board', Icon: Receipt, match: (r) => sectionFor(r).id === 'board' },
];
const SEARCH_PAGES = ALL_PAGES.map((p) => ({ route: p.route, label: p.label, sublabel: `${sectionFor(p.route).label} · ${p.intro}` }));

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'V';
}

// Who may open Admin & Connections, and which pages the AI switch hides (shared by both frames).
const AGENT_MENU_ROUTES = new Set(['/ai-agents', '/ai-agents/hub', '/ops', '/connected-agents']);
const LEGACY_ROLE_MAP: Record<string, string> = {
  head_of_forensics: 'investigator',
  legal_recoveries: 'head_of_recoveries',
  finance_cfo: 'finance',
  compliance_dpo: 'compliance',
  underwriter: 'policyholder',
};

const LayoutShellV1: React.FC<LayoutShellProps> = ({
  activeRoute, onNavigate, activeRole, highlight = true, orgName, vaultValid, anomalyAlerts, anomalyThresholdPct,
  onAcknowledgeAlert, onInspectHeatmap, onOpenReadout, children,
}) => {
  const [theme, setTheme] = React.useState<'dark' | 'light'>(() => {
    try { return localStorage.getItem('nahashield-theme') === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  });
  React.useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('nahashield-theme', theme); } catch { /* Storage may be unavailable. */ }
  }, [theme]);

  const [collapsed, setCollapsed] = React.useState(false);
  const insurerData = useDataMode() === 'insurer';
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  const [infoOpen, setInfoOpen] = React.useState(false);
  const [sample, setSample] = React.useState(getSession());
  React.useEffect(() => { const f = () => setSample(getSession()); window.addEventListener('ct-session', f); return () => window.removeEventListener('ct-session', f); }, []);
  const [identity, setIdentity] = React.useState(storedAuth);
  React.useEffect(() => {
    const update = () => setIdentity(storedAuth());
    window.addEventListener('claimtrace-auth-changed', update);
    window.addEventListener('storage', update);
    return () => { window.removeEventListener('claimtrace-auth-changed', update); window.removeEventListener('storage', update); };
  }, []);
  const [ledgerAlerts, setLedgerAlerts] = React.useState<string[]>(() => getLedgerAlerts());
  React.useEffect(() => { const f = () => setLedgerAlerts(getLedgerAlerts()); window.addEventListener('ct-ledger-alerts', f); return () => window.removeEventListener('ct-ledger-alerts', f); }, []);

  // Close header menus on outside click or Escape.
  const moreRef = React.useRef<HTMLDivElement | null>(null);
  const accountRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!moreOpen && !accountOpen) return;
    const down = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountOpen(false);
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMoreOpen(false); setAccountOpen(false); } };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [moreOpen, accountOpen]);

  // F-33: on a page that is not in the menu, no menu item claims to be the current page.
  const current = highlight ? canonicalRoute(activeRoute) : ('' as ReturnType<typeof canonicalRoute>);
  const section = sectionFor(activeRoute);
  const page = highlight ? pageFor(activeRoute) : undefined;
  // The AI agents switch hides only agent pages; Admin & Connections is independently role-gated.
  const agentsMenu = useAgentsMenu();
  const hiddenByAgentSwitch = (route: string) => agentsMenu === 'off' && AGENT_MENU_ROUTES.has(canonicalRoute(route));
  const shownSection = (id: SectionId) => id !== 'admin' || adminGroupAllowed;
  // Practice screens (built-in made-up data) are left out of an insurer's own workspace: menu, tabs, search, voice.
  const dataMode = useDataMode();
  const shownPage = (route: string) => routeShown(dataMode, canonicalRoute(route)) && !hiddenByAgentSwitch(route) && (!isAdminRoute(route) || adminGroupAllowed);
  const effectiveRole = identity?.role ?? sample?.role ?? LEGACY_ROLE_MAP[activeRole] ?? activeRole;
  const adminGroupAllowed = canOpenSettingsPage(effectiveRole, '/settings');
  const isAdminRoute = (route: string) => sectionFor(route).id === 'admin';
  const adminRestrictedRoute = isAdminRoute(activeRoute) && !canOpenSettingsPage(effectiveRole, activeRoute);
  const switchedOff = hiddenByAgentSwitch(activeRoute);
  // The AI agents landing page is the ClaimTrace Assistant (owner's sketch); the menu label stays "AI agents".
  const assistantHome = !switchedOff && typeof window !== 'undefined' && /\/ai-agents\/?$/.test(window.location.pathname);
  const title = switchedOff ? (agentsMenu === 'off' ? 'Not on this site' : 'ClaimTrace') : adminRestrictedRoute ? 'Admin access required' : assistantHome ? 'Assistant' : page?.label ?? 'ClaimTrace';
  const intro = switchedOff ? '' : adminRestrictedRoute ? SETTINGS_ADMIN_MESSAGE : assistantHome ? (practiceHidden(dataMode) ? 'Leads, not findings. A person decides.' : 'Sample data, fictional. Leads, not findings. A person decides.') : page?.intro ?? '';
  // The section's own landing is already the active header: not a second tab for the same page.
  const tabs = switchedOff ? [] : section.pages.filter((p) => p.tab && p.route !== section.home && shownPage(p.route));
  const searchPages = React.useMemo(() => SEARCH_PAGES.filter((p) => shownSection(sectionFor(p.route).id) && shownPage(p.route)), [agentsMenu, dataMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const voicePages = React.useMemo(() => VOICE_PAGES.filter((p) => shownSection(sectionFor(p.route).id) && shownPage(p.route)), [agentsMenu, dataMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const mobileTabs = MOBILE_TABS.filter((t) => shownSection(sectionFor(t.route).id) && shownPage(t.route));

  // One H1 per screen: when the page brings its own, the shell steps back.
  const bodyRef = React.useRef<HTMLDivElement | null>(null);
  const [pageOwnsTitle, setPageOwnsTitle] = React.useState(false);
  React.useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    // Visible means rendered and larger than a screen-reader-only 1px box; closed <details> content does not count.
    const shown = (h: HTMLElement) => (typeof h.checkVisibility === 'function' ? h.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true } as CheckVisibilityOptions) : true) && h.getBoundingClientRect().width > 1;
    const check = () => {
      const heads = [...el.querySelectorAll<HTMLElement>('h1')];
      const owns = heads.some(shown);
      // When the shell shows the title, hidden page H1s would be a second title for screen readers.
      heads.forEach((h) => { if (!owns && !shown(h)) h.setAttribute('aria-hidden', 'true'); });
      setPageOwnsTitle(owns);
    };
    check();
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [activeRoute]);

  const displayName = identity?.name || sample?.name || 'Visitor';
  const roleLine = identity ? 'Signed in' : sample ? `Sample tenant ${sample.tenant} · ${sample.role}` : 'Sample workspace';
  const go = (r: NavRoute) => { onNavigate(r); setMobileOpen(false); };
  const [openSections, setOpenSections] = React.useState<Record<string, boolean>>({});
  const isOpen = (s: NavSection) => openSections[s.id] ?? s.id === section.id;

  // A real organisation account works on its own private data, so it is not labelled as the fictional sample.
  const orgAccount = !!identity && isOrgAccount();
  const account = <p>{orgName}. {identity ? `Signed in as ${identity.name}.` : 'Visitor session.'} Viewing as {identity ? roleLabel(identity.role) : ROLE_LABELS[activeRole]}. The server decides what you may do; the menu and view do not grant access. {orgAccount ? 'Private to your organisation.' : 'Sample data only.'}</p>;

  const renderSection = (s: NavSection) => {
    const Icon = ICONS[s.id];
    const active = highlight && s.id === section.id;
    // A page that is also the section's landing is not listed twice: the section
    // header already opens it. A section with nothing else to list is one button.
    const tabs = s.pages.filter((p) => p.tab && p.route !== s.home && shownPage(p.route));
    if (tabs.length === 0) {
      return (
        <div key={s.id} className="ct-nav-section" data-section={s.id} data-nav-primary={s.placement === 'primary' ? '' : undefined}>
          <button type="button" className={`ct-nav-summary${active ? ' is-active' : ''}`} title={s.label}
            aria-current={active ? 'location' : undefined} onClick={() => go(s.home)}>
            <Icon size={18} aria-hidden="true" />
            <span className="ct-nav-text">{s.railLabel ?? s.label}</span>
          </button>
        </div>
      );
    }
    return (
      <details key={s.id} className="ct-nav-section" data-section={s.id} data-nav-primary={s.placement === 'primary' ? '' : undefined} open={isOpen(s) || undefined}
        onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; setOpenSections((m) => (m[s.id] === o ? m : { ...m, [s.id]: o })); }}>
        <summary className={`ct-nav-summary${active ? ' is-active' : ''}`} title={s.label} aria-current={active ? 'location' : undefined}
          onClick={(e) => { if (collapsed) { e.preventDefault(); go(s.home); } }}>
          <Icon size={18} aria-hidden="true" />
          <span className="ct-nav-text">{s.railLabel ?? s.label}</span>
          <ChevronRight size={14} aria-hidden="true" className="ct-nav-chevron" />
        </summary>
        <div className="ct-nav-items">
          {tabs.map((p) => (
            <button key={p.route} type="button" aria-label={p.label} aria-current={current === p.route ? 'page' : undefined}
              className="ct-nav-item" onClick={() => go(p.route)}>
              <span>{p.label}</span>
            </button>
          ))}
        </div>
      </details>
    );
  };

  return (
    <div className="enterprise-shell ct-app" data-collapsed={collapsed}>
      <a href="#ct-main" className="ct-skip">Skip to content</a>
      <header className="ct-top">
        <div className="ct-top-left">
          <button type="button" className="ct-icon-btn ct-only-mobile" aria-label="Toggle navigation menu" aria-expanded={mobileOpen} onClick={() => setMobileOpen((v) => !v)}>
            {mobileOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
          </button>
          <a href="/" className="ct-brand" aria-label="ClaimTrace home" onClick={(e) => { e.preventDefault(); onNavigate('/'); }}>
            <img className="ct-logo-tile" src="/brand/claimtrace-icon.svg" alt="" width={32} height={32} /><span className="ct-brand-text">ClaimTrace</span>
          </a>
          {insurerData
            ? <span className="demo-pill" data-testid="org-pill" title="Your organisation's private workspace. Only your team sees it. No action is taken without a person.">Private<span className="ct-hide-sm">{'\u00a0· your organisation'}</span></span>
            : orgAccount
            ? <span className="demo-pill" data-testid="org-pill" title="Your organisation's private workspace. No action is taken without a person.">Pilot<span className="ct-hide-sm">{'\u00a0· private'}</span></span>
            : <span className="demo-pill" data-testid="synthetic-pill" title="Sample workspace: SYNTHETIC DATA, no real people, no live actions or payments">SYNTHETIC DATA<span className="ct-hide-sm">{'\u00a0· no real people'}</span></span>}
        </div>

        <div className="ct-search" data-header-control="">
          <ModuleCommandSearch destinations={searchPages} onNavigate={onNavigate} />
        </div>

        <div className="ct-top-right">
          <AlertsMenu anomalyAlerts={anomalyAlerts} anomalyThresholdPct={anomalyThresholdPct} ledgerAlerts={ledgerAlerts} onAcknowledgeAlert={onAcknowledgeAlert} onInspectHeatmap={onInspectHeatmap} />

          <div ref={moreRef} className="ct-pop-anchor">
            <button type="button" className="ct-icon-btn util-toggle" data-header-control="" aria-label="More options" aria-expanded={moreOpen} aria-haspopup="menu" onClick={() => { setMoreOpen((v) => !v); setAccountOpen(false); }}>
              <Ellipsis size={18} aria-hidden="true" />
            </button>
            <div className="ct-pop ct-menu" hidden={!moreOpen}>
              <button type="button" className="ct-menu-item" onClick={() => setTheme((v) => (v === 'dark' ? 'light' : 'dark'))}
                aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
                {theme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
                <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
              </button>
              <div className="ct-menu-item ct-menu-voice">
                <VoiceMic pages={voicePages} onGo={(href) => { setMoreOpen(false); const [path, hash] = href.split('#'); onNavigate(path as NavRoute); if (hash) setTimeout(() => { window.location.hash = hash; }, 60); }} />
                <span>Voice command</span>
              </div>
              <button type="button" className="ct-menu-item" onClick={() => { setMoreOpen(false); setInfoOpen(true); }}>
                <Info size={16} aria-hidden="true" /><span>About this page</span>
              </button>
              {current !== '/network' && (
                <button type="button" className="ct-menu-item" onClick={() => { setMoreOpen(false); onOpenReadout(); }}>
                  <FileDown size={16} aria-hidden="true" /><span>Export overview</span>
                </button>
              )}
              <div className="ct-menu-item ct-menu-static">
                <Receipt size={16} aria-hidden="true" />
                <span>Ledger alerts</span>
                <span data-testid="ledger-alert-badge" className="ct-count-inline" title={ledgerAlerts.join(' | ') || 'No ledger alerts'}>{ledgerAlerts.length}</span>
              </div>
              <div className="ct-menu-sep" />
              <ReportBugButton />
            </div>
          </div>

          <div ref={accountRef} className="ct-pop-anchor">
            <button type="button" className="ct-avatar" data-header-control="" aria-label="Account" aria-expanded={accountOpen} aria-haspopup="menu" title={`${displayName} · ${roleLine}`}
              onClick={() => { setAccountOpen((v) => !v); setMoreOpen(false); }}>
              {initials(displayName)}
            </button>
            <div className="ct-pop ct-menu ct-account" hidden={!accountOpen}>
              <div className="ct-account-head"><strong>{displayName}</strong><small>{roleLine}</small><small>Viewing as {ROLE_LABELS[activeRole]}</small></div>
              <div className="ct-menu-sep" />
              <button type="button" className="ct-menu-item" onClick={() => { setAccountOpen(false); onNavigate('/login'); }}><span>{identity ? 'Account and sign-in' : 'Sign in'}</span></button>
              <button type="button" className="ct-menu-item" onClick={() => { setAccountOpen(false); onNavigate('/settings'); }}><span>Settings</span></button>
              <div className="ct-menu-sep" />
              <p className="ct-account-meta"><span className={`ct-dot ${vaultValid ? 'is-ok' : 'is-warn'}`} aria-hidden="true" />{vaultValid ? 'Evidence record intact' : 'Evidence record not checked'}</p>
              <p className="ct-account-meta" data-testid="build-commit">Build {BUILD_COMMIT}</p>
            </div>
          </div>
        </div>
      </header>

      <div className="ct-body">
        {mobileOpen && <div className="ct-scrim ct-only-mobile" aria-hidden="true" onClick={() => setMobileOpen(false)} />}
        <aside className={`ns-sidebar ct-rail${mobileOpen ? ' is-open' : ''}`} data-collapsed={collapsed}>
          <nav aria-label="Primary modules" className="ct-nav">
            <div className="ct-nav-group">{PRIMARY_SECTIONS.filter((s) => shownSection(s.id)).map(renderSection)}</div>
            <div className="ct-nav-group ct-nav-foot">{NAV_SECTIONS.filter((s) => s.placement !== 'primary' && s.pages.some((p) => p.tab && shownPage(p.route))).map(renderSection)}</div>
          </nav>
          <button type="button" className="ct-collapse" onClick={() => setCollapsed((v) => !v)} aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} title={collapsed ? 'Expand navigation' : 'Collapse navigation'}>
            {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
            <span className="ct-nav-text">Collapse</span>
          </button>
        </aside>

        <main id="ct-main" className="ns-main ct-main">
          <div className="ct-page">
            {tabs.length > 1 && (
              <nav className="ct-tabs" aria-label={`${section.label} pages`}>
                {tabs.map((p) => (
                  <a key={p.route} href={p.route} className="ct-tab" aria-current={current === p.route ? 'page' : undefined}
                    onClick={(e) => { e.preventDefault(); onNavigate(p.route); }}>{p.label}</a>
                ))}
              </nav>
            )}
            <div className={`ct-page-head${pageOwnsTitle ? ' is-slim' : ''}`}>
              {!pageOwnsTitle && <div><h1>{title}</h1>{intro && <p>{intro}</p>}</div>}
              <button type="button" className="ct-info-btn" aria-label="About this page" onClick={() => setInfoOpen(true)}>
                <Info size={16} aria-hidden="true" /><span>Info</span>
              </button>
            </div>
            <div ref={bodyRef} className="ct-page-body"><React.Suspense fallback={<div className="ct-loading" role="status"><span className="ct-skel" /><span className="ct-skel" /><span className="ct-skel is-short" /><span className="sr-only">Loading…</span></div>}><React.Fragment key={activeRoute}>{adminRestrictedRoute
              ? <section className="ct-card" data-testid="admin-restricted"><p>{SETTINGS_ADMIN_MESSAGE}</p>{effectiveRole === 'head_of_forensics' && <a href="/settings/integrations">View read-only Integrations status</a>}<button type="button" className="ct-btn ct-btn-primary" onClick={() => onNavigate('/')}>Go to Daily Triage</button></section>
              : !switchedOff ? children : agentsMenu === 'off'
                ? <section className="ct-card" data-testid="agents-switched-off"><p>This area is switched off on this site.</p><button type="button" className="ct-btn ct-btn-primary" onClick={() => onNavigate('/')}>Go to Home</button></section>
                : <div className="ct-loading" role="status"><span className="ct-skel" /><span className="sr-only">Loading…</span></div>}</React.Fragment></React.Suspense></div>
            <footer className="ct-footline">{orgAccount || insurerData ? 'Leads, not findings · A person decides.' : 'SYNTHETIC DATA, no real people · Leads, not findings · A person decides.'}</footer>
          </div>
        </main>
      </div>

      <nav className="cs-tabbar" aria-label="Main tabs">
        {mobileTabs.map((t) => {
          const on = t.match(current);
          return <a key={t.route} href={t.route} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}
            onClick={(e) => { e.preventDefault(); onNavigate(t.route); }}><t.Icon size={20} aria-hidden="true" /><span>{t.label}</span></a>;
        })}
      </nav>

      {infoOpen && <InfoDrawer route={current} title={title} intro={intro} account={account} onClose={() => setInfoOpen(false)} />}
    </div>
  );
};

// UX v2 (switch UI_V2, off by default): the same pages inside the new frame. The old frame is
// unchanged and is what everyone sees while the switch is off.
export const LayoutShell: React.FC<LayoutShellProps> = (props) => {
  const ui = useUiVersion();
  const org = useV2OrgName();
  const insurer = useDataMode() === 'insurer';
  const agentsMenu = useAgentsMenu();
  // Ledger alerts for the unified frame's header chip (the old frame keeps its own listener).
  const [v2LedgerAlerts, setV2LedgerAlerts] = React.useState<string[]>(() => getLedgerAlerts());
  React.useEffect(() => { const f = () => setV2LedgerAlerts(getLedgerAlerts()); window.addEventListener('ct-ledger-alerts', f); return () => window.removeEventListener('ct-ledger-alerts', f); }, []);
  if (ui !== 'v2') return <LayoutShellV1 {...props} />;
  const identity = storedAuth();
  const demo = !insurer && !(identity && isOrgAccount());
  // The same two gates the old frame applies before showing a page.
  const role = identity?.role ?? getSession()?.role ?? LEGACY_ROLE_MAP[props.activeRole] ?? props.activeRole;
  const adminBlocked = sectionFor(props.activeRoute).id === 'admin' && !canOpenSettingsPage(role, props.activeRoute);
  const switchedOff = agentsMenu === 'off' && AGENT_MENU_ROUTES.has(canonicalRoute(props.activeRoute));
  const body = adminBlocked
    ? <section className="v2-card v2-pad" data-testid="admin-restricted"><p>{SETTINGS_ADMIN_MESSAGE}</p>{role === 'head_of_forensics' && <a href="/settings/integrations">View read-only Integrations status</a>}<button type="button" className="v2-btn v2-btn-primary" onClick={() => props.onNavigate('/')}>Go to Daily Triage</button></section>
    : switchedOff
      ? <section className="v2-card v2-pad" data-testid="agents-switched-off"><h1>Not on this site</h1><p>This area is switched off on this site.</p><button type="button" className="v2-btn v2-btn-primary" onClick={() => props.onNavigate('/')}>Go to Home</button></section>
      : <React.Fragment key={props.activeRoute}>{props.children}</React.Fragment>;
  return <ShellV2 route={props.activeRoute} onNavigate={(r) => props.onNavigate(r as NavRoute)} orgName={org ?? (demo ? 'Sample insurer' : 'Your organisation')} demo={demo} needsOkCount={props.needsOkCount} anomalyAlerts={props.anomalyAlerts} anomalyThresholdPct={props.anomalyThresholdPct} ledgerAlerts={v2LedgerAlerts} onAcknowledgeAlert={props.onAcknowledgeAlert} onInspectHeatmap={props.onInspectHeatmap}>{body}</ShellV2>;
};
