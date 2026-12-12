import React from 'react';
import { Globe, Lock, Play, Download, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { PORTAL_CONNECTORS, runPortalFetch, type PortalFetchResult } from '../lib/agent/portalAgent';
import { safeErrorText } from '../lib/friendlyError';

const SAMPLE_USER = 'agent@practice.example';
const SAMPLE_PASS = 'Practice!234';

/**
 * One place for the manager: pick a portal, pick the data, approve once.
 * The agent signs in, fetches and screenshots, then hands back the data with
 * SHA-256 proof. Sample only on the built-in practice portal; the real portal
 * slot waits for the owner to name it.
 */
export function FetchDataPanel() {
  const [portalId, setPortalId] = React.useState('practice-valley-mutual');
  const [scopeIds, setScopeIds] = React.useState<string[]>(['claims']);
  const [user, setUser] = React.useState('');
  const [pass, setPass] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [steps, setSteps] = React.useState<string[]>([]);
  const [error, setError] = React.useState('');
  const [result, setResult] = React.useState<PortalFetchResult | null>(null);
  const frameRef = React.useRef<HTMLIFrameElement>(null);

  const portal = PORTAL_CONNECTORS.find((p) => p.id === portalId)!;
  const toggleScope = (id: string) =>
    setScopeIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const approveRun = async () => {
    setError('');
    setResult(null);
    setSteps([]);
    setBusy(true);
    try {
      if (!frameRef.current) throw Error('FRAME_NOT_READY');
      const r = await runPortalFetch({
        portalId,
        scopeIds,
        username: user,
        password: pass,
        iframe: frameRef.current,
        width: 760,
        cb: { onStep: (s) => setSteps((prev) => [...prev, s]) },
      });
      setResult(r);
    } catch (e) {
      setError(safeErrorText(e));
    } finally {
      setBusy(false);
      setPass('');
    }
  };

  const chip = (on: boolean) =>
    `px-3 py-2 rounded-full text-sm font-semibold border ${on ? 'bg-emerald-800 border-emerald-600 text-white' : 'bg-slate-800 border-slate-600 text-slate-300'}`;

  return (
    <section className="bg-slate-900 border border-slate-700 rounded-xl p-5 text-slate-100 space-y-5" aria-label="Fetch portal data">
      <header>
        <p className="text-sm text-emerald-300 font-semibold">AGENT RUNS · SAMPLE</p>
        <h2 className="text-2xl font-bold mt-1">Fetch portal data</h2>
        <p className="text-slate-300 mt-1">Approve once. The agent signs in, fetches and screenshots. You keep the originals.</p>
        <div className="flex flex-wrap gap-2 text-xs mt-3">
          <span className="rounded-full bg-amber-950 px-3 py-1">Sample only</span>
          <span className="rounded-full bg-emerald-950 px-3 py-1">You approve each run</span>
          <span className="rounded-full bg-slate-800 px-3 py-1">Sign-in never stored</span>
        </div>
      </header>

      <div>
        <h3 className="font-semibold mb-2">1. Pick the portal</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          {PORTAL_CONNECTORS.map((p) => (
            <button
              key={p.id}
              disabled={p.status !== 'ready' || busy}
              onClick={() => setPortalId(p.id)}
              className={`text-left rounded-lg border p-4 ${portalId === p.id ? 'border-emerald-500 bg-emerald-950' : 'border-slate-600 bg-slate-800'} disabled:opacity-50`}
            >
              <span className="flex items-center gap-2 font-semibold"><Globe size={16} />{p.name}</span>
              <span className="block text-xs mt-1 text-slate-300">{p.note}</span>
              <span className={`inline-block text-xs font-bold mt-2 px-2 py-1 rounded ${p.status === 'ready' ? 'bg-emerald-900 text-emerald-200' : 'bg-amber-950 text-amber-200'}`}>
                {p.status === 'ready' ? 'Ready now' : 'Waiting for the portal name'}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="font-semibold mb-2">2. Pick what to fetch</h3>
        <div className="flex flex-wrap gap-2">
          {portal.scopes.map((s) => (
            <button key={s.id} className={chip(scopeIds.includes(s.id))} disabled={busy} onClick={() => toggleScope(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="font-semibold mb-2">3. Sign-in for this run</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          <input className="bg-slate-800 border border-slate-600 rounded p-3" placeholder="Portal email" value={user} onChange={(e) => setUser(e.target.value)} disabled={busy} autoComplete="off" />
          <input className="bg-slate-800 border border-slate-600 rounded p-3" placeholder="Portal password" type="password" value={pass} onChange={(e) => setPass(e.target.value)} disabled={busy} autoComplete="off" />
        </div>
        <p className="text-xs text-slate-400 mt-2 flex items-center gap-1"><Lock size={12} /> Used once, held only in this tab. Never saved, never sent anywhere else.</p>
        <button className="text-xs text-emerald-300 underline mt-1" disabled={busy} onClick={() => { setUser(SAMPLE_USER); setPass(SAMPLE_PASS); }}>
          Fill the sample sign-in
        </button>
      </div>

      <button
        className="w-full sm:w-auto bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-bold text-lg rounded-lg px-8 py-4 flex items-center justify-center gap-2"
        disabled={busy || !scopeIds.length || !user || !pass}
        onClick={approveRun}
      >
        {busy ? <Loader2 className="animate-spin" size={20} /> : <Play size={20} />}
        {busy ? 'Agent working...' : 'Approve run'}
      </button>

      {(busy || steps.length > 0) && (
        <div className="rounded-lg border border-slate-600 p-4">
          <h3 className="font-semibold mb-2">Agent at work</h3>
          <ul className="text-sm space-y-1">
            {steps.map((s, i) => (
              <li key={i} className="flex items-start gap-2"><CheckCircle2 size={15} className="text-emerald-400 mt-0.5 shrink-0" /><span>{s}</span></li>
            ))}
            {busy && <li className="flex items-start gap-2"><Loader2 size={15} className="animate-spin mt-0.5 shrink-0" /><span>Working...</span></li>}
          </ul>
        </div>
      )}
      <iframe
        ref={frameRef}
        title="Agent view of the practice portal"
        className={busy || steps.length > 0 ? 'w-full h-64 rounded border border-slate-600 bg-white' : 'hidden'}
      />

      {error && <p role="alert" className="text-amber-200 bg-amber-950 rounded p-3 text-sm">Run stopped: {error}. Nothing was sealed or sent.</p>}

      {result && (
        <div className="rounded-lg border border-emerald-700 bg-emerald-950 p-4 space-y-5">
          <h3 className="font-bold text-lg flex items-center gap-2"><ShieldCheck size={18} /> Run {result.runId} · evidence ready</h3>
          <p className="text-xs text-slate-300 break-all">Run fingerprint SHA-256: <span className="font-mono">{result.runDigest}</span></p>
          {result.tables.map((t) => (
            <div key={t.scope}>
              <h4 className="font-semibold mb-2">{t.label} <span className="text-xs text-slate-300">({t.rows.length} rows, fetched live)</span></h4>
              <div className="overflow-x-auto rounded border border-slate-600">
                <table className="w-full text-sm bg-slate-900">
                  <thead><tr>{t.columns.map((c, i) => <th key={i} className="text-left p-2 border-b border-slate-600 text-slate-300 whitespace-nowrap">{c}</th>)}</tr></thead>
                  <tbody>
                    {t.rows.map((r, i) => (
                      <tr key={i}>{r.map((c, j) => <td key={j} className={`p-2 border-b border-slate-700 ${/^[-−]?R[\s\u00A0]?\d/.test(c) ? 'text-right whitespace-nowrap tabular-nums font-semibold' : ''}`}>{c}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
          {result.captures.map((c) => (
            <div key={c.scope} className="rounded border border-slate-600 p-3 bg-slate-900">
              <h4 className="font-semibold">Original screenshot · {c.filename}</h4>
              <img src={c.pngDataUrl} alt={'Original agent screenshot of ' + c.scope} className="w-full rounded mt-2 border border-slate-700" />
              <p className="text-xs break-all mt-2 font-mono text-slate-300">SHA-256 {c.sha256} · {c.byteSize} bytes</p>
              <a className="inline-flex items-center gap-1 mt-2 bg-emerald-800 hover:bg-emerald-700 rounded px-4 py-2 text-sm font-semibold" href={c.pngDataUrl} download={c.filename}>
                <Download size={14} /> Download original
              </a>
            </div>
          ))}
          <p className="text-xs text-slate-400">Originals live only in this browser tab. Nothing was sealed to the Vault, no claim state changed, nothing was sent anywhere. Download what you want to keep.</p>
        </div>
      )}
    </section>
  );
}
