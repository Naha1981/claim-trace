// Step 10 (D8): the old ClaimTrace Assistant landing panel (Needs your OK cards, six task
// buttons, one chat box) is retired from the landing — the chat box and task buttons are hidden
// for now and return with the separate redesign. What remains in this file is the Admin →
// Assistant log: who asked, which bot, what it saw, what it suggested, who decided. Nothing is
// ever executed by a bot. (Assistant-proposal deciding used to live only on the retired panel;
// the server APIs are unchanged and e2e covers them at API level until the redesign.)
import React from 'react';
import { AiConnectionCard } from '../AiConnectionCard';
import { authHeader } from '../../lib/auth/clientAuth';
import { useDataMode } from '../../lib/uiSettings';

interface Status { available: boolean; reason: string | null; engine?: 'assistant_service' | 'ai_model' | null; setup_hint?: string | null; bot: { name: string }; tasks: Array<{ id: string; label: string }>; room: Array<{ id: string; name: string; preset: string }>; all_stopped?: { by: string; at: string } | null }

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/assistant${path}`, { ...init, headers: { 'content-type': 'application/json', ...authHeader(), ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String((j as { error?: string }).error ?? 'Something went wrong. Nothing was done.'));
  return j as T;
}

/** Admin → Assistant log: status, the group room's bots and their limits, and the audit download. */
export function AssistantLog() {
  const ownData = useDataMode() === 'insurer';
  const [status, setStatus] = React.useState<Status | null>(null);
  const [rows, setRows] = React.useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    api<Status>('/status').then(setStatus).catch((e: Error) => setError(e.message));
    api<{ rows: Array<Record<string, unknown>> }>('/audit').then((j) => setRows(j.rows.slice(-50).reverse())).catch((e: Error) => setError(e.message));
  }, []);
  const download = async () => {
    try {
      const r = await fetch('/api/assistant/audit?format=csv', { headers: authHeader() });
      if (!r.ok) throw new Error('Your role cannot download the Assistant log.');
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a'); a.href = url; a.download = 'claimtrace-assistant-audit.csv'; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <section aria-label="Assistant log" className="ao-card" data-testid="assistant-log">
      <p className="ao-muted"><strong>{ownData ? "Your organisation's own claims." : 'SYNTHETIC DATA, no real people.'}</strong> Who asked, which bot, what it saw, what it suggested, who decided. Nothing is ever executed by a bot.</p>
      {error && <p role="alert" className="ao-alert">{error}</p>}
      <AiConnectionCard />
      {status && <p>Assistant: <strong>{status.available ? 'on' : status.reason === 'switched_off' ? 'switched off' : 'not set up for this organisation'}</strong>. {status.engine === 'ai_model' ? 'Answers are AI drafts for human review, from your AI connection.' : status.engine === 'assistant_service' ? 'Answers come from your organisation\'s own Assistant copy.' : 'No AI connection yet: an administrator tests it in Admin, AI connection.'}</p>}
      {status && (
        <table className="ao-table"><caption>Group room bots</caption><thead><tr><th>Bot</th><th>Limit</th></tr></thead>
          <tbody>{status.room.map((b) => <tr key={b.id}><td>{b.name}</td><td>{b.preset}</td></tr>)}</tbody></table>
      )}
      <button type="button" className="ao-btn" onClick={() => void download()} data-testid="assistant-log-download">Download log (spreadsheet)</button>
      <table className="ao-table"><caption>Latest 50 entries</caption><thead><tr><th>When</th><th>What</th><th>Who</th><th>Case</th><th>Result</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}><td>{String(r.at ?? '').replace('T', ' ').slice(0, 16)}</td><td>{String(r.type)}{r.task ? ` · ${String(r.task)}` : ''}</td><td>{String(r.user ?? '')}</td><td>{String(r.case_id ?? '')}</td><td>{String(r.decision ?? r.outcome ?? '')}</td></tr>)}</tbody></table>
    </section>
  );
}
