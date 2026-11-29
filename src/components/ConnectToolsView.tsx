// Connect-your-tools screen: each user connects their own accounts through
// Composio's hosted per-user auth ("tap Allow"). Agents use connected tools
// read-only by default and ask Approve before any send or write. On hosts
// without the tools API (static preview) the screen shows labelled sample
// states so the flow is reviewable.

import React from 'react';
import { Plug, Check, ExternalLink, Loader2, ShieldCheck, Unplug } from 'lucide-react';
import { LogIn } from 'lucide-react';
import { storedAuth, clearAuth } from '../lib/auth/clientAuth';
import {
  TOOL_CATALOG,
  listToolStatus,
  startConnect,
  disconnectTool,
  sampleToolStatus,
  readComposioReturn,
  cleanCallbackUrl,
  classifyToolsError,
  type ToolStatus,
  type ToolsApiState,
} from '../lib/tools/connectTools';

export function ConnectToolsView({ onSignIn }: { onSignIn?: () => void }) {
  const [status, setStatus] = React.useState<ToolStatus[]>([]);
  const [sample, setSample] = React.useState(false);
  const [apiState, setApiState] = React.useState<ToolsApiState>('live');
  const [busy, setBusy] = React.useState('');
  const [error, setError] = React.useState('');
  const [returned, setReturned] = React.useState('');
  const [returnedGeneric, setReturnedGeneric] = React.useState(false);
  const [session, setSession] = React.useState(() => storedAuth());

  const refresh = React.useCallback(async () => {
    try {
      const tools = await listToolStatus();
      setStatus(tools);
      setSample(false);
      setApiState('live');
      setError('');
    } catch (e) {
      const state = classifyToolsError(e);
      setApiState(state);
      if (state === 'sign-in-required') {
        // Signed out on a live host: no fake states, just the sign-in ask.
        setStatus([]);
        setSample(false);
      } else {
        setStatus(sampleToolStatus());
        setSample(true);
      }
    }
  }, []);

  // Landing back from the Composio hosted flow: the URL carries either our
  // ?connected=<toolkit> or Composio's own ?status=success&connected_account_id=...
  // Note the return, strip the params, and re-check status so a confirmed
  // connection shows immediately.
  React.useEffect(() => {
    const ret = readComposioReturn(window.location.search);
    if (ret.returned) {
      if (ret.toolkit) setReturned(ret.toolkit); else setReturnedGeneric(true);
      window.history.replaceState(null, '', cleanCallbackUrl(window.location.pathname, window.location.search));
    }
  }, []);

  React.useEffect(() => { void refresh(); }, [refresh]);

  // Belt-and-braces: the Composio Allow flow runs in this same tab and returns
  // via ?connected=, but a refocus also re-checks status if the user comes
  // back some other way.
  React.useEffect(() => {
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  const st = (toolkit: string) => status.find((s) => s.toolkit === toolkit);
  const returnedEntry = TOOL_CATALOG.find((t) => t.toolkit === returned);
  const returnedConnected = returned ? Boolean(st(returned)?.connected) : false;

  const connect = async (toolkit: string) => {
    setBusy(toolkit);
    setError('');
    try {
      const url = await startConnect(toolkit);
      // Same-tab: mobile popup blockers kill window.open, and the Composio
      // callback returns here with ?connected=<toolkit> anyway.
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };

  const disconnect = async (toolkit: string) => {
    setBusy(toolkit);
    setError('');
    try {
      await disconnectTool(toolkit);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-4 p-4">
      <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4">
        <h2 className="text-xl font-bold flex items-center gap-2"><Plug size={20} /> Connect your tools</h2>
        <p className="text-sm text-slate-600 mt-1">
          You connect your own accounts: tap Connect, Composio opens its secure page, you tap Allow.
          ClaimTrace never sees your password.
        </p>
        <p className="text-sm text-slate-600 mt-2 flex items-start gap-1">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-700" />
          Agents read connected tools by default. Every send, post, upload or edit asks for your Approve first.
        </p>
        {returned && !returnedConnected && (
          <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-2 mt-3">
            Back from Composio - if you tapped Allow, {returnedEntry?.name || returned} shows Connected below as
            soon as the connection confirms.
          </p>
        )}
        {returnedGeneric && (
          <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-2 mt-3">
            Back from Composio - if you tapped Allow, the tool shows Connected below as soon as the connection
            confirms.
          </p>
        )}
        {session && (
          <p className="text-xs text-slate-600 mt-3">
            Signed in as <strong>{session.email}</strong>
            {' · '}
            <button
              className="underline font-semibold text-emerald-700"
              onClick={() => { clearAuth(); setSession(null); void refresh(); }}
            >
              Sign out
            </button>
          </p>
        )}
        {sample && apiState === 'not-configured' && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2 mt-3">
            Sample states - SYNTHETIC / FICTIONAL TEST DATA. The connection service is not switched on yet on this
            host. When it is, this screen shows your real connections.
          </p>
        )}
        {sample && apiState === 'unavailable' && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2 mt-3">
            Sample states - SYNTHETIC / FICTIONAL TEST DATA. The tools service is not answering on this host
            (preview). When it is, this screen shows your real connections.
          </p>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {apiState === 'sign-in-required' ? (
        <div className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-6 text-center">
          <p className="text-sm font-semibold">Sign in to connect your tools.</p>
          <p className="text-sm text-slate-600 mt-1">Connections stay private to your sign-in.</p>
          <button
            className="mt-3 inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-4 py-2 text-sm font-bold"
            onClick={() => (onSignIn ? onSignIn() : window.location.assign('/login'))}
          >
            <LogIn size={14} /> Go to sign-in
          </button>
        </div>
      ) : (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {TOOL_CATALOG.map((t) => {
          const s = st(t.toolkit);
          const connected = Boolean(s?.connected);
          return (
            <div key={t.toolkit} className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4" aria-label={'Tool ' + t.name}>
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold">{t.name}</div>
                {connected ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 whitespace-nowrap">
                    <Check size={14} /> Connected
                  </span>
                ) : (
                  <span className="text-xs text-slate-500">Not connected</span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">{t.category} · {t.note}</p>
              {connected && s?.accountLabel && (
                <p className="text-xs text-slate-600 mt-1 break-all">{s.accountLabel}</p>
              )}
              <div className="mt-3">
                {connected ? (
                  <button
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-40"
                    disabled={busy === t.toolkit || sample}
                    onClick={() => void disconnect(t.toolkit)}
                  >
                    {busy === t.toolkit ? <Loader2 size={14} className="animate-spin" /> : <Unplug size={14} />}
                    Disconnect
                  </button>
                ) : (
                  <button
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-4 py-2 text-sm font-bold disabled:opacity-40"
                    disabled={busy === t.toolkit || sample}
                    onClick={() => void connect(t.toolkit)}
                  >
                    {busy === t.toolkit ? <Loader2 size={14} className="animate-spin" /> : <ExternalLink size={14} />}
                    Connect
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
}
