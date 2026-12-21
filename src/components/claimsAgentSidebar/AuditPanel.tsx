// Audit tab: the claim's audit trail and the linked evidence vault custody.
import React from 'react';
import { History, ShieldCheck } from 'lucide-react';
import type { AuditLogRecord } from '../../lib/engine/types';
import { ROLE_LABELS, shortHash } from '../../utils/format';
import { QueueControls, type useQueueView } from '../QueueControls';
import type { ClaimAgentContextPayload } from '../ClaimsAgentSidebar';
import { formatShortIso } from './format';

export function AuditPanel({ claimId, auditTrail, trailQueue, context }: {
  claimId: string;
  auditTrail: AuditLogRecord[];
  trailQueue: ReturnType<typeof useQueueView<AuditLogRecord>>;
  context: ClaimAgentContextPayload | null;
}) {
  return (
    <div className="space-y-2.5" data-testid="agent-audit-panel">
      <div className="flex items-center justify-between text-[13px] text-slate-400">
        <span className="flex items-center gap-1.5 font-semibold text-slate-300">
          <History className="w-3.5 h-3.5 text-emerald-400" />
          <span>Claim Audit Trail ({claimId})</span>
        </span>
        <span className="font-mono tabular-nums">
          {auditTrail.length} events
        </span>
      </div>

      {auditTrail.length === 0 ? (
        <div className="p-3 rounded bg-slate-900/70 border border-slate-800 text-xs text-slate-400">
          No agent or claim audit events recorded for {claimId} yet.
        </div>
      ) : (
        <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
          <QueueControls label="Claim audit trail" queue={trailQueue}/>{trailQueue.rows.map((log) => (
            <div
              key={log.audit_id}
              className="p-2.5 rounded bg-slate-900/80 border border-slate-800 text-[13px] space-y-1"
            >
              <div className="flex items-center justify-between gap-2 font-mono">
                <span className="text-emerald-300 font-semibold">
                  {log.action}
                </span>
                <span className="text-slate-500">
                  {shortHash(log.audit_id)}
                </span>
              </div>
              <div className="text-slate-300">
                Actor: {ROLE_LABELS[log.actor_role] ?? String(log.actor_role).replace(/_/g, ' ')} ({log.actor_id}) · Object:{' '}
                <span className="font-mono">{log.object_id}</span>
              </div>
              <div className="text-[13px] font-mono text-slate-500">
                {formatShortIso(log.created_at)}
              </div>
            </div>
          ))}
        </div>
      )}

      {context && context.related_evidence.length > 0 && (
        <div className="pt-2 border-t border-slate-800 space-y-1.5">
          <div className="text-[13px] font-semibold text-slate-300 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Linked evidence ({context.related_evidence.length})</span>
          </div>
          {context.related_evidence.map((ev) => (
            <div
              key={ev.evidence_id}
              className="p-2 rounded bg-slate-900/60 border border-slate-800 text-[13px] space-y-0.5"
            >
              <div className="flex items-center justify-between font-mono text-[13px]">
                <span className="text-emerald-300">{ev.evidence_id}</span>
                <span className="text-slate-400">{ev.evidence_tag}</span>
              </div>
              <div className="text-slate-200 font-medium">{ev.title}</div>
              <div className="font-mono text-[13px] text-slate-500">
                Chain: {shortHash(ev.chain_hash)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
