// Standalone pages: each renders inside the shell with no workspace bootstrap.
// Kept out of App.tsx so the router stays readable; App picks the first match.
import React from 'react';
import { ExternalResearchView } from '../ExternalResearchView';
import { ClaimIntelligenceView } from '../ClaimIntelligenceView';
import { ForensicIntelligenceDesk } from '../ForensicIntelligenceDesk';
import { RelationshipGraph } from '../RelationshipGraph';
import { EvidenceAnnotator } from '../EvidenceAnnotator';
import { RetrospectiveLeakageView } from '../RetrospectiveLeakageView';
import { IntakeView } from '../IntakeView';
import { ConnectToolsView } from '../ConnectToolsView';
import { OwnerPage } from '../OwnerPage';
import { FirstRunChecklist } from '../FirstRunChecklist';
import { LoginView } from '../LoginView';
import { SettingsView } from '../SettingsView';
import { ValueBoard } from '../ValueBoard';
import { RetroAudit } from '../RetroAudit';
import { DocForensicsLab } from '../DocForensicsLab';
import { AcceptanceMap } from '../AcceptanceMap';
import { CaseDesk } from '../CaseDesk';
import { RulesLab } from '../RulesLab';
import { TenantLab } from '../TenantLab';
import { ConnectorsLab } from '../ConnectorsLab';
import { saveAuth } from '../../lib/auth/clientAuth';
import { WorkedCaseLanding } from '../../pages/WorkedCaseLanding';
import { WorkedCaseDetailPage } from '../../pages/WorkedCaseDetailPage';
import { SYNTHETIC_RECOVERY_CASES } from '../../../db/seeds/syntheticData';
import { ChecksLab } from '../ChecksLab';
import type { NavRoute } from '../LayoutShell';
import { OpsView } from '../OpsView';
import { FindingReviewsWorkspace } from '../FindingReviewsWorkspace';
import { RecoveryDeskView } from '../RecoveryDeskView';
import type { RoleId } from '../../lib/engine/types';

const AddressVerificationView = React.lazy(() => import('../AddressVerificationView').then(m => ({ default: m.AddressVerificationView })));
const PublicMapPreview = React.lazy(() => import('../PublicMapPreview').then(m => ({ default: m.PublicMapPreview })));
const WorkforceTabs = React.lazy(() => import('../WorkforceTabs').then(m => ({ default: m.WorkforceTabs })));
const VerificationCostsView = React.lazy(() => import('../VerificationCostsView').then(m => ({ default: m.VerificationCostsView })));

export interface StandaloneContext { route: NavRoute; activeRole: RoleId; navigate: (route: NavRoute) => void }
export interface StandaloneRoute { match: (route: string) => boolean; title: string; shell?: NavRoute; render: (ctx: StandaloneContext) => React.ReactNode }

