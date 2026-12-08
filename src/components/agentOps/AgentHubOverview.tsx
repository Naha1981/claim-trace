// Agent Operations Hub overview (/ai-agents/hub, also /hub and /agent-operations):
// four numbers, what each agent is doing, the team, and what needs you.
import React from 'react';
import { STATUS_LABEL, type Overview } from './useAgentOps';
import { AgentIcon } from '../agents/AgentIcon';
import { AGENTS, agentFor } from '../../lib/agent/agentIdentity';

const PROGRESS: Record<string, number> = { queued: 0, running: 60, awaiting_approval: 30, completed: 100, blocked: 100, rejected: 100, failed: 100 };
const PILL: Record<string, string> = { queued: 'is-info', running: 'is-ok', awaiting_approval: 'is-warn', completed: 'is-ok', blocked: 'is-bad', rejected: 'is-bad', failed: 'is-bad' };

export function AgentHubOverview({ ov, busy, post, onNavigate }: {
  ov: Overview;
  busy: boolean;
  post: <T>(path: string, body: unknown) => Promise<T | null>;
  onNavigate: (path: string) => void;
}) {
  const [later, setLater] = React.useState<string[]>([]);
  const s = ov.summary.by_status;
  const ready = ov.agents.filter((a) => a.status === 'available').length;
  const tasks = [...ov.tasks].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 12);
  const waiting = ov.tasks.filter((t) => t.status === 'awaiting_approval' && !later.includes(t.id));
  const next = waiting[0];
  return (
    <div className="ct-hub" data-testid="agent-hub">
      <div className="ct-hub-main">
        <div className="ct-kpis">
          <div className="ct-card ct-kpi"><span>Running now</span><strong className="is-green">{s.running ?? 0}</strong></div>
          <div className="ct-card ct-kpi"><span>Needs your OK</span><strong className="is-amber">{ov.summary.awaiting_approval}</strong></div>
          <div className="ct-card ct-kpi"><span>Done</span><strong className="is-blue">{s.completed ?? 0}</strong></div>
          <div className="ct-card ct-kpi"><span>Agents ready</span><strong>{ready}</strong></div>
        </div>
        <section className="ct-card" aria-label="Agent activity">
          <div className="ct-card-head"><h2>Agent activity</h2><span className="ct-muted">Latest first</span></div>
          {tasks.length === 0 ? (
            <div className="ct-empty">
              <p>No agent has run yet in this workspace.</p>
              <button type="button" className="ct-btn ct-btn-primary" onClick={() => onNavigate('/ai-agents')}>Start a task</button>
            </div>
          ) : (
            <ul className="ct-activity">
              {tasks.map((t) => (
                <li key={t.id}>
                  <AgentIcon agent={agentFor(`${t.agent_name} ${t.title}`)} size={40} />
                  <div className="ct-activity-text"><strong>{t.agent_name}</strong><span>{t.title}</span></div>
                  <div className="ct-progress" role="progressbar" aria-label={`${t.agent_name} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={PROGRESS[t.status] ?? 0}>
                    <span style={{ width: `${PROGRESS[t.status] ?? 0}%` }} />
                  </div>
                  <span className={`ct-pill ${PILL[t.status] ?? ''}`}>{t.status === 'awaiting_approval' ? 'Needs you' : STATUS_LABEL[t.status] ?? t.status}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <aside className="ct-hub-side">
        <section className="ct-card" aria-label="The team">
          <h2>The team</h2>
          <ul className="ct-team-grid">
            {AGENTS.filter((a) => a.id !== 'browser' && a.id !== 'messages').map((a) => (
              <li key={a.id}><AgentIcon agent={a} size={44} /><span>{a.short}</span></li>
            ))}
          </ul>
        </section>
        <section className="ct-card" aria-label="Needs you">
          <h2>Needs you</h2>
          {next ? (
            <>
              <div className="ct-needs">
                <AgentIcon agent={agentFor(`${next.agent_name} ${next.title}`)} size={36} />
                <div><strong>{next.title}</strong><span>{next.agent_name}</span></div>
              </div>
              <div className="ct-btn-row">
                <button type="button" className="ct-btn ct-btn-outline" onClick={() => setLater((l) => [...l, next.id])}>Not yet</button>
                <button type="button" className="ct-btn ct-btn-primary" disabled={busy || !ov.can_approve}
                  title={ov.can_approve ? undefined : 'Your role cannot approve agent steps.'}
                  onClick={() => void post(`/tasks/${next.id}/approve`, { note: 'Approved from the Agent Operations Hub.' })}>Approve</button>
              </div>
              {waiting.length > 1 && <button type="button" className="ct-link" onClick={() => onNavigate('/ai-agents/approvals')}>See all {waiting.length}</button>}
            </>
          ) : (
            <p className="ct-muted">Nothing is waiting for you.</p>
          )}
        </section>
      </aside>
    </div>
  );
}
