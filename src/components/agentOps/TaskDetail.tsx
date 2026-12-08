// One task, every contract field: inputs, permissions, tools, queue, status,
// result, evidence refs, approval and the hash-chained audit trail.
import React from 'react';
import type { AgentTask } from '../../lib/agent/taskContract';
import { Chip, QUEUE_LABEL, when } from './useAgentOps';

const PROVENANCE: Record<string, string> = { rules: 'Rules engine', public_source: 'Public source (unverified)', remote_worker: 'Remote worker', sample: 'Sample / placeholder' };

export function TaskDetail({ task, canApprove, busy, onApprove, onReject }: {
  task: AgentTask; canApprove: boolean; busy: boolean;
  onApprove?: (note: string) => void; onReject?: (note: string) => void;
}) {
  const [note, setNote] = React.useState('');
  const projected = task.agent_kind === 'osint_worker' && task.id.startsWith('osint-');
  return (
    <section className="ao-card ao-detail" aria-label={`Task ${task.id}`} data-testid="ao-task-detail">
      <div className="ao-actions" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>{task.title}</h3>
        <Chip status={task.status} />
      </div>
      <dl>
        <dt>Task</dt><dd className="ao-mono">{task.id}</dd>
        <dt>Agent</dt><dd>{task.agent_name}</dd>
        <dt>Inputs</dt><dd>{Object.entries(task.inputs).map(([k, v]) => `${k}: ${v}`).join(' · ') || '—'}</dd>
        <dt>Tools</dt><dd>{task.tools.join(', ')}</dd>
        <dt>Queue</dt><dd>{QUEUE_LABEL[task.queue] ?? task.queue}</dd>
        <dt>Permissions</dt><dd>{task.permissions.data_class} data · {task.permissions.approval_mode === 'auto_read_only' ? 'read-only runs freely' : 'asks every time'}</dd>
        <dt>Approval</dt><dd>{task.approval.required ? `${task.approval.state}${task.approval.four_eyes ? ' · four-eyes' : ''}${task.approval.decided_by ? ` · ${task.approval.decided_by}` : ''}` : 'Not needed'}</dd>
        {task.status_reason && <><dt>Reason</dt><dd>{task.status_reason}</dd></>}
      </dl>
      {task.status === 'awaiting_approval' && (
        <div className="ao-note">
          <p style={{ margin: '0 0 8px' }}>{task.approval.reason}</p>
          {projected ? <p className="ao-muted" style={{ margin: 0 }}>Approve OSINT identifiers in Claim Intelligence.</p>
            : canApprove ? (
              <div className="ao-actions">
                <input aria-label="Approval note" placeholder="Note (required to reject)" value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
                <button className="ao-btn" disabled={busy} onClick={() => onApprove?.(note)} data-testid="ao-approve">Approve</button>
                <button className="ao-btn ghost" disabled={busy || note.trim().length < 5} onClick={() => onReject?.(note)} data-testid="ao-reject">Reject</button>
              </div>
            ) : <p className="ao-muted" style={{ margin: 0 }}>Approvers: {task.approval.approvers.map((r) => r.replace(/_/g, ' ')).join(', ')}.</p>}
        </div>
      )}
      {task.result && (
        <div>
          <p style={{ margin: '0 0 6px' }}><strong>{task.result.summary}</strong></p>
          <p className="ao-muted" style={{ margin: '0 0 8px' }}>Source: {PROVENANCE[task.result.provenance] ?? task.result.provenance}</p>
          {task.result.findings.length > 0 && <ul className="ao-list">{task.result.findings.slice(0, 8).map((f, i) => <li key={i}><span>{f.summary}</span><span className="ao-chip">{f.evidence_class}</span></li>)}</ul>}
          {task.result.steps && <><p className="ao-muted" style={{ margin: '10px 0 4px' }}>Browser steps</p><ol className="ao-steps" data-testid="ao-steps">{task.result.steps.map((s, i) => <li key={i}><span>{s.action.replace(/_/g, ' ')}: {s.target}{s.value ? ` = "${s.value}"` : ''}</span><Chip status={s.state === 'stopped_before_submit' ? 'awaiting_approval' : 'queued'} label={s.state === 'stopped_before_submit' ? 'Stopped' : 'Rehearsed'} /></li>)}</ol></>}
          <p style={{ margin: '10px 0 0' }}><strong>Next:</strong> {task.result.next_human_step}</p>
        </div>
      )}
      {task.evidence_refs.length > 0 && (
        <details><summary>Evidence references ({task.evidence_refs.length})</summary>
          <ul className="ao-list" style={{ marginTop: 8 }}>{task.evidence_refs.map((r, i) => <li key={i}><span className="ao-mono">{r.kind === 'source_url' ? <a href={r.ref} target="_blank" rel="noreferrer">{r.ref}</a> : r.ref}</span><span className="ao-muted">{r.kind}</span></li>)}</ul>
        </details>
      )}
      <details><summary>Audit trail ({task.audit.length})</summary>
        <ul className="ao-list" style={{ marginTop: 8 }}>{task.audit.map((e) => <li key={e.seq}><span>{e.seq}. {e.action.replace('.', ' ')} · {e.actor}{e.detail ? ` · ${e.detail}` : ''}</span><span className="ao-mono" title={e.hash}>{when(e.at)} · {e.hash.slice(0, 10)}</span></li>)}</ul>
      </details>
    </section>
  );
}
