import { useCurrentTime } from '../lib/useCurrentTime';
import { WorkspaceFindingReviewDesk } from './WorkspaceFindingReviewDesk';
// Constraint brief (refactoring-ui Workflow B, steps 1-3):
// Content ranking: PRIMARY = the case the investigator is working (header + active tab).
// SECONDARY = the ten workspace tabs. TERTIARY = the case switcher.
// One screen, one case: an investigator never leaves the case to understand a
// finding (28 Nov alignment review, SCREEN_28). The seven-point death matrix is
// a structured evidence table inside Identity & death, not a mandatory checklist:
// applicability follows verification policy, permissions and case circumstances.
// The Evidence Inspector opens contextually from any tab. Tokens: project scale
// only, two weights, three text colours; tabs scroll horizontally on phone.
import { InlineNavLink } from './InlineNavLink';
import { EvidenceReadTrail } from './EvidenceReadTrail';
import React from 'react';
import { ClaimRouteVerdict } from './routing/ClaimRouting';
import { RoutedClaimCase } from './case/RoutedClaimCase';
import type {
  AuditLogRecord,
  ClaimPreviewRecord,
  EvidenceItemRecord,
  HumanDecisionRecord,
  RoleId,
} from '../lib/engine/types';
import { evaluateClaimTimers } from '../lib/engine/timers';
import { CLAIM_AGENT_REGISTRY } from '../lib/engine/claimsAgents';
import { apiFetch, formatZar, ROLE_LABELS } from '../utils/format';
import { plainStatus } from '../lib/plainLabels';
import { isSampleClaim } from './claims/SampleBookCard';
import { authHeader, storedAuth } from '../lib/auth/clientAuth';
import { auditUi } from './v2/api';
import type { NavRoute } from '../routes';
import { safeErrorText } from '../lib/friendlyError';
import { CaseAddressReport } from './AddressReport';
import { useDataMode } from '../lib/uiSettings';
import { useClaimRouting } from '../lib/routing/useClaimRouting';
import { caseProgress } from '../lib/engine/caseProgress';
import { fromRandInput } from '../lib/money';

type TabId =
  | 'overview'
  | 'timeline'
  | 'identity'
  | 'relationships'
  | 'geospatial'
  | 'telecom'
  | 'documents'
  | 'ai'
  | 'decisions'
  | 'audit';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'overview', label: 'Case overview' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'identity', label: 'Identity & death' },
  { id: 'relationships', label: 'Relationships' },
  { id: 'geospatial', label: 'Geospatial evidence' },
  { id: 'telecom', label: 'SIM / RICA / bank' },
  { id: 'documents', label: 'Documents & evidence' },
  { id: 'ai', label: 'AI findings' },
  { id: 'decisions', label: 'Human decisions' },
  { id: 'audit', label: 'Audit history' },
];

// The tabs above are already in working order; these are the steps the progress line counts.
// Case overview and timeline are context, not steps.
const STEP_TABS = TABS.filter((t) => t.id !== 'overview' && t.id !== 'timeline');

// Four visible work areas; the ten existing capabilities remain as contextual sub-tabs.
const TAB_GROUPS: Array<{ id: string; label: string; tabs: TabId[] }> = [
  { id: 'overview', label: 'Overview', tabs: ['overview', 'timeline'] },
  { id: 'documents', label: 'Evidence & Forensics', tabs: ['documents', 'ai'] },
  { id: 'identity', label: 'Identity / Address / Network', tabs: ['identity', 'relationships', 'geospatial', 'telecom'] },
  { id: 'audit', label: 'Decisions & Audit', tabs: ['decisions', 'audit'] },
];

// Tabs that read sensitive evidence; opening one writes a read-audit event.
const SENSITIVE_TABS: TabId[] = ['identity', 'telecom'];

interface EvidenceRecord {
  id: string;
  title: string;
  detail: string;
  state: 'Verified' | 'Pending' | 'Not checked' | 'Flagged' | 'Sealed' | 'Recorded';
  source: string;
  custody: string;
}

function stateTone(state: EvidenceRecord['state']): string {
  switch (state) {
    case 'Verified':
      return 'border-emerald-700 bg-emerald-950 text-emerald-300';
    case 'Flagged':
      return 'border-amber-700 bg-amber-950 text-amber-300';
    case 'Sealed':
      return 'border-emerald-700 bg-emerald-950 text-emerald-300';
    default:
      return 'border-slate-600 bg-slate-800 text-slate-300';
  }
}

// Step 3 (D2 + reason alignment): the same counted reasons the server route
// shows — and never the simulated bank result. The bank check here is only
// simulated, so it is not a reason, not "Verified" and not "Flagged"; it reads
// "Not verified" on the telecom and documents tabs below.
export function claimFlags(claim: ClaimPreviewRecord): string[] {
  const flags: string[] = [];
  if (claim.living_person_signal) flags.push('Living-person signal');
  if (claim.bi1663_box24_word_of_mouth) flags.push('Death reported by word of mouth');
  if (claim.dha_office_outlier) flags.push('DHA office outlier');
  if (claim.certifier_cluster_id) flags.push('Shared certifier');
  if (claim.agent_churn_flag) flags.push('Agent movement pattern');
  return flags;
}

