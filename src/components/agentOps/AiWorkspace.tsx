// Signed-in AI workspace (/ai-agents landing for a signed-in person): a rail of the
// existing AI sections, a workspace brief made of cards, a thread, and an ask box.
// Signed-out and demo visitors keep the Step 10 landing (AiWorkforceLanding) untouched.
//
// Everything here is the tenant's own workspace through the Assistant gateway:
// status (engine + model on/off, configured model name — never a key), asks bound
// to one of the signed-in workspace's cases, proposals that wait for a person.
// The model path stays off per workspace until its own administrator switches it
// on (see server/assistant/gateway.ts); refusals render plainly, never as answers.
import React from 'react';
import { authHeader } from '../../lib/auth/clientAuth';
import { useDataMode } from '../../lib/uiSettings';
import type { ClaimAgentProposalRecord, ClaimAgentRunRecord, ClaimPreviewRecord } from '../../lib/engine/types';
import {
  attentionClaims, describeAskError, engineChipLabel, pendingProposals, workspaceBriefText,
  type AssistantStatusView,
} from './AiWorkspaceLogic';

class AskError extends Error {
  code?: string;
  status: number;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/assistant${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...authHeader(), ...(init?.headers ?? {}) },
  });
  const j = await r.json().catch(() => ({})) as { error?: unknown; code?: unknown };
  if (!r.ok) {
    throw new AskError(
      typeof j.error === 'string' && j.error ? j.error : 'Something went wrong. Nothing was done.',
      r.status,
      typeof j.code === 'string' ? j.code : undefined,
    );
  }
  return j as T;
}

interface ThreadMessage { kind: 'user' | 'assistant' | 'error'; text: string; meta?: string }

const RAIL: Array<{ label: string; path: string }> = [
  { label: 'Workspace brief', path: '/ai-agents' },
  { label: 'Needs you', path: '/ai-agents/approvals' },
  { label: 'Pick a task', path: '/ai-agents/team' },
  { label: 'Run an agent', path: '/ai-agents/orchestrator' },
  { label: 'Assistant bots', path: '/ai-agents/assistant-bots' },
  { label: 'Scheduled tasks', path: '/ai-agents/schedules' },
  { label: 'All agents', path: '/ai-agents/agents' },
  { label: 'Bot builder', path: '/ai-agents/bots' },
  { label: 'Running now', path: '/ai-agents/execution' },
  { label: 'Register checks', path: '/ai-agents/register-checks' },
  { label: 'Research sources', path: '/ai-agents/research' },
  { label: 'Overview', path: '/ai-agents/hub' },
  { label: 'Assistant log', path: '/ai-agents/assistant-log' },
];

