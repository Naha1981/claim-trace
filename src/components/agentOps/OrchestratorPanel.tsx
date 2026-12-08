// Orchestrator: route a request to any runnable agent, watch the queue, and
// open any task's full contract. Team chat sits alongside as a second view.
import React from 'react';
import type { AgentTask, InputSpec } from '../../lib/agent/taskContract';
import { Chip, QUEUE_LABEL, when, type Overview } from './useAgentOps';
import { TaskDetail } from './TaskDetail';

const WorkforceTabs = React.lazy(() => import('../WorkforceTabs').then((m) => ({ default: m.WorkforceTabs })));

export function OrchestratorPanel({ ov, busy, post, view, onView, preselect, activeRole, onRecorded }: {
  ov: Overview; busy: boolean; post: <T>(path: string, body: unknown) => Promise<T | null>;
  view: 'tasks' | 'chat'; onView: (v: 'tasks' | 'chat') => void; preselect: string; activeRole: string; onRecorded: () => void;
}) {
  const runnable = ov.agents.filter((a) => a.runnable && a.roles_allowed.includes(ov.actor_role));
  const [agentId, setAgentId] = React.useState(preselect || runnable[0]?.agent_id || '');
  React.useEffect(() => { if (preselect) setAgentId(preselect); }, [preselect]);
  const agent = runnable.find((a) => a.agent_id === agentId);
  const specs: Record<string, InputSpec> = {};
  for (const t of agent?.tools ?? []) Object.assign(specs, ov.tool_catalog.find((c) => c.id === t)?.inputs ?? {});
  const [inputs, setInputs] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    const init: Record<string, string> = {};
    for (const [k, s] of Object.entries(specs)) init[k] = k === 'case_ref' ? ov.claims[0]?.claim_id ?? '' : s.options?.[0] ?? '';
    setInputs(init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);
  const [selected, setSelected] = React.useState<string>('');
  const [filter, setFilter] = React.useState<'all' | 'awaiting_approval' | 'active' | 'done'>('all');
  const tasks = ov.tasks.filter((t) => filter === 'all' || (filter === 'awaiting_approval' ? t.status === 'awaiting_approval' : filter === 'active' ? ['queued', 'running'].includes(t.status) : ['completed', 'blocked', 'rejected', 'failed'].includes(t.status)));
  const current = ov.tasks.find((t) => t.id === selected);
  const dispatch = async () => {
    const body = Object.fromEntries(Object.entries(inputs).filter(([, v]) => v.trim() !== ''));
    const out = await post<{ task: AgentTask }>('/tasks', { agent_id: agentId, inputs: body });
    if (out) setSelected(out.task.id);
  };
  const decide = (type: 'approve' | 'reject') => (note: string) => { if (current) void post(`/tasks/${current.id}/${type}`, { note }); };

  return (
    <div className="ao">
      <div className="ao-sub-seg" role="group" aria-label="Orchestrator view">
        <button aria-pressed={view === 'tasks'} onClick={() => onView('tasks')}>Tasks</button>
        <button aria-pressed={view === 'chat'} onClick={() => onView('chat')}>Team chat</button>
      </div>
      {view === 'chat' ? (
        <React.Suspense fallback={<div role="status">Loading...</div>}><WorkforceTabs activeRole={activeRole} onRecorded={onRecorded} initialTab="chat" focused /></React.Suspense>
      ) : (
        <>
          <section className="ao-card" aria-label="Start a task">
            <h3>Start a task</h3>
            <p className="ao-sub">Choose an agent and what it should look at. Read-only checks run now; anything else waits for approval.</p>
            {runnable.length === 0 ? <p className="ao-muted">Your role has no agents to run.</p> : (
              <div className="ao-form">
                <label className="full">Agent<select value={agentId} onChange={(e) => setAgentId(e.target.value)} data-testid="ao-agent">
                  {runnable.map((a) => <option key={a.agent_id} value={a.agent_id}>{a.agent_name}</option>)}
                </select></label>
                {Object.entries(specs).map(([k, s]) => (
                  <label key={k} className={k === 'question' || k === 'reason' ? 'full' : ''}>{s.label}{s.required ? '' : ' (optional)'}
                    {k === 'case_ref' ? (
                      <select value={inputs[k] ?? ''} onChange={(e) => setInputs({ ...inputs, [k]: e.target.value })} data-testid="ao-input-case_ref">{ov.claims.map((c) => <option key={c.claim_id} value={c.claim_id}>{c.label}</option>)}</select>
                    ) : s.options ? (
                      <select value={inputs[k] ?? ''} onChange={(e) => setInputs({ ...inputs, [k]: e.target.value })} data-testid={`ao-input-${k}`}>{s.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>
                    ) : (
                      <input value={inputs[k] ?? ''} maxLength={s.max} onChange={(e) => setInputs({ ...inputs, [k]: e.target.value })} data-testid={`ao-input-${k}`} />
                    )}
                  </label>
                ))}
                <div className="full ao-actions">
                  <button className="ao-btn" disabled={busy || !agent} onClick={dispatch} data-testid="ao-dispatch">Run task</button>
                  {agent && <span className="ao-muted">{agent.tools.map((t) => ov.tool_catalog.find((c) => c.id === t)?.label).join(' + ')} · {QUEUE_LABEL[agent.queue] ?? agent.queue}</span>}
                </div>
              </div>
            )}
          </section>

          <div className="ao-grid2">
            <section className="ao-card" aria-label="Task queue">
              <div className="ao-actions" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <h3 style={{ margin: 0 }}>Queue</h3>
                <select aria-label="Filter tasks" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
                  <option value="all">All ({ov.tasks.length})</option><option value="awaiting_approval">Needs approval ({ov.summary.awaiting_approval})</option>
                  <option value="active">Queued or running</option><option value="done">Finished</option>
                </select>
              </div>
              {tasks.length === 0 ? <p className="ao-muted" style={{ margin: 0 }}>No tasks yet.</p> : (
                <div className="ao-scroll"><table className="ao-table" data-testid="ao-queue">
                  <thead><tr><th>Task</th><th>Status</th><th>Updated</th></tr></thead>
                  <tbody>{tasks.slice(0, 40).map((t) => (
                    <tr key={t.id} className="ao-row" aria-selected={t.id === selected} tabIndex={0} onClick={() => setSelected(t.id)} onKeyDown={(e) => { if (e.key === 'Enter') setSelected(t.id); }}>
                      <td><strong>{t.title}</strong><div className="ao-muted">{t.agent_name} · {QUEUE_LABEL[t.queue]}</div></td>
                      <td><Chip status={t.status} /></td>
                      <td className="ao-muted">{when(t.updated_at)}</td>
                    </tr>
                  ))}</tbody>
                </table></div>
              )}
            </section>
            {current ? <TaskDetail task={current} canApprove={ov.can_approve} busy={busy} onApprove={decide('approve')} onReject={decide('reject')} />
              : <section className="ao-card"><h3>Task details</h3><p className="ao-sub" style={{ margin: 0 }}>Select a task to see its inputs, result, evidence and audit trail.</p></section>}
          </div>
        </>
      )}
    </div>
  );
}
