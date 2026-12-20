import React from 'react';
import '../manager.css'; // kept so stylesheet loading for other pages is unchanged
import { Ban, Check, Download, FileSearch, Globe, Info, Keyboard, Lock, MousePointerClick, Play, ShieldCheck, SkipForward, X } from 'lucide-react';
import { sha256Hex } from '../lib/engine/lawrenceChecks';
import { getSession } from '../lib/engine/tenantAccess';

// Browser agent: a scripted visit to a fictional company registry page.
// Every typing or clicking step needs a person's approval, and the agent never
// submits a form. Nothing here browses the live web.

export const ALLOW = ['cipc.sample.test', 'registry.sample.test'];
type Kind = 'open' | 'read' | 'type' | 'click';
type State = 'todo' | 'done' | 'skipped';
interface Step { kind: Kind; title: string; detail: string; gated: boolean; Icon: typeof Globe }
export const PLAN: Step[] = [
  { kind: 'open', title: 'Open registry page', detail: 'cipc.sample.test', gated: false, Icon: Globe },
  { kind: 'read', title: 'Read company record', detail: 'Name, year, directors', gated: false, Icon: FileSearch },
  { kind: 'type', title: 'Type company name', detail: 'Into the search box', gated: true, Icon: Keyboard },
  { kind: 'click', title: 'Click Search', detail: 'Search button only', gated: true, Icon: MousePointerClick },
];
const RECORD = { name: 'Eternal Rest Funeral Parlours', year: '2019', directors: '2 (sample names withheld)' };

interface Shot { step: string; sha: string; url: string; at: string; sample?: boolean }
interface Row { at: string; step: string; who: string; result: string; sample?: boolean }

const SAMPLE_ROWS: Row[] = [
  { at: '27 Nov 09:14', step: 'Open registry page', who: 'Not needed', result: 'Page opened', sample: true },
  { at: '27 Nov 09:15', step: 'Type company name', who: 'Sipho (claims manager)', result: 'Approved, typed', sample: true },
  { at: '27 Nov 09:15', step: 'Submit request form', who: 'Nobody', result: 'Blocked, agent never submits', sample: true },
];

function drawPage(step: number, label: string): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 640; c.height = 400; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 640, 400);
  g.fillStyle = '#e5e7eb'; g.fillRect(0, 0, 640, 34); g.fillStyle = '#111827'; g.font = '13px sans-serif'; g.fillText('https://cipc.sample.test/company/EternalRest  (sample page)', 12, 22);
  g.fillStyle = '#065f46'; g.fillRect(0, 34, 640, 44); g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.fillText('Sample company registry', 16, 63);
  g.fillStyle = '#111827'; g.font = '15px sans-serif';
  const lines = [`Company: ${RECORD.name} (sample)`, `Registered: ${RECORD.year}, status in business`, `Directors: ${RECORD.directors}`, step >= 3 ? `Search box: ${RECORD.name}` : 'Search box: (empty)', step >= 4 ? 'Results: 1 match' : 'Results: not searched yet', '', 'Step ' + step + ': ' + label];
  lines.forEach((t, i) => g.fillText(t, 16, 120 + i * 30));
  g.fillStyle = '#6b7280'; g.font = '12px sans-serif'; g.fillText('Rendered by ClaimTrace from the sample page. Fictional data.', 16, 385);
  return c;
}
async function capture(step: number, label: string, at: string, sample = false): Promise<Shot> {
  const blob: Blob = await new Promise((res) => drawPage(step, label).toBlob((b) => res(b as Blob), 'image/png'));
  return { step: label, sha: await sha256Hex(await blob.arrayBuffer()), url: URL.createObjectURL(blob), at, sample };
}
const now = () => new Date().toTimeString().slice(0, 5);

const card = 'rounded-2xl border border-slate-200 bg-white ns-light-surface';
const btn = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed';
const primary = `${btn} bg-emerald-700 hover:bg-emerald-600 text-white`;
const quiet = `${btn} border border-slate-300 text-slate-700 hover:bg-slate-50`;

