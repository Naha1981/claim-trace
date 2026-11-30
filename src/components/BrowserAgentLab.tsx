import React from 'react';
import '../manager.css';
import { sha256Hex } from '../lib/engine/lawrenceChecks';

const ALLOW = ['cipc.sample.test', 'registry.sample.test'];
interface Step { kind: 'open' | 'read' | 'type' | 'click' | 'submit'; label: string; gated: boolean }
const PLAN: Step[] = [
  { kind: 'open', label: 'Open the sample company registry page (cipc.sample.test)', gated: false },
  { kind: 'read', label: 'Read the sample company record: Eternal Rest Funeral Parlours, registered 2019, 2 directors', gated: false },
  { kind: 'type', label: 'Type the company name into the search box', gated: true },
  { kind: 'click', label: 'Click "Search"', gated: true },
  { kind: 'submit', label: 'Submit a document request form', gated: true },
];
interface Shot { step: string; sha: string; url: string; at: string }
function drawPage(step: number, label: string): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 640; c.height = 400; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 640, 400);
  g.fillStyle = '#e5e7eb'; g.fillRect(0, 0, 640, 34); g.fillStyle = '#111827'; g.font = '13px sans-serif'; g.fillText('https://cipc.sample.test/company/EternalRest  (sample page)', 12, 22);
  g.fillStyle = '#065f46'; g.fillRect(0, 34, 640, 44); g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.fillText('Sample company registry', 16, 63);
  g.fillStyle = '#111827'; g.font = '15px sans-serif';
  const lines = ['Company: Eternal Rest Funeral Parlours (sample)', 'Registered: 2019, status in business', 'Directors: 2 (sample names withheld)', step >= 3 ? 'Search box: Eternal Rest Funeral Parlours' : 'Search box: (empty)', step >= 4 ? 'Results: 1 match' : 'Results: not searched yet', '', 'Step ' + step + ': ' + label.slice(0, 58)];
  lines.forEach((t, i) => g.fillText(t, 16, 120 + i * 30));
  g.fillStyle = '#6b7280'; g.font = '12px sans-serif'; g.fillText('Rendered by ClaimTrace from the sample page. Fictional data.', 16, 385);
  return c;
}
export function BrowserAgentLab() {
  const [shots, setShots] = React.useState<Shot[]>([]);
  async function shoot(step: number, label: string) {
    const c = drawPage(step, label);
    const blob: Blob = await new Promise(res => c.toBlob(b => res(b as Blob), 'image/png'));
    const sha = await sha256Hex(await blob.arrayBuffer());
    setShots(x => [...x, { step: label, sha, url: URL.createObjectURL(blob), at: new Date().toISOString().slice(11, 19) }]);
  }
  const [site, setSite] = React.useState('cipc.sample.test');
  const [i, setI] = React.useState(0);
  const [log, setLog] = React.useState<string[]>([]);
  const [msg, setMsg] = React.useState('');
  const allowed = ALLOW.includes(site.trim().toLowerCase());
  const add = (s: string) => setLog(l => [...l, `${new Date().toISOString().slice(11, 19)} ${s}`]);
  const step = PLAN[i];
  function run(approved: boolean) {
    if (!allowed) { setMsg('Blocked: this site is not on the allow list.'); add(`blocked ${site}`); return; }
    if (!step) return;
    if (step.kind === 'submit') { setMsg('Stopped before submit. The agent never submits forms. A person does that outside this screen.'); add('stopped before submit'); return; }
    if (step.gated && !approved) return;
    add(`${step.gated ? 'approved by a person: ' : ''}${step.label}`); setMsg(''); setI(i + 1); void shoot(i + 1, step.label);
  }
  return <div className="mw-page" data-testid="browser-agent">
    <h1>Browser agent (computer use)</h1>
    <p className="mw-grey">Sample pages only. This screen replays a scripted visit to a sample registry page, with no live browsing, no sign-ins and no stored passwords. A real browser agent runs the same plan inside a locked, allow-listed browser. Typing, clicking and submitting need a person's approval, and it never submits a form.</p>
    <p><label>Site <input aria-label="Site" value={site} onChange={e => { setSite(e.target.value); setI(0); setLog([]); setMsg(''); }} /></label> <span className="mw-grey">Allow list: {ALLOW.join(', ')}</span></p>
    <section className="mw-panel"><h2>Plan</h2>
      <ol data-testid="plan">{PLAN.map((p, k) => <li key={k} style={{ fontWeight: k === i ? 700 : 400 }}>{p.label} {p.gated && <span className="mw-pill">needs approval</span>}</li>)}</ol>
      {step ? (step.gated && step.kind !== 'submit' ? <button className="mw-btn" onClick={() => run(true)}>Approve this step</button> : <button className="mw-btn" onClick={() => run(false)}>{step.kind === 'submit' ? 'Try the submit step' : 'Run this step'}</button>) : <p>Plan finished.</p>}
      <p role="status" data-testid="ba-msg">{msg}</p>
      <p className="mw-grey">What the agent found is a lead only. Innocent explanation: a registry record can lag a recent change of directors.</p>
    </section>
    <section className="mw-panel" data-testid="shots"><h2>Screenshots in the Evidence Vault (sample)</h2>{shots.length === 0 ? <p>None yet. Each step that runs saves a screenshot with its SHA-256.</p> : <ul>{shots.map((x, k) => <li key={k}><img src={x.url} alt={`Screenshot ${k + 1}`} width={160} /> <br />{x.at} {x.step}<br /><code>{x.sha}</code> <a href={x.url} download={`step-${k + 1}.png`}>Download</a></li>)}</ul>}<p className="mw-grey">These are real PNG images of the sample page, drawn by the app and fingerprinted. A real locked browser takes live-page screenshots the same way.</p></section>
    <section className="mw-panel"><h2>Audit log</h2><ul data-testid="ba-log">{log.map((l, k) => <li key={k}>{l}</li>)}</ul></section>
  </div>;
}
