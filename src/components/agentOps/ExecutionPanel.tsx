// Execution centre: queue load, scheduled jobs, browser runs and the
// browser agent tool. The browser agent never submits a form.
import React from 'react';
import { QUEUES } from '../../lib/agent/taskContract';
import { Chip, QUEUE_LABEL, when, type Overview } from './useAgentOps';

export function ExecutionPanel({ ov, onRun }: { ov: Overview; onRun: (agentId: string) => void }) {
  const jobs = ov.agents.filter((a) => a.agent_kind === 'scheduler');
  const browserRuns = ov.tasks.filter((t) => t.tools.includes('browser_fill'));
  return (
    <div className="ao">
      <div className="ao-kpis" aria-label="Queues">
        {QUEUES.map((q) => {
          const n = q === 'scheduled' ? jobs.length : ov.summary.by_queue[q];
          return <div key={q} className="ao-kpi"><span>{QUEUE_LABEL[q]}{q === 'scheduled' ? ' jobs' : ' tasks'}</span><strong data-testid={`ao-queue-${q}`}>{n}</strong></div>;
        })}
      </div>
      <div className="ao-grid2">
        <section className="ao-card" aria-label="Browser runs">
          <div className="ao-actions" style={{ justifyContent: 'space-between' }}>
            <h3 style={{ margin: 0 }}>Browser runs</h3>
            {ov.agents.some((a) => a.agent_id === 'browser_agent' && a.roles_allowed.includes(ov.actor_role)) && <button className="ao-btn ghost" onClick={() => onRun('browser_agent')}>New browser task</button>}
          </div>
          <p className="ao-sub" style={{ marginTop: 6 }}>Fills the form, captures it and stops. A person presses submit, never the agent.</p>
          {browserRuns.length === 0 ? <p className="ao-muted" style={{ margin: 0 }}>No browser runs yet.</p> : (
            <ul className="ao-list">{browserRuns.slice(0, 10).map((t) => <li key={t.id}><span>{t.title}</span><Chip status={t.status} /></li>)}</ul>
          )}
        </section>
        <section className="ao-card" aria-label="Scheduled jobs">
          <h3>Scheduled jobs</h3>
          <p className="ao-sub">Jobs prepare drafts only. Nothing sends, holds or books by itself.</p>
          <ul className="ao-list" data-testid="ao-jobs">{jobs.map((j) => <li key={j.agent_id}><span>{j.agent_name}</span><span className="ao-chip">{j.cadence}</span></li>)}</ul>
        </section>
      </div>
      <p className="ao-muted" style={{ margin: 0 }}>Last task update: {when(ov.tasks[0]?.updated_at ?? '')}</p>
      <section className="ao-card" aria-label="Live browser and computer runtime">
        <div className="ao-actions" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ margin: 0 }}>Live browser & computer</h3>
            <p className="ao-sub" style={{ marginTop: 5 }}>Use the insurer-owned OpenMausBot runtime, its configured computer, browser and approved tools.</p>
          </div>
          <button type="button" className="ao-btn" onClick={() => window.location.assign('/ai-agents/openmausbot')}>Open connected runtime</button>
        </div>
        <p className="ao-muted" style={{ margin: '10px 0 0' }}>This panel does not imitate a browser or computer session. It shows live runtime details on the Connected runtime page.</p>
      </section>
    </div>
  );
}
