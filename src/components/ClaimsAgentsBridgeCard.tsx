import React from 'react';
import './intake/intake.css';
import { authHeader, storedAuth } from '../lib/auth/clientAuth';
import { connectorMessage, diagnosticCode, SettingsRequestError, settingsErrorMessage } from '../lib/auth/settingsMessages';
import { ConnectionTechnicalDetails } from './ConnectionTechnicalDetails';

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
  const [code, setCode] = React.useState<string>();
  const admin = storedAuth()?.role === 'insurer_admin';
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    fetch('/api/v1/agents/backend/status', { headers: authHeader() })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new SettingsRequestError(r.status, j); setStatus(j as BridgeStatus); })
      .catch((e: unknown) => { setError(settingsErrorMessage(e)); setCode(e instanceof SettingsRequestError ? e.code : undefined); });
  }, []);
  const last = status?.last_call;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2" aria-label="Claims-agents bridge" data-testid="claims-agents-bridge">
      <h3 className="text-sm font-bold">Claims-agents playbooks</h3>
      {error && <p role="status" className="iq-note">{error}</p>}
      {status && (status.configured
        ? <div className="text-sm space-y-1">
            <p data-testid="bridge-state">Switched on. Bridge at <strong>{status.bridge_host}</strong>: {status.bridge_check === 'ok' ? <><strong>{status.playbook_count}</strong> playbooks loaded ({status.package}).</> : <>{connectorMessage(status.bridge_check)}</>}</p>
            <p data-testid="bridge-last">{last ? <>Last call {new Date(last.at).toLocaleString('en-ZA')}: {last.outcome === 'ok' ? `answered by the "${last.playbook}" playbook` : `${connectorMessage(last.code)} The built-in rules answered instead`}.</> : 'No question has been asked through the bridge since the server started.'}</p>
          </div>
        : <p className="text-sm" data-testid="bridge-state">Not connected yet. Ask your organisation administrator to set up the playbook service. Agent chat and the chat room use the built-in rules.</p>)}
      <p className="text-xs text-slate-600">Playbook answers are AI drafts for human review. When the bridge is off, refuses or fails, the built-in rules answer and the reply says so. The key stays on the server and is never shown.</p>
      {admin && <ConnectionTechnicalDetails code={code ?? diagnosticCode({ code: last?.code }) ?? status?.bridge_check?.match(/[A-Z][A-Z0-9_]{2,63}/)?.[0]} status={last?.http_status} />}
    </section>
  );
}
