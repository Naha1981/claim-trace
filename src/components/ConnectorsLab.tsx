import { IntegrationAuditor } from './CaseDesk';
import React from 'react';
import '../manager.css';
import * as C from '../lib/engine/connectors';
import { LIVE_TOOLKIT_FOR_PANEL, liveSearch, liveSearchErrorText, liveSearchStatus, type LiveSearchAnswer, type LiveSearchStatus } from '../lib/tools/connectTools';

export function ConnectorsLab() {
  const [key, setKey] = React.useState('gmail');
  const [q, setQ] = React.useState('CLM-2026-00887');
  const [hash, setHash] = React.useState<Record<string, string>>({});
  const [drafts, setDrafts] = React.useState<C.Draft[]>([]);
  const [picked, setPicked] = React.useState<string[]>(['gmail', 'calendar', 'whatsapp', 'drive', 'slack', 'teams']);
  const [x, setX] = React.useState<ReturnType<typeof C.correlate> | null>(null);
  const [vault, setVault] = React.useState<{ id: string; sha: string }[]>([]);
  const [live, setLive] = React.useState<LiveSearchStatus>({ enabled: false, connected: [] });
  const [liveAns, setLiveAns] = React.useState<LiveSearchAnswer | null>(null);
  const [liveErr, setLiveErr] = React.useState('');
  const [liveBusy, setLiveBusy] = React.useState(false);
  React.useEffect(() => { let on = true; liveSearchStatus().then(s => { if (on) setLive(s); }); return () => { on = false; }; }, []);
  const c = C.CONNECTORS.find(k => k.key === key)!;
  const hits = C.search(c, q);
  const liveToolkit = LIVE_TOOLKIT_FOR_PANEL[key];
  const canLive = Boolean(liveToolkit && live.enabled && live.connected.includes(liveToolkit));
  const liveHere = liveAns && liveAns.toolkit === liveToolkit ? liveAns : null;
  async function runLive() {
    if (!liveToolkit) return;
    setLiveBusy(true); setLiveErr(''); setLiveAns(null);
    try { setLiveAns(await liveSearch(liveToolkit, q)); } catch (e) { setLiveErr(liveSearchErrorText(e instanceof Error ? e.message : String(e))); } finally { setLiveBusy(false); }
  }
  async function hashIt(id: string, text: string) { const sha = await C.sha256(text); setHash(h => ({ ...h, [id]: sha })); setVault(v => v.some(e => e.sha === sha) ? v : [...v, { id, sha }]); }
  const draft = () => setDrafts(d => [...d, { id: d.length + 1, connector: c.name, action: c.gated, status: 'awaiting approval' }]);
  const decide = (id: number, s: C.Draft['status']) => setDrafts(d => d.map(e => e.id === id ? { ...e, status: s } : e));
  return <div className="mw-page" data-testid="connectors-lab">
    <h1>Connected apps: investigator agents</h1>
    <p className="mw-grey">Sample feeds with fictional data, plus live read-only search of connected demo accounts through Composio where switched on. Every result is labelled Live or Sample. Each panel is read-only. Every outward action waits for a human approval. Composio is for demos and is replaced by the insurer's own integrations at onboarding.</p>
    <p role="tablist">{C.CONNECTORS.map(k => <button key={k.key} className="mw-btn" role="tab" aria-selected={k.key === key} data-testid={`conn-${k.key}`} onClick={() => { setKey(k.key); setLiveErr(''); }}>{k.name}</button>)}</p>
    <section className="mw-panel" data-testid="conn-panel">
      <h2>{c.name} agent</h2>
      <p>Via {c.via}. Scope: {c.scope}. Needs approval: <b>{c.gated}</b>.</p>
      <label>Search by claim ref, claimant, policy, broker or agent <input aria-label="Search" value={q} onChange={e => setQ(e.target.value)} /></label>
      <div data-testid="conn-live" className="mw-grey" style={{ margin: '8px 0' }}>
        {!liveToolkit ? <span>Live search: not offered for {c.name} in the demo. Sample feed only.</span>
          : !live.enabled ? <span>Live search: switched off on this server. Sample feed only.</span>
          : !canLive ? <span>Live search: connect {c.name} on the Connected Apps page (demo account only) to search it live.</span>
          : <><button className="mw-btn" onClick={runLive} disabled={liveBusy} data-testid="conn-live-search">{liveBusy ? 'Searching...' : `Search ${c.name} live (read-only)`}</button> <span>Uses the connected demo account through Composio. Never type ID or bank numbers.</span></>}
        {liveErr && <p role="alert" data-testid="conn-live-error">{liveErr}</p>}
      </div>
      {liveHere && <div data-testid="conn-live-results">
        <h3>Live results <span className="mw-src live">Live</span></h3>
        <p className="mw-grey">{liveHere.notice}</p>
        {liveHere.results.length === 0 ? <p>No live items match this search.</p> : <ul>{liveHere.results.map((r, i) => <li key={i}><span className="mw-src live">Live</span> <b>{r.title}</b>{r.text ? `: ${r.text}` : ''} <span className="mw-grey">{[r.from, r.date, r.attachments ? `${r.attachments} attachment(s)` : ''].filter(Boolean).join(' \u00b7 ')}</span>{r.link && <> <a href={r.link} target="_blank" rel="noopener noreferrer">Open</a></>}
          {' '}<button className="mw-btn ghost" onClick={() => hashIt(`live-${liveHere.toolkit}-${i + 1}`, `${r.title}\n${r.text}`)}>Hash text</button> {hash[`live-${liveHere.toolkit}-${i + 1}`] && <code>{hash[`live-${liveHere.toolkit}-${i + 1}`].slice(0, 16)}... saved to Evidence Vault</code>}</li>)}</ul>}
      </div>}
      <h3>Sample feed <span className="mw-src">Sample</span></h3>
      <ul data-testid="conn-hits">{hits.map(i => <li key={i.id}><span className="mw-src">Sample</span> <b>{i.title}</b>: {i.text} <span className="mw-grey">({i.claim}, {i.agent})</span>
        {i.attachment && <> <button className="mw-btn" onClick={() => hashIt(i.id, i.attachment!)}>Hash attachment</button> {hash[i.id] && <code>{hash[i.id].slice(0, 16)}... saved to Evidence Vault</code>}</>}</li>)}</ul>
      <p><b>Summary:</b> {hits.length} sample item(s){liveHere ? ` and ${liveHere.count} live item(s)` : ''} in {c.name} match this search. Lead for review, not a finding.</p>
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
