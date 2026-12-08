// Approvals tab: pending agent proposals with reviewer notes, then reviewed decisions.
import React from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { ClaimAgentProposalRecord, RoleId } from '../../lib/engine/types';
import { ROLE_LABELS } from '../../utils/format';
import { AgentText } from '../AgentText';
import { QueueControls, type useQueueView } from '../QueueControls';
import { formatShortIso, proposalTypeLabel } from './format';

type ProposalQueue = ReturnType<typeof useQueueView<ClaimAgentProposalRecord>>;

export function ProposalsPanel({
  activeRole, roleCanApprove, claimId, proposals, reviewedProposals, pendingQueue, reviewedQueue,
  busy, reviewNotes, onNoteChange, onReview,
}: {
  activeRole: RoleId;
  roleCanApprove: boolean;
  claimId: string;
  proposals: ClaimAgentProposalRecord[];
  reviewedProposals: ClaimAgentProposalRecord[];
  pendingQueue: ProposalQueue;
  reviewedQueue: ProposalQueue;
  busy: boolean;
  reviewNotes: Record<string, string>;
  onNoteChange: (proposalId: string, note: string) => void;
  onReview: (proposal: ClaimAgentProposalRecord, decision: 'approve' | 'reject') => void;
}) {
  return (
    <div className="space-y-3" data-testid="agent-approvals-panel">
      {!roleCanApprove && (
        <div className="p-2.5 rounded bg-amber-950/40 border border-amber-500/40 text-[13px] text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>
            Active role is <strong>{ROLE_LABELS[activeRole]}</strong>. Separation of Duties blocks Finance / CFO from approving claim investigation write-backs.
          </span>
        </div>
      )}

      {proposals.length === 0 ? (
        <div className="p-4 rounded bg-slate-900/70 border border-slate-800 text-xs text-slate-400">
          No agent action proposals queued for {claimId || 'this claim'} yet. Run Agent Analysis first.
        </div>
      ) : (
        <>
          <QueueControls label="Pending proposals" queue={pendingQueue}/>{pendingQueue.rows.map((prop) => {
                        return (
              <div
                key={prop.proposal_id}
                data-testid={`agent-proposal-${prop.proposal_id}`}
                className="p-3 rounded bg-slate-900 border border-slate-700 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-mono text-amber-300">
                      PENDING HUMAN APPROVAL · {proposalTypeLabel(prop.proposal_type)}
                    </div>
                    <h4 className="text-xs font-semibold text-white mt-0.5">
                      {prop.title}
                    </h4>
                  </div>
                </div>

                <div className="text-[13px] text-slate-300 leading-relaxed">
                  <AgentText plain text={prop.rationale}/>
                </div>

                {prop.proposed_payload.evidence_summary && (
                  <div className="p-2 rounded bg-[#0B1120] border border-slate-800 text-[13px] text-slate-300 space-y-1">
                    <div className="font-mono text-[13px] text-emerald-300">
                      Tag: {prop.proposed_payload.evidence_tag}
                    </div>
                    <div className="leading-relaxed">
                      <AgentText plain text={prop.proposed_payload.evidence_summary}/>
                    </div>
                  </div>
                )}

                {prop.proposed_payload.notice_text && (
                  <div className="p-2 rounded bg-[#0B1120] border border-slate-800 text-[13px] text-slate-300 space-y-1">
                    <div className="font-mono text-[13px] text-emerald-300">
                      FIC Linter: {prop.lint_ok ? 'CLEAN' : `BLOCKED (${prop.lint_violations.join(', ')})`}
                    </div>
                    <div className="leading-relaxed">
                      <AgentText plain text={prop.proposed_payload.notice_text}/>
                    </div>
                  </div>
                )}

                {prop.proposed_payload.suggested_status && (
                  <div className="p-2 rounded bg-[#0B1120] border border-slate-800 text-[13px] text-slate-300 space-y-1">
                    <div className="font-mono text-[13px] text-amber-300">
                      Target Status: {prop.proposed_payload.suggested_status}
                    </div>
                    <ul className="list-disc pl-4 text-[13px] text-slate-400">
                      {(prop.proposed_payload.objective_reasons ?? []).map(
                        (r) => (
                          <li key={r}>{r}</li>
                        ),
                      )}
                    </ul>
                  </div>
                )}

                <div>
                  <label
                    htmlFor={`reviewer-note-${prop.proposal_id}`}
                    className="block text-[13px] text-slate-400 mb-1"
                  >
                    Human Reviewer Note / Objective Reason (POPIA s71)
                  </label>
                  <input
                    id={`reviewer-note-${prop.proposal_id}`}
                    type="text"
                    value={reviewNotes[prop.proposal_id] ?? ''}
                    onChange={(e) => onNoteChange(prop.proposal_id, e.target.value)}
                    placeholder="Confirm verified source or state reason for rejection"
                    className="w-full bg-[#0B1120] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy || !roleCanApprove || !prop.lint_ok}
                    onClick={() =>
                      onReview(prop, 'approve')
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{busy ? 'Saving...' : 'Record reviewed test action'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || !roleCanApprove}
                    onClick={() =>
                      onReview(prop, 'reject')
                    }
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-slate-200 whitespace-nowrap"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Return for revision</span>
                  </button>
                </div>
              </div>
            );
          })}

          {reviewedProposals.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="text-[13px] font-semibold text-slate-400">
                Reviewed Decisions ({reviewedProposals.length})
              </div>
              <QueueControls label="Reviewed proposals" queue={reviewedQueue}/>{reviewedQueue.rows.map((prop) => (
                <div
                  key={prop.proposal_id}
                  className="p-2.5 rounded bg-slate-900/60 border border-slate-800 text-[13px] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200">
                      {prop.title}
                    </span>
                    <span
                      className={`font-mono font-semibold uppercase ${
                        prop.status === 'approved'
                          ? 'text-emerald-300'
                          : 'text-red-300'
                      }`}
                    >
                      {prop.status==='approved'?'Decision Recorded':'Returned for Revision'}
                    </span>
                  </div>
                  <div className="text-slate-400">
                    {prop.reviewer_note}
                  </div>
                  <div className="font-mono text-[13px] text-slate-500">
                    {prop.reviewed_by_name} (
                    {prop.reviewed_by_role
                      ? ROLE_LABELS[prop.reviewed_by_role]
                      : 'Reviewer'}
                    ) · {formatShortIso(prop.reviewed_at)}
                    {prop.committed_ref
                      ? ` · Ref: ${prop.committed_ref}`
                      : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