export const STANDALONE_ROUTES: StandaloneRoute[] = [
  { match: (r) => r==='/claim-intelligence', title: 'ClaimTrace Intelligence', render: ({ navigate }) => <ClaimIntelligenceView onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/external-research', title: 'External Intelligence & Evidence Research', render: ({ navigate }) => <ExternalResearchView onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/forensic-desk', title: 'Forensic Intelligence Desk', render: ({ navigate }) => <ForensicIntelligenceDesk onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/finding-reviews', title: 'Signed finding review workspace', render: ({ activeRole, navigate }) => <FindingReviewsWorkspace role={activeRole} onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/annotate', title: 'Evidence annotation workspace', render: () => <EvidenceAnnotator/> },
  { match: (r) => r==='/network', title: 'Sample graph preview', render: () => <RelationshipGraph/> },
  { match: (r) => r==='/recovery'&&Boolean(import.meta.env.VITE_STATIC_PREVIEW), title: 'Sample recovery preview', render: ({ activeRole }) => <RecoveryDeskView cases={SYNTHETIC_RECOVERY_CASES} decisions={[]} activeRole={activeRole} activeActorName="Sample reviewer" onCaseAdded={async()=>{}} onDecisionRecorded={async()=>{}}/> },
  { match: (r) => r==='/sim-rica', title: 'SIM swap and RICA check', render: ({ activeRole }) => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading…</div>}><WorkforceTabs activeRole={activeRole} onRecorded={()=>{}} initialTab="telecom" focused/></React.Suspense> },
  { match: (r) => r==='/voice', title: 'Voice commands', render: ({ activeRole }) => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading…</div>}><WorkforceTabs activeRole={activeRole} onRecorded={()=>{}} initialTab="voice" focused/></React.Suspense> },
  { match: (r) => r==='/checks', title: 'Risk scores and forensics', render: () => <ChecksLab/> },
  { match: (r) => r==='/tenant', title: 'Sample tenant sign-in', render: () => <TenantLab/> },
  { match: (r) => r==='/value-board', title: 'Value board', render: () => <ValueBoard/> },
  { match: (r) => r==='/retro-audit', title: 'Retrospective audit', render: () => <RetroAudit/> },
  { match: (r) => r==='/document-forensics', title: 'Document forensics', render: () => <DocForensicsLab/> },
  { match: (r) => r==='/acceptance', title: 'Acceptance map', render: () => <AcceptanceMap/> },
  { match: (r) => r==='/rule-checks', title: 'SIM, RICA and mule rules', render: () => <RulesLab/> },
  { match: (r) => r==='/case-desk', title: 'Case desk', render: () => <CaseDesk/> },
  { match: (r) => r==='/connected-agents', title: 'Connected apps', render: () => <ConnectorsLab/> },
  { match: (r) => r==='/leakage', title: 'Sample leakage preview', render: ({ activeRole, navigate }) => <RetrospectiveLeakageView onNavigate={navigate} activeRole={activeRole}/> },
  { match: (r) => r==='/ops', title: 'Scheduled checks', render: ({ activeRole }) => <OpsView activeRole={activeRole}/> },
  { match: (r) => r==='/intake', title: 'Insurer intake', render: ({ activeRole, navigate }) => <IntakeView onNavigate={navigate} activeRole={activeRole}/> },
  { match: (r) => r==='/verification-costs', title: 'Verification costs', render: ({ activeRole }) => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading…</div>}><VerificationCostsView activeRole={activeRole}/></React.Suspense> },
  { match: (r) => r==='/map-preview', title: 'Map check', render: () => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading map…</div>}><PublicMapPreview/></React.Suspense> },
  { match: (r) => r==='/address-verification', title: 'Address verification', render: () => <React.Suspense fallback={<div className="p-6 text-sm text-slate-500" role="status">Loading map tools...</div>}><AddressVerificationView/></React.Suspense> },
  { match: (r) => r==='/settings', title: 'Settings', render: ({ navigate }) => <SettingsView onSignIn={()=>navigate('/login')}/> },
  { match: (r) => r==='/login', title: 'Sign in', render: ({ navigate }) => <LoginView onSignedIn={(s)=>{saveAuth(s); navigate('/');}} onContinueAsVisitor={()=>navigate('/')}/> },
  { match: (r) => r==='/owner', title: 'Platform owner', render: () => <OwnerPage/> },
  { match: (r) => r==='/tools', title: 'Connect your tools', render: ({ navigate }) => <><><FirstRunChecklist onNavigate={navigate}/><ConnectToolsView onSignIn={()=>navigate('/login')}/></></> },
  { match: (r) => r==='/see-worked-case-example', title: 'Worked example', render: ({ navigate }) => <WorkedCaseLanding onOpenCase={(id)=>navigate(`/see-worked-case-example/${id}` as NavRoute)} onSeed={()=>navigate('/investigator')}/> },
  { match: (r) => r.startsWith('/see-worked-case-example/'), title: 'Worked example', shell: '/see-worked-case-example' as NavRoute, render: ({ route, navigate }) => <WorkedCaseDetailPage caseId={route.split('/').pop() ?? ''} onBack={()=>navigate('/see-worked-case-example')}/> },
];

export function findStandaloneRoute(route: string): StandaloneRoute | undefined {
  return STANDALONE_ROUTES.find((s) => s.match(route));
}
