import React from 'react';
import { LayoutDashboard, ClipboardCheck, Briefcase, HandCoins, PiggyBank, Archive, Bot, FileCheck2, ShieldCheck, Search, PanelLeftClose, PanelLeftOpen, Settings, LogOut, Moon, Sun, FileText, Plug, Ellipsis } from 'lucide-react';
import { useTheme } from './theme';
import { LogoIcon, Wordmark } from './Logo';
import { V2_NAV, V2_NAV_GROUPS, RAIL_ROUTES } from './nav';
import { storedAuth, clearAuth } from '../../lib/auth/clientAuth';
import { roleLabel } from '../../lib/auth/roleAccess';
import { useAgentsMenu, useDataMode } from '../../lib/uiSettings';
import { routeShown } from '../../lib/practiceScreens';
import { tenantLogout, clearRefreshToken } from '../../lib/auth/tenantAuth';
import { leaveSample, lookingAround } from '../../lib/sampleAccess';
import { getSession } from '../../lib/engine/tenantAccess';
import { DEMO_PREVIEW_ROLE_LABEL } from '../../lib/demoPreviewWords';
import { ALL_PAGES, canonicalRoute, pageFor, sectionFor } from '../../navigation';
import { AlertsMenu } from '../shell/AlertsMenu';
import { VoiceMic } from '../VoiceMic';
import { ReportBugButton } from '../ReportBug';
import type { AnomalyAlertRecord } from '../../lib/engine/anomaly';

const AGENT_MENU_ROUTES = new Set(['/ai-agents', '/ai-agents/hub', '/ops', '/connected-agents']);

const ICONS: Record<string, React.ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>> = {
  triage: LayoutDashboard, 'needs-ok': ClipboardCheck, claims: Briefcase, recoveries: HandCoins, savings: PiggyBank,
  reports: FileText, integrations: Plug, vault: Archive, ai: Bot, consent: FileCheck2, audit: ShieldCheck,
};

const RAIL_KEY = 'claimtrace-v2-rail';

export interface ShellProps {
  route: string;
  onNavigate: (route: string) => void;
  /** The organisation's own name from the server. */
  orgName: string;
  /** True only on a sample (synthetic) workspace: adds "(Demo)" and the synthetic-data pill. */
  demo: boolean;
  /** Hide the menu entirely (the evidence drawer and sign-in use the full screen). */
  bare?: boolean;
  /** Notifications parity with the old frame: anomaly bell + ledger alerts. */
  anomalyAlerts?: AnomalyAlertRecord[];
  anomalyThresholdPct?: number;
  ledgerAlerts?: string[];
  onAcknowledgeAlert?: (alertId: string) => Promise<void>;
  onInspectHeatmap?: () => void;
  /** Claims waiting in Needs your OK (the same queue that page lists). Shown as a badge when above 0. */
  needsOkCount?: number;
  children: React.ReactNode;
}

