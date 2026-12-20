// My agents → All agents: every agent as a uniform card. Each card says who
// approves; read-only agents run freely, everything else asks a person first.
import React from 'react';
import { Chip, KIND_LABEL, type Overview } from './useAgentOps';
import { plainText } from '../../lib/plainLabels';
import { useDataMode } from '../../lib/uiSettings';

export function AgentRoster({ ov, onRun }: { ov: Overview; onRun: (agentId: string) => void }) {
  const [kind, setKind] = React.useState('all');
  const [all, setAll] = React.useState(false);
  const dataMode = useDataMode();
  const agents = ov.agents;
  const filtered = kind === 'all' ? agents : agents.filter((a) => a.agent_kind === kind);
  const shown = all ? filtered : filtered.slice(0, 6);
  const kinds = [...new Set(agents.map((a) => a.agent_kind))];
  return (
    <section aria-label="All agents" className="ao-roster">
      <div className="ao-roster-head">
        <h2>All agents</h2>
        <select aria-label="Filter agents" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="all">All types ({agents.length})</option>
          {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k] ?? k}</option>)}
        </select>
      </div>
      <ul className="ao-card-grid" data-testid="ao-roster">
        {shown.map((a) => {
          const readOnly = a.tools.length > 0 && a.approval_mode === 'auto_read_only';
          const canRun = a.runnable && a.roles_allowed.includes(ov.actor_role);
          return (
            <li key={a.agent_id} className="ao-agent-card">
              <div className="ao-agent-top">
                <span className="ao-agent-kind">{KIND_LABEL[a.agent_kind] ?? a.agent_kind}</span>
                <Chip status={a.status} />
              </div>
              <strong>{plainText(a.agent_name)}</strong>
              <p>{plainText(a.summary)}</p>
              {dataMode === 'synthetic' && <span className="gl-pill is-grey">Advisory only · Simulated</span>}
              <div className="ao-agent-foot">
                <span className={`ao-approve${readOnly ? ' is-read' : ''}`}>{readOnly ? 'Read-only' : 'You approve'}</span>
                {canRun ? <button type="button" className="ao-btn ghost" onClick={() => onRun(a.agent_id)}>Run</button> : null}
              </div>
            </li>
          );
        })}
      </ul>
      {filtered.length > shown.length && <button type="button" className="ct-btn ct-btn-secondary ao-show-all" onClick={() => setAll(true)}>Show all {filtered.length}</button>}
    </section>
  );
}
