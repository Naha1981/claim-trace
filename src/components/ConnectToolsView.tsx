// Connect-your-tools screen: each user connects their own accounts through
// Composio's hosted per-user auth ("tap Allow"). Agents use connected tools
// read-only by default and ask Approve before any send or write. On hosts
// without the tools API (static preview) the screen shows labelled sample
// states so the flow is reviewable.

import React from 'react';
import { Plug, Check, ExternalLink, Loader2, ShieldCheck, Unplug } from 'lucide-react';
import {
  TOOL_CATALOG,
  listToolStatus,
  startConnect,
  disconnectTool,
  sampleToolStatus,
  type ToolStatus,
} from '../lib/tools/connectTools';

export function ConnectToolsView() {
  const [status, setStatus] = React.useState<ToolStatus[]>([]);
  const [sample, setSample] = React.useState(false);
  const [busy, setBusy] = React.useState('');
  const [error, setError] = React.useState('');

  const refresh = React.useCallback(async () => {
    try {
      const tools = await listToolStatus();
      setStatus(tools);
      setSample(false);
      setError('');
    } catch {
      setStatus(sampleToolStatus());
      setSample(true);
    }
  }, []);
  React.useEffect(() => { void refresh(); }, [refresh]);

  const st = (toolkit: string) => status.find((s) => s.toolkit === toolkit);

  const connect = async (toolkit: string) => {
    setBusy(toolkit);
    setError('');
    try {
      const url = await startConnect(toolkit);
      window.open(url, '_blank', 'noopener');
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
        {sample && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2 mt-3">
            Sample states - SYNTHETIC / FICTIONAL TEST DATA. The tools service is not answering yet on this host
            (preview, or the connection service not switched on). When it is, this screen shows your real connections.
          </p>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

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
    </div>
  );
}