export function AiWorkspace({ claims, runs, proposals, onNavigate }: {
  claims: ClaimPreviewRecord[];
  runs: ClaimAgentRunRecord[];
  proposals: ClaimAgentProposalRecord[];
  onNavigate: (path: string) => void;
}) {
  const ownData = useDataMode() === 'insurer';
  const [status, setStatus] = React.useState<AssistantStatusView | null>(null);
  const [statusError, setStatusError] = React.useState('');
  const [toggling, setToggling] = React.useState(false);
  const [caseId, setCaseId] = React.useState(claims[0]?.claim_id ?? '');
  const [question, setQuestion] = React.useState('');
  const [confirmed, setConfirmed] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [msgs, setMsgs] = React.useState<ThreadMessage[]>([]);

  const pending = pendingProposals(proposals);
  const attention = attentionClaims(claims);
  const brief = workspaceBriefText({ insurer: ownData, pending: pending.length, attention: attention.length, runs: runs.length });

  const loadStatus = React.useCallback(() => {
    apiJson<AssistantStatusView>('/status')
      .then(setStatus)
      .catch((e: Error) => setStatusError(e.message));
  }, []);
  React.useEffect(() => { loadStatus(); }, [loadStatus]);

  const toggleModel = async () => {
    if (!status?.model_answers || toggling) return;
    setToggling(true);
    try {
      await apiJson('/model-toggle', { method: 'POST', body: JSON.stringify({ enabled: !status.model_answers.enabled }) });
      loadStatus();
    } catch (e) {
      setStatusError(e instanceof AskError ? describeAskError(e.code, e.message) : 'The model switch did not change. Nothing was changed.');
    } finally {
      setToggling(false);
    }
  };

  const send = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (sending || !confirmed) return;
    if (!caseId) {
      setMsgs((m) => [...m, { kind: 'error', text: 'Pick a case first.' }]);
      return;
    }
    const text = question.trim();
    setMsgs((m) => [...m, { kind: 'user', text: text || 'Please summarise this case.' }]);
    setSending(true);
    try {
      const j = await apiJson<{ answers?: Array<{ reply?: unknown; bot?: { name?: unknown } }>; proposals?: unknown[]; engine?: unknown }>('/ask', {
        method: 'POST',
        body: JSON.stringify({ case_id: caseId, task: 'ask', ...(text ? { question: text } : {}) }),
      });
      const replies = (j.answers ?? []).map((a) => (typeof a?.reply === 'string' ? a.reply : '')).filter(Boolean);
      const draftCount = Array.isArray(j.proposals) ? j.proposals.length : 0;
      setMsgs((m) => [...m, {
        kind: 'assistant',
        text: `${replies.join('\n\n') || 'The Assistant returned no reply text.'}${draftCount ? `\n${draftCount} draft card${draftCount === 1 ? '' : 's'} waiting in Needs you.` : ''}`,
        meta: j.engine === 'ai_model' ? 'AI draft for human review' : undefined,
      }]);
      setQuestion('');
    } catch (e) {
      setMsgs((m) => [...m, {
        kind: 'error',
        text: e instanceof AskError ? describeAskError(e.code, e.message) : 'Something went wrong. Nothing was done.',
      }]);
    } finally {
      setSending(false);
    }
  };

  const modelOn = status?.model_answers?.enabled === true;

  return (
    <section aria-label="AI workspace" className="ao aw" data-testid="ai-workspace">
      <div className="ao-head">
        <div>
          <h3 style={{ margin: 0 }}>AI workspace</h3>
          <p className="ao-muted" style={{ margin: 0 }}>
            <strong>{ownData ? "Your organisation's own claims." : 'SYNTHETIC DATA, no real people.'}</strong>{' '}
            Ask about your cases; drafts wait for a person, and nothing is sent or changed by asking.
          </p>
        </div>
        <div className="aw-chips">
          <span className="ao-chip" data-testid="ai-workspace-engine">{engineChipLabel(status)}</span>
          {status?.ai_model?.model && (
            <span className="ao-chip" data-testid="ai-workspace-model">
              Model: {status.ai_model.model} · {modelOn ? 'on' : 'off'}
            </span>
          )}
          {status?.model_answers?.can_toggle && (
            <button type="button" className="ao-btn ghost" onClick={() => void toggleModel()} disabled={toggling} data-testid="ai-model-toggle">
              {modelOn ? 'Switch model off' : 'Switch model on'}
            </button>
          )}
        </div>
      </div>
      {statusError && <p role="alert" className="ao-alert" data-testid="ai-workspace-status-error">{statusError}</p>}

      <div className="aw-grid">
        <nav aria-label="AI workspace sections" className="aw-rail">
          {RAIL.map((item) => (
            <button
              key={item.path}
              type="button"
              className={item.path === '/ai-agents' ? 'is-on' : undefined}
              aria-current={item.path === '/ai-agents' ? 'page' : undefined}
              onClick={() => onNavigate(item.path)}
            >
              {item.label}
              {item.label === 'Needs you' && pending.length > 0 ? <span className="ao-count" aria-label={`${pending.length} waiting`}>{pending.length}</span> : null}
            </button>
          ))}
        </nav>

        <div className="aw-main">
          <div className="aw-cards" data-testid="ai-workspace-brief">
            <div className="ao-card">
              <h3>Needs you</h3>
              <p className="ao-sub">{pending.length} waiting for your OK. Nothing runs without a person.</p>
              <button type="button" className="ao-btn" onClick={() => onNavigate('/ai-agents/approvals')}>Open approvals</button>
            </div>
            <div className="ao-card">
              <h3>Needs attention</h3>
              <p className="ao-sub">
                {attention.length} claim{attention.length === 1 ? '' : 's'} with a dispute or review status
                {attention.length ? `: ${attention.slice(0, 3).map((c) => c.claim_id).join(', ')}` : ''}.
              </p>
              <button type="button" className="ao-btn" onClick={() => onNavigate('/claims')}>Open claims</button>
            </div>
            <div className="ao-card">
              <h3>Recent runs</h3>
              <p className="ao-sub">{runs.length} agent run{runs.length === 1 ? '' : 's'} recorded in this workspace.</p>
              <button type="button" className="ao-btn" onClick={() => onNavigate('/ai-agents/execution')}>Running now</button>
            </div>
          </div>

          <div className="aw-thread" data-testid="ai-workspace-thread" aria-live="polite">
            <div className="aw-msg aw-msg-assistant">
              <p>{brief}</p>
              {status?.bot?.name && <p className="ao-muted">{status.bot.name}</p>}
            </div>
            {pending.slice(0, 3).map((p) => (
              <div className="aw-msg aw-msg-card" key={p.proposal_id}>
                <strong>{p.title}</strong>
                <span className="ao-muted"> · {p.claim_id} · waiting for your OK</span>{' '}
                <button type="button" className="ao-btn ghost" onClick={() => onNavigate('/ai-agents/approvals')}>Review</button>
              </div>
            ))}
            {msgs.map((m, i) => (
              <div key={i} className={`aw-msg aw-msg-${m.kind}`}>
                <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{m.text}</p>
                {m.meta && <p className="ao-muted" style={{ marginTop: 4 }}>{m.meta}</p>}
              </div>
            ))}
          </div>

          <form className="ao-card aw-composer" onSubmit={(ev) => void send(ev)} data-testid="ai-workspace-ask-form">
            <label className="aw-field">
              <span>{ownData ? 'Case in your workspace' : 'Sample case'}</span>
              <select value={caseId} onChange={(e) => setCaseId(e.target.value)} data-testid="ai-workspace-case">
                {claims.length === 0 && <option value="">No cases loaded</option>}
                {claims.map((c) => (
                  <option key={c.claim_id} value={c.claim_id}>{c.claim_id} — {c.status}</option>
                ))}
              </select>
            </label>
            <label className="aw-field">
              <span>Question</span>
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={ownData ? 'Ask about this case…' : 'Ask about this sample case…'}
                data-testid="ai-workspace-question"
                maxLength={2000}
              />
            </label>
            <label className="aw-check">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="ai-workspace-confirm" />
              {ownData
                ? 'I have not typed names, ID numbers or bank details into the question.'
                : 'I am using fictional data only.'}
            </label>
            <button type="submit" className="ao-btn" disabled={!confirmed || !caseId || sending} data-testid="ai-workspace-send">
              {sending ? 'Asking…' : 'Ask the Assistant'}
            </button>
            <p className="ao-muted" style={{ margin: 0 }}>
              Answers use only this workspace’s records. Model answers are redacted before they leave and audited; a person always decides.
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}
