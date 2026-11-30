import { IntegrationAuditor } from './CaseDesk';
import React from 'react';
import '../manager.css';
import * as C from '../lib/engine/connectors';

export function ConnectorsLab() {
  const [key, setKey] = React.useState('gmail');
  const [q, setQ] = React.useState('CLM-2026-00887');
  const [hash, setHash] = React.useState<Record<string, string>>({});
  const [drafts, setDrafts] = React.useState<C.Draft[]>([]);
  const [picked, setPicked] = React.useState<string[]>(['gmail', 'calendar', 'whatsapp', 'drive', 'slack', 'teams']);
  const [x, setX] = React.useState<ReturnType<typeof C.correlate> | null>(null);
  const [vault, setVault] = React.useState<{ id: string; sha: string }[]>([]);
  const c = C.CONNECTORS.find(k => k.key === key)!;
  const hits = C.search(c, q);
  async function hashIt(id: string, text: string) { const sha = await C.sha256(text); setHash(h => ({ ...h, [id]: sha })); setVault(v => v.some(e => e.sha === sha) ? v : [...v, { id, sha }]); }
  const draft = () => setDrafts(d => [...d, { id: d.length + 1, connector: c.name, action: c.gated, status: 'awaiting approval' }]);
  const decide = (id: number, s: C.Draft['status']) => setDrafts(d => d.map(e => e.id === id ? { ...e, status: s } : e));
  return <div className="mw-page" data-testid="connectors-lab">
    <h1>Connected apps: investigator agents</h1>
    <p className="mw-grey">Sample feeds with fictional data. Each panel is read-only. These are not connected to a real account. Real access comes later through Composio with the customer's own sign-in. Every outward action waits for a human approval.</p>
    <p role="tablist">{C.CONNECTORS.map(k => <button key={k.key} className="mw-btn" role="tab" aria-selected={k.key === key} data-testid={`conn-${k.key}`} onClick={() => setKey(k.key)}>{k.name}</button>)}</p>
    <section className="mw-panel" data-testid="conn-panel">
      <h2>{c.name} agent</h2>
      <p>Via {c.via}. Scope: {c.scope}. Needs approval: <b>{c.gated}</b>.</p>
      <label>Search by claim ref, claimant, policy, broker or agent <input aria-label="Search" value={q} onChange={e => setQ(e.target.value)} /></label>
      <ul data-testid="conn-hits">{hits.map(i => <li key={i.id}><b>{i.title}</b>: {i.text} <span className="mw-grey">({i.claim}, {i.agent})</span>
        {i.attachment && <> <button className="mw-btn" onClick={() => hashIt(i.id, i.attachment!)}>Hash attachment</button> {hash[i.id] && <code>{hash[i.id].slice(0, 16)}... saved to Evidence Vault</code>}</>}</li>)}</ul>
      <p><b>Summary:</b> {hits.length} item(s) in {c.name} mention this claim. Lead for review, not a finding.</p>
      <p><b>Innocent explanations:</b> {C.INNOCENT.join(' ')}</p>
      <button className="mw-btn" onClick={draft}>Draft: {c.gated}</button>
    </section>
    <section className="mw-panel"><h2>Approval queue</h2>
      {drafts.length === 0 ? <p>No drafts yet. Nothing has been sent.</p> : <table className="mw-table" data-testid="drafts"><tbody>{drafts.map(d => <tr key={d.id}><td>{d.connector}: {d.action}</td><td>{d.status}</td><td>{d.status === 'awaiting approval' && <><button className="mw-btn" onClick={() => decide(d.id, 'approved (sample only, nothing sent)')}>Approve</button> <button className="mw-btn" onClick={() => decide(d.id, 'rejected')}>Reject</button></>}</td></tr>)}</tbody></table>}
    </section>
    <section className="mw-panel" data-testid="cross"><h2>Cross-tool agent</h2>
      <p>{C.CONNECTORS.slice(0, 6).map(k => <label key={k.key} style={{ marginRight: 10 }}><input type="checkbox" checked={picked.includes(k.key)} onChange={e => setPicked(p => e.target.checked ? [...p, k.key] : p.filter(z => z !== k.key))} /> {k.name}</label>)}</p>
      <button className="mw-btn" onClick={() => setX(C.correlate(picked))}>Correlate</button>
      {x && <div data-testid="cross-out"><p>Sources: {x.sources.join(', ')}</p><ul>{x.lines.map(l => <li key={l}>{l}</li>)}</ul><p><b>Innocent explanations:</b> {C.INNOCENT.join(' ')}</p><p><b>Recommendation:</b> {x.recommendation}</p></div>}
    </section>
    <section className="mw-panel"><h2>Evidence Vault (sample)</h2>{vault.length === 0 ? <p>Empty. Hash an attachment above.</p> : <ul data-testid="vault">{vault.map(v => <li key={v.sha}>{v.id}: {v.sha}</li>)}</ul>}</section>
    <IntegrationAuditor />
  </div>;
}
