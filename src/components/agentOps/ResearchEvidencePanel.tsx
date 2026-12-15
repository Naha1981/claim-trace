// Research & evidence: connection state of every research source, the tasks
// they produced (OSINT worker searches arrive here through the same contract)
// and every evidence reference those tasks hold.
import React from 'react';
import { Chip, when, type Overview } from './useAgentOps';
import { TaskDetail } from './TaskDetail';
import { ShownIf } from '../../lib/practiceScreens';

export function ResearchEvidencePanel({ ov, busy, onNavigate, onRun }: { ov: Overview; busy: boolean; onNavigate: (p: string) => void; onRun: (agentId: string) => void }) {
  const sources = ov.agents.filter((a) => a.area === 'research');
  const research = ov.tasks.filter((t) => ['research', 'osint_worker', 'document_worker'].includes(t.agent_kind));
  const refs = ov.tasks.flatMap((t) => t.evidence_refs.map((r) => ({ ...r, task: t }))).slice(0, 30);
  const [selected, setSelected] = React.useState('');
  const current = research.find((t) => t.id === selected);
  const link: Record<string, [string, string]> = { osint_worker: ['/claim-intelligence', 'Open Claim Intelligence'], document_worker: ['/ai-agents/team', 'Open documents'], public_research: ['/forensic-desk', 'Open Forensic Desk'] };
  return (
    <div className="ao">
      <div className="ao-grid3" aria-label="Research sources">
        {sources.map((s) => (
          <section key={s.agent_id} className="ao-card" data-testid={`ao-source-${s.agent_id}`}>
            <div className="ao-actions" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>{s.agent_name}</h3><Chip status={s.status} /></div>
            <p className="ao-sub" style={{ marginTop: 6 }}>{s.summary}</p>
            <div className="ao-actions">
              {s.runnable && s.roles_allowed.includes(ov.actor_role) && <button className="ao-btn ghost" onClick={() => onRun(s.agent_id)}>New request</button>}
              {link[s.agent_id] && <ShownIf route={link[s.agent_id][0]}><button className="ao-btn ghost" onClick={() => onNavigate(link[s.agent_id][0])}>{link[s.agent_id][1]}</button></ShownIf>}
            </div>
          </section>
        ))}
      </div>
      <div className="ao-grid2">
        <section className="ao-card" aria-label="Research tasks">
          <h3>Research tasks</h3>
          <p className="ao-sub">OSINT searches appear here once Claim Intelligence approves them. Identifier values stay there.</p>
          {research.length === 0 ? <p className="ao-muted" style={{ margin: 0 }}>No research tasks yet.</p> : (
            <div className="ao-scroll"><table className="ao-table" data-testid="ao-research-tasks">
              <thead><tr><th>Task</th><th>Status</th><th>Updated</th></tr></thead>
              <tbody>{research.slice(0, 30).map((t) => (
                <tr key={t.id} className="ao-row" aria-selected={t.id === selected} tabIndex={0} onClick={() => setSelected(t.id)} onKeyDown={(e) => { if (e.key === 'Enter') setSelected(t.id); }}>
                  <td><strong>{t.title}</strong><div className="ao-muted">{t.agent_name}</div></td><td><Chip status={t.status} /></td><td className="ao-muted">{when(t.updated_at)}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
        {current ? <TaskDetail task={current} canApprove={false} busy={busy} /> : (
          <section className="ao-card" aria-label="Evidence references">
            <h3>Evidence references</h3>
            <p className="ao-sub">Every reference recorded by an agent task, newest first.</p>
            {refs.length === 0 ? <p className="ao-muted" style={{ margin: 0 }}>None yet.</p> : (
              <ul className="ao-list" data-testid="ao-evidence-refs">{refs.map((r, i) => (
                <li key={i}><span className="ao-mono">{r.kind === 'source_url' ? <a href={r.ref} target="_blank" rel="noreferrer">{r.ref}</a> : r.ref}</span><span className="ao-muted">{r.kind} · {r.task.id}</span></li>
              ))}</ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