export function BrowserAgentLab() {
  const user = getSession();
  const who = user?.name ?? 'Visitor';
  const readOnly = user?.role === 'auditor';
  const [site, setSite] = React.useState(ALLOW[0]);
  const [states, setStates] = React.useState<State[]>(PLAN.map(() => 'todo'));
  const [times, setTimes] = React.useState<string[]>(PLAN.map(() => ''));
  const [rows, setRows] = React.useState<Row[]>([]);
  const [shots, setShots] = React.useState<Shot[]>([]);
  const [samples, setSamples] = React.useState<Shot[]>([]);
  const [msg, setMsg] = React.useState('');
  const [panel, setPanel] = React.useState(false);
  const allowed = ALLOW.includes(site.trim().toLowerCase());
  const current = states.findIndex((s) => s === 'todo');

  React.useEffect(() => {
    let live = true;
    Promise.all([capture(1, 'Open registry page', '27 Nov 09:14', true), capture(3, 'Type company name', '27 Nov 09:15', true)])
      .then((s) => { if (live) setSamples(s); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  React.useEffect(() => {
    if (!panel) return;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(false); };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, [panel]);

  const log = (step: string, approver: string, result: string) => setRows((r) => [{ at: now(), step, who: approver, result }, ...r]);
  function act(k: number, skip: boolean) {
    const s = PLAN[k];
    if (!allowed) { setMsg(`Blocked: ${site.trim() || 'this site'} is not on the allow list.`); log(s.title, 'Nobody', `Blocked, ${site.trim() || 'empty site'} not allowed`); return; }
    if (readOnly) { setMsg('Read-only role: you can view runs but not approve steps.'); return; }
    setMsg('');
    setStates((x) => x.map((v, i) => (i === k ? (skip ? 'skipped' : 'done') : v)));
    setTimes((x) => x.map((v, i) => (i === k ? now() : v)));
    if (skip) { log(s.title, who, 'Skipped by a person'); return; }
    log(s.title, s.gated ? who : 'Not needed', s.gated ? 'Approved, done' : 'Done');
    void capture(k + 1, s.title, now()).then((shot) => setShots((x) => [shot, ...x]));
  }
  function reset() { setStates(PLAN.map(() => 'todo')); setMsg(''); }

  const found = states[1] === 'done';
  const vault = [...shots, ...samples];
  const allRows = [...rows, ...SAMPLE_ROWS];

  return (
    <div className="space-y-4 mt-4" data-testid="browser-agent">
      <section className={`${card} p-4 flex flex-wrap items-start justify-between gap-3`}>
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2"><Globe size={20} aria-hidden="true" /> Browser agent · practice simulation</h2>
          <p className="text-sm text-slate-600 mt-1">Practice simulation only. No live website, insurer portal or local computer is accessed.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="map-chip amber">Fictional data</span>
          <span className="map-chip green"><Lock size={12} aria-hidden="true" className="mr-1" />Never submits forms</span>
          <button type="button" className="text-sm font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1" onClick={() => setPanel(true)} aria-haspopup="dialog"><Info size={14} aria-hidden="true" /> About this screen and safety</button>
        </div>
      </section>

      <section className={`${card} p-4`} aria-label="Plan">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-bold">Plan</h3>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2 font-semibold">Site
              <input aria-label="Site" value={site} onChange={(e) => { setSite(e.target.value); reset(); }} className="rounded-lg border border-slate-300 px-2.5 py-1 text-sm font-normal w-48" />
            </label>
            <span className={`map-chip ${allowed ? 'green' : 'amber'}`}>{allowed ? 'On allow list' : 'Not allowed'}</span>
            {current === -1 && <button type="button" className={quiet} onClick={reset}>Run again</button>}
          </div>
        </div>
        <ol className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 mt-3" data-testid="plan">
          {PLAN.map((s, k) => {
            const st = states[k]; const isNow = k === current;
            const label = st === 'done' ? 'Done' : st === 'skipped' ? 'Skipped' : s.gated ? 'Needs approval' : 'Ready';
            const tone = st === 'done' ? 'green' : st === 'skipped' ? '' : s.gated ? 'amber' : '';
            return (
              <li key={s.kind} data-testid={`step-${k + 1}`} className={`rounded-xl border p-3 flex flex-col gap-2 ${isNow ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-slate-200'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-500">Step {k + 1}</span>
                  <span className={`map-chip ${tone}`}>{label}</span>
                </div>
                <p className="font-bold flex items-center gap-2"><s.Icon size={16} aria-hidden="true" /> {s.title}</p>
                <p className="text-xs text-slate-500">{s.detail}</p>
                {st !== 'todo' ? <p className="mt-auto pt-1 text-xs font-semibold text-slate-500 flex items-center gap-1.5">{st === 'done' ? <Check size={14} aria-hidden="true" className="text-emerald-700" /> : <SkipForward size={14} aria-hidden="true" />}{st === 'done' ? 'Done' : 'Skipped'} at {times[k]}</p> : <div className="flex gap-2 mt-auto pt-1">
                  {s.gated
                    ? <button type="button" className={primary} disabled={!isNow} onClick={() => act(k, false)} aria-label={`Approve step ${k + 1}`}><Check size={14} aria-hidden="true" /> Approve</button>
                    : <button type="button" className={primary} disabled={!isNow} onClick={() => act(k, false)} aria-label={`Run step ${k + 1}`}><Play size={14} aria-hidden="true" /> Run step</button>}
                  <button type="button" className={quiet} disabled={!isNow} onClick={() => act(k, true)} aria-label={`Skip step ${k + 1}`}><SkipForward size={14} aria-hidden="true" /> Skip</button>
                </div>}
              </li>
            );
          })}
        </ol>
        <p role="status" data-testid="ba-msg" className={msg ? 'mt-3 text-sm font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center gap-2' : 'sr-only'}>{msg && <Ban size={14} aria-hidden="true" />}{msg}</p>
      </section>

      <div className="grid lg:grid-cols-2 gap-4">
        <section className={`${card} p-4`} data-testid="found">
          <div className="flex items-center justify-between gap-2"><h3 className="font-bold">What the agent found</h3><span className={`map-chip ${found ? 'green' : ''}`}>{found ? 'Read from sample page' : 'Not read yet'}</span></div>
          <dl className="grid grid-cols-3 gap-3 mt-3 text-sm">
            {[['Company', RECORD.name], ['Registered', RECORD.year], ['Directors', RECORD.directors]].map(([k, v]) => (
              <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-semibold mt-0.5">{found ? v : '—'}</dd></div>
            ))}
          </dl>
          <p className="text-xs text-slate-500 mt-3">A lead only. A record can lag a recent change.</p>
        </section>

        <section className={`${card} p-4`} data-testid="shots">
          <div className="flex items-center justify-between gap-2"><h3 className="font-bold">Evidence Vault</h3><span className="text-xs text-slate-500">{vault.length} screenshots</span></div>
          <ul className="mt-3 space-y-2 max-h-72 overflow-y-auto pr-1">
            {vault.map((x, k) => (
              <li key={x.url} className="flex items-center gap-3 rounded-lg border border-slate-200 p-2">
                <img src={x.url} alt={`Screenshot: ${x.step}`} width={72} height={45} className="rounded border border-slate-200 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{x.step} {x.sample && <span className="map-chip ml-1">Sample</span>}</p>
                  <p className="text-xs text-slate-500 truncate" title={x.sha}>{x.at} · SHA-256 <code>{x.sha}</code></p>
                </div>
                <a href={x.url} download={`browser-agent-${k + 1}.png`} className="text-emerald-700 hover:text-emerald-600" aria-label={`Download ${x.step} screenshot`}><Download size={16} aria-hidden="true" /></a>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className={`${card} p-4`}>
        <h3 className="font-bold">Audit log</h3>
        <div className="overflow-x-auto mt-3">
          <table className="w-full text-sm" data-testid="ba-log">
            <thead><tr className="text-left text-xs text-slate-500 border-b border-slate-200"><th className="py-2 pr-3 font-semibold">Time</th><th className="py-2 pr-3 font-semibold">Step</th><th className="py-2 pr-3 font-semibold">Who approved</th><th className="py-2 font-semibold">Result</th></tr></thead>
            <tbody>
              {allRows.map((r, k) => (
                <tr key={k} className="border-b border-slate-100 last:border-0">
                  <td className="py-2 pr-3 whitespace-nowrap text-slate-600">{r.at}</td>
                  <td className="py-2 pr-3 font-semibold">{r.step}</td>
                  <td className="py-2 pr-3 text-slate-600">{r.who}</td>
                  <td className="py-2 text-slate-600">{r.result}{r.sample && <span className="map-chip ml-2">Sample</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {panel && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={() => setPanel(false)}>
          <aside role="dialog" aria-modal="true" aria-label="About this screen and safety" className={`${card} rounded-none h-full w-full max-w-md p-5 overflow-y-auto`} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h3 className="font-bold flex items-center gap-2"><ShieldCheck size={18} aria-hidden="true" /> About this screen and safety</h3>
              <button type="button" className={quiet} onClick={() => setPanel(false)} aria-label="Close" autoFocus><X size={16} aria-hidden="true" /></button></div>
            <ul className="list-disc pl-5 mt-4 space-y-2 text-sm text-slate-600">
              <li>This screen replays a scripted visit to a fictional registry page.</li>
              <li>No live browsing, no sign-ins and no stored passwords.</li>
              <li>Allowed sites: {ALLOW.join(', ')}. Anything else is blocked.</li>
              <li>Typing and clicking need a person's approval. Reading does not.</li>
              <li>The agent never submits a form. A person does that outside ClaimTrace.</li>
              <li>Each step saves a PNG screenshot with its SHA-256 fingerprint.</li>
              <li>What the agent finds is a lead, never a finding. Registry records can lag.</li>
              <li>A real deployment runs the same plan in a locked, allow-listed browser.</li>
            </ul>
          </aside>
        </div>
      )}
    </div>
  );
}
