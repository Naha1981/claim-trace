import {ExternalResearchView} from './components/ExternalResearchView';
import {ClaimIntelligenceView} from './components/ClaimIntelligenceView';
import {ForensicIntelligenceDesk} from './components/ForensicIntelligenceDesk';
import {DocumentIntelligenceReview} from './components/document-intelligence/DocumentIntelligenceReview';
import {RelationshipGraph} from './components/RelationshipGraph';
import {EvidenceAnnotator} from './components/EvidenceAnnotator';
import {BootSplash} from './components/BootSplash';
import {RetrospectiveLeakageView} from './components/RetrospectiveLeakageView';
import {IntakeView} from './components/IntakeView';
import {InvestigatorView} from './components/InvestigatorView';
import {ConnectToolsView} from './components/ConnectToolsView';
import {OwnerPage} from './components/OwnerPage';
import {FirstRunChecklist} from './components/FirstRunChecklist';
import {LoginView} from './components/LoginView';
import {SettingsView} from './components/SettingsView';
import { AIAgentsView } from './components/AIAgentsView';
import {BrowserAgentLab} from './components/BrowserAgentLab';
import {ValueBoard} from './components/ValueBoard';
import {LandingIntro} from './components/LandingIntro';
import {RetroAudit} from './components/RetroAudit';
import {DocForensicsLab} from './components/DocForensicsLab';
import {AcceptanceMap} from './components/AcceptanceMap';
import {CaseDesk} from './components/CaseDesk';
import {RulesLab} from './components/RulesLab';
import {TenantLab} from './components/TenantLab';
import {ConnectorsLab} from './components/ConnectorsLab';
const AddressVerificationView = React.lazy(() => import('./components/AddressVerificationView').then(m => ({ default: m.AddressVerificationView })));
import { saveAuth, storedAuth } from './lib/auth/clientAuth';
import {WorkedCaseLanding} from './pages/WorkedCaseLanding';
import {WorkedCaseDetailPage} from './pages/WorkedCaseDetailPage';
import { SYNTHETIC_RECOVERY_CASES } from '../db/seeds/syntheticData';
import './network.css';
const WorkforceView = React.lazy(() => import('./components/WorkforceView').then(m => ({ default: m.WorkforceView })));
const PublicMapPreview = React.lazy(() => import('./components/PublicMapPreview').then(m => ({ default: m.PublicMapPreview })));
const WorkforceTabs = React.lazy(() => import('./components/WorkforceTabs').then(m => ({ default: m.WorkforceTabs })));
import React from 'react';
import { ChecksLab } from './components/ChecksLab';
import { LayoutShell, type NavRoute } from './components/LayoutShell';
import { installErrorReporting, trackEvent } from './lib/observability';
import { OpsView } from './components/OpsView';
import { parseRouteFromLocation, legacyWorkforceRedirectHref } from './routes';
import { OverviewLedgerView } from './components/OverviewLedgerView';
import { NeedsOkView } from './components/NeedsOkView';
import { CaseWorkspaceView } from './components/CaseWorkspaceView';
import { FindingReviewsWorkspace } from './components/FindingReviewsWorkspace';
import { SavingsLedgerView, RandFoundView } from './components/SavingsLedgerView';
import { AiOperationsView } from './components/AiOperationsView';
import { ReportsView } from './components/ReportsView';
import { ValueEvidencePage } from './components/ValueEvidencePage';
import './components/value-evidence.css';
import { RecoveryDeskView } from './components/RecoveryDeskView';
import { EvidenceVaultView } from './components/EvidenceVaultView';
import { ConsentDeskView } from './components/ConsentDeskView';
import { ClaimsPreviewView } from './components/ClaimsPreviewView';
const VerificationCostsView = React.lazy(() => import('./components/VerificationCostsView').then(m => ({ default: m.VerificationCostsView })));
const ComplianceAuditView = React.lazy(() => import('./components/ComplianceAuditView').then(m => ({ default: m.ComplianceAuditView })));
import type {
  AuditLogRecord,
  ClaimAgentProposalRecord,
  ClaimAgentRunRecord,
  ClaimPreviewRecord,
  ConsentPolicyInput,
  EvidenceItemRecord,
  HumanDecisionRecord,
  KpiAuditNoteRecord,
  LedgerEntryInput,
  RecoveryCaseInput,
  RoleId,
  VaultVerificationResult,
} from './lib/engine/types';
import type { AnomalyAlertRecord } from './lib/engine/anomaly';
import type { LedgerApprovalWorkflowRecord } from './lib/engine/approvalWorkflow';
import type {
  ApplyDigitalSignaturePayload,
  ApplyDigitalSignatureResult,
} from './components/StakeholderApprovalWorkflow';
import type { SimulatedAdapterMeta } from './lib/adapters';
import { apiFetch } from './utils/format';
import { ENTERPRISE_ROUTES, EnterpriseWorkspace } from './components/enterprise/EnterpriseWorkspace';

