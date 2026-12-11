// Data layer for the Agent Operations Hub (one overview call, one action helper).
import React from 'react';
import type { AgentTask, ApprovalMode, TaskSummary, ToolId, ToolSpec } from '../../lib/agent/taskContract';
import type { CustomBot, CustomBotSpec } from '../../lib/agent/customBots';
import type { RoleId } from '../../lib/engine/types';
import { apiFetch } from '../../utils/format';
import { safeErrorText } from '../../lib/friendlyError';

export const AO_BASE = '/api/v1/agent-ops';

export interface AgentEntry {
  agent_id: string; agent_kind: string; agent_name: string; tools: ToolId[]; approval_mode: ApprovalMode; roles_allowed: string[];
  status: 'available' | 'planned' | 'not_connected' | 'sign_in_required' | 'draft' | 'paused';
  summary: string; backed_by: string; queue: string; runnable: boolean; area: 'workforce' | 'research' | 'execution'; bot?: CustomBot; cadence?: string;
}
export interface HubAudit { seq: number; at: string; actor: string; action: string; ref: string; hash: string }
export interface Overview {
  actor_role: RoleId; actor_id: string; can_build_bots: boolean; can_approve: boolean;
  agents: AgentEntry[]; tasks: AgentTask[]; summary: TaskSummary; claims: Array<{ claim_id: string; label: string }>;
  connections: { osint_worker: string; document_worker: string; public_research: string; model_mode: string };
  audit: { tasks_verified: boolean; hub_verified: boolean; hub: HubAudit[] };
  tool_catalog: ToolSpec[]; templates: Array<{ key: string; spec: CustomBotSpec }>;
}

export function useAgentOps(role: RoleId) {
  const [ov, setOv] = React.useState<Overview | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(async () => {
    try { setOv(await apiFetch<Overview>(`${AO_BASE}/overview`, role)); setError(''); }
    catch (e) { setError(safeErrorText(e, 'Agent operations are unavailable.')); }
  }, [role]);
  React.useEffect(() => { setOv(null); void load(); }, [load]);
  /** POST, then refresh the overview. Returns the parsed body, or null on error (shown in `error`). */
  const post = React.useCallback(async <T,>(path: string, body: unknown): Promise<T | null> => {
    setBusy(true);
    try {
      const out = await apiFetch<T>(`${AO_BASE}${path}`, role, { method: 'POST', body: JSON.stringify(body) });
      setError(''); await load(); return out;
    } catch (e) { setError(safeErrorText(e, 'That did not run. Nothing was changed. Try again.')); return null; }
    finally { setBusy(false); }
  }, [role, load]);
  return { ov, error, busy, load, post, setError };
}

export const STATUS_LABEL: Record<string, string> = {
  queued: 'Queued', running: 'Running', awaiting_approval: 'Needs approval', completed: 'Done', blocked: 'Blocked', rejected: 'Rejected', failed: 'Failed',
  available: 'Available', planned: 'Planned', not_connected: 'Not connected', sign_in_required: 'Sign-in needed', draft: 'Draft', paused: 'Paused', active: 'Active',
};
const TONE: Record<string, string> = {
  completed: 'ok', available: 'ok', active: 'ok', awaiting_approval: 'warn', queued: 'info', running: 'info', draft: 'info',
  blocked: 'bad', failed: 'bad', rejected: 'bad', not_connected: 'warn', sign_in_required: 'warn', planned: '', paused: '',
};
export function Chip({ status, label }: { status: string; label?: string }) {
  return <span className={`ao-chip ${TONE[status] ?? ''}`} data-status={status}>{label ?? STATUS_LABEL[status] ?? status}</span>;
}
export const KIND_LABEL: Record<string, string> = {
  claims_role: 'Claims role', specialist: 'Specialist', custom_bot: 'Your bot', research: 'Research', osint_worker: 'OSINT worker', document_worker: 'Document worker', browser: 'Browser agent', scheduler: 'Scheduled job',
};
export const QUEUE_LABEL: Record<string, string> = { interactive: 'Interactive', background: 'Background', scheduled: 'Scheduled', remote_worker: 'Remote worker' };
export const when = (iso: string) => (iso ? iso.replace('T', ' ').slice(0, 16) : '—');
