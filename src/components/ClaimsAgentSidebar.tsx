import {useQueueView} from './QueueControls';
import { plainBankCheck } from '../lib/plainLabels';
import React from 'react';
import { signedInRole } from '../lib/auth/roleAccess';
import {
  Bot,
  History,
  RefreshCw,
} from 'lucide-react';
import {
  buildClaimAgentActionHistory,
  canRoleApproveAgentProposal,
  CLAIM_AGENT_REGISTRY,
  NON_NEGOTIABLE_AGENT_RULES,
} from '../lib/engine/claimsAgents';
import { AgentActionHistoryDrawer } from './AgentActionHistoryDrawer';
import type {
  AuditLogRecord,
  ClaimAgentId,
  ClaimAgentProposalRecord,
  ClaimAgentRunRecord,
  ClaimPreviewRecord,
  ClaimTimerStatus,
  ConsentPolicyInput,
  EvidenceItemRecord,
  RecoveryCaseInput,
  RoleId,
} from '../lib/engine/types';
import type { SimulatedAdapterMeta } from '../lib/adapters';
import { apiFetch } from '../utils/format';
import { assertClaimAgentReviewConfirmation, UnconfirmedProposalReviewError } from './claimAgentReviewConfirmation';
import { BriefPanel } from './claimsAgentSidebar/BriefPanel';
import { ProposalsPanel } from './claimsAgentSidebar/ProposalsPanel';
import { AuditPanel } from './claimsAgentSidebar/AuditPanel';

export interface ClaimAgentContextPayload {
  claim: ClaimPreviewRecord;
  timer: ClaimTimerStatus;
  related_evidence: EvidenceItemRecord[];
  related_policies: ConsentPolicyInput[];
  related_recovery_cases: RecoveryCaseInput[];
  adapters: SimulatedAdapterMeta[];
  runs: ClaimAgentRunRecord[];
  proposals: ClaimAgentProposalRecord[];
  claim_audit_trail: AuditLogRecord[];
  synthetic_only: true;
}

interface ClaimsAgentSidebarProps {
  claim: ClaimPreviewRecord | undefined;
  activeRole: RoleId;
  onCommittedChange: () => Promise<void>;
  /** Injectable transport for bounded component tests; production uses apiFetch. */
  request?: typeof apiFetch;
}

type SidebarTab = 'brief' | 'approvals' | 'audit';

// A new selection gets a fresh view, including context, notes and feedback.
// Role is a UI scope only, never an authority grant or tenant identifier.
export const ClaimsAgentSidebar: React.FC<ClaimsAgentSidebarProps> = (props) => (
  <ScopedClaimsAgentSidebar key={JSON.stringify([props.claim?.claim_id ?? null, props.activeRole])} {...props} />
);

