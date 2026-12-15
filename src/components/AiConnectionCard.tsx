import React from 'react';
import './intake/intake.css';
import { authHeader, storedAuth } from '../lib/auth/clientAuth';
import { friendlyMessage } from '../lib/friendlyError';
import { useDataMode } from '../lib/uiSettings';

// Admin → AI connection: what is set up (provider and model, never the key), and a
// "Test connection" button that makes one real call and shows the provider's answer.

type LastCall = { ok: boolean; at: string; code: string | null; requested_model: string | null; answered_model: string | null; model_matches: boolean | null; uses_current_setting: boolean };
type AiStatus = { mode: string; configured: boolean; provider_host: string | null; model: string | null; setting_read_at?: string; drafts_ready?: boolean; last_call?: LastCall | null };
type TestResult = { ok: boolean; provider_host: string | null; model: string | null; model_check: 'listed' | 'not_listed' | 'unknown'; answered_model?: string | null; provider_status: number | null; latency_ms: number | null; message: string; tested_at: string };

const SETUP_STEPS = 'On Render: open the claimtrace service, Environment, and add CLAIMTRACE_MODEL_MODE=cloud_api, CLAIMTRACE_AI_API_URL (ends in /chat/completions), CLAIMTRACE_AI_API_KEY and CLAIMTRACE_AI_MODEL. Save, then Manual Deploy, Deploy latest commit. Then press Test connection here.';

const when = (iso: string) => new Date(iso).toLocaleString('en-ZA');

/** The model set on the server, the model that last answered, and a plain warning when they differ. */
function ModelLines({ status }: { status: AiStatus }) {
  const last = status.last_call;
  return (
    <div className="text-sm space-y-1" data-testid="ai-model-lines">
      <p>Provider <strong>{status.provider_host}</strong>. The key is kept on the server and never shown.</p>
      <p data-testid="ai-model-set">Model set on this server (CLAIMTRACE_AI_MODEL): <strong>{status.model}</strong>{status.setting_read_at ? <>, read when the server started on {when(status.setting_read_at)}. A change on Render shows here after the restart.</> : '.'}</p>
      {last
        ? <p data-testid="ai-model-answered">Last real call {when(last.at)}: {last.ok ? 'answered' : `failed${last.code ? ` (code ${last.code})` : ''}`}{last.answered_model ? <>, answered by <strong>{last.answered_model}</strong></> : last.ok ? ', the provider did not say which model answered' : ''}.</p>
        : <p data-testid="ai-model-answered">No real call since the server started. Press Test connection to see which model answers.</p>}
      {last && last.model_matches === false && (
        <p role="alert" className="iq-note is-bad" data-testid="ai-model-mismatch">Your provider answered as "{last.answered_model}", not "{last.requested_model}" which is set. Set CLAIMTRACE_AI_MODEL to a model name from your provider's list, save, and redeploy.</p>
      )}
      {last && !last.uses_current_setting && last.requested_model && (
        <p className="iq-note is-warn" data-testid="ai-model-stale">That call used the earlier setting "{last.requested_model}". Press Test connection to check the model now set.</p>
      )}
    </div>
  );
}

export function AiConnectionCard() {
  const insurerData = useDataMode() === 'insurer';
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
        ? <ModelLines status={status} />
        : <p className="text-sm" data-testid="ai-setup-steps">No AI connection is set up yet. {SETUP_STEPS}</p>)}
      <p className="text-xs text-slate-600">{insurerData ? 'AI drafts run on your organisation\'s claims once your administrator connects an AI service, and a person reviews every draft.' : 'AI drafts run only on synthetic data; on a real insurer\'s data the AI connection refuses by design.'} ID numbers, phone numbers, email addresses and bank account numbers are removed before anything is sent. Names are not removed.</p>
      {admin
        ? <button type="button" className="bg-emerald-800 text-white rounded px-3 py-2 text-sm disabled:opacity-40" disabled={busy} onClick={() => void run()} data-testid="ai-test-btn">{busy ? 'Testing (up to 30 seconds)...' : 'Test connection'}</button>
        : <p className="text-xs text-slate-600">An insurer administrator can press Test connection.</p>}
      {error && <p role="alert" className="iq-note is-bad">{error}</p>}
      {test && (
        <div role="status" className={tone(test.ok)} data-testid="ai-test-result">
          <p><strong>{test.ok ? 'Connected' : 'Not working'}</strong>: {test.message}</p>
          {test.model && <p className="text-xs" data-testid="ai-test-models">Model set: <strong>{test.model}</strong> · Model that answered: <strong>{test.answered_model ?? (test.ok ? 'the provider did not say' : 'none')}</strong></p>}
          <p className="text-xs">Provider status: {test.provider_status ?? 'no answer'} · Model name: {test.model_check === 'listed' ? 'found in the provider\'s list' : test.model_check === 'not_listed' ? 'NOT in the provider\'s list' : 'the provider has no list to check'}{test.latency_ms !== null ? ` · ${test.latency_ms} ms` : ''} · {new Date(test.tested_at).toLocaleString('en-ZA')}</p>
        </div>
      )}
    </section>
  );
}
