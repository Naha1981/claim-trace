import {BootSplash} from './components/BootSplash';
import { setRoutingDeskRole, useClaimRouting } from './lib/routing/useClaimRouting';
import { openReviewCount } from './lib/routing/openQueue';
import {FirstRunChecklist} from './components/FirstRunChecklist';
import {LandingIntro} from './components/LandingIntro';
import { HomeView } from './components/HomeView';
const AddressVerificationView = React.lazy(() => import('./components/AddressVerificationView').then(m => ({ default: m.AddressVerificationView })));
import { storedAuth, saveAuth } from './lib/auth/clientAuth';
import './network.css';
import React from 'react';
import { LayoutShell, type NavRoute } from './components/LayoutShell';
import { installErrorReporting, trackEvent } from './lib/observability';
import { parseRouteFromLocation, legacyWorkforceRedirectHref } from './routes';
import { useDataMode } from './lib/uiSettings';
import { useUiVersion } from './components/v2/flag';
import { setV2OrgName } from './components/v2/orgStore';
import './components/v2/v2.css';
import { routeShown, PracticeNotForRole } from './lib/practiceScreens';
import './components/value-evidence.css';
import './components/triage/triage.css';
import './components/claim-report/claim-report.css';
import './components/evidence/finding-evidence.css';
const ComplianceAuditView = React.lazy(() => import('./components/ComplianceAuditView').then(m => ({ default: m.ComplianceAuditView })));
import type { KpiAuditNoteRecord, RoleId } from './lib/engine/types';
import type {
  ApplyDigitalSignaturePayload,
  ApplyDigitalSignatureResult,
} from './components/StakeholderApprovalWorkflow';
import { apiFetch } from './utils/format';
import { ENTERPRISE_ROUTES } from './components/enterprise/enterpriseRoutes';
import { findStandaloneRoute } from './components/app/StandaloneRoutes';
import { AppConnectionError } from './components/app/AppConnectionError';
import type { AppBootstrapPayload } from './components/app/bootstrap';
import { safeErrorText } from './lib/friendlyError';
import { lookingAround } from './lib/sampleAccess';

// Every page loads on demand, so the first screen downloads only the shell and Home.
import { lazyNamed } from './lib/lazyRoute';
const DocumentIntelligenceReview = lazyNamed(() => import('./components/document-intelligence/DocumentIntelligenceReview'), 'DocumentIntelligenceReview');
const AIAgentsView = lazyNamed(() => import('./components/AIAgentsView'), 'AIAgentsView');
const OverviewLedgerView = lazyNamed(() => import('./components/OverviewLedgerView'), 'OverviewLedgerView');
const NeedsOkView = lazyNamed(() => import('./components/NeedsOkView'), 'NeedsOkView');
const ClaimReportView = lazyNamed(() => import('./components/claim-report/ClaimReportView'), 'ClaimReportView');
const CaseWorkspaceView = lazyNamed(() => import('./components/CaseWorkspaceView'), 'CaseWorkspaceView');
const SavingsLedgerView = lazyNamed(() => import('./components/SavingsLedgerView'), 'SavingsLedgerView');
const RandFoundView = lazyNamed(() => import('./components/SavingsLedgerView'), 'RandFoundView');
const ReportsView = lazyNamed(() => import('./components/ReportsView'), 'ReportsView');
const ValueEvidencePage = lazyNamed(() => import('./components/ValueEvidencePage'), 'ValueEvidencePage');
const RecoveryDeskView = lazyNamed(() => import('./components/RecoveryDeskView'), 'RecoveryDeskView');
const EvidenceVaultView = lazyNamed(() => import('./components/EvidenceVaultView'), 'EvidenceVaultView');
// Consent review is the one ConsentLead screen (SectionScreens) in every UI mode; the old
// v1 ConsentDeskView (simulator and stacked alert panels) was deleted in Step 13.
const AuthScreenV2 = lazyNamed(() => import('./components/v2/AuthScreen'), 'AuthScreen');
const TriageScreenV2 = lazyNamed(() => import('./components/v2/TriageScreen'), 'TriageScreen');
const ClaimsScreenV2 = lazyNamed(() => import('./components/v2/ClaimsScreen'), 'ClaimsScreen');
const EmptyQueueV2 = lazyNamed(() => import('./components/v2/ClaimsScreen'), 'EmptyQueue');
const ImportScreenV2 = lazyNamed(() => import('./components/v2/ImportScreen'), 'ImportScreen');
const WorkspaceScreenV2 = lazyNamed(() => import('./components/v2/WorkspaceScreen'), 'WorkspaceScreen');
const RecoveriesLeadV2 = lazyNamed(() => import('./components/v2/SectionScreens'), 'RecoveriesLead');
const SavingsLeadV2 = lazyNamed(() => import('./components/v2/SectionScreens'), 'SavingsLead');
const ConsentLeadV2 = lazyNamed(() => import('./components/v2/SectionScreens'), 'ConsentLead');
const AuditLeadV2 = lazyNamed(() => import('./components/v2/SectionScreens'), 'AuditLead');
const ClaimsPreviewView = lazyNamed(() => import('./components/ClaimsPreviewView'), 'ClaimsPreviewView');
const EnterpriseWorkspace = lazyNamed(() => import('./components/enterprise/EnterpriseWorkspace'), 'EnterpriseWorkspace');

