import React from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { GovernanceReadiness } from './GovernanceReadiness';
import type { AuditLogRecord, RoleId } from '../lib/engine/types';

interface GuardrailItem {
  id: string;
  statute: string;
  title: string;
  detail: string;
  status: string;
}

interface ComplianceAuditViewProps {
  guardrails: GuardrailItem[];
  auditLog: AuditLogRecord[];
  activeRole: RoleId;
  onRefresh: () => Promise<void>;
}

// Step 12 (P-Audit): one calm page — readiness card, then a single collapsible
// "Platform safeguards & rules" card holding the locked cross-insurer note and the
// plain-English rule checks. The former regulatory-research panel (and its inner
// scrolling rule catalogue) is removed completely. Props stay for App wiring; the
// audit table itself lives in the v2 lead above (this page is the casework under it).
export const ComplianceAuditView: React.FC<ComplianceAuditViewProps> = ({ guardrails: guardrailsProp }) => {
  // The signed-out shell carries no guardrails; render the empty state, never crash on it.
  const guardrails = guardrailsProp ?? [];
  return (
  <div className="space-y-6">
    <div className="border-b border-slate-800 pb-4">
      <h2 className="font-display text-2xl font-bold text-white tracking-tight">
        Controls, connectors and review history
      </h2>
      <p className="text-sm text-slate-400 mt-1.5">
        Recorded sample controls and action receipts. Legal references guide review; this is not compliance certification.
      </p>
    </div>

    <GovernanceReadiness />

    <details className="rounded-md bg-[#131C31] border border-slate-800 overflow-hidden">
      <summary className="cursor-pointer p-4 flex items-center justify-between gap-3 list-none [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-400" />
          <span className="font-display text-base font-semibold text-white">Platform safeguards &amp; rules</span>
        </span>
        <span className="text-xs text-slate-400 shrink-0">Sample rules · open a row for detail</span>
      </summary>

      <div className="px-4 pb-2">
        <div className="rounded-md bg-slate-900/90 border border-amber-600/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-white">
                Cross-insurer matching is locked
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Off. No matching between insurers is possible here, and records from different insurers are never joined together.
              </p>
              <details className="text-xs text-slate-400 mt-1">
                <summary className="cursor-pointer hover:text-slate-200">Why it stays off</summary>
                <p className="mt-1">Matching records between insurers would need written authorisation, a data-sharing agreement, legal review and security testing first. None of that is in place, and no authority is recorded.</p>
              </details>
            </div>
          </div>
          <span className="px-3 py-1 rounded border border-amber-500/40 bg-amber-950/40 text-amber-300 font-mono text-xs font-semibold whitespace-nowrap shrink-0">
            LOCKED · NOT AUTHORISED
          </span>
        </div>
      </div>

      <h3 className="px-4 pt-2 pb-1 text-sm font-semibold text-white">Rule checks ({guardrails.length})</h3>
      {guardrails.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-slate-400">No rule checks recorded.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px bg-slate-800">
          {guardrails.map((g) => (
            <details key={g.id} className="group p-3 bg-[#131C31]">
              <summary className="flex cursor-pointer items-center justify-between gap-3 list-none [&::-webkit-details-marker]:hidden">
                <span className="text-sm font-semibold text-white min-w-0">{g.title}</span>
                <span className="text-xs text-slate-400 shrink-0 tabular-nums">{g.id} · {g.statute}</span>
              </summary>
              <p className="text-xs text-slate-400 leading-relaxed">{g.detail}</p>
            </details>
          ))}
        </div>
      )}
    </details>
  </div>

  );
};
