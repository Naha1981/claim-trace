// Approval & audit: everything waiting for a person, the bot change log and
// a live check of every hash chain. Agent activity (claim runs) sits below.
import React from 'react';
import { Chip, when, type Overview } from './useAgentOps';
import { TaskDetail } from './TaskDetail';
import { AiOperationsView } from '../AiOperationsView';

export function ApprovalsPanel({ ov, busy, post, ops }: {
  ov: Overview; busy: boolean; post: <T>(path: string, body: unknown) => Promise<T | null>;
  ops: React.ComponentProps<typeof AiOperationsView>;
}) {
  const pending = ov.tasks.filter((t) => t.status === 'awaiting_approval');
  const decided = ov.tasks.filter((t) => t.approval.decided_at).slice(0, 10);
  const [selected, setSelected] = React.useState('');
  const current = pending.find((t) => t.id === selected) ?? pending[0];
  return (
    <div className="ao">
      <div className="ao-kpis" aria-label="Approvals summary">
        <div className="ao-kpi"><span>Waiting for a person</span><strong data-testid="ao-pending">{pending.length}</strong></div>
        <div className="ao-kpi"><span>Decided</span><strong>{ov.tasks.filter((t) => t.approval.decided_at).length}</strong></div>
        <div className="ao-kpi"><span>Task audit chains</span><strong><Chip status={ov.audit.tasks_verified ? 'completed' : 'failed'} label={ov.audit.tasks_verified ? 'Verified' : 'Broken'} /></strong></div>
        <div className="ao-kpi"><span>Bot change log</span><strong><Chip status={ov.audit.hub_verified ? 'completed' : 'failed'} label={ov.audit.hub_verified ? 'Verified' : 'Broken'} /></strong></div>
      </div>
      <div className="ao-grid2">
        <section className="ao-card" aria-label="Waiting for approval">
          <h3>Waiting for approval</h3>
          {!ov.can_approve && <p className="ao-sub">Your role can see approvals but not decide them.</p>}
          {pending.length === 0 ? <p className="ao-muted" style={{ margin: 0 }}>Nothing is waiting.</p> : (
            <ul className="ao-list" data-testid="ao-pending-list">{pending.map((t) => (
              <li key={t.id}><button className="ao-btn ghost" style={{ justifyContent: 'flex-start', flex: 1, textAlign: 'left' }} onClick={() => setSelected(t.id)}>{t.title}</button>{t.approval.four_eyes && <span className="ao-chip warn">Four-eyes</span>}</li>
            ))}</ul>
          )}
          {decided.length > 0 && (
            <details style={{ marginTop: 12 }}><summary>Recent decisions</summary>
              <ul className="ao-list" style={{ marginTop: 8 }}>{decided.map((t) => <li key={t.id}><span>{t.title} · {t.approval.decided_by}</span><Chip status={t.approval.state === 'approved' ? 'completed' : 'rejected'} label={t.approval.state} /></li>)}</ul>
            </details>
          )}
        </section>
        {current ? <TaskDetail task={current} canApprove={ov.can_approve} busy={busy} onApprove={(note) => post(`/tasks/${current.id}/approve`, { note })} onReject={(note) => post(`/tasks/${current.id}/reject`, { note })} />
          : (
            <section className="ao-card" aria-label="Bot change log">
              <h3>Bot change log</h3>
              {ov.audit.hub.length === 0 ? <p className="ao-muted" style={{ margin: 0 }}>No bot changes yet.</p> : (
                <ul className="ao-list" data-testid="ao-hub-audit">{ov.audit.hub.slice().reverse().map((e) => <li key={e.seq}><span>{e.action.replace('.', ' ')} · {e.ref} · {e.actor}</span><span className="ao-mono">{when(e.at)} · {e.hash.slice(0, 10)}</span></li>)}</ul>
              )}
            </section>
          )}
      </div>
      <details className="ao-card"><summary><strong>Claim agent activity</strong></summary><div style={{ marginTop: 12 }}><AiOperationsView {...ops} /></div></details>
    </div>
  );
}
