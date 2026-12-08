// Workforce: every agent in one roster, plus the guided task picker.
import React from 'react';
import { Chip, KIND_LABEL, type Overview } from './useAgentOps';

const WorkforceTabs = React.lazy(() => import('../WorkforceTabs').then((m) => ({ default: m.WorkforceTabs })));
const Loading = <div className="p-6 text-sm" role="status">Loading...</div>;

export function WorkforcePanel({ ov, activeRole, onRecorded, onRun }: { ov: Overview | null; activeRole: string; onRecorded: () => void; onRun: (agentId: string) => void }) {
  const [kind, setKind] = React.useState('all');
  const agents = (ov?.agents ?? []).filter((a) => a.area === 'workforce' || a.area === 'research' || a.agent_kind === 'browser');
  const shown = kind === 'all' ? agents : agents.filter((a) => a.agent_kind === kind);
  const kinds = [...new Set(agents.map((a) => a.agent_kind))];
  const available = agents.filter((a) => a.status === 'available').length;
  return (
    <div className="ao">
      {ov && (
        <div className="ao-kpis" aria-label="Workforce summary">
          <div className="ao-kpi"><span>Agents available</span><strong data-testid="ao-kpi-available">{available}</strong></div>
          <div className="ao-kpi"><span>Your bots</span><strong>{agents.filter((a) => a.agent_kind === 'custom_bot').length}</strong></div>
          <div className="ao-kpi"><span>Need approval</span><strong>{ov.summary.awaiting_approval}</strong></div>
          <div className="ao-kpi"><span>Need connection</span><strong>{agents.filter((a) => a.status === 'not_connected' || a.status === 'sign_in_required').length}</strong></div>
        </div>
      )}
      <React.Suspense fallback={Loading}><WorkforceTabs activeRole={activeRole} onRecorded={onRecorded} /></React.Suspense>
      {ov && (
        <section className="ao-card" aria-label="All agents">
          <div className="ao-actions" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>All agents</h3>
            <select aria-label="Filter agents" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="all">All types ({agents.length})</option>
              {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k] ?? k}</option>)}
            </select>
          </div>
          <div className="ao-scroll">
            <table className="ao-table" data-testid="ao-roster">
              <thead><tr><th>Agent</th><th>Type</th><th>Status</th><th>Approval</th><th /></tr></thead>
              <tbody>{shown.map((a) => (
                <tr key={a.agent_id}>
                  <td><strong>{a.agent_name}</strong><div className="ao-muted">{a.summary}</div></td>
                  <td>{KIND_LABEL[a.agent_kind] ?? a.agent_kind}</td>
                  <td><Chip status={a.status} /></td>
                  <td className="ao-muted">{a.tools.length ? (a.approval_mode === 'auto_read_only' ? 'Read-only runs freely' : 'Asks every time') : '—'}</td>
                  <td>{a.runnable && a.roles_allowed.includes(ov.actor_role) ? <button className="ao-btn ghost" onClick={() => onRun(a.agent_id)}>Run</button> : null}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