interface AppBootstrapPayload {
  org_id: string;
  org_name: string;
  recovery_cases: RecoveryCaseInput[];
  ledger_entries: LedgerEntryInput[];
  consent_policies: ConsentPolicyInput[];
  claims_preview: ClaimPreviewRecord[];
  evidence_items: EvidenceItemRecord[];
  decisions: HumanDecisionRecord[];
  audit_log: AuditLogRecord[];
  anomaly_threshold_pct: number;
  anomaly_alerts: AnomalyAlertRecord[];
  kpi_audit_notes: KpiAuditNoteRecord[];
  approval_workflows: Record<string, LedgerApprovalWorkflowRecord>;
  agent_runs?: ClaimAgentRunRecord[];
  agent_proposals?: ClaimAgentProposalRecord[];
  guardrails: Array<{
    id: string;
    statute: string;
    title: string;
    detail: string;
    status: string;
  }>;
  adapters: SimulatedAdapterMeta[];
  vault_verification: VaultVerificationResult;
  tamper_simulated: boolean;
  active_actor: {
    role: RoleId;
    userId: string;
    displayName: string;
  };
}

export default function App() {
  React.useEffect(()=>{fetch('/api/health',{cache:'no-store'}).then(r=>r.json()).then(j=>{const mine=document.querySelector('script[src*="/assets/index-"]')?.getAttribute('src')?.match(/index-([A-Za-z0-9_-]+)\.js/)?.[1];if(mine&&j.build_id&&j.build_id!==mine&&!sessionStorage.getItem('ct-reloaded')){sessionStorage.setItem('ct-reloaded','1');const u=new URL(location.href);u.searchParams.set('v',j.build_id);location.replace(u.toString())}}).catch(()=>{})},[]);
  React.useEffect(() => { installErrorReporting(); }, []);
  const [route, setRoute] = React.useState<NavRoute>(() =>
    parseRouteFromLocation(),
  );
  const [activeRole, setActiveRole] =
    React.useState<RoleId>('head_of_forensics');
  const [data, setData] = React.useState<AppBootstrapPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [readoutModalOpen, setReadoutModalOpen] = React.useState(false);

  const loadState = React.useCallback(async (roleToUse: RoleId) => {
    try {
      const payload = await apiFetch<AppBootstrapPayload>(
        '/api/state',
        roleToUse,
      );
      setData(payload);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load ClaimTrace state',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if(route!=='/finding-reviews'&&route!=='/network'&&route!=='/leakage'&&route!=='/manager'&&!(import.meta.env.VITE_STATIC_PREVIEW&&route==='/recovery'))loadState(activeRole);
  }, [activeRole, route, loadState]);

  React.useEffect(() => {
    const onPopState = () => {
      setRoute(parseRouteFromLocation());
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
    trackEvent('screen_view', { screen: nextRoute });
    if (nextRoute === route) focusTopOfPage();
    setRoute(nextRoute);
    // Route change always lands at the top of the new page: no blank gap
    // carried over from the previous scroll position.
    window.scrollTo(0, 0);
    if (window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute);
    }
    apiFetch('/api/audit/view', activeRole, {
      method: 'POST',
      body: JSON.stringify({ view: nextRoute }),
    })
      .then(() => {
        if (nextRoute === '/compliance') {
          return loadState(activeRole);
        }
      })
      .catch(() => {});
  }

  function handleChangeRole(nextRole: RoleId) {
    setActiveRole(nextRole);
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
    if (route !== '/') {
      navigate('/');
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
    if (route !== '/') {
      navigate('/');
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

  if(route==='/claim-intelligence')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="ClaimTrace Intelligence" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><ClaimIntelligenceView onSignIn={()=>navigate('/login')}/></LayoutShell>;
  if(route==='/external-research')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="External Intelligence & Evidence Research" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><ExternalResearchView onSignIn={()=>navigate('/login')}/></LayoutShell>;
  if(route==='/forensic-desk')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Forensic Intelligence Desk" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><ForensicIntelligenceDesk onSignIn={()=>navigate('/login')}/></LayoutShell>;
  if(route==='/finding-reviews')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Signed finding review workspace" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><FindingReviewsWorkspace role={activeRole} onSignIn={()=>navigate('/login')}/></LayoutShell>;
  if(route==='/annotate')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Evidence annotation workspace" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><EvidenceAnnotator/></LayoutShell>;
  if(route==='/network')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Sample graph preview" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><RelationshipGraph/></LayoutShell>;
  if(route==='/recovery'&&import.meta.env.VITE_STATIC_PREVIEW)return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Sample recovery preview" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><RecoveryDeskView cases={SYNTHETIC_RECOVERY_CASES} decisions={[]} activeRole={activeRole} activeActorName="Sample reviewer" onCaseAdded={async()=>{}} onDecisionRecorded={async()=>{}}/></LayoutShell>;
  if(route==='/sim-rica')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="SIM swap and RICA check" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading…</div>}><WorkforceTabs activeRole={activeRole} onRecorded={()=>{}} initialTab="telecom" focused/></React.Suspense></LayoutShell>;
  if(route==='/voice')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Voice commands" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading…</div>}><WorkforceTabs activeRole={activeRole} onRecorded={()=>{}} initialTab="voice" focused/></React.Suspense></LayoutShell>;
  if(route==='/ai-chat'){ window.setTimeout(()=>navigate('/ai-agents/chat' as NavRoute),0); }
  if(route==='/map-check'){ window.setTimeout(()=>navigate('/address-verification'),0); return <LayoutShell activeRoute={'/address-verification'} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Address verification" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading map tools...</div>}><AddressVerificationView/></React.Suspense></LayoutShell>; }
  if(route==='/checks')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Risk scores and forensics" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><ChecksLab/></LayoutShell>;
  if(route==='/tenant')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Sample tenant sign-in" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><TenantLab/></LayoutShell>;
  if(route==='/browser-agent'){ window.setTimeout(()=>navigate('/ai-agents/browser' as NavRoute),0); }
  if(route==='/workforce')return <div role="status" className="p-6">Opening the selected workspace tool...</div>;
  if(route==='/ai-ops'){ window.setTimeout(()=>navigate('/ai-agents/ops' as NavRoute),0); }
  if(route==='/value-board')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Value board" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><ValueBoard/></LayoutShell>;
  if(route==='/retro-audit')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Retrospective audit" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><RetroAudit/></LayoutShell>;
  if(route==='/document-forensics')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Document forensics" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><DocForensicsLab/></LayoutShell>;
  if(route==='/acceptance')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Acceptance map" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><AcceptanceMap/></LayoutShell>;
  if(route==='/rule-checks')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="SIM, RICA and mule rules" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><RulesLab/></LayoutShell>;
  if(route==='/case-desk')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Case desk" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><CaseDesk/></LayoutShell>;
  if(route==='/connected-agents')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Connected apps" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><ConnectorsLab/></LayoutShell>;
  if(route==='/manager'){ try{sessionStorage.setItem('ct-valueview','claims')}catch{} window.setTimeout(()=>navigate('/'),0); return null; }
  if(route==='/leakage')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Sample leakage preview" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><RetrospectiveLeakageView onNavigate={navigate} activeRole={activeRole}/></LayoutShell>;
  if(route==='/ops')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Scheduled checks" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><OpsView activeRole={activeRole}/></LayoutShell>;
  if(route==='/intake')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Insurer intake" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><IntakeView onNavigate={navigate} activeRole={activeRole}/></LayoutShell>;
  if(route==='/verification-costs')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Verification costs" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading…</div>}><VerificationCostsView activeRole={activeRole}/></React.Suspense></LayoutShell>;
  if(route==='/map-preview')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Map check" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading map…</div>}><PublicMapPreview/></React.Suspense></LayoutShell>;
  if(route==='/address-verification')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Address verification" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading map tools...</div>}><AddressVerificationView/></React.Suspense></LayoutShell>;
  if(route==='/settings')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Settings" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><SettingsView onSignIn={()=>navigate('/login')}/></LayoutShell>;
  if(route==='/login')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Sign in" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><LoginView onSignedIn={(s)=>{saveAuth(s); navigate('/');}} onContinueAsVisitor={()=>navigate('/')}/></LayoutShell>;
  if(route==='/owner')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Platform owner" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><OwnerPage/></LayoutShell>;
  if(route==='/tools')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Connect your tools" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><><FirstRunChecklist onNavigate={navigate}/><ConnectToolsView onSignIn={()=>navigate('/login')}/></></LayoutShell>;
  if(route==='/investigator'){ window.setTimeout(()=>navigate('/case-workspace'),0); }
  if(route==='/see-worked-case-example')return <LayoutShell activeRoute={route} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Worked example" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><WorkedCaseLanding onOpenCase={(id)=>navigate(`/see-worked-case-example/${id}` as NavRoute)} onSeed={()=>navigate('/investigator')}/></LayoutShell>;
  if(route.startsWith('/see-worked-case-example/'))return <LayoutShell activeRoute={'/see-worked-case-example'} onNavigate={navigate} activeRole={activeRole} onChangeRole={handleChangeRole} orgName="Worked example" vaultValid={false} anomalyAlerts={[]} anomalyThresholdPct={75} onAcknowledgeAlert={async()=>{}} onOpenReadout={()=>{}}><WorkedCaseDetailPage caseId={route.split('/').pop() ?? ''} onBack={()=>navigate('/see-worked-case-example')}/></LayoutShell>;
  if (loading && !data) {
    return <BootSplash />;
  }

  if (error || !data) {
    const loginRequired = Boolean(error && error.includes('access code'));
    const signInRequired = Boolean(error && error.includes('Sign-in is required'));
    if (signInRequired) {
      // Sign-in is on and this person has no session: show the sign-in page, not an error.
      return <div className="min-h-screen" style={{ background: '#f5f4f0', color: '#1e293b' }}><div className="max-w-xl mx-auto p-6 space-y-4"><h1 className="text-2xl font-bold" style={{ color: '#355241' }}>ClaimTrace</h1><LoginView onSignedIn={(s)=>{saveAuth(s); window.location.assign('/');}} onContinueAsVisitor={()=>window.location.assign('/review')}/></div></div>;
    }
    return (
      <div className="min-h-screen bg-[#0B1120] text-red-300 flex flex-col items-center justify-center p-6 gap-4">
        <div className="text-sm font-semibold">
          {error ?? 'Failed to initialize ClaimTrace'}
        </div>
        {loginRequired && (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const input = (e.target as HTMLFormElement).elements.namedItem('access_code') as HTMLInputElement;
              try { localStorage.setItem('nahashield-access-code', input.value.trim()); } catch { /* storage unavailable */ }
              setError(null);
              setLoading(true);
              loadState(activeRole);
            }}
          >
            <input
              name="access_code"
              type="password"
              placeholder="Access code"
              aria-label="Access code"
              className="px-3 py-2 text-xs rounded bg-slate-900 border border-slate-700 text-slate-200"
            />
            <button type="submit" className="px-4 py-2 text-xs font-semibold rounded bg-emerald-600 text-white">
              Sign in
            </button>
          </form>
        )}
        {signInRequired && (
          <a href="/login" className="px-4 py-2 text-xs font-semibold rounded bg-emerald-600 text-white">
            Sign in
          </a>
        )}
        <button
          type="button"
          onClick={() => loadState(activeRole)}
          className="px-4 py-2 text-xs font-semibold rounded bg-emerald-600 text-white"
        >
          Retry Connection
        </button><a href="/review" className="underline">Open the public sample review</a><div className="w-full max-w-2xl"><React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading…</div>}><WorkforceView onRecorded={()=>void loadState(activeRole)}/></React.Suspense></div>
      </div>
    );
  }

  return (
    <LayoutShell
      activeRoute={(route.startsWith('/ai-agents') ? '/ai-agents' : route) as NavRoute}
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
    >
      {route.startsWith('/ai-agents') && <AIAgentsView section={route.split('/')[2] ?? 'team'} activeRole={activeRole} agentRuns={data.agent_runs ?? []} agentProposals={data.agent_proposals ?? []} claims={data.claims_preview ?? []} onNavigate={(p)=>navigate(p as NavRoute)} onRecorded={()=>loadState(activeRole)}/>}
      {route === '/needs-ok' && <NeedsOkView claims={data.claims_preview ?? []} decisions={data.decisions ?? []} activeRole={activeRole} onChanged={()=>loadState(activeRole)}/>}
      {route === '/value-evidence' && <ValueEvidencePage role={activeRole} onNavigate={navigate}/>}
      {route === '/reports' && <ReportsView claims={data.claims_preview ?? []} entries={data.ledger_entries ?? []} recoveryCases={data.recovery_cases ?? []} decisions={data.decisions ?? []} agentRuns={data.agent_runs ?? []} activeRole={activeRole} onNavigate={navigate}/>}
      {route === '/ai-ops' && null}
      {route === '/document-intelligence' && <section style={{background:'white',padding:24,borderRadius:12}}><h1>ClaimTrace document intelligence</h1><p>Fictional retrospective review test copy</p><DocumentIntelligenceReview/></section>}
      {route === '/savings-ledger' && <SavingsLedgerView entries={data.ledger_entries ?? []} recoveryCases={data.recovery_cases ?? []} activeRole={activeRole} onNavigate={navigate}/>}
      {route === '/rand-found' && <RandFoundView entries={data.ledger_entries ?? []} recoveryCases={data.recovery_cases ?? []} vaultValid={Boolean(data.vault_verification?.valid)} activeRole={activeRole}/>}
      {route === '/case-workspace' && <CaseWorkspaceView claims={data.claims_preview ?? []} decisions={data.decisions ?? []} auditLog={data.audit_log ?? []} evidenceItems={data.evidence_items ?? []} activeRole={activeRole} onNavigate={navigate}/>}
      {route === '/' && storedAuth() && <FirstRunChecklist onNavigate={navigate}/>}
      {route === '/' && !storedAuth() && <LandingIntro onOpenWorkedCase={()=>navigate('/see-worked-case-example')} onOpenMap={()=>navigate('/map-check')}/>}
      {route === '/' && (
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
          decisions={data.decisions}
          activeRole={activeRole}
          activeActorName={data.active_actor.displayName}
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
          onRefresh={() => loadState(activeRole)}
        />
      )}

      {route === '/consent' && (
        <ConsentDeskView
          policies={data.consent_policies}
          activeRole={activeRole}
          onRefresh={() => loadState(activeRole)}
        />
      )}

      {route === '/claims' && (
        <ClaimsPreviewView
          claims={data.claims_preview}
          activeRole={activeRole}
          onRefresh={() => loadState(activeRole)}
        />
      )}

      {ENTERPRISE_ROUTES.includes(route) && <EnterpriseWorkspace key={route} route={route} claims={data.claims_preview ?? []} entries={data.ledger_entries ?? []} cases={data.recovery_cases ?? []} onNavigate={navigate} />}

      {route === '/compliance' && (
        <React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading governance…</div>}>
        <ComplianceAuditView
          guardrails={data.guardrails}
          adapters={data.adapters}
          auditLog={data.audit_log}
          agentRuns={data.agent_runs ?? []}
          agentProposals={data.agent_proposals ?? []}
          claims={data.claims_preview}
          activeRole={activeRole}
          onRefresh={() => loadState(activeRole)}
        />
        </React.Suspense>
      )}
    </LayoutShell>
  );
}