const ScopedClaimsAgentSidebar: React.FC<ClaimsAgentSidebarProps> = ({
  claim,
  activeRole,
  onCommittedChange,
  request = apiFetch,
}) => {
  const [context, setContext] =
    React.useState<ClaimAgentContextPayload | null>(null);
  const [loadingContext, setLoadingContext] = React.useState(false);
  const [contextError, setContextError] = React.useState<string | null>(null);

  const [selectedAgentId, setSelectedAgentId] =
    React.useState<ClaimAgentId>('investigator_lead');
  const [officerPrompt, setOfficerPrompt] = React.useState('');
  // Executive works from summaries (role matrix): say so on the button instead of refusing after the click.
  const summaryOnly = signedInRole() === 'executive';
  const [runningAnalysis, setRunningAnalysis] = React.useState(false);
  const [analysisError, setAnalysisError] = React.useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = React.useState<string | null>(
    null,
  );
  const [activeTab, setActiveTab] = React.useState<SidebarTab>('brief');
  const [showGuardrails, setShowGuardrails] = React.useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = React.useState(false);

  const [reviewNotes, setReviewNotes] = React.useState<Record<string, string>>(
    {},
  );
  const [reviewBusyId, setReviewBusyId] = React.useState<string | null>(null);
  const [reviewError, setReviewError] = React.useState<string | null>(null);

  const claimId = claim?.claim_id ?? '';
  const alive = React.useRef(false);
  const contextVersion = React.useRef(0);
  const mutationInFlight = React.useRef(false);
  // Commit-time cleanup closes the gap before passive effects after a selection switch.
  React.useLayoutEffect(() => {
    alive.current = true;
    return () => { alive.current = false; contextVersion.current++; };
  }, []);
  const acceptContext = React.useCallback((value: ClaimAgentContextPayload) => {
    if (value?.claim?.claim_id !== claimId) {
      setContext(null);
      throw new Error('Claim context did not match the selected claim. Do not submit again until the recorded outcome has been checked.');
    }
    setContext(value);
  }, [claimId]);

  const fetchAgentContext = React.useCallback(
    async (targetClaimId: string, withAudit = false) => {
      if (!targetClaimId || mutationInFlight.current) return;
      const version = ++contextVersion.current;
      const current = () => alive.current && version === contextVersion.current;
      setLoadingContext(true);
      setContextError(null);
      try {
        const res = await request<ClaimAgentContextPayload & { ok: boolean }>(
          `/api/claims/${encodeURIComponent(targetClaimId)}/agent-context${withAudit ? '?audit=1' : ''}`,
          activeRole,
        );
        if (!current()) return;
        acceptContext(res);
      } catch (err) {
        if (!current()) return;
        setContextError(
          err instanceof Error
            ? err.message
            : 'Unable to load claim agent context',
        );
      } finally {
        if (current()) setLoadingContext(false);
      }
    },
    [activeRole, request, acceptContext],
  );

  React.useEffect(() => {
    if (!claimId) return;
    setAnalysisError(null);
    setReviewError(null);
    setActionFeedback(null);
    void fetchAgentContext(claimId, false);
  }, [claimId, fetchAgentContext]);

  async function runAgentAnalysis() {
    if (!claimId || mutationInFlight.current) return;
    mutationInFlight.current = true;
    contextVersion.current++; // Earlier reads cannot overwrite a later action response.
    setLoadingContext(false);
    setRunningAnalysis(true);
    setAnalysisError(null);
    setActionFeedback(null);
    setReviewError(null);
    try {
      const res = await request<{
        ok: boolean;
        run: ClaimAgentRunRecord;
        created_proposals: ClaimAgentProposalRecord[];
        context: ClaimAgentContextPayload;
      }>(`/api/claims/${encodeURIComponent(claimId)}/agent-analyze`, activeRole, {
        method: 'POST',
        body: JSON.stringify({
          agent_id: selectedAgentId,
          prompt: officerPrompt,
        }),
      });
      if (!alive.current) return;
      acceptContext(res.context);
      setActiveTab('brief');
      setActionFeedback(
        `${res.run.agent_name} completed analysis on ${claimId} (${res.created_proposals.length} human-gated proposal${res.created_proposals.length === 1 ? '' : 's'} queued).`,
      );
      await onCommittedChange();
    } catch (err) {
      if (!alive.current) return;
      setAnalysisError(
        err instanceof Error ? err.message : 'Agent analysis failed',
      );
    } finally {
      mutationInFlight.current = false;
      if (alive.current) setRunningAnalysis(false);
    }
  }

  function handleRunAnalysis(e: React.FormEvent) {
    e.preventDefault();
    void runAgentAnalysis();
  }

  async function handleReviewProposal(
    proposal: ClaimAgentProposalRecord,
    decision: 'approve' | 'reject',
  ) {
    if (!claimId || mutationInFlight.current || !canRoleApproveAgentProposal(activeRole) || proposal.claim_id !== claimId || proposal.status !== 'pending') return;
    setReviewError(null);
    setActionFeedback(null);
    const note=(reviewNotes[proposal.proposal_id]??'').trim();
    if(!note){setReviewError('Record your review reason before accepting or returning a proposal.');return;}

    mutationInFlight.current = true;
    contextVersion.current++;
    setLoadingContext(false);
    setReviewBusyId(proposal.proposal_id);
    try {
      const res = await request<{
        ok: boolean;
        proposal: ClaimAgentProposalRecord;
        context: ClaimAgentContextPayload;
      }>(
        `/api/claims/${encodeURIComponent(claimId)}/agent-proposals/${encodeURIComponent(proposal.proposal_id)}/review`,
        activeRole,
        {
          method: 'POST',
          body: JSON.stringify({
            decision,
            reviewer_note: note,
          }),
        },
      );
      if (!alive.current) return;
      assertClaimAgentReviewConfirmation(res, { claimId, proposalId: proposal.proposal_id, decision });
      acceptContext(res.context);
      setActionFeedback(
        decision === 'approve'
          ? `Decision recorded for sample action "${proposal.title}"${res.proposal.committed_ref ? ` (Ref: ${res.proposal.committed_ref})` : ''}.`
          : `Returned for revision "${proposal.title}" — logged to claim audit trail.`,
      );
      try {
        await onCommittedChange();
      } catch {
        if (alive.current) setReviewError('Review recorded; the wider dashboard could not be refreshed. Do not resubmit the review.');
      }
    } catch (err) {
      if (!alive.current) return;
      if (err instanceof UnconfirmedProposalReviewError) setContext(null);
      setReviewError(
        err instanceof Error ? err.message : 'Failed to review proposal',
      );
    } finally {
      mutationInFlight.current = false;
      if (alive.current) setReviewBusyId(null);
    }
  }

  const latestRun = context?.runs?.[0] ?? null;
  const proposals = context?.proposals ?? [];
  const pendingProposals = proposals.filter((p) => p.status === 'pending');
  const reviewedProposals = proposals.filter((p) => p.status !== 'pending');
  const auditTrail = context?.claim_audit_trail ?? [];
  const actionHistory = React.useMemo(
    () => buildClaimAgentActionHistory(context?.runs ?? [], proposals),
    [context?.runs, proposals],
  );
  const roleCanApprove = canRoleApproveAgentProposal(activeRole);
  const selectedAgent =
    CLAIM_AGENT_REGISTRY.find((a) => a.id === selectedAgentId) ??
    CLAIM_AGENT_REGISTRY[0];

  const pendingQueue=useQueueView('pending-proposals',pendingProposals);
  const reviewedQueue=useQueueView('reviewed-proposals',reviewedProposals);
  const trailQueue=useQueueView('claim-audit-trail',auditTrail);
  return (
    <aside
      aria-label="Agent Interaction Sidebar"
      data-testid="claims-agent-sidebar"
      className="w-full rounded-md bg-[#131C31] border border-slate-800 overflow-hidden flex flex-col"
    >
      {/* Header */}
      <div className="p-4 border-b border-slate-800 bg-[#0F172A] space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-emerald-400 shrink-0" />
              <h2 className="font-display text-base font-semibold text-white">
                Claim agent
              </h2>
            </div>
            <p className="text-[13px] text-slate-400 mt-0.5">
              {claim
                ? `${claim.claim_id} · ${claim.policy_ref} · Sample data`
                : 'Select a claim row to inspect'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchAgentContext(claimId, true)}
            disabled={loadingContext || runningAnalysis || reviewBusyId !== null || !claimId}
            aria-label="Sync Context, refresh ClaimTrace claim context"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-700 bg-slate-900 text-[13px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`w-3 h-3 ${loadingContext ? 'animate-spin' : ''}`}
            />
            <span>Sync Context</span>
          </button>
        </div>

        {/* Scoped ClaimTrace Data Snapshot */}
        {context && (
          <div className="grid grid-cols-3 gap-2 pt-1 text-[13px]">
            <div className="rounded bg-slate-900/90 border border-slate-800 px-2.5 py-1.5">
              <div className="text-slate-400">Evidence items</div>
              <div className="font-semibold text-white tabular-nums">
                {context.related_evidence.length}
              </div>
            </div>
            <div className="rounded bg-slate-900/90 border border-slate-800 px-2.5 py-1.5">
              <div className="text-slate-400">Bank check</div>
              <div
                className={`font-semibold ${
                  context.claim.avs_r_status === 'MATCHED'
                    ? 'text-emerald-300'
                    : context.claim.avs_r_status === 'MISMATCH'
                      ? 'text-red-300'
                      : 'text-amber-300'
                }`}
              >
                {plainBankCheck(context.claim.avs_r_status)}
              </div>
            </div>
            <div className="rounded bg-slate-900/90 border border-slate-800 px-2.5 py-1.5">
              <div className="text-slate-400">Data sources</div>
              <div className="font-semibold text-amber-300">
                Simulated
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setHistoryDrawerOpen(true)}
          disabled={!claimId}
          data-testid="open-action-history-drawer-btn"
          title="Open Agent Action History drawer"
          className="w-full inline-flex items-center justify-between gap-2 px-3 py-1.5 rounded border border-slate-700 bg-slate-900/90 hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-200 transition-colors"
        >
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <History className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Agent history</span>
          </span>
          <span className="font-mono text-[13px] text-slate-300 tabular-nums whitespace-nowrap">
            {actionHistory.length}{' '}
            {actionHistory.length === 1 ? 'action' : 'actions'}
          </span>
        </button>
      </div>

      {/* Execution Form */}
      <form
        onSubmit={handleRunAnalysis}
        className="p-4 border-b border-slate-800 space-y-3"
      >
        <div>
          <label
            htmlFor="claims-agent-selector"
            className="block text-xs font-medium text-slate-300 mb-1"
          >
            Agent
          </label>
          <select
            id="claims-agent-selector"
            value={selectedAgentId}
            onChange={(e) =>
              setSelectedAgentId(e.target.value as ClaimAgentId)
            }
            className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            {CLAIM_AGENT_REGISTRY.map((ag) => (
              <option key={ag.id} value={ag.id}>
                {ag.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="claims-agent-prompt"
            className="block text-xs font-medium text-slate-300 mb-1"
          >
            What should it look at? (optional)
          </label>
          <textarea
            id="claims-agent-prompt"
            rows={2}
            maxLength={400}
            value={officerPrompt}
            onChange={(e) => setOfficerPrompt(e.target.value)}
            placeholder="e.g. Check gaps in the death report, innocent explanations and the delay-notice deadline."
            className="w-full bg-slate-900 border border-slate-700 rounded-md px-2.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowGuardrails((v) => !v)}
            aria-expanded={showGuardrails}
            className="text-[13px] text-slate-400 hover:text-slate-200 underline underline-offset-2"
          >
            {showGuardrails ? 'Hide Agent Guardrails' : 'View 9 Agent Guardrails'}
          </button>
          <button
            type="submit"
            disabled={runningAnalysis || reviewBusyId !== null || !claimId || summaryOnly}
            title={summaryOnly ? 'Executive works from summaries. Claims and investigation roles run claim analysis.' : undefined}
            data-testid="run-claim-agent-btn"
            className="px-3.5 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors"
          >
            {runningAnalysis ? 'Running Analysis...' : 'Run Agent Analysis'}
          </button>
        </div>
        {summaryOnly && <p role="note" data-testid="agent-summary-only" className="text-[13px] text-slate-300">Executive works from summaries. Claims and investigation roles run claim analysis.</p>}

        {showGuardrails && (
          <div className="p-2.5 rounded bg-slate-900/90 border border-slate-800 space-y-1 text-[13px] text-slate-300">
            <div className="font-semibold text-white">
              Non-negotiable rules (POPIA s71)
            </div>
            <ul className="list-disc pl-4 space-y-0.5 text-slate-400">
              {NON_NEGOTIABLE_AGENT_RULES.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>
        )}
      </form>

      {/* Alerts / Feedback */}
      {(contextError || analysisError || reviewError || actionFeedback) && (
        <div className="px-4 pt-3 space-y-2">
          {contextError && (
            <div
              role="alert"
              className="p-2.5 rounded bg-red-950/50 border border-red-600/60 text-xs text-red-200"
            >
              {contextError}
            </div>
          )}
          {analysisError && (
            <div
              role="alert"
              className="p-2.5 rounded bg-red-950/50 border border-red-600/60 text-xs text-red-200"
            >
              {analysisError}
            </div>
          )}
          {reviewError && (
            <div
              role="alert"
              className="p-2.5 rounded bg-red-950/50 border border-red-600/60 text-xs text-red-200"
            >
              {reviewError}
            </div>
          )}
          {actionFeedback && (
            <div
              role="status"
              className="p-2.5 rounded bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200"
            >
              {actionFeedback}
            </div>
          )}
        </div>
      )}

      {/* Segmented Tabs */}
      <div className="px-4 pt-3">
        <div
          role="tablist"
          aria-label="Agent interaction views"
          className="grid grid-cols-3 gap-1 p-1 rounded-md bg-slate-900 border border-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'brief'}
            onClick={() => setActiveTab('brief')}
            className={`px-2 py-1.5 text-[13px] font-medium rounded transition-colors whitespace-nowrap ${
              activeTab === 'brief'
                ? 'bg-[#131C31] text-white border border-slate-700'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Brief
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'approvals'}
            onClick={() => setActiveTab('approvals')}
            className={`px-2 py-1.5 text-[13px] font-medium rounded transition-colors whitespace-nowrap font-mono tabular-nums ${
              activeTab === 'approvals'
                ? 'bg-[#131C31] text-white border border-slate-700'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Approvals ({pendingProposals.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'audit'}
            onClick={() => setActiveTab('audit')}
            className={`px-2 py-1.5 text-[13px] font-medium rounded transition-colors whitespace-nowrap font-mono tabular-nums ${
              activeTab === 'audit'
                ? 'bg-[#131C31] text-white border border-slate-700'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Audit ({auditTrail.length})
          </button>
        </div>
      </div>

      {/* Tab Panels */}
      <div className="p-4 space-y-4">
        {activeTab === 'brief' && (
          <BriefPanel claim={claim} context={context} latestRun={latestRun} pendingCount={pendingProposals.length} onReviewApprovals={() => setActiveTab('approvals')} />
        )}
        {activeTab === 'approvals' && (
          <ProposalsPanel
            activeRole={activeRole} roleCanApprove={roleCanApprove} claimId={claimId}
            proposals={proposals} reviewedProposals={reviewedProposals}
            pendingQueue={pendingQueue} reviewedQueue={reviewedQueue}
            busy={runningAnalysis || reviewBusyId !== null} reviewNotes={reviewNotes}
            onNoteChange={(id, note) => setReviewNotes((prev) => ({ ...prev, [id]: note }))}
            onReview={(prop, decision) => void handleReviewProposal(prop, decision)}
          />
        )}
        {activeTab === 'audit' && (
          <AuditPanel claimId={claimId} auditTrail={auditTrail} trailQueue={trailQueue} context={context} />
        )}
      </div>

      <AgentActionHistoryDrawer
        open={historyDrawerOpen}
        onClose={() => setHistoryDrawerOpen(false)}
        claim={claim}
        actions={actionHistory}
        loading={loadingContext}
        runningAnalysis={runningAnalysis}
        onRunAnalysis={() => void runAgentAnalysis()}
      />
    </aside>
  );
};