function deathMatrix(claim: ClaimPreviewRecord): Array<{ verification: string; state: 'Not checked' | 'Flagged'; material: string }> {
  return [
    {
      verification: 'DHA death record',
      state: claim.dha_office_outlier ? 'Flagged' : 'Not checked',
      material: claim.dha_office_outlier
        ? 'An office-pattern signal is present. Confirm the death registration with an authorised issuing-office source.'
        : 'No authorised DHA death-registration result is attached to this case. Not checked.'
    },
    {
      verification: 'Biometric validation',
      state: claim.living_person_signal ? 'Flagged' : 'Not checked',
      material: claim.living_person_signal
        ? 'A living-person signal is open; corroborate identity independently before relying on this record.'
        : 'No authorised biometric validation is attached to this case. Not checked.'
    },
    {
      verification: 'Funeral home',
      state: 'Not checked',
      material: `The claim names ${claim.parlour_name}, but no independently verified provider record is attached. Not checked.`
    },
    {
      verification: 'Hospital information',
      state: 'Not checked',
      material: 'No authorised source record is attached to this case. Not checked.'
    },
    {
      verification: 'Employer information',
      state: 'Not checked',
      material: 'No authorised employer record is attached to this case. Not checked.'
    },
    {
      verification: 'Other corroboration',
      state: 'Not checked',
      material: claim.bi1663_box24_word_of_mouth
        ? 'The death report says the death was reported by word of mouth; corroboration is required. No independent source is attached.'
        : 'No independent corroborating source is attached. Not checked.'
    },
    {
      verification: 'Human determination',
      state: 'Not checked',
      material: 'A named reviewer must record the determination. No human determination is recorded here.'
    },
  ];
}

function innocentExplanation(claim: ClaimPreviewRecord): string {
  if (claim.agent_churn_flag) return 'Agents can legitimately change employers or mandates. Check the servicing history and appointment record.';
  if (claim.living_person_signal) return 'A stale record or an identity mismatch can produce a living-person signal. Corroborate against an authorised source.';
  if (claim.dha_office_outlier) return 'Registration patterns can vary by location and office. Confirm the issuing record before treating this as unusual conduct.';
  if (claim.bi1663_box24_word_of_mouth) return 'A family may initially report a death orally. Check the supporting clinical and registration records for the facts.';
  if (claim.certifier_cluster_id) return 'One doctor serving a district hospital or hospice can certify many deaths with nothing wrong behind it. Confirm the practice serves that area.';
  return 'No single indicator establishes an adverse finding. Review the source material and record what remains uncertain.';
}

function timelineEvents(claim: ClaimPreviewRecord): Array<{ when: string; what: string }> {
  const submitted = Date.parse(claim.submitted_at);
  const events: Array<{ when: string; what: string }> = [];
  const inception = submitted - (claim.inception_to_death_days + claim.death_to_reg_days) * 86400000;
  const death = inception + claim.inception_to_death_days * 86400000;
  events.push({ when: new Date(inception).toISOString().slice(0, 10), what: 'Estimated policy inception · derived from the recorded day intervals' });
  events.push({ when: new Date(death).toISOString().slice(0, 10), what: 'Estimated date of death · derived from the recorded day intervals' });
  events.push({ when: new Date(death + claim.death_to_reg_days * 86400000).toISOString().slice(0, 10), what: `Estimated death-registration date · ${claim.death_to_reg_days}-day interval applied` });
  events.push({ when: claim.submitted_at.slice(0, 10), what: `Claim submitted for ${formatZar(fromRandInput(claim.claim_amount))}` });
  if (claim.has_dispute_notice && claim.dispute_opened_at) {
    events.push({ when: claim.dispute_opened_at.slice(0, 10), what: `Dispute notice opened: ${claim.dispute_reason ?? 'reason recorded in case file'}` });
  }
  events.push({ when: 'Current', what: `Claim status recorded as: ${plainStatus(claim.status)}` });
  return events;
}

