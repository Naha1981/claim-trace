import React from 'react';
import './intake/intake.css';
import { authHeader, storedAuth } from '../lib/auth/clientAuth';
import { friendlyMessage } from '../lib/friendlyError';

// Admin → AI connection: what is set up (provider and model, never the key), and a
// "Test connection" button that makes one real call and shows the provider's answer.

type AiStatus = { mode: string; configured: boolean; provider_host: string | null; model: string | null; drafts_ready?: boolean; last_call?: { ok: boolean; at: string } | null };
type TestResult = { ok: boolean; provider_host: string | null; model: string | null; model_check: 'listed' | 'not_listed' | 'unknown'; provider_status: number | null; latency_ms: number | null; message: string; tested_at: string };

const SETUP_STEPS = 'On Render: open the claimtrace service, Environment, and add CLAIMTRACE_MODEL_MODE=cloud_api, CLAIMTRACE_AI_API_URL (ends in /chat/completions), CLAIMTRACE_AI_API_KEY and CLAIMTRACE_AI_MODEL. Save, then Manual Deploy, Deploy latest commit. Then press Test connection here.';

export function AiConnectionCard() {
  const [status, setStatus] = React.useState<AiStatus | null>(null);
  const [test, setTest] = React.useState<TestResult | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const admin = storedAuth()?.role === 'insurer_admin';
  const load = React.useCallback(() => {
    fetch('/api/ai/status', { headers: authHeader() })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(friendlyMessage(r.status, j)); setStatus(j as AiStatus); })
      .catch((e: Error) => setError(e.message));
  }, []);
  React.useEffect(load, [load]);
  const run = async () => {
    setBusy(true); setError(''); setTest(null);
    try {
      const r = await fetch('/api/ai/test', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeader() }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof j.error === 'string' ? j.error : friendlyMessage(r.status, j));
      setTest(j as TestResult);
      load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const tone = (ok: boolean) => ok ? 'iq-note is-good' : 'iq-note is-bad';
  return (
    <section className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-2" aria-label="AI connection" data-testid="ai-connection">
      <h3 className="text-sm font-bold">AI connection</h3>
      {status && (status.configured
        ? <p className="text-sm">Provider <strong>{status.provider_host}</strong>, model <strong>{status.model}</strong>. The key is kept on the server and never shown. {status.last_call ? <>Last real call {new Date(status.last_call.at).toLocaleString('en-ZA')}: {status.last_call.ok ? 'answered' : 'failed'}.</> : 'No call since the last restart.'}</p>
        : <p className="text-sm" data-testid="ai-setup-steps">No AI connection is set up yet. {SETUP_STEPS}</p>)}
      <p className="text-xs text-slate-600">AI drafts run only on synthetic data; on a real insurer's data the AI connection refuses by design. ID numbers, phone numbers, email addresses and bank account numbers are removed before anything is sent. Names are not removed.</p>
      {admin
        ? <button type="button" className="bg-emerald-800 text-white rounded px-3 py-2 text-sm disabled:opacity-40" disabled={busy} onClick={() => void run()} data-testid="ai-test-btn">{busy ? 'Testing (up to 30 seconds)...' : 'Test connection'}</button>
        : <p className="text-xs text-slate-600">An insurer administrator can press Test connection.</p>}
      {error && <p role="alert" className="iq-note is-bad">{error}</p>}
      {test && (
        <div role="status" className={tone(test.ok)} data-testid="ai-test-result">
          <p><strong>{test.ok ? 'Connected' : 'Not working'}</strong>: {test.message}</p>
          <p className="text-xs">Provider status: {test.provider_status ?? 'no answer'} · Model name: {test.model_check === 'listed' ? 'found in the provider\'s list' : test.model_check === 'not_listed' ? 'NOT in the provider\'s list' : 'the provider has no list to check'}{test.latency_ms !== null ? ` · ${test.latency_ms} ms` : ''} · {new Date(test.tested_at).toLocaleString('en-ZA')}</p>
        </div>
      )}
    </section>
  );
}
