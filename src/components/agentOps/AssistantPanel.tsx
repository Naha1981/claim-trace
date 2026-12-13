// ClaimTrace Assistant (Phase B, staging): one chat with a case picker and approval cards.
// The Assistant only proposes. Approve records a person's decision; nothing is sent,
// paid, held or changed automatically. Sample data only.
import React from 'react';
import { authHeader } from '../../lib/auth/clientAuth';

interface Proposal { proposal_id: string; kind: string; case_id: string; title: string; why: string; draft?: string; status: string }
interface Turn { who: 'you' | 'assistant'; text: string; indicators?: string[]; standIn?: boolean }
interface Status { available: boolean; reason: string | null; bot: { name: string; preset: string }; awaiting_approval: number }

const KIND_LABEL: Record<string, string> = { hold: 'Hold payment', send: 'Send', contact: 'Contact', pay: 'Pay', change_claim: 'Change claim' };

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/assistant${path}`, { ...init, headers: { 'content-type': 'application/json', ...authHeader(), ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String((j as { error?: string }).error ?? 'Something went wrong. Nothing was done.'));
  return j as T;
}

export function AssistantPanel({ claims }: { claims: Array<{ claim_id: string }> }) {
  const cases = React.useMemo(() => claims.map((c) => c.claim_id).filter((id) => /^SYN-/.test(id)).slice(0, 200), [claims]);
  const [caseId, setCaseId] = React.useState('');
  const [question, setQuestion] = React.useState('');
  const [turns, setTurns] = React.useState<Turn[]>([]);
  const [proposals, setProposals] = React.useState<Proposal[]>([]);
  const [status, setStatus] = React.useState<Status | null>(null);
  const [conv, setConv] = React.useState<string | undefined>();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  React.useEffect(() => { if (!caseId && cases.length) setCaseId(cases[0]); }, [cases, caseId]);
  const refresh = React.useCallback(() => {
    api<Status>('/status').then(setStatus).catch((e: Error) => setError(e.message));
    api<{ proposals: Proposal[] }>('/proposals').then((j) => setProposals(j.proposals)).catch(() => {});
  }, []);
  React.useEffect(refresh, [refresh]);

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || !caseId) return;
    setBusy(true); setError('');
    const q = question.trim();
    setTurns((t) => [...t, { who: 'you', text: q }]);
    setQuestion('');
    try {
      const j = await api<{ reply: string; indicators: string[]; stand_in: boolean; conversation_id?: string }>('/ask', { method: 'POST', body: JSON.stringify({ case_id: caseId, question: q, conversation_id: conv }) });
      setConv(j.conversation_id);
      setTurns((t) => [...t, { who: 'assistant', text: j.reply, indicators: j.indicators, standIn: j.stand_in }]);
      refresh();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  const decide = async (p: Proposal, decision: 'approve' | 'decline') => {
    setBusy(true); setError('');
    try { await api(`/proposals/${p.proposal_id}/decision`, { method: 'POST', body: JSON.stringify({ decision }) }); refresh(); }
    catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  const waiting = proposals.filter((p) => p.status === 'awaiting_approval');
  return (
    <section aria-label="ClaimTrace Assistant" className="ao-assistant" data-testid="assistant-panel">
      <p className="ao-muted" data-testid="assistant-label"><strong>SYNTHETIC DATA, no real people.</strong> Leads, not findings. A person decides.</p>
      {status && !status.available && (
        <p role="status" className="ao-alert" data-testid="assistant-unavailable">
          {status.reason === 'switched_off' ? 'The Assistant is switched off.' : 'The Assistant is not set up for your organisation yet.'}
        </p>
      )}
      {error && <p role="alert" className="ao-alert" data-testid="assistant-error">{error}</p>}

      <h3>Needs your OK{waiting.length ? ` (${waiting.length})` : ''}</h3>
      {waiting.length === 0 && <p className="ao-muted" data-testid="assistant-no-waiting">Nothing waiting.</p>}
      <ul className="ao-cards" data-testid="assistant-proposals">
        {waiting.map((p) => (
          <li key={p.proposal_id} className="ao-card" data-testid="assistant-proposal">
            <strong>{p.case_id} · {KIND_LABEL[p.kind] ?? p.kind}</strong>
            <div>{p.title}</div>
            <div className="ao-muted">{p.why}</div>
            {p.draft && <details><summary>Draft</summary><pre style={{ whiteSpace: 'pre-wrap' }}>{p.draft}</pre></details>}
            <div className="ao-actions">
              <button type="button" className="ao-btn" disabled={busy} onClick={() => decide(p, 'approve')}>Approve</button>
              <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => decide(p, 'decline')}>Not now</button>
            </div>
          </li>
        ))}
      </ul>

      <h3>Ask {status?.bot.name ?? 'ClaimTrace Assistant'}</h3>
      <ol className="ao-chat" data-testid="assistant-chat">
        {turns.map((t, i) => (
          <li key={i} className={t.who === 'you' ? 'ao-chat-you' : 'ao-chat-bot'}>
            <div style={{ whiteSpace: 'pre-wrap' }}>{t.text}</div>
            {t.standIn && <div className="ao-muted">Stand-in answer from ClaimTrace rules. No AI model is connected yet.</div>}
          </li>
        ))}
      </ol>
      <form onSubmit={ask} className="ao-assistant-form">
        <label>Case
          <select value={caseId} onChange={(e) => { setCaseId(e.target.value); setConv(undefined); }} data-testid="assistant-case">
            {cases.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <textarea value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about this case" rows={2} maxLength={2000} data-testid="assistant-question" aria-label="Question" />
        <button type="submit" className="ao-btn" disabled={busy || !question.trim() || !caseId || status?.available === false} data-testid="assistant-ask">Ask</button>
      </form>
    </section>
  );
}
