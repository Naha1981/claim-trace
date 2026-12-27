import React from 'react';
import '../manager.css';
import { runRetro, CHUNK, type RetroResult, type ChunkStat } from '../lib/engine/retroAudit';
import { formatZar } from '../utils/format';
import { csvRow } from '../lib/csvCell';
import { fromRandInput } from '../lib/money';

export function RetroAudit() {
  const [res, setRes] = React.useState<RetroResult | null>(null);
  const [prog, setProg] = React.useState<ChunkStat[]>([]);
  const [busy, setBusy] = React.useState(false);
  function go() {
    setBusy(true); setProg([]); setRes(null);
    setTimeout(() => { const seen: ChunkStat[] = []; const r = runRetro(12000, c => { seen.push(c); }); setProg(seen); setRes(r); setBusy(false); }, 30);
  }
  const csv = () => { if (!res) return; const rows = ['claim_ref,class,amount_zar,tier,why', ...res.candidates.map(c => csvRow([c.claim_ref, c.cls, c.amount_zar, c.tier, c.why]))]; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' })); a.download = 'claimtrace-retro-candidates.csv'; a.click(); };
  return <div className="mw-page" data-testid="retro">
    <h1>Six-month retrospective audit</h1>
    <p className="mw-grey">Scans a fictional paid-claims file in chunks of {CHUNK.toLocaleString()} rows, then checks across chunk edges. It lists candidates only. Values stay at zero until a person verifies and Finance signs twice.</p>
    <button className="mw-btn" onClick={go} disabled={busy}>{busy ? 'Auditing...' : 'Run the six-month audit'}</button>
    {res && <div data-testid="retro-out">
      <section className="mw-panel"><h2>Chunks</h2><table className="mw-table"><thead><tr><th>Chunk</th><th>Rows</th><th>Flagged claims</th><th>Time</th></tr></thead><tbody>{prog.map(c => <tr key={c.n}><td>{c.n}</td><td>{c.rows.toLocaleString()}</td><td>{c.flagged}</td><td>{c.ms} ms</td></tr>)}</tbody></table><p>{res.rows.toLocaleString()} rows in {res.chunks.length} chunks.</p></section>
      <section className="mw-panel"><h2>Candidates by class (exposure, not savings)</h2>
        <table className="mw-table" data-testid="retro-classes"><thead><tr><th>Class</th><th>Meaning</th><th>Claims</th><th>Candidate exposure</th><th>Fee rate if verified and signed</th></tr></thead><tbody>
          <tr><td>A</td><td>Not yet paid, payment can be held</td><td>{res.counts.A}</td><td>{formatZar(fromRandInput(res.exposure.A))}</td><td>15%</td></tr>
          <tr><td>B</td><td>Paid, repeated evidence found after payment</td><td>{res.counts.B}</td><td>{formatZar(fromRandInput(res.exposure.B))}</td><td>7.5%</td></tr>
          <tr><td>C</td><td>Lead only</td><td>{res.counts.C}</td><td>{formatZar(fromRandInput(res.exposure.C))}</td><td>0%</td></tr></tbody></table>
        <p>Protected {formatZar(fromRandInput(res.protectedZar))}, saved {formatZar(fromRandInput(res.savedZar))}, found {formatZar(fromRandInput(res.foundZar))}, recovered {formatZar(fromRandInput(res.recoveredZar))}. Duplicate-payment surplus candidate: {formatZar(fromRandInput(res.overpaymentSurplus))}.</p></section>
      <section className="mw-panel"><h2>Accuracy on the planted file</h2><p data-testid="retro-recall">Planted cases found: {res.plantedFound} of {res.planted} ({(res.recall * 100).toFixed(0)}%). High-tier claims: {res.tier1}, of which planted: {res.tier1PlantedOrFlagged}. Planted innocents in the High tier: {res.tier1 - res.tier1PlantedOrFlagged}. Fictional data, so this shows the engine works, not what a real insurer file will give.</p>{res.ppr && <p>Deadline clock on open funeral claims: {res.ppr.open} open, {res.ppr.late} past two business days from the claim date in the file.</p>}</section>
      <p><button className="mw-btn" onClick={csv}>Export candidates CSV</button> <button className="mw-btn" onClick={() => window.print()}>Print or save the board PDF</button> <a href="/value-board">Open the value board</a></p>
      <p className="mw-grey">A flag is a lead for a person to review. Innocent explanations are listed on each claim in the six-month review. Nothing here is held, rejected or sent.</p>
    </div>}
  </div>;
}
