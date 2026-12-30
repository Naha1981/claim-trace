// Standalone pages: each renders inside the shell with no workspace bootstrap.
// Kept out of App.tsx so the router stays readable; App picks the first match.
import React from 'react';
import { FirstRunChecklist } from '../FirstRunChecklist';
import { saveAuth } from '../../lib/auth/clientAuth';
import { SYNTHETIC_RECOVERY_CASES } from '../../../db/seeds/syntheticData';
import type { NavRoute } from '../LayoutShell';
import type { RoleId } from '../../lib/engine/types';
import { RuleCatalogueCard } from '../routing/ClaimRouting';

import { lazyNamed } from '../../lib/lazyRoute';
const ExternalResearchView = lazyNamed(() => import('../ExternalResearchView'), 'ExternalResearchView');
const ClaimIntelligenceView = lazyNamed(() => import('../ClaimIntelligenceView'), 'ClaimIntelligenceView');
const ForensicIntelligenceDesk = lazyNamed(() => import('../ForensicIntelligenceDesk'), 'ForensicIntelligenceDesk');
const SixMonthCheckView = lazyNamed(() => import('../lookback/SixMonthCheckView'), 'SixMonthCheckView');
const RelationshipGraph = lazyNamed(() => import('../RelationshipGraph'), 'RelationshipGraph');
const EvidenceAnnotator = lazyNamed(() => import('../EvidenceAnnotator'), 'EvidenceAnnotator');
const RetrospectiveLeakageView = lazyNamed(() => import('../RetrospectiveLeakageView'), 'RetrospectiveLeakageView');
const IntelligenceWorkbenchView = lazyNamed(() => import('../IntelligenceWorkbenchView'), 'IntelligenceWorkbenchView');
const BeforePayoutView = lazyNamed(() => import('../BeforePayoutView'), 'BeforePayoutView');
const ClaimantPortalView = lazyNamed(() => import('../ClaimantPortalView'), 'ClaimantPortalView');
const AiGovernanceView = lazyNamed(() => import('../AiGovernanceView'), 'AiGovernanceView');
const IntakeView = lazyNamed(() => import('../IntakeView'), 'IntakeView');
const ConnectToolsView = lazyNamed(() => import('../ConnectToolsView'), 'ConnectToolsView');
const OwnerPage = lazyNamed(() => import('../OwnerPage'), 'OwnerPage');
const LoginView = lazyNamed(() => import('../LoginView'), 'LoginView');
const SettingsView = lazyNamed(() => import('../SettingsView'), 'SettingsView');
const ValueBoard = lazyNamed(() => import('../ValueBoard'), 'ValueBoard');
const RetroAudit = lazyNamed(() => import('../RetroAudit'), 'RetroAudit');
const DocForensicsLab = lazyNamed(() => import('../DocForensicsLab'), 'DocForensicsLab');
const AcceptanceMap = lazyNamed(() => import('../AcceptanceMap'), 'AcceptanceMap');
const CaseDesk = lazyNamed(() => import('../CaseDesk'), 'CaseDesk');
const RulesLab = lazyNamed(() => import('../RulesLab'), 'RulesLab');
const TenantLab = lazyNamed(() => import('../TenantLab'), 'TenantLab');
const ConnectorsLab = lazyNamed(() => import('../ConnectorsLab'), 'ConnectorsLab');
const WorkedCaseLanding = lazyNamed(() => import('../../pages/WorkedCaseLanding'), 'WorkedCaseLanding');
const WorkedCaseDetailPage = lazyNamed(() => import('../../pages/WorkedCaseDetailPage'), 'WorkedCaseDetailPage');
const ChecksLab = lazyNamed(() => import('../ChecksLab'), 'ChecksLab');
const OpsView = lazyNamed(() => import('../OpsView'), 'OpsView');
const FindingReviewsWorkspace = lazyNamed(() => import('../FindingReviewsWorkspace'), 'FindingReviewsWorkspace');
const RecoveryDeskView = lazyNamed(() => import('../RecoveryDeskView'), 'RecoveryDeskView');
const AddressVerificationView = React.lazy(() => import('../AddressVerificationView').then(m => ({ default: m.AddressVerificationView })));
const PublicMapPreview = React.lazy(() => import('../PublicMapPreview').then(m => ({ default: m.PublicMapPreview })));
const WorkforceTabs = React.lazy(() => import('../WorkforceTabs').then(m => ({ default: m.WorkforceTabs })));
const RoomsView = React.lazy(() => import('../rooms/RoomsView').then(m => ({ default: m.RoomsView })));
const IntakeSnapshotView = lazyNamed(() => import('../recon/IntakeSnapshotView'), 'IntakeSnapshotView');
const ReconcileView = lazyNamed(() => import('../recon/ReconcileView'), 'ReconcileView');
const ProposedControlsView = lazyNamed(() => import('../recon/ProposedControlsView'), 'ProposedControlsView');
const DataSourcesView = React.lazy(() => import('../DataSourcesView').then(m => ({ default: m.DataSourcesView })));
const VerificationCostsView = React.lazy(() => import('../VerificationCostsView').then(m => ({ default: m.VerificationCostsView })));

