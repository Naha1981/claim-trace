import React from 'react';
import { PATTERN_KINDS, PATTERNS, type PatternKind, type Planted } from '../../lib/engine/patternLab';
import type { NetLead, RuleId } from '../../lib/engine/collisionRules';
import { LeadCard } from '../network/LeadCard';
import { plainLead } from '../../lib/lookbackReport';
import { postJob, waitForJob } from './labApi';
import { ProgressBar } from './ProgressBar';

// "Plant your own pattern": someone in the room picks a pattern, the app adds
// it to a synthetic book of 20,000 claims, scans again and shows the lead.

type PlantResult = { seed: number; pattern: Planted & { plain: string }; found: boolean; found_by: RuleId | null; leads: NetLead[]; lookalikes_flagged: number; claims: number; scan_ms: number };

export function PlantPanel({ seed }: { seed: number | null }) {
  const [kind, setKind] = React.useState<PatternKind>('shared_bank');
  const [busy, setBusy] = React.useState(false);
  const [pct, setPct] = React.useState(0);
  const [phase, setPhase] = React.useState('');
  const [error, setError] = React.useState('');
  const [res, setRes] = React.useState<PlantResult | null>(null);
  const go = async () => {
    setBusy(true); setError(''); setRes(null);
    try {
      const job = await postJob<PlantResult>('/api/lookback/plant', { pattern: kind, ...(seed ? { seed } : {}) });
      const done = await waitForJob<PlantResult>(job.id, (j) => { setPhase(j.phase); setPct(j.pct); });
      setRes(done.result!);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="ct-lab-panel" aria-label="Plant your own pattern" data-testid="lab-plant">
      <h2>Plant your own pattern</h2>
      <p>Pick a pattern. The app hides it in a synthetic book of 20,000 claims{seed ? ` (the book from seed ${seed.toLocaleString('en-ZA')})` : ''}, scans the whole book again and shows what it finds.</p>
      <div className="ct-lab-row">
        <label>Pattern
          <select aria-label="Pattern to plant" value={kind} onChange={(e) => setKind(e.target.value as PatternKind)} disabled={busy} data-testid="plant-kind">
            {PATTERN_KINDS.map((k) => <option key={k} value={k}>{PATTERNS[k].label}</option>)}
          </select>
        </label>
        <button type="button" className="ct-lab-btn" onClick={() => void go()} disabled={busy} data-testid="plant-go">Plant it and scan</button>
      </div>
      <p className="ct-muted">{PATTERNS[kind].plain}</p>
      {busy && <ProgressBar pct={pct} label={phase} />}
      {error && <p className="ct-lab-error" role="alert">{error}</p>}
      {res && (
        <div data-testid="plant-result">
          <p className={res.found ? 'ct-lab-note' : 'ct-lab-error'}>
            {res.found ? `Found by rule ${res.found_by}` : 'Not found'}: {res.pattern.label} on {res.pattern.refs.length} claim{res.pattern.refs.length === 1 ? '' : 's'} ({res.pattern.refs.join(', ')}), in {(res.scan_ms / 1000).toFixed(1)} seconds over {res.claims.toLocaleString('en-ZA')} claims. Look-alikes wrongly flagged: {res.lookalikes_flagged}.
          </p>
          <div>
            {res.leads.map((l) => <LeadCard key={l.id} lead={l}><p className="ct-lab-plain"><strong>What matched:</strong> {plainLead(l).what_matched}</p></LeadCard>)}
          </div>
        </div>
      )}
    </section>
  );
}
