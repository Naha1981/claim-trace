import React from 'react';
import '../manager.css';

const ALLOW = ['cipc.sample.test', 'registry.sample.test'];
interface Step { kind: 'open' | 'read' | 'type' | 'click' | 'submit'; label: string; gated: boolean }
const PLAN: Step[] = [
  { kind: 'open', label: 'Open the sample company registry page (cipc.sample.test)', gated: false },
  { kind: 'read', label: 'Read the sample company record: Eternal Rest Funeral Parlours, registered 2019, 2 directors', gated: false },
  { kind: 'type', label: 'Type the company name into the search box', gated: true },
  { kind: 'click', label: 'Click "Search"', gated: true },
  { kind: 'submit', label: 'Submit a document request form', gated: true },
];
export function BrowserAgentLab() {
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
    add(`${step.gated ? 'approved by a person: ' : ''}${step.label}`); setMsg(''); setI(i + 1);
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
    <section className="mw-panel"><h2>Audit log</h2><ul data-testid="ba-log">{log.map((l, k) => <li key={k}>{l}</li>)}</ul></section>
  </div>;
}