export interface StandaloneContext { route: NavRoute; activeRole: RoleId; navigate: (route: NavRoute) => void }
export interface StandaloneRoute { match: (route: string) => boolean; title: string; shell?: NavRoute; render: (ctx: StandaloneContext) => React.ReactNode }

export const STANDALONE_ROUTES: StandaloneRoute[] = [
  { match: (r) => r==='/claim-intelligence', title: 'ClaimTrace Intelligence', render: ({ navigate }) => <ClaimIntelligenceView onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/external-research', title: 'External Intelligence & Evidence Research', render: ({ navigate }) => <ExternalResearchView onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/forensic-desk', title: 'Forensic Intelligence Desk', render: ({ navigate }) => <ForensicIntelligenceDesk onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/finding-reviews', title: 'Signed finding review workspace', render: ({ activeRole, navigate }) => <FindingReviewsWorkspace role={activeRole} onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/annotate', title: 'Evidence annotation workspace', render: () => <EvidenceAnnotator/> },
  { match: (r) => r==='/network', title: 'Sample graph preview', render: ({ navigate }) => <RelationshipGraph onNavigate={navigate}/> },
  { match: (r) => r==='/recovery'&&Boolean(import.meta.env.VITE_STATIC_PREVIEW), title: 'Sample recovery preview', render: ({ activeRole }) => <RecoveryDeskView cases={SYNTHETIC_RECOVERY_CASES} entries={[]} decisions={[]} activeRole={activeRole} activeActorName="Sample reviewer" search="" onCaseAdded={async()=>{}} onDecisionRecorded={async()=>{}}/> },
  { match: (r) => r==='/sim-rica', title: 'SIM swap and RICA check', render: ({ activeRole }) => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading…</div>}><WorkforceTabs activeRole={activeRole} onRecorded={()=>{}} initialTab="telecom" focused/></React.Suspense> },
  { match: (r) => r==='/rooms'||r.startsWith('/rooms/'), title: 'Investigation rooms', shell: '/rooms' as NavRoute, render: ({ route, navigate }) => <React.Suspense fallback={<div className="ct-loading" role="status">Loading rooms…</div>}><RoomsView roomId={route.split('/')[2]} onNavigate={(p)=>navigate(p as NavRoute)}/></React.Suspense> },
  { match: (r) => r==='/voice', title: 'Voice commands', render: ({ activeRole }) => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading…</div>}><WorkforceTabs activeRole={activeRole} onRecorded={()=>{}} initialTab="voice" focused/></React.Suspense> },
  { match: (r) => r==='/checks', title: 'Risk scores and forensics', render: () => <ChecksLab/> },
  { match: (r) => r==='/tenant', title: 'Sample tenant sign-in', render: () => <TenantLab/> },
  { match: (r) => r==='/value-board', title: 'Value board', render: () => <ValueBoard/> },
  { match: (r) => r==='/intake-snapshot', title: 'Intake snapshot', render: ({ navigate }) => <IntakeSnapshotView onNavigate={(to) => navigate(to as NavRoute)}/> },
  { match: (r) => r==='/reconcile', title: 'Close and reconcile', render: ({ navigate }) => <ReconcileView onNavigate={(to) => navigate(to as NavRoute)}/> },
  { match: (r) => r==='/proposed-internal-controls', title: 'Proposed internal controls', render: ({ navigate }) => <><ProposedControlsView onNavigate={(to) => navigate(to as NavRoute)}/><div className="mt-5"><RuleCatalogueCard/></div></> },
  { match: (r) => r==='/retro-audit', title: 'Retrospective audit', render: () => <RetroAudit/> },
  { match: (r) => r==='/document-forensics', title: 'Document forensics', render: () => <DocForensicsLab/> },
  { match: (r) => r==='/acceptance', title: 'Acceptance map', render: () => <AcceptanceMap/> },
  { match: (r) => r==='/rule-checks', title: 'SIM, RICA and mule rules', render: () => <RulesLab/> },
  { match: (r) => r==='/case-desk', title: 'Case desk', render: () => <CaseDesk/> },
  { match: (r) => r==='/connected-agents', title: 'Connected apps', render: () => <ConnectorsLab/> },
  { match: (r) => r==='/before-payout', title: 'Before payout', render: () => <BeforePayoutView/> },
  { match: (r) => r==='/claimant-portal', title: 'Claimant portal', render: () => <ClaimantPortalView/> },
  { match: (r) => r==='/ai-governance', title: 'AI governance', render: () => <AiGovernanceView/> },
  { match: (r) => r==='/six-month-check', title: 'Six-month check', render: () => <React.Suspense fallback={<div className="ct-loading" role="status">Loading…</div>}><SixMonthCheckView/></React.Suspense> },
  { match: (r) => r==='/leakage', title: 'Sample leakage preview', render: ({ activeRole, navigate }) => <RetrospectiveLeakageView onNavigate={navigate} activeRole={activeRole}/> },
  { match: (r) => r==='/workbench', title: 'Intelligence Workbench', render: ({ activeRole, navigate }) => <IntelligenceWorkbenchView activeRole={activeRole} navigate={navigate}/> },
  { match: (r) => r==='/ops', title: 'Scheduled checks', render: ({ activeRole }) => <OpsView activeRole={activeRole}/> },
  { match: (r) => r==='/intake', title: 'Insurer intake', render: ({ activeRole, navigate }) => <IntakeView onNavigate={navigate} activeRole={activeRole}/> },
  { match: (r) => r==='/settings/integrations', title: 'Integrations', render: ({ activeRole }) => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading…</div>}><DataSourcesView activeRole={activeRole}/></React.Suspense> },
  { match: (r) => r==='/verification-costs', title: 'Verification costs', render: ({ activeRole }) => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading…</div>}><VerificationCostsView activeRole={activeRole}/></React.Suspense> },
  { match: (r) => r==='/map-preview', title: 'Map check', render: () => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading map…</div>}><PublicMapPreview/></React.Suspense> },
  { match: (r) => r==='/address-verification', title: 'Address check', render: () => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading map tools...</div>}><AddressVerificationView/></React.Suspense> },
  { match: (r) => r==='/settings', title: 'Settings', render: ({ navigate }) => <SettingsView onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/login', title: 'Sign in', render: ({ navigate }) => <LoginView onSignedIn={(s)=>{saveAuth(s); navigate('/');}} onContinueAsVisitor={()=>navigate('/')}/> },
  { match: (r) => r==='/owner', title: 'Platform owner', render: () => <OwnerPage/> },
  { match: (r) => r==='/tools', title: 'Connect your tools', render: ({ navigate }) => <><><FirstRunChecklist onNavigate={navigate}/><ConnectToolsView onSignIn={()=>navigate('/login')}/></></> },
  { match: (r) => r==='/see-worked-case-example', title: 'Worked example', render: ({ navigate }) => <WorkedCaseLanding onOpenCase={(id)=>navigate(`/see-worked-case-example/${id}` as NavRoute)} onSeed={()=>navigate('/')}/> },
  { match: (r) => r.startsWith('/see-worked-case-example/'), title: 'Worked example', shell: '/see-worked-case-example' as NavRoute, render: ({ route, navigate }) => <WorkedCaseDetailPage caseId={route.split('/').pop() ?? ''} onBack={()=>navigate('/see-worked-case-example')}/> },
];

export function findStandaloneRoute(route: string): StandaloneRoute | undefined {
  return STANDALONE_ROUTES.find((s) => s.match(route));
}
