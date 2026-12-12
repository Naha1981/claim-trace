import React from 'react';
import type { Scorecard } from '../../lib/engine/patternLab';
import { THRESHOLD_NOTE, type LabScanResult } from '../../lib/lookbackReport';
import { postJob, waitForJob } from './labApi';
import { ProgressBar } from './ProgressBar';

// Hidden-pattern test: a fresh synthetic book of 20,000 claims from a random
// seed, with a random set of planted patterns and every innocent look-alike.
// The planted list stays on the server until the scan has finished.

export type BlindResult = LabScanResult & { seed: number; scorecard: Scorecard; scan_ms: number; total_ms: number };
type Run = { seed: number; claims: number; planted: number; found: number; lookalikes: number; flagged: number; other: number; seconds: number };

const runOf = (r: BlindResult): Run => ({ seed: r.seed, claims: r.scorecard.claims, planted: r.scorecard.planted, found: r.scorecard.found, lookalikes: r.scorecard.lookalikes, flagged: r.scorecard.lookalikes_flagged, other: r.scorecard.other_leads, seconds: r.scan_ms / 1000 });

export function BlindTestPanel({ result, onResult }: { result: BlindResult | null; onResult: (r: BlindResult) => void }) {
  const [busy, setBusy] = React.useState(false);
  const [pct, setPct] = React.useState(0);
  const [phase, setPhase] = React.useState('');
  const [error, setError] = React.useState('');
  const [reveal, setReveal] = React.useState(false);
  const [runs, setRuns] = React.useState<Run[]>([]);

  const one = async (label: string): Promise<BlindResult> => {
    const job = await postJob<BlindResult>('/api/lookback/blind', {});
    const done = await waitForJob<BlindResult>(job.id, (j) => { setPhase(`${label}${j.phase}`); setPct(j.pct); });
    return done.result!;
  };
  const runOne = async () => {
    setBusy(true); setError(''); setReveal(false);
    try { const r = await one(''); onResult(r); setRuns((xs) => [...xs, runOf(r)]); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const runFive = async () => {
    setBusy(true); setError(''); setReveal(false);
    try {
      for (let i = 1; i <= 5; i++) { const r = await one(`Seed ${i} of 5 · `); onResult(r); setRuns((xs) => [...xs, runOf(r)]); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const s = result?.scorecard;
  const allGood = runs.length > 0 && runs.every((r) => r.found === r.planted && r.flagged === 0 && r.other === 0);
  return (
    <section className="ct-lab-panel" aria-label="Hidden-pattern test" data-testid="lab-blind">
      <h2>Hidden-pattern test</h2>
      <p>Each run builds a fresh book of 20,000 made-up claims from a random seed. It hides a random set of patterns across the rules and mixes in innocent look-alikes: a busy doctor, a large parlour, a big household, a burial society, a busy agent and a slow rural office. The answer key stays sealed until the scan has finished.</p>
      <div className="ct-lab-row">
        <button type="button" className="ct-lab-btn" onClick={() => void runOne()} disabled={busy} data-testid="run-blind">Run blind test</button>
        <button type="button" className="ct-lab-btn is-quiet" onClick={() => void runFive()} disabled={busy} data-testid="run-five">Run 5 seeds in a row</button>
      </div>
      {busy && <ProgressBar pct={pct} label={phase} />}
      {error && <p className="ct-lab-error" role="alert">{error}</p>}
      {s && result && (
        <div data-testid="blind-scorecard">
          <h3>Scorecard · seed {result.seed.toLocaleString('en-ZA')}</h3>
          <div className="ct-lab-tiles">
            <div className="ct-lab-tile"><b>{s.found} of {s.planted}</b><span>planted patterns found</span></div>
            <div className="ct-lab-tile"><b>{s.lookalikes_flagged} of {s.lookalikes}</b><span>innocent look-alikes wrongly flagged (target 0)</span></div>
            <div className="ct-lab-tile"><b>{s.other_leads}</b><span>leads on ordinary claims</span></div>
            <div className="ct-lab-tile"><b>{(result.scan_ms / 1000).toFixed(1)} s</b><span>to scan {s.claims.toLocaleString('en-ZA')} claims</span></div>
          </div>
          <p className="ct-muted">On synthetic data this shows the logic finds the patterns it was built for. It is not a real-world detection rate: that needs a pilot on your own claims. {THRESHOLD_NOTE}</p>
          {!reveal && <button type="button" className="ct-lab-btn" onClick={() => setReveal(true)} data-testid="reveal-planted">Reveal the planted list</button>}
          {reveal && (
            <>
              <h4>What was planted, and which rule found it</h4>
              <div className="ct-table-wrap"><table className="ct-table" data-testid="planted-list">
                <thead><tr><th scope="col">Planted pattern</th><th scope="col">Claims</th><th scope="col">Found?</th><th scope="col">Found by</th><th scope="col">Payment hold</th></tr></thead>
                <tbody>{s.patterns.map((p) => <tr key={p.id}><td>{p.label}<span className="ct-muted"> · {p.subject}</span></td><td>{p.refs.length}</td><td>{p.found ? 'Yes' : 'No'}</td><td>{p.found_by ? `Rule ${p.found_by}` : '—'}</td><td>{p.held ? 'Yes' : 'No'}</td></tr>)}</tbody>
              </table></div>
              <h4>Innocent look-alikes</h4>
              <div className="ct-table-wrap"><table className="ct-table">
                <thead><tr><th scope="col">Look-alike</th><th scope="col">Claims</th><th scope="col">Flagged?</th></tr></thead>
                <tbody>{s.lookalike_results.map((l) => <tr key={l.kind}><td>{l.label}<span className="ct-muted"> · {l.plain}</span></td><td>{l.refs.length}</td><td>{l.flagged ? `Yes (rule ${l.lead_rules.join(', ')})` : 'No'}</td></tr>)}</tbody>
              </table></div>
            </>
          )}
        </div>
      )}
      {runs.length > 0 && (
        <>
          <h3>Runs this session ({runs.length})</h3>
          <div className="ct-table-wrap"><table className="ct-table" data-testid="blind-runs">
            <thead><tr><th scope="col">Seed</th><th scope="col">Claims</th><th scope="col">Found</th><th scope="col">Look-alikes flagged</th><th scope="col">Leads on ordinary claims</th><th scope="col">Scan time</th></tr></thead>
            <tbody>{runs.map((r, i) => <tr key={`${r.seed}-${i}`}><td>{r.seed.toLocaleString('en-ZA')}</td><td>{r.claims.toLocaleString('en-ZA')}</td><td>{r.found} of {r.planted}</td><td>{r.flagged} of {r.lookalikes}</td><td>{r.other}</td><td>{r.seconds.toFixed(1)} s</td></tr>)}</tbody>
          </table></div>
          <p className={allGood ? 'ct-lab-note' : 'ct-lab-error'}>{allGood ? `Consistent: in all ${runs.length} runs every planted pattern was found and no look-alike was flagged.` : 'Not every run was clean. Look at the runs above before showing this.'}</p>
        </>
      )}
    </section>
  );
}
