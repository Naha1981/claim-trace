// Brief tab: the latest agent run's case brief, or a ready state before any run.
import React from 'react';
import { plainClock } from '../../lib/plainLabels';
import { FileSearch, ShieldAlert } from 'lucide-react';
import { DATED_VISUAL_RECORD_DISCLAIMER } from '../../lib/engine/claimsAgents';
import type { ClaimAgentRunRecord, ClaimPreviewRecord } from '../../lib/engine/types';
import { AgentText } from '../AgentText';
import type { ClaimAgentContextPayload } from '../ClaimsAgentSidebar';
import { formatShortIso } from './format';

export function BriefPanel({ claim, context, latestRun, pendingCount, onReviewApprovals }: {
  claim: ClaimPreviewRecord | undefined;
  context: ClaimAgentContextPayload | null;
  latestRun: ClaimAgentRunRecord | null;
  pendingCount: number;
  onReviewApprovals: () => void;
}) {
  return (
    <div className="space-y-4">
      {!latestRun ? (
        <div className="p-4 rounded bg-slate-900/70 border border-slate-800 text-xs text-slate-300 space-y-2">
          <div className="font-semibold text-white flex items-center gap-1.5">
            <FileSearch className="w-4 h-4 text-emerald-400" />
            <span>Ready to check {claim?.claim_id ?? 'this claim'}</span>
          </div>
          <p className="text-slate-400 leading-relaxed">
            Click <strong className="text-slate-200">Run Agent Analysis</strong> to review deadlines, evidence, risk signals and the bank check. It suggests next steps; you approve them.
          </p>
          {context && (
            <div className="pt-1 text-[13px] text-slate-400">
              Deadline: {plainClock(context.timer.clock_label)}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3" data-testid="agent-case-brief">
          {/* Advisory Boundary & Run Metadata */}
          <div className="p-2.5 rounded bg-amber-950/30 border border-amber-600/40 text-[13px] text-amber-200">
            {latestRun.brief.advisory_disclaimer}
          </div>

          <div className="text-[13px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono">
            <span className="text-emerald-300 font-semibold">
              {latestRun.agent_name}
            </span>
            <span aria-hidden="true">·</span>
            <span>{latestRun.provider_label}</span>
            <span aria-hidden="true">·</span>
            {/* Provenance: say plainly whether an AI model ran, or only the rules engine. */}
            <span data-testid="run-provenance" className="font-sans font-semibold text-slate-300">{/\+ Deterministic Engine/.test(latestRun.provider_label) ? 'AI model + rules' : 'Rules engine · no AI model'}</span>
            <span aria-hidden="true">·</span>
            <span>{formatShortIso(latestRun.created_at)}</span>
          </div>

          {latestRun.brief.prompt_injection_warnings.length > 0 && (
            <div
              role="alert"
              className="p-2.5 rounded bg-red-950/40 border border-red-600/50 text-[13px] text-red-200 flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">
                  Prompt-Injection Pattern Quarantined
                </div>
                <div className="text-red-300/90 mt-0.5">
                  {latestRun.brief.prompt_injection_warnings.join('; ')}
                </div>
              </div>
            </div>
          )}

          {/* Narrative Summary */}
          <div className="p-3 rounded bg-slate-900/90 border border-slate-800 space-y-1">
            <div className="text-[13px] font-semibold text-slate-300">
              1. Case Reference & Synthesis
            </div>
            <div className="text-[13px] font-mono text-slate-400">
              {latestRun.brief.case_reference}
            </div>
            <div className="text-xs text-slate-200 leading-relaxed pt-1">
              <AgentText plain text={latestRun.brief.narrative_summary}/>
            </div>
          </div>

          {/* 2. Purpose & Checks Run */}
          <div className="space-y-1">
            <h3 className="text-[13px] font-semibold text-slate-300">
              2. Checks Run
            </h3>
            <ul className="space-y-1 text-[13px] text-slate-400 list-disc pl-4">
              {latestRun.brief.purpose_and_checks_run.map((chk) => (
                <li key={chk}>{chk}</li>
              ))}
            </ul>
          </div>

          {/* 3. Evidence-Tagged Findings */}
          <div className="space-y-2">
            <h3 className="text-[13px] font-semibold text-slate-300">
              3. Tagged Findings ({latestRun.brief.findings.length})
            </h3>
            <div className="space-y-2">
              {latestRun.brief.findings.map((f) => (
                <div
                  key={f.finding_id}
                  className="p-2.5 rounded bg-slate-900/80 border border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[13px] font-mono">
                    <span className="text-emerald-300 font-semibold">
                      {f.reason_code}
                    </span>
                    <span className="text-slate-300">
                      {f.evidence_tag} · {f.coverage_status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-200 leading-relaxed">
                    <AgentText plain text={f.summary}/>
                  </div>
                  <div className="text-[13px] font-mono text-slate-500">
                    Source: {f.source_ref} · {f.evidence_type}
                  </div>
                  {f.visual_record_disclaimer && (
                    <div className="p-1.5 rounded bg-amber-950/40 border border-amber-500/40 text-[13px] text-amber-200 font-medium">
                      {DATED_VISUAL_RECORD_DISCLAIMER}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 4 & 5. Missing Info + Innocent Explanations */}
          <div className="space-y-2 pt-1 border-t border-slate-800">
            <div>
              <h3 className="text-[13px] font-semibold text-slate-300">
                4. Conflicting or Missing Information
              </h3>
              <ul className="mt-1 space-y-1 text-[13px] text-slate-400 list-disc pl-4">
                {latestRun.brief.conflicting_or_missing_info.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-[13px] font-semibold text-slate-300">
                5. Innocent Explanations & False-Positive Checks
              </h3>
              <ul className="mt-1 space-y-1 text-[13px] text-slate-400 list-disc pl-4">
                {latestRun.brief.innocent_explanations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-[13px] font-semibold text-slate-300">
                6. What Would Resolve It
              </h3>
              <ul className="mt-1 space-y-1 text-[13px] text-slate-400 list-disc pl-4">
                {latestRun.brief.what_would_resolve.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="p-2.5 rounded bg-slate-900 border border-slate-800 space-y-1">
              <h3 className="text-[13px] font-semibold text-emerald-300">
                7. Advisory Next Human Step
              </h3>
              <div className="text-xs text-slate-200 leading-relaxed">
                {latestRun.brief.suggested_next_human_step}
              </div>
            </div>
            <div className="text-[13px] font-mono text-slate-500 break-words">
              8. Audit Refs: {latestRun.brief.audit_references.join(' · ')}
            </div>
          </div>

          {pendingCount > 0 && (
            <button
              type="button"
              onClick={onReviewApprovals}
              className="w-full py-2 px-3 rounded-md border border-emerald-500/40 bg-emerald-950/30 hover:bg-emerald-950/50 text-xs font-semibold text-emerald-200 transition-colors"
            >
              Review {pendingCount} Pending Human Approval
              {pendingCount === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