export const CaseWorkspaceView: React.FC<{
  claims: ClaimPreviewRecord[];
  decisions: HumanDecisionRecord[];
  auditLog: AuditLogRecord[];
  evidenceItems: EvidenceItemRecord[];
  activeRole: RoleId;
  onNavigate: (route: NavRoute) => void;
}> = ({ claims, decisions, auditLog, evidenceItems, activeRole, onNavigate }) => {
  const insurerData = useDataMode() === 'insurer';
  const referenceNowIso = useCurrentTime();
  const routing = useClaimRouting();
  const [requestedClaimRef] = React.useState<string | null>(() => new URLSearchParams(window.location.search).get('claim'));
  const [selectedId, setSelectedId] = React.useState<string | null>(() => requestedClaimRef ?? claims[0]?.claim_id ?? null);
  const initialClaimApplied = React.useRef(false);
  React.useEffect(() => {
    if (initialClaimApplied.current) return;
    if (requestedClaimRef && claims.some((item) => item.claim_id === requestedClaimRef)) {
      setSelectedId(requestedClaimRef);
      initialClaimApplied.current = true;
    } else if (!requestedClaimRef && claims[0]) {
      setSelectedId((current) => current ?? claims[0].claim_id);
      initialClaimApplied.current = true;
    }
  }, [claims, requestedClaimRef]);
  const claim = selectedId ? claims.find((item) => item.claim_id === selectedId) : claims[0];
  const [tab, setTab] = React.useState<TabId>('overview');
  const [reportNote, setReportNote] = React.useState('');
  // Tabs opened for the claim on screen; cleared when another claim is picked.
  const [opened, setOpened] = React.useState<{ claim: string | null; tabs: Set<TabId> }>({ claim: null, tabs: new Set() });
  const openedTabs = opened.claim === (claim?.claim_id ?? null) ? opened.tabs : new Set<TabId>();
  React.useEffect(() => {
    const id = claim?.claim_id ?? null;
    setOpened((o) => (o.claim === id && o.tabs.has(tab) ? o : { claim: id, tabs: new Set([...(o.claim === id ? o.tabs : []), tab]) }));
  }, [claim?.claim_id, tab]);
  const progress = caseProgress(STEP_TABS, tab, openedTabs);
  const activeGroup = TAB_GROUPS.find((group) => group.tabs.includes(tab)) ?? TAB_GROUPS[0];
  const visibleTabs = TABS.filter((item) => activeGroup.tabs.includes(item.id));
  const [inspector, setInspector] = React.useState<EvidenceRecord | null>(null);
  const inspectorPanelRef = React.useRef<HTMLDivElement | null>(null);
  const inspectorReturnFocusRef = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    if (!inspector) return;
    const panel = inspectorPanelRef.current;
    const focusable = () => Array.from(panel?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ) ?? []).filter((element) => element.offsetParent !== null);
    panel?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setInspector(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) { event.preventDefault(); panel?.focus(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      inspectorReturnFocusRef.current?.focus();
      inspectorReturnFocusRef.current = null;
    };
  }, [inspector]);
  const [videoSummary, setVideoSummary] = React.useState<{ url: string; seconds: number } | null>(null);
  const [videoBusy, setVideoBusy] = React.useState(false);
  const [videoError, setVideoError] = React.useState('');

  React.useEffect(() => {
    setVideoSummary(null);
    setVideoError('');
  }, [selectedId]);

  const makeVideoSummary = async () => {
    if (!claim || videoBusy) return;
    setVideoBusy(true);
    setVideoError('');
    setVideoSummary(null);
    try {
      const res = await apiFetch<{ ok: boolean; video: { url: string; seconds: number } }>(`/api/claims/${claim.claim_id}/video-summary`, activeRole, { method: 'POST', body: JSON.stringify({}) });
      if (!res?.video?.url) throw new Error('Video summary is not available in this view.');
      const file = await fetch(res.video.url, { headers: { 'x-nahashield-role': activeRole, ...authHeader() } });
      if (!file.ok) throw new Error('Video summary is not ready yet.');
      setVideoSummary({ url: URL.createObjectURL(await file.blob()), seconds: res.video.seconds });
    } catch (error) {
      setVideoError(safeErrorText(error, 'Video summary failed.'));
    } finally {
      setVideoBusy(false);
    }
  };

  React.useEffect(() => {
    if (!claim || !SENSITIVE_TABS.includes(tab)) return;
    apiFetch('/api/audit/view', activeRole, {
      method: 'POST',
      body: JSON.stringify({ view: `case-workspace/${claim.claim_id}/${tab}` }),
    }).catch(() => undefined);
  }, [tab, claim, activeRole]);

  // A claim the server routes for this person that is not in the claim book (the SYN-TL scenario
  // claims the claims queue lists on a sample-data server): opened from the server's own record,
  // under the same guard. Only when it was asked for by reference and is in this person's routing.
  const routedOnly = requestedClaimRef && !claims.some((item) => item.claim_id === requestedClaimRef) ? routing.byClaim.get(requestedClaimRef) : undefined;
  if (routedOnly && requestedClaimRef) {
    return <RoutedClaimCase claimRef={requestedClaimRef} onNavigate={(r) => onNavigate(r as NavRoute)} />;
  }
  // Still asking the server which claims this person may open: not yet "not available".
  if (!claim && requestedClaimRef && routing.loading && !routing.data) {
    return (
      <section className="rounded-xl border border-slate-700 bg-slate-900 p-6">
        <p className="text-[13px] font-semibold tracking-widest uppercase text-slate-400">Case workspace</p>
        <p className="text-sm text-slate-300 mt-2" role="status">Loading claim {requestedClaimRef}…</p>
      </section>
    );
  }

  if (!claim) {
    return (
      <section className="rounded-xl border border-slate-700 bg-slate-900 p-6">
        <p className="text-[13px] font-semibold tracking-widest uppercase text-slate-400">Case workspace</p>
        <h1 className="text-2xl font-semibold text-slate-100 mt-2">{requestedClaimRef ? 'Claim not available' : 'No sample cases'}</h1>
        <p className="text-sm text-slate-300 mt-2">{requestedClaimRef ? `Claim ${requestedClaimRef} is not available in this workspace or you do not have access to it. No other claim has been opened.` : 'No sample claims are loaded in this workspace.'}</p>
      </section>
    );
  }

  const innocent = innocentExplanation(claim);

  const timer = evaluateClaimTimers(claim, referenceNowIso);
  const claimRoute = routing.byClaim.get(claim.claim_id);
  const claimReview = claimRoute?.review_id ? routing.data?.reviews.find((item) => item.review_id === claimRoute.review_id) : undefined;
  const reviewOwner = routing.signInNeeded
    ? 'Sign in to view'
    : routing.notForRole
      ? 'Unavailable for this role'
      : claimReview?.owner?.trim() || (claimRoute?.review_id ? 'Not recorded' : 'Not assigned');
  const ageDays = Math.max(0, Math.round((Date.parse(referenceNowIso) - Date.parse(claim.submitted_at)) / 86400000));
  const flags = claimFlags(claim);
  const caseDecisions = decisions.filter((d) => d.target_ref === claim.claim_id);
  const caseAudit = auditLog.filter((a) => a.object_id === claim.claim_id || String(a.object_id).includes(claim.claim_id));
  const mediaLeads = evidenceItems.filter((e) => e.case_ref === claim.claim_id && e.attachment_meta?.media_check?.status === 'checked' && e.attachment_meta.media_check.verdict_lead === 'possible_synthetic_lead');

  const openInspector = (record: EvidenceRecord) => {
    inspectorReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const sampleOnly = /sample|simulated|fictional|SYN-DOC/i.test(`${record.title} ${record.detail} ${record.source} ${record.custody}`);
    setInspector(insurerData && sampleOnly ? {
      ...record,
      state: 'Not checked',
      detail: 'The available item is a sample or simulated record, not evidence sourced from this insurer. Attach an authorised source record before relying on this check.',
      source: 'Not checked · sample/simulated source excluded from insurer verification.',
      custody: 'No insurer-sourced evidence was read or sealed by this item.',
    } : record);
  };

  const Record: React.FC<{ record: EvidenceRecord }> = ({ record }) => {
    const sampleOnly = /sample|simulated|fictional|SYN-DOC/i.test(`${record.title} ${record.detail} ${record.source} ${record.custody}`);
    const visible = insurerData && sampleOnly ? {
      ...record,
      state: 'Not checked' as const,
      detail: 'The available item is a sample or simulated record, not evidence sourced from this insurer. Attach an authorised source record before relying on this check.',
      source: 'Not checked · sample/simulated source excluded from insurer verification.',
      custody: 'No insurer-sourced evidence was read or sealed by this item.',
    } : record;
    return (
      <li className="flex items-start justify-between gap-3 rounded-lg border border-slate-700 bg-slate-900 p-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-100 break-words">{visible.title}</p>
          <p className="text-[13px] text-slate-300 mt-1 break-words">{visible.detail}</p>
          <p className="text-xs text-slate-400 mt-1 break-words">{visible.source}</p>
        </div>
        <div className="flex flex-col items-end gap-2 shrink-0">
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${stateTone(visible.state)}`}>{visible.state}</span>
          <button
            type="button"
            className="rounded-md border border-slate-600 px-2.5 py-2 min-h-[36px] text-xs font-medium text-emerald-300 hover:bg-slate-800 hover:border-emerald-700 transition-colors"
            onClick={() => openInspector(visible)}
            aria-label={`Inspect evidence: ${visible.title}`}
          >
            Inspect
          </button>
        </div>
      </li>
    );
  };

  const telecomRecords: EvidenceRecord[] = [
    {
      id: 'avs',
      // Step 3 (D2): simulated, so never shown as a result — not "Verified", not "Flagged".
      title: 'Bank account check: not verified',
      detail: 'The bank account holder check is simulated in ClaimTrace, so no result is shown as verified and it never counts as a reason. A live bank check is not connected.',
      state: 'Not checked',
      source: 'Source: simulated bank verification response (sample, never a live bank call).',
      custody: 'Response held in the sample evidence store with hash and received time.',
    },
    {
      id: 'rica',
      title: 'RICA registration record',
      detail: 'The claimant contact number has a sample RICA registration record consistent with the declared identity.',
      state: 'Verified',
      source: 'Source: simulated RICA reference (sample).',
      custody: 'Reference sealed in the sample evidence store.',
    },
    {
      id: 'simswap',
      title: 'SIM-swap signal',
      detail: claim.living_person_signal
        ? 'A SIM-swap event within the claim window is part of the living-person signal cluster. Stale or mis-matched records can produce the same signal.'
        : 'No SIM-swap event inside the claim window in this sample record.',
      state: claim.living_person_signal ? 'Flagged' : 'Verified',
      source: 'Source: simulated network event feed (sample).',
      custody: 'Event record sealed with received time.',
    },
  ];

  const relationshipRecords: EvidenceRecord[] = [
    { id: 'insured', title: `Insured person: ${claim.deceased_alias}`, detail: 'Deceased alias used throughout this sample workspace. Never a real person.', state: 'Recorded', source: 'Source: sample claim record.', custody: 'Sample store.' },
    { id: 'parlour', title: `Funeral parlour: ${claim.parlour_name}`, detail: claim.voluntary_parlour_elected ? 'Voluntarily elected by the claimant on the claim form.' : 'Not voluntarily elected; appears on the claim paperwork.', state: claim.voluntary_parlour_elected ? 'Recorded' : 'Pending', source: 'Source: sample claim form.', custody: 'Sample store.' },
    {
      id: 'certifier',
      title: claim.certifier_cluster_id ? `Certifier cluster: ${claim.certifier_cluster_id}` : 'Certifier: no cluster link',
      detail: claim.certifier_cluster_id
        ? 'The certifying doctor appears in a sample cluster with other claims. A cluster is a lead, not a finding.'
        : 'The certifier does not appear in any sample cluster.',
      state: claim.certifier_cluster_id ? 'Flagged' : 'Recorded',
      source: 'Source: sample cross-claim matching.',
      custody: 'Deterministic sample match record.',
    },
    {
      id: 'agent',
      title: 'Writing agent',
      detail: claim.agent_churn_flag
        ? 'The writing agent shows an unusual movement pattern across this sample book. Legitimate agents change employers; verify the mandate.'
        : 'No movement flag on the writing agent in this sample book.',
      state: claim.agent_churn_flag ? 'Flagged' : 'Recorded',
      source: 'Source: sample policy servicing history.',
      custody: 'Sample store.',
    },
  ];

  const geoRecords: EvidenceRecord[] = [
    {
      id: 'dha-office',
      title: 'Registering DHA office',
      detail: claim.dha_office_outlier
        ? 'The registering office is a statistical outlier for this sample cluster. Rural registration patterns can legitimately cluster by office.'
        : 'The registering office sits inside the expected sample cluster.',
      state: claim.dha_office_outlier ? 'Flagged' : 'Verified',
      source: 'Source: sample geospatial cluster analysis.',
      custody: 'Analysis record with rule version.',
    },
    {
      id: 'address',
      title: 'Claimant physical address',
      detail: 'Address on the sample claim form. Check it against the maps address checker before any field visit.',
      state: 'Pending',
      source: 'Source: sample claim form.',
      custody: 'Sample store.',
    },
  ];

  const docRecords: EvidenceRecord[] = [
    { id: 'bi1663', title: 'Death notification', detail: claim.bi1663_box24_word_of_mouth ? 'Box 24 indicates word-of-mouth notification; corroboration required.' : 'No box 24 word-of-mouth flag on the sample form.', state: claim.bi1663_box24_word_of_mouth ? 'Flagged' : 'Sealed', source: `Reference SYN-DOC-${claim.claim_id.replace(/\D/g, '').slice(-3) || '000'} (sample).`, custody: 'Sealed in the sample evidence vault with hash.' },
    { id: 'claim-form', title: 'Claim form', detail: 'Submitted claim form with declared beneficiary and bank details.', state: 'Sealed', source: 'Source: sample intake.', custody: 'Sealed with received time.' },
    { id: 'bank', title: 'Bank detail record', detail: 'Bank check: not verified. The bank check is simulated here and never counts as a reason.', state: 'Not checked', source: 'Source: simulated verification response (never a live bank call).', custody: 'Sealed with received time.' },
  ];

  const aiFindings: EvidenceRecord[] = flags.map((flag, i) => ({
    id: `ai-${i}`,
    title: flag,
    detail:
      i === 0
        ? 'Raised by a deterministic sample rule and routed to a specialist agent for evidence assembly. This is a lead with supporting material, not a conclusion.'
        : 'Supporting signal assembled by the specialist agent. Read the innocent explanation before relying on it.',
    state: 'Flagged',
    source: `Agent: ${CLAIM_AGENT_REGISTRY[Math.min(i + 1, CLAIM_AGENT_REGISTRY.length - 1)].name} (sample run).`,
    custody: 'Run record with inputs, tools, sources and limitations held in the AI workforce console.',
  }));

  // Step 6: open the printable evidence report with its audit record written first
  // (the same download_pdf record the v2 workspace writes). A signed-in person on real
  // organisation data is not taken there if the record cannot be written.
  const openEvidenceReport = async () => {
    setReportNote('');
    try { await auditUi('download_pdf', { claim_ref: claim.claim_id }); }
    catch { if (storedAuth() || insurerData) { setReportNote('The report could not be recorded in the audit trail, so it was not opened. Try again.'); return; } }
    onNavigate(`/claim-report?claim=${encodeURIComponent(claim.claim_id)}` as NavRoute);
  };

  return (
    <section aria-label="Case workspace" className="ct-case-workspace">
      {/* Case header */}
      <div className="cw-case-header rounded-xl border border-slate-700 bg-slate-900 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold tracking-widest uppercase text-slate-400">Case workspace · Human decision required</p>
            <h1 className="text-2xl font-semibold text-slate-100 mt-2 break-words">{claim.claim_id}{!insurerData && isSampleClaim(claim) ? ' · Synthetic example' : ''}</h1>
            <p className="text-sm text-slate-300 mt-1">Claim investigation · Forensic review</p>
          </div>
          <div className="flex items-center gap-3">
          <label className="text-xs text-slate-400">
            Case
            <select
              className="ml-2 rounded border border-slate-600 bg-slate-800 text-slate-100 px-2 py-1 text-sm"
              value={claim.claim_id}
              onChange={(e) => { setSelectedId(e.target.value); const url = new URL(window.location.href); url.searchParams.set('claim', e.target.value); window.history.replaceState({}, '', url.pathname + url.search); }}
              aria-label="Choose sample case"
            >
              {claims.map((c) => (
                <option key={c.claim_id} value={c.claim_id}>{c.claim_id}</option>
              ))}
            </select>
          </label>
          <button type="button" data-testid="case-evidence-report" onClick={() => void openEvidenceReport()} className="rounded border border-slate-600 bg-slate-800 text-slate-100 px-3 py-1.5 text-sm hover:bg-slate-700">Evidence report (PDF/print)</button>
          </div>
        </div>
        <dl className="cw-header-facts mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="min-w-0"><dt className="text-xs text-slate-400">Case status</dt><dd className="text-sm font-semibold text-slate-100 mt-0.5 break-words">{plainStatus(claim.status)}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-slate-400">Claim value</dt><dd className="text-xl font-semibold text-slate-100 mt-0.5 break-words">{formatZar(fromRandInput(claim.claim_amount))}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-slate-400">SLA / review clock</dt><dd className="text-sm font-semibold text-slate-100 mt-0.5 break-words">{timer.clock_label}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-slate-400">Assigned owner</dt><dd className="text-sm font-semibold text-slate-100 mt-0.5 break-words">{reviewOwner}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-slate-400">Reviewing as</dt><dd className="text-sm font-semibold text-slate-100 mt-0.5 break-words">{ROLE_LABELS[activeRole]}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-slate-400">Data provenance</dt><dd className="text-sm font-semibold text-slate-100 mt-0.5 break-words">{insurerData ? 'Organisation data' : 'Synthetic sample'}</dd></div>
        </dl>
        {reportNote && <p role="alert" data-testid="case-report-note" className="mt-3 text-sm text-red-300">{reportNote}</p>}
        <ClaimRouteVerdict claimRef={claim.claim_id} testId="case-verdict" />
        <p className="text-xs text-slate-400 mt-3 break-words">Regulatory clock: {timer.clock_label}. {insurerData
            ? 'Organisation claim data · source and verification status shown per item. No automated action.'
            : isSampleClaim(claim)
              ? 'Synthetic example · no real person, payout or insurer.'
              : 'Imported claim record · shown in the sample environment. No real payout or insurer.'}</p>
      </div>

      {/* Four clean work areas; the existing ten tabs remain reachable within each area. */}
      <nav className="cw-groups" aria-label="Case investigation areas">
        {TAB_GROUPS.map((group) => (
          <button
            key={group.id}
            type="button"
            className={`cw-group-button${activeGroup.id === group.id ? ' is-active' : ''}`}
            aria-pressed={activeGroup.id === group.id}
            onClick={() => setTab(group.tabs[0])}
          >
            {group.label}
          </button>
        ))}
      </nav>
      <label className="cw-subsection-picker">
        <span>Within {activeGroup.label}</span>
        <select aria-label={`Choose a subsection within ${activeGroup.label}`} value={tab} onChange={(event) => setTab(event.target.value as TabId)}>
          {visibleTabs.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <div className="cw-layout">
        <div className="cw-main">
      <div className="cw-progress" data-testid="case-progress">
        <div className="flex gap-1" aria-hidden="true">
          {STEP_TABS.map((t) => (
            <span key={t.id} title={t.label} className={`h-1.5 flex-1 rounded-full ${t.id === tab ? 'bg-emerald-400' : openedTabs.has(t.id) ? 'bg-emerald-700' : 'bg-slate-700'}`} />
          ))}
        </div>
        <p className="text-xs text-slate-400 mt-1" role="status">{progress.line}</p>
      </div>

      <div className="mt-4">
        {tab === 'overview' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
              <h2 className="text-sm font-semibold text-slate-100">Why this case is open</h2>
              <ul className="mt-2 space-y-1">
                {flags.map((f) => (
                  <li key={f} className="text-[13px] text-slate-300">· {f}</li>
                ))}
              </ul>
              <div data-testid="rule-hits" className="mt-3 rounded-lg border border-slate-700 p-3">
                <p className="text-[13px] font-semibold text-slate-100">Rule hits: {flags.length} of 5 sample rules</p>
                <table className="w-full text-left text-[13px] mt-2"><thead><tr><th>Rule</th><th>Hit</th></tr></thead><tbody>
                  {['Living-person signal','Death reported by word of mouth','DHA office outlier','Shared certifier','Agent movement pattern'].map((r) => <tr key={r}><td>{r}</td><td><span className={`gl-pill ${flags.includes(r) ? 'is-red' : 'is-green'}`}>{flags.includes(r) ? 'Yes' : 'No'}</span></td></tr>)}
                </tbody></table>
                <p className="text-xs text-slate-400 mt-2">Scored by rule: this is a count of rules that fired, not a probability and not a calibrated fraud score. Duplicate and evidence checks are on the Documents and Relationships tabs. A person decides.</p>
              </div>
              <p className="text-[13px] text-slate-400 mt-3">Flags are leads, not findings. The innocent explanation and supporting material sit on the relevant tabs.</p>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 min-w-0"><dt className="text-xs text-slate-400">Policy</dt><dd className="text-sm font-semibold text-slate-100 mt-1 break-words">{claim.policy_ref}</dd></div>
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 min-w-0"><dt className="text-xs text-slate-400">Inception to death</dt><dd className="text-sm font-semibold text-slate-100 mt-1">{claim.inception_to_death_days} days</dd></div>
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 min-w-0"><dt className="text-xs text-slate-400">Death to registration</dt><dd className="text-sm font-semibold text-slate-100 mt-1">{claim.death_to_reg_days} days</dd></div>
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 min-w-0"><dt className="text-xs text-slate-400">Status</dt><dd className="text-sm font-semibold text-slate-100 mt-1 break-words">{plainStatus(claim.status)}</dd></div>
            </dl>
          </div>
        )}

        {tab === 'timeline' && (
          <ol className="space-y-2">
            {timelineEvents(claim).map((e, i) => (
              <li key={i} className="flex gap-3 rounded-lg border border-slate-700 bg-slate-900 p-3">
                <span className="text-xs text-slate-400 w-20 shrink-0 pt-0.5">{e.when}</span>
                <span className="text-[13px] text-slate-200 break-words">{e.what}</span>
              </li>
            ))}
          </ol>
        )}

        {tab === 'identity' && (
          <div className="rounded-xl border border-slate-700 bg-slate-900 p-4">
            <h2 className="text-sm font-semibold text-slate-100">Seven-point death corroboration</h2>
            <p className="text-xs text-slate-400 mt-1">Applicability is set by the verification policy, data access permissions and the circumstances of this case. These are not seven mandatory sources in every case.</p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[13px] min-w-[420px]">
                <thead>
                  <tr className="text-xs text-slate-400 border-b border-slate-700">
                    <th className="py-2 pr-3 font-semibold">Verification</th>
                    <th className="py-2 pr-3 font-semibold">State</th>
                    <th className="py-2 font-semibold">Supporting material</th>
                  </tr>
                </thead>
                <tbody>
                  {deathMatrix(claim).map((row) => (
                    <tr key={row.verification} className="border-b border-slate-800 align-top">
                      <td className="py-2 pr-3 text-slate-100 font-semibold">{row.verification}</td>
                      <td className="py-2 pr-3">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${row.state === 'Flagged' ? 'border-amber-700 bg-amber-950 text-amber-300' : 'border-slate-600 bg-slate-800 text-slate-300'}`}>{row.state}</span>
                      </td>
                      <td className="py-2 text-slate-300">{row.material}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'relationships' && (
          <ul className="space-y-2">
            {relationshipRecords.map((r) => <Record key={r.id} record={r} />)}
            <li className="text-xs text-slate-400 pt-1">Full fictional entity graph: <InlineNavLink onClick={() => onNavigate('/network')}>open Relationships</InlineNavLink>.</li>
          </ul>
        )}

        {tab === 'geospatial' && (
          <ul className="space-y-2">
            <li className="list-none"><CaseAddressReport claimRef={claim.claim_id} /></li>
            {geoRecords.map((r) => <Record key={r.id} record={r} />)}
            <li className="text-xs text-slate-400 pt-1">Physical address checking: <a className="font-medium text-emerald-400 underline decoration-emerald-500/40 underline-offset-2 rounded-sm transition-colors hover:text-emerald-300 hover:decoration-emerald-300" href="/map-preview">open the maps checker</a>.</li>
          </ul>
        )}

        {tab === 'telecom' && (
          <ul className="space-y-2">{telecomRecords.map((r) => <Record key={r.id} record={r} />)}</ul>
        )}

        {tab === 'documents' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3" data-testid="video-summary-card">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Video summary</h2>
                <p className="text-xs text-slate-400 mt-1">Auto-made 30-second video of this claim: photos, key facts and leads in order. Leads for a human investigator, not findings.</p>
              </div>
              <button
                type="button"
                onClick={makeVideoSummary}
                disabled={videoBusy}
                className="rounded-lg border border-sky-700 bg-sky-950 px-3 py-2 text-sm font-semibold text-sky-200 disabled:opacity-50"
              >
                {videoBusy ? 'Making the video, about a minute…' : videoSummary ? 'Make it again' : 'Make video summary'}
              </button>
              {videoError && <p className="text-xs text-amber-300">{videoError}</p>}
              {videoSummary && (
                <video controls playsInline preload="auto" src={videoSummary.url} className="w-full max-w-xs rounded-lg border border-slate-700 bg-black" data-testid="video-summary-player" />
              )}
            </div>
            {mediaLeads.length > 0 && (
              <div className="rounded-xl border border-amber-800 bg-amber-950/30 p-4 space-y-3" data-testid="media-check-leads">
                <div>
                  <h2 className="text-sm font-semibold text-amber-200">Synthetic-media signal on {mediaLeads.length} evidence item(s) for this case</h2>
                  <p className="text-xs text-slate-400 mt-1">Lead for human review, not a finding. Compression, filters and screenshots can raise or hide the signal. A person decides.</p>
                </div>
                {mediaLeads.map((e) => (
                  <div key={e.evidence_id} className="rounded-lg border border-slate-700 bg-slate-900 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-amber-700 bg-amber-950 text-amber-300 px-2 py-0.5 text-[11px] font-semibold">Possible synthetic-media signal</span>
                      <span className="text-sm font-semibold text-slate-100 break-words">{e.title}</span>
                      <span className="text-xs font-mono text-slate-400">score {e.attachment_meta?.media_check?.score?.toFixed(3)}{e.attachment_meta?.media_check?.kind === 'video' ? ` · ${e.attachment_meta.media_check.flagged_frames ?? 0} of ${e.attachment_meta.media_check.frames_checked ?? 0} frames flagged` : ''}</span>
                    </div>
                    {e.attachment_meta?.media_check?.flagged_thumbs && e.attachment_meta.media_check.flagged_thumbs.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-2">
                        {e.attachment_meta.media_check.flagged_thumbs.map((thumb, i) => (
                          <img key={i} src={thumb} alt={`Flagged frame ${i + 1}`} className="h-16 rounded border border-amber-800" />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <WorkspaceFindingReviewDesk key={`${activeRole}:${claim.claim_id}`} role={activeRole} />
            <ul className="space-y-2">
              {docRecords.map((r) => <Record key={r.id} record={r} />)}
              <li className="text-xs text-slate-400 pt-1">Full custody history: <InlineNavLink onClick={() => onNavigate(`/vault?claim=${encodeURIComponent(claim.claim_id)}` as NavRoute)}>open this claim's evidence vault</InlineNavLink>. {evidenceItems.length} evidence items sit in this sample workspace.</li>
            </ul>
          </div>
        )}

        {tab === 'ai' && (
          <ul className="space-y-2">
            {aiFindings.map((r) => <Record key={r.id} record={r} />)}
            {aiFindings.length === 0 && <li className="text-sm text-slate-400">No AI-assigned evidence leads are recorded for this claim.</li>}
            <li className="text-xs text-slate-400 pt-1">Run detail, inputs, tools and limitations: <InlineNavLink onClick={() => onNavigate('/workforce')}>open the AI workforce console</InlineNavLink>.</li>
          </ul>
        )}

        {tab === 'decisions' && (
          <div className="space-y-2">
            {caseDecisions.length === 0 ? (
              <p className="rounded-lg border border-slate-700 bg-slate-900 p-4 text-[13px] text-slate-300">No human decisions recorded on this case yet. Decisions are recorded in <InlineNavLink onClick={() => onNavigate('/needs-ok')}>Needs Your OK</InlineNavLink> after the five-step inspection sequence.</p>
            ) : (
              caseDecisions.map((d) => (
                <div key={d.decision_id} className="rounded-lg border border-slate-700 bg-slate-900 p-3">
                  <p className="text-sm font-semibold text-slate-100 break-words">{d.selected_action}</p>
                  <p className="text-[13px] text-slate-300 mt-1 break-words">{d.counsel_note ?? d.objective_reasons.join(', ')}</p>
                  <p className="text-xs text-slate-400 mt-1 break-words">Receipt {d.decision_id} · {d.reviewer_role}</p>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'audit' && (
          <div className="space-y-2">
            <EvidenceReadTrail claimId={claim.claim_id} role={activeRole} />
            {caseAudit.length === 0 ? (
              <p className="rounded-lg border border-slate-700 bg-slate-900 p-4 text-[13px] text-slate-300">No other audit events are recorded against this case yet. Opening the Identity &amp; death or SIM / RICA / bank tab writes a read-audit event.</p>
            ) : (
              caseAudit.slice(0, 20).map((a, i) => (
                <div key={i} className="rounded-lg border border-slate-700 bg-slate-900 p-3">
                  <p className="text-[13px] text-slate-100 break-words">{a.action}</p>
                  <p className="text-xs text-slate-400 mt-1 break-words">{a.actor_role} · {a.object_type} {a.object_id}</p>
                </div>
              ))
            )}
            <p className="text-xs text-slate-400">Full audit trail: <InlineNavLink onClick={() => onNavigate('/compliance')}>open Audit &amp; assurance</InlineNavLink>.</p>
          </div>
        )}
      </div>
        </div>
        <aside className="cw-decision-rail" aria-label="Claim decision context">
          <section className="cw-rail-card">
            <p className="cw-rail-eyebrow">Decision context</p>
            <h2>One claim. One review.</h2>
            <dl className="cw-rail-facts">
              <div><dt>Financial exposure</dt><dd className="cw-rail-money">{formatZar(fromRandInput(claim.claim_amount))}</dd></div>
              <div><dt>Review clock</dt><dd>{timer.clock_label}</dd></div>
              <div><dt>Reviewing as</dt><dd>{ROLE_LABELS[activeRole]}</dd></div>
            </dl>
            <div className="cw-innocent">
              <strong>Possible innocent explanation</strong>
              <p>{innocent}</p>
            </div>
            <p className="cw-rail-note">A signal is a lead, not a finding. Check the source and record a reasoned human decision.</p>
            <button
              type="button"
              className="cw-rail-primary"
              onClick={() => onNavigate(`/needs-ok?claim=${encodeURIComponent(claim.claim_id)}` as NavRoute)}
            >
              Open human review workflow
            </button>
            <button type="button" className="cw-rail-secondary" onClick={() => setTab('documents')}>
              Review documents &amp; evidence
            </button>
            <p className="cw-rail-safeguard">ClaimTrace does not approve, decline or pay a claim.</p>
          </section>
        </aside>
      </div>

      {/* Evidence Inspector: contextual on every tab */}
      {inspector && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-3" role="dialog" aria-modal="true" aria-labelledby="case-evidence-inspector-title" onClick={() => setInspector(null)}>
          <div ref={inspectorPanelRef} tabIndex={-1} className="w-full max-w-md rounded-xl border border-slate-600 bg-slate-900 p-4 outline-none" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h2 id="case-evidence-inspector-title" className="text-sm font-semibold text-slate-100 break-words min-w-0">{inspector.title}</h2>
              <button className="text-slate-400 text-lg leading-none shrink-0" onClick={() => setInspector(null)} aria-label="Close evidence inspector">×</button>
            </div>
            <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold mt-2 ${stateTone(inspector.state)}`}>{inspector.state}</span>
            <p className="text-[13px] text-slate-200 mt-3 break-words">{inspector.detail}</p>
            <p className="text-xs text-slate-400 mt-3 break-words">{inspector.source}</p>
            <p className="text-xs text-slate-400 mt-1 break-words">Custody: {inspector.custody}</p>
            <p className="text-xs text-slate-500 mt-3">Sample evidence. Integrity of the record does not establish the truth of its content.</p>
          </div>
        </div>
      )}
    </section>
  );
};