export function Shell({ route, onNavigate, orgName, demo, needsOkCount = 0, children,
  anomalyAlerts = [], anomalyThresholdPct = 75, ledgerAlerts = [], onAcknowledgeAlert, onInspectHeatmap }: ShellProps) {
  const agents = useAgentsMenu();
  const dataMode = useDataMode();
  const [theme, toggleTheme] = useTheme();
  const [moreOpen, setMoreOpen] = React.useState(false);
  const moreRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!moreOpen) return;
    const down = (e: MouseEvent) => { if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [moreOpen]);
  const voicePages = React.useMemo(
    () => ALL_PAGES
      .filter((p) => {
        const canon = canonicalRoute(p.route);
        if (!routeShown(dataMode, canon)) return false;
        if (agents === 'off' && (AGENT_MENU_ROUTES.has(canon) || canon.startsWith('/ai-agents') || sectionFor(p.route).id === ('agents' as string))) return false;
        return true;
      })
      .map((p) => ({ route: p.route as string, label: p.label })),
    [agents, dataMode],
  );
  const forcedRail = RAIL_ROUTES.includes(route);
  const [railPref, setRailPref] = React.useState<boolean>(() => { try { return localStorage.getItem(RAIL_KEY) === '1'; } catch { return false; } });
  const rail = forcedRail || railPref;
  const toggle = () => { const next = !railPref; setRailPref(next); try { localStorage.setItem(RAIL_KEY, next ? '1' : '0'); } catch { /* storage unavailable */ } };
  const auth = storedAuth();
  // Page-title parity with the old frame: when the page draws its own visible h1 the shell stays
  // quiet; otherwise the shell shows the page's name and intro from the route registry, so every
  // page keeps one visible title for people and screen readers.
  const page = pageFor(route);
  const mainRef = React.useRef<HTMLElement | null>(null);
  const [pageOwnsTitle, setPageOwnsTitle] = React.useState(false);
  React.useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const shown = (h: HTMLElement) => (typeof h.checkVisibility === 'function' ? h.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true } as CheckVisibilityOptions) : true) && h.getBoundingClientRect().width > 1;
    const check = () => {
      // Only the PAGE's own h1 counts; the shell-drawn title is tagged and excluded, otherwise it
      // would detect itself, hide, re-show, and loop forever.
      const heads = [...el.querySelectorAll<HTMLElement>('h1')].filter((h) => !h.hasAttribute('data-shell-title'));
      const owns = heads.some(shown);
      heads.forEach((h) => { if (!owns && !shown(h)) h.setAttribute('aria-hidden', 'true'); });
      setPageOwnsTitle(owns);
    };
    check();
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [route, children]);
  // 22 Dec walkthrough: one preview role label everywhere (sidebar, Daily Triage, Needs your OK).
  // Real identity first: the sample-tenant session (who signed in), then the demo-preview label.
  // The session changes without a prop change (sign-in/sign-out), so the shell listens like the old frame.
  const [session, setSession] = React.useState(getSession());
  React.useEffect(() => { const f = () => setSession(getSession()); window.addEventListener('ct-session', f); return () => window.removeEventListener('ct-session', f); }, []);
  const userLine = auth ? `${auth.name || auth.email}, ${roleLabel(auth.role)}`
    : session ? `${session.name || session.email}, ${roleLabel(session.role)}`
      : demo && lookingAround() ? DEMO_PREVIEW_ROLE_LABEL : 'Visitor, not signed in';
  const org = `${orgName}${demo && !/\(demo\)/i.test(orgName) ? ' (Demo)' : ''}`;
  const [q, setQ] = React.useState('');
  const go = (e: React.MouseEvent<HTMLAnchorElement>, to: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault(); onNavigate(to);
  };

  return (
    <div className={`v2 v2-app${rail ? ' is-rail' : ''}`} data-ui="v2">
      <a className="v2-skip" href="#v2-main">Skip to main content</a>
      <nav className="v2-side" aria-label="Main menu">
        <a className="v2-side-logo" href="/" onClick={(e) => go(e, '/')} aria-label="ClaimTrace, Daily Triage">
          <LogoIcon size={rail ? 40 : 48} />
          {!rail && <Wordmark />}
        </a>
        {!rail && <div className="v2-org" title="Your organisation" data-testid="v2-org">{org}</div>}
        <div className="v2-menu">
          {V2_NAV_GROUPS.map((group) => (
            <div key={group.id} className="v2-menu-group">
              {!rail && <p className="v2-menu-group-label" aria-hidden="true">{group.label}</p>}
              <ul>
            {group.items.map((id) => {
              const item = V2_NAV.find((n) => n.id === id);
              if (!item) return null;
            const Icon = ICONS[item.id];
            const active = item.match(route);
            const label = item.id === 'ai' && agents === 'off' ? `${item.label} (off)` : item.label;
            const badge = item.id === 'needs-ok' && needsOkCount > 0 ? needsOkCount : null;
            const name = badge ? `${label}, ${badge} waiting` : label;
            return (
              <li key={item.id}>
                <a href={item.route} className={`v2-menu-item${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined}
                  onClick={(e) => go(e, item.route)} data-tip={rail ? name : undefined} aria-label={rail || badge ? name : undefined} data-testid={`v2-nav-${item.id}`}>
                  <Icon size={20} aria-hidden="true" />
                  {!rail && <span className="v2-menu-label">{label}</span>}
                  {badge !== null && <span className="v2-menu-badge" aria-hidden="true" data-testid="v2-needs-ok-badge">{badge}</span>}
                </a>
              </li>
            );
            })}
              </ul>
            </div>
          ))}
        </div>
        <div className="v2-side-foot">
          {!rail && <p className="v2-user" data-testid="v2-user">{userLine}</p>}
          {!rail && !auth && <button type="button" onClick={leaveSample} data-testid="v2-sign-in" style={{ marginTop: 6, padding: 0, border: 0, background: 'transparent', color: '#93c5fd', font: '600 13px/1.4 inherit', textAlign: 'left', cursor: 'pointer' }}>Sign in</button>}
          <div className="v2-side-tools">
            <button type="button" className="v2-tool" onClick={toggleTheme} data-tip={theme === 'dark' ? 'Light mode' : 'Dark mode'} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} aria-pressed={theme === 'dark'} data-testid="v2-theme">{theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}</button>
            <a href="/settings" className="v2-tool" onClick={(e) => go(e, '/settings')} data-tip="Settings" aria-label="Settings"><Settings size={18} aria-hidden="true" /></a>
            {auth && <button type="button" className="v2-tool" data-tip="Sign out" aria-label="Sign out" onClick={() => { void tenantLogout(auth).finally(() => { clearAuth(); clearRefreshToken(); window.location.assign('/login'); }); }}><LogOut size={18} aria-hidden="true" /></button>}
            {!forcedRail && <button type="button" className="v2-tool" onClick={toggle} data-tip={rail ? 'Show the full menu' : 'Collapse the menu'} aria-label={rail ? 'Show the full menu' : 'Collapse the menu'}>{rail ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}</button>}
          </div>
        </div>
      </nav>
      <div className="v2-body">
        {!forcedRail && (
          <header className="v2-top">
            <span className="v2-env" data-testid="v2-env">{demo ? 'Synthetic data, no real people' : 'Authorised workspace. No external APIs connected'}</span>
            <form role="search" className="v2-search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) onNavigate(`/claims?q=${encodeURIComponent(q.trim())}`); }}>
              <Search size={16} aria-hidden="true" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search claim ref, policy, ID, bank" aria-label="Search claim ref, policy, ID, bank" />
            </form>
            <div className="v2-top-alerts">
              <span className="v2-ledger-chip" title={ledgerAlerts.join(' | ') || 'No ledger alerts'}>Ledger alerts <span data-testid="ledger-alert-badge" className="v2-count">{ledgerAlerts.length}</span></span>
              <AlertsMenu anomalyAlerts={anomalyAlerts} anomalyThresholdPct={anomalyThresholdPct} ledgerAlerts={ledgerAlerts} onAcknowledgeAlert={onAcknowledgeAlert ?? (async () => undefined)} onInspectHeatmap={onInspectHeatmap} />
              <div ref={moreRef} className="ct-pop-anchor">
                <button type="button" className="ct-icon-btn util-toggle" aria-label="More options" aria-expanded={moreOpen} aria-haspopup="menu" onClick={() => setMoreOpen((v) => !v)}>
                  <Ellipsis size={18} aria-hidden="true" />
                </button>
                <div className="ct-pop ct-menu" hidden={!moreOpen}>
                  <div className="ct-menu-item ct-menu-voice">
                    <VoiceMic pages={voicePages} onGo={(href) => { setMoreOpen(false); const [path, hash] = href.split('#'); onNavigate(path); if (hash) setTimeout(() => { window.location.hash = hash; }, 60); }} />
                    <span>Voice command</span>
                  </div>
                  <div className="ct-menu-sep" />
                  <ReportBugButton />
                </div>
              </div>
            </div>
          </header>
        )}
        <main id="v2-main" ref={mainRef} className="v2-main ns-main" tabIndex={-1}>
          {!forcedRail && !pageOwnsTitle && page && <div className="v2-shell-page-head"><h1 className="v2-shell-page-title" data-shell-title="">{page.label}</h1>{page.intro && <p className="v2-muted">{page.intro}</p>}</div>}
          <React.Suspense fallback={<p role="status" className="v2-muted">Loading…</p>}>{children}</React.Suspense>
        </main>
      </div>
    </div>
  );
}
