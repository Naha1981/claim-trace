import React from 'react';
import './intake/intake.css';
import { authHeader } from '../lib/auth/clientAuth';
import { friendlyMessage } from '../lib/friendlyError';

// Settings → claims-agents bridge: read-only. Whether the 11 playbooks are switched on, how many the
// bridge loaded, and how the last call went. Never a key or token (the server never sends one).

type BridgeStatus = {
  configured: boolean;
  bridge_host: string | null;
  not_configured_reason: string | null;
  playbook_count: number | null;
  package: string | null;
  bridge_check: string;
  last_call: { outcome: 'ok' | 'failed'; code: string; http_status: number | null; at: string; playbook: string | null } | null;
};

export function ClaimsAgentsBridgeCard() {
  const [status, setStatus] = React.useState<BridgeStatus | null>(null);
  const [raw, setRaw] = React.useState('');
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    fetch('/api/v1/agents/backend/status', { headers: authHeader() })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(typeof j.error?.message === 'string' ? j.error.message : friendlyMessage(r.status, j)); setStatus(j as BridgeStatus); setRaw(JSON.stringify(j, null, 2)); })
      .catch((e: Error) => setError(e.message));
  }, []);
  const last = status?.last_call;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2" aria-label="Claims-agents bridge" data-testid="claims-agents-bridge">
      <h3 className="text-sm font-bold">Claims-agents playbooks</h3>
      {error && <p role="alert" className="iq-note is-bad">{error}</p>}
      {status && (status.configured
        ? <div className="text-sm space-y-1">
            <p data-testid="bridge-state">Switched on. Bridge at <strong>{status.bridge_host}</strong>: {status.bridge_check === 'ok' ? <><strong>{status.playbook_count}</strong> playbooks loaded ({status.package}).</> : <>not answering: {status.bridge_check}.</>}</p>
            <p data-testid="bridge-last">{last ? <>Last call {new Date(last.at).toLocaleString('en-ZA')}: {last.outcome === 'ok' ? `answered by the "${last.playbook}" playbook` : `failed (code ${last.code}), so the built-in rules answered`}.</> : 'No question has been asked through the bridge since the server started.'}</p>
          </div>
        : <p className="text-sm" data-testid="bridge-state">Switched off: {status.not_configured_reason} Agent chat and the chat room answer with the built-in rules. To switch it on, set CLAIMTRACE_CLAIMS_AGENTS_URL and CLAIMTRACE_CLAIMS_AGENTS_KEY on Render and redeploy.</p>)}
      <p className="text-xs text-slate-600">Playbook answers are AI drafts for human review. When the bridge is off, refuses or fails, the built-in rules answer and the reply says so. The key stays on the server and is never shown.</p>
      {raw && <details className="text-xs"><summary className="cursor-pointer">Status as sent by the server</summary><pre className="whitespace-pre-wrap break-all" data-testid="bridge-raw">{raw}</pre></details>}
    </section>
  );
}