export default function App() {
  React.useEffect(() => {
    // A tab left open across a deploy keeps running the previous build's chunks in memory;
    // reloading it is how it heals. Cooldown (not once-per-session): a tab that already
    // healed once must heal again on the NEXT deploy too, or it stays stuck on a dead shell
    // (the Dec 2026 vault crash). Bounded at one reload per 5 minutes so a build-id
    // mismatch can never loop.
    fetch('/api/health', { cache: 'no-store' }).then(r => r.json()).then(j => {
      const mine = document.querySelector('script[src*="/assets/index-"]')?.getAttribute('src')?.match(/index-([A-Za-z0-9_-]+)\.js/)?.[1];
      const last = Number(sessionStorage.getItem('ct-reloaded') ?? 0);
      if (mine && j.build_id && j.build_id !== mine && Date.now() - last > 300_000) {
        sessionStorage.setItem('ct-reloaded', String(Date.now()));
        const u = new URL(location.href);
        u.searchParams.set('v', j.build_id);
        location.replace(u.toString());
      }
    }).catch(() => {});
    // If an older field-capture service worker is controlling this tab, pull its update now
    // (the current shell is network-first; a cache-first predecessor can serve a dead deploy's chunks).
    navigator.serviceWorker?.getRegistration('/').then(r => { void r?.update(); }).catch(() => {});
  }, []);
  React.useEffect(() => { installErrorReporting(); }, []);
  const dataMode = useDataMode();
  // UX v2 switch (UI_V2, off by default). Off: every screen exactly as before.
  const ui = useUiVersion();
  const [route, setRoute] = React.useState<NavRoute>(() =>
    parseRouteFromLocation(),
  );
  // Step 2 (F5): the sidebar badge counts the same queue the Needs your OK page lists.
  // Not fetched on standalone public pages (worked example, map check, ...): a signed-out
  // visitor there has not opted into the sample yet, and the stale refusal hid the queue.
  const routingDesk = useClaimRouting({ enabled: !findStandaloneRoute(route) });
  // The URL's query string, held in state so a link such as /claims?route=red
  // survives a refresh, can be shared, and re-renders the page it belongs to.
  const [search, setSearch] = React.useState(() => window.location.search);
  const [activeRole, setActiveRole] =
    React.useState<RoleId>('head_of_forensics');
  const [data, setData] = React.useState<AppBootstrapPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [readoutModalOpen, setReadoutModalOpen] = React.useState(false);

  const [bootAttempt, setBootAttempt] = React.useState(0);
  const loadGeneration = React.useRef(0);
  const loadState = React.useCallback(async (roleToUse: RoleId) => {
    const generation = ++loadGeneration.current;
    try {
      // A host waking from idle can answer 502/503/504 or drop the connection for a
      // few seconds. Retry the first load with growing gaps before showing an error.
      let payload: AppBootstrapPayload | null = null;
      for (let attempt = 0; ; attempt++) {
        if (generation !== loadGeneration.current) return;
        try { payload = await apiFetch<AppBootstrapPayload>('/api/state', roleToUse); break; }
        catch (e) {
          const status = (e as { status?: number }).status;
          const retryable = status === undefined || status === 502 || status === 503 || status === 504;
          if (!retryable || attempt >= 5) throw e;
          if (generation !== loadGeneration.current) return;
          setBootAttempt(attempt + 1);
          await new Promise((r) => window.setTimeout(r, [1500, 3000, 5000, 8000, 12000][attempt]));
        }
      }
      if (generation !== loadGeneration.current) return;
      setData(payload);
      setV2OrgName(payload?.org_name);
      setError(null);
    } catch (err) {
      if (generation !== loadGeneration.current) return;
      setError(
        safeErrorText(err, 'Unable to load ClaimTrace state'),
      );
    } finally {
      if (generation === loadGeneration.current) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (route === '/' && !storedAuth() && !lookingAround()) return;
    if(route!=='/finding-reviews'&&route!=='/network'&&route!=='/leakage'&&route!=='/six-month-check'&&route!=='/manager'&&!(import.meta.env.VITE_STATIC_PREVIEW&&route==='/recovery'))loadState(activeRole);
  }, [activeRole, route, loadState]);

  // Claims added on the intake screen: refresh the queue and the counts straight away.
  React.useEffect(() => {
    const reload = () => { void loadState(activeRole); };
    window.addEventListener('claims-added', reload);
    return () => window.removeEventListener('claims-added', reload);
  }, [activeRole, loadState]);

  React.useEffect(() => {
    const onPopState = () => {
      setRoute(parseRouteFromLocation());
      setSearch(window.location.search);
      window.scrollTo(0, 0);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Retired workspace links still name specific tools through their fragment.
  // Replace (rather than push) the alias after render so Back returns to the
  // referring screen, not another redirect. Keep route state path-only.
  React.useEffect(() => {
    const target = legacyWorkforceRedirectHref(route, window.location.search, window.location.hash, import.meta.env.BASE_URL || '/');
    if (!target) return;
    window.history.replaceState(window.history.state, '', target);
    setRoute(parseRouteFromLocation());
  }, [route]);

  // On every route change: jump to the top of the page and move focus to the
  // page heading, whether the window or the main content area is the scroller.
  const focusTopOfPage = React.useCallback(() => {
    window.scrollTo(0, 0);
    const main = document.querySelector('main.ns-main');
    if (main) main.scrollTop = 0;
    const heading = (main ?? document).querySelector('h1');
    if (heading) {
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  }, []);
  React.useEffect(() => {
    focusTopOfPage();
  }, [route, focusTopOfPage]);

  function navigate(nextRoute: NavRoute) {
    // A destination may carry its own query string (/claims?route=red). The path
    // selects the page; the query selects what on that page is shown.
    const [rawPath, rawQuery = ''] = String(nextRoute).split('?');
    const path = rawPath as NavRoute;
    const nextSearch = rawQuery ? `?${rawQuery}` : '';
    trackEvent('screen_view', { screen: path });
    if (path === route && nextSearch === search) focusTopOfPage();
    setRoute(path);
    setSearch(nextSearch);
    // Route change always lands at the top of the new page: no blank gap
    // carried over from the previous scroll position.
    window.scrollTo(0, 0);
    if (window.location.pathname !== path || window.location.search !== nextSearch) {
      window.history.pushState({}, '', `${path}${nextSearch}`);
    }
    apiFetch('/api/audit/view', activeRole, {
      method: 'POST',
      body: JSON.stringify({ view: path }),
    })
      .then(() => {
        if (path === '/compliance') {
          return loadState(activeRole);
        }
      })
      .catch(() => {});
  }

  function handleChangeRole(nextRole: RoleId) {
    setActiveRole(nextRole);
    setRoutingDeskRole(nextRole);
    apiFetch('/api/demo-view-audit', nextRole, {
      method: 'POST',
      body: JSON.stringify({ role: nextRole }),
    }).catch(() => {});
  }

  async function handleToggleSignoff(
    entryId: string,
    signoffType: 'forensics' | 'finance',
    signed: boolean,
  ) {
    await apiFetch(`/api/ledger/${entryId}/signoff`, activeRole, {
      method: 'POST',
      body: JSON.stringify({ signoff_type: signoffType, signed }),
    });
    await loadState(activeRole);
  }

  async function handleApplyDigitalSignature(
    payload: ApplyDigitalSignaturePayload,
  ): Promise<ApplyDigitalSignatureResult> {
    const res = await apiFetch<
      ApplyDigitalSignatureResult & { ok: boolean }
    >(
      `/api/ledger/${encodeURIComponent(payload.entryId)}/approve-signature`,
      activeRole,
      {
        method: 'POST',
        body: JSON.stringify({
          target_role: payload.targetRole,
          action: payload.action,
          expected_challenge_code: payload.expectedChallengeCode,
          entered_challenge_code: payload.enteredChallengeCode,
          attestation_accepted: payload.attestationAccepted,
          attestation_text: payload.attestationText,
          firebase_uid: payload.firebaseUid ?? null,
          firebase_email: payload.firebaseEmail ?? null,
          firebase_display_name: payload.firebaseDisplayName ?? null,
        }),
      },
    );
    await loadState(activeRole);
    return res;
  }

  function handleOpenReadout() {
    if (route !== '/executive') {
      navigate('/executive');
    }
    setReadoutModalOpen(true);
  }

  async function handleUpdateAnomalyThreshold(thresholdPct: number) {
    await apiFetch('/api/anomaly/threshold', activeRole, {
      method: 'POST',
      body: JSON.stringify({ threshold_pct: thresholdPct }),
    });
    await loadState(activeRole);
  }

  async function handleAcknowledgeAlert(alertId: string) {
    await apiFetch(
      `/api/anomaly/alerts/${encodeURIComponent(alertId)}/acknowledge`,
      activeRole,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
    await loadState(activeRole);
  }

  async function handleAddKpiAuditNote(
    content: string,
  ): Promise<KpiAuditNoteRecord> {
    const res = await apiFetch<{
      ok: boolean;
      note: KpiAuditNoteRecord;
      notes: KpiAuditNoteRecord[];
    }>('/api/kpi/notes', activeRole, {
      method: 'POST',
      body: JSON.stringify({ content, include_in_pdf: true }),
    });
    await loadState(activeRole);
    return res.note;
  }

  async function handleToggleKpiAuditNotePdf(
    noteId: string,
    includeInPdf: boolean,
  ) {
    await apiFetch(
      `/api/kpi/notes/${encodeURIComponent(noteId)}`,
      activeRole,
      {
        method: 'PATCH',
        body: JSON.stringify({ include_in_pdf: includeInPdf }),
      },
    );
    await loadState(activeRole);
  }

  async function handleDeleteKpiAuditNote(noteId: string) {
    await apiFetch(
      `/api/kpi/notes/${encodeURIComponent(noteId)}`,
      activeRole,
      {
        method: 'DELETE',
      },
    );
    await loadState(activeRole);
  }

  function handleInspectHeatmap() {
    if (route !== '/executive') {
      navigate('/executive');
    }
    window.setTimeout(() => {
      const el = document.querySelector(
        'section[aria-label="Anomaly Density Heatmap"]',
      );
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  }

  // On an insurer's own data, practice screens (built-in made-up data) are not part of the workspace.
  // A direct address gets the calm "not for your role" page, before any redirect or data load.
  if (!routeShown(dataMode, route)) return <LayoutShell activeRoute={'/'} highlight={false} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="ClaimTrace" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><PracticeNotForRole onHome={() => navigate('/')}/></LayoutShell>;
  // Entry screen (restored): a signed-out visitor on / lands directly on the polished
  // landing/auth screen — headline, trust chips, visitor entry and the sign-in /
  // create-organisation form on one screen — behind the boot splash while its chunk
  // loads. The two-box skeleton added in #126 (40c706d) is gone; /login behaviour and
  // the sample gate are unchanged (see main.tsx and the v2 branch below).
  if (route === '/' && !storedAuth() && !lookingAround()) {
    return <React.Suspense fallback={<BootSplash attempt={0} />}><AuthScreenV2 onSignedIn={(s) => { saveAuth(s); navigate('/'); }} onVisitor={() => navigate('/')} /></React.Suspense>;
  }
  // UX v2: the new sign-in and import screens. Same server calls as the screens they replace.
  if (ui === 'v2' && route === '/login') return <React.Suspense fallback={<BootSplash attempt={0} />}><AuthScreenV2 onSignedIn={(s) => { saveAuth(s); navigate('/'); }} onVisitor={() => navigate('/')} /></React.Suspense>;
  if (ui === 'v2' && route === '/intake') return <LayoutShell activeRoute={'/intake'} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="ClaimTrace" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={handleAcknowledgeAlert} onOpenReadout={handleOpenReadout}><ImportScreenV2 onNavigate={(r) => navigate(r as NavRoute)} /></LayoutShell>;
  const standalone = findStandaloneRoute(route);
  if (standalone) return <LayoutShell activeRoute={standalone.shell ?? route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName={standalone.title} vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}>{standalone.render({ route, activeRole, navigate })}</LayoutShell>;
  if(route==='/ai-chat'){ window.setTimeout(()=>navigate('/ai-agents/chat' as NavRoute),0); }
  if(route==='/map-check'){ window.setTimeout(()=>navigate('/address-verification'),0); return <LayoutShell activeRoute={'/address-verification'} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Address check" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading map tools...</div>}><AddressVerificationView/></React.Suspense></LayoutShell>; }
  if(route==='/browser-agent'){ window.setTimeout(()=>navigate('/ai-agents/browser' as NavRoute),0); }
  if(route==='/workforce'||route==='/regulator-proof')return <div role="status" className="p-6">Opening the selected workspace tool...</div>;
  if(route==='/ai-ops'){ window.setTimeout(()=>navigate('/ai-agents/ops' as NavRoute),0); }
  if(route==='/hub'||route==='/agent-operations'){ window.setTimeout(()=>navigate('/ai-agents/hub' as NavRoute),0); }
  if(route==='/manager'){ try{sessionStorage.setItem('ct-valueview','claims')}catch{} window.setTimeout(()=>navigate('/executive'),0); return null; }
  if(route==='/investigator'){ window.setTimeout(()=>navigate('/case-workspace'),0); }
  if (loading && !data) {
    return <BootSplash attempt={bootAttempt} />;
  }

  if (error || !data) {
    return <AppConnectionError error={error} onRetry={() => void loadState(activeRole)} onAccessCode={(code) => {
      try { localStorage.setItem('nahashield-access-code', code); } catch { /* storage unavailable */ }
      setError(null);
      setLoading(true);
      void loadState(activeRole);
    }} />;
  }

  return (
    <LayoutShell
      activeRoute={((route as string) === '/ai-agents/hub' ? route : route.startsWith('/ai-agents') ? '/ai-agents' : route) as NavRoute}
      highlight={route !== '/not-found'}
      onNavigate={navigate}
      activeRole={activeRole}
      onChangeRole={handleChangeRole}
      orgName={data.org_name}
      vaultValid={data.vault_verification.valid}
      anomalyAlerts={data.anomaly_alerts ?? []}
      anomalyThresholdPct={data.anomaly_threshold_pct ?? 75}
      onAcknowledgeAlert={handleAcknowledgeAlert}
      onInspectHeatmap={handleInspectHeatmap}
      onOpenReadout={handleOpenReadout}
      needsOkCount={openReviewCount(routingDesk.data)}
    >
      {v2Screen(ui, route, search, data, navigate, activeRole) ?? v2WithLead(ui, route, search, data, navigate, activeRole, () => loadState(activeRole), (<>
      {route === '/not-found' && (
        <section className="ct-card p-6 sm:p-8 max-w-2xl" aria-labelledby="ct-not-found-title">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">ClaimTrace</p>
          <h1 id="ct-not-found-title" className="mt-2 text-2xl font-semibold">Page not found</h1>
          <p className="mt-2 text-sm text-slate-500">That address does not match a ClaimTrace screen. Your existing claims and saved work have not been changed.</p>
          <button type="button" className="ct-btn ct-btn-primary mt-5" onClick={() => navigate('/')}>Go to Daily Triage</button>
        </section>
      )}
      {route.startsWith('/ai-agents') && <AIAgentsView section={route.split('/')[2] ?? ''} activeRole={activeRole} agentRuns={data.agent_runs ?? []} agentProposals={data.agent_proposals ?? []} claims={data.claims_preview ?? []} onNavigate={(p)=>navigate(p as NavRoute)} onRecorded={()=>loadState(activeRole)}/>}
      {route === '/needs-ok' && <NeedsOkView claims={data.claims_preview ?? []} activeRole={activeRole} onChanged={()=>loadState(activeRole)} onNavigate={(r) => navigate(r as NavRoute)}/>}
      {route === '/value-evidence' && <ValueEvidencePage role={activeRole} onNavigate={navigate} previewOrgId={data.org_id} previewEntries={data.ledger_entries ?? []} previewEvidenceItems={data.evidence_items ?? []}/>}
      {route === '/reports' && <ReportsView claims={data.claims_preview ?? []} entries={data.ledger_entries ?? []} recoveryCases={data.recovery_cases ?? []} decisions={data.decisions ?? []} agentRuns={data.agent_runs ?? []} activeRole={activeRole} onNavigate={navigate}/>}
      {route === '/ai-ops' && null}
      {route === '/document-intelligence' && <section style={{background:'white',padding:24,borderRadius:12}}><h1>ClaimTrace document intelligence</h1><p>Fictional retrospective review test copy</p><DocumentIntelligenceReview/></section>}
      {route === '/savings-ledger' && <SavingsLedgerView entries={data.ledger_entries ?? []} recoveryCases={data.recovery_cases ?? []} activeRole={activeRole} onNavigate={navigate} search={search}/>}
      {route === '/rand-found' && <RandFoundView entries={data.ledger_entries ?? []} recoveryCases={data.recovery_cases ?? []} vaultValid={Boolean(data.vault_verification?.valid)} activeRole={activeRole}/>}
      {route === '/case-workspace' && <CaseWorkspaceView claims={data.claims_preview ?? []} decisions={data.decisions ?? []} auditLog={data.audit_log ?? []} evidenceItems={data.evidence_items ?? []} activeRole={activeRole} onNavigate={navigate}/>}
      {route === '/' && !storedAuth() && <LandingIntro onOpenWorkedCase={()=>navigate('/see-worked-case-example')}/>}
      {/* The welcome checklist sits under the four tiles, so it never pushes them below the fold. */}
      {route === '/' && <HomeView claims={data.claims_preview ?? []} entries={data.ledger_entries} recoveryCases={data.recovery_cases} activeRole={activeRole} onNavigate={navigate}
        afterTiles={storedAuth() ? <FirstRunChecklist onNavigate={navigate} claimsLoaded={data.claims_preview?.length ?? 0}/> : null}/>}
      {route === '/executive' && (
        <OverviewLedgerView
          orgId={data.org_id}
          entries={data.ledger_entries}
          recoveryCases={data.recovery_cases}
          consentPolicies={data.consent_policies}
          evidenceItems={data.evidence_items}
          vaultVerification={data.vault_verification}
          claims={data.claims_preview ?? []}
          anomalyThresholdPct={data.anomaly_threshold_pct ?? 75}
          anomalyAlerts={data.anomaly_alerts ?? []}
          kpiAuditNotes={data.kpi_audit_notes ?? []}
          approvalWorkflows={data.approval_workflows ?? {}}
          onAddKpiAuditNote={handleAddKpiAuditNote}
          onToggleKpiAuditNotePdf={handleToggleKpiAuditNotePdf}
          onDeleteKpiAuditNote={handleDeleteKpiAuditNote}
          onUpdateThreshold={handleUpdateAnomalyThreshold}
          orgName={data.org_name}
          activeRole={activeRole}
          activeActorName={data.active_actor.displayName}
          onToggleSignoff={handleToggleSignoff}
          onApplyDigitalSignature={handleApplyDigitalSignature}
          onNavigate={navigate}
          onRefresh={() => loadState(activeRole)}
          readoutModalOpen={readoutModalOpen}
          onCloseReadoutModal={() => setReadoutModalOpen(false)}
        />
      )}

      {route === '/recovery' && (
        <RecoveryDeskView
          cases={data.recovery_cases}
          entries={data.ledger_entries ?? []}
          decisions={data.decisions}
          activeRole={activeRole}
          activeActorName={data.active_actor.displayName}
          search={search}
          hidePortfolioSummary={ui === 'v2'}
          onCaseAdded={() => loadState(activeRole)}
          onDecisionRecorded={() => loadState(activeRole)}
        />
      )}

      {route === '/vault' && (
        <EvidenceVaultView
          items={data.evidence_items}
          verification={data.vault_verification}
          tamperSimulated={data.tamper_simulated}
          activeRole={activeRole}
          allowedClaimRefs={[...new Set([...(data.claims_preview ?? []).map((claim) => claim.claim_id), ...(routingDesk.data?.claims ?? []).map((c) => c.claim_ref)])]}
          claimRef={new URLSearchParams(search).get('claim') ?? undefined}
          claims={data.claims_preview ?? []}
          consentPolicies={data.consent_policies ?? []}
          onNavigate={(r) => navigate(r as NavRoute)}
          onRefresh={() => loadState(activeRole)}
        />
      )}

      {route === '/consent' && (
        <ConsentLeadV2
          policies={data.consent_policies ?? []}
          evidenceItems={data.evidence_items ?? []}
          activeRole={activeRole}
          onRefresh={() => loadState(activeRole)}
          demo={(data.claims_preview ?? []).some((c) => c.claim_id.startsWith('CLM-SYN-')) && !storedAuth()}
        />
      )}

      {route === '/claim-report' && <ClaimReportView claimRef={new URLSearchParams(search).get('claim') ?? ''} onNavigate={(r) => navigate(r as NavRoute)} />}

      {route === '/claims' && (
        <ClaimsPreviewView
          claims={data.claims_preview}
          consentPolicies={data.consent_policies ?? []}
          activeRole={activeRole}
          onRefresh={() => loadState(activeRole)}
          search={search}
          onNavigate={(r) => navigate(r as NavRoute)}
        />
      )}

      {ENTERPRISE_ROUTES.includes(route) && <EnterpriseWorkspace key={route} route={route} claims={data.claims_preview ?? []} entries={data.ledger_entries ?? []} cases={data.recovery_cases ?? []} onNavigate={navigate} />}

      {route === '/compliance' && (
        <React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading governance…</div>}>
        <ComplianceAuditView
          guardrails={data.guardrails ?? []}
          auditLog={data.audit_log}
          activeRole={activeRole}
          onRefresh={() => loadState(activeRole)}
        />
        </React.Suspense>
      )}
      </>))}
    </LayoutShell>
  );
}

// UX v2 headers for Recoveries, Savings ledger and Audit controls: a summary in the new
// style on top, then the page's casework unchanged underneath as one continuous screen —
// no labelled second page under the lead. (/ai-agents and /consent are excluded: Step 10
// gave ai-agents one clean landing surface of its own, and Step 13 gave consent review
// ONE screen — five filter cards, one table, in-row detail.) The casework section carries
// the v2-tools-anchor id so a lead KPI card can scroll to the list it filters.
function v2WithLead(ui: string, route: NavRoute, search: string, data: AppBootstrapPayload, navigate: (r: NavRoute) => void, activeRole: RoleId, onRefresh: () => Promise<void>, page: React.ReactNode): React.ReactNode {
  if (ui !== 'v2') return page;
  if (route === '/consent') return <React.Suspense fallback={null}>{page}</React.Suspense>;
  const go = (r: string) => navigate(r as NavRoute);
  const demo = (data.claims_preview ?? []).some((c) => c.claim_id.startsWith('CLM-SYN-')) && !storedAuth();
  let lead: React.ReactNode = null;
  if (route === '/recovery') lead = <RecoveriesLeadV2 cases={data.recovery_cases ?? []} entries={data.ledger_entries ?? []} demo={demo} onNavigate={go} knownClaims={(data.claims_preview ?? []).map((c) => c.claim_id)} />;
  else if (route === '/savings-ledger') lead = <SavingsLeadV2 entries={data.ledger_entries ?? []} cases={data.recovery_cases ?? []} demo={demo} onNavigate={go} />;
  else if (route === '/compliance') lead = <AuditLeadV2 log={data.audit_log ?? []} />;
  if (!lead) return page;
  return (<>
    <React.Suspense fallback={null}>{lead}</React.Suspense>
    <section className="v2-classic" id="v2-tools-anchor" aria-label="Casework">
      <div className="v2-classic-body">{page}</div>
    </section>
  </>);
}

// UX v2 screens for the designed pages. Every other page keeps its current screen inside the new frame.
function v2Screen(ui: string, route: NavRoute, search: string, data: AppBootstrapPayload, navigate: (r: NavRoute) => void, activeRole: RoleId): React.ReactNode | null {
  if (ui !== 'v2') return null;
  const go = (r: string) => navigate(r as NavRoute);
  const claims = data.claims_preview ?? [];
  const demo = claims.some((c) => c.claim_id.startsWith('CLM-SYN-')) && !storedAuth();
  if (route === '/') return claims.length === 0 && storedAuth() ? <EmptyQueueV2 onNavigate={go} /> : <TriageScreenV2 entries={data.ledger_entries ?? []} recoveryCases={data.recovery_cases ?? []} onNavigate={go} demo={demo} />;
  if (route === '/claims') return <ClaimsScreenV2 claims={claims} search={search} onNavigate={go} activeRole={activeRole} consentPolicies={data.consent_policies ?? []} />;
  if (route === '/case-workspace') return <WorkspaceScreenV2 claimRef={new URLSearchParams(search).get('claim') ?? ''} claims={claims} vaultItems={data.evidence_items ?? []} onNavigate={go} demo={demo} activeRole={activeRole} consentPolicies={data.consent_policies ?? []} />;
  return null;
}
