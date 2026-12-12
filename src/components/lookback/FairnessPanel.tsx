import React from 'react';
import type { PeerCheck } from '../../lib/engine/collisionRules';
import { RULE_SHORT } from '../../lib/engine/columnMapping';
import { LeadCard } from '../network/LeadCard';
import { THRESHOLD_NOTE } from '../../lib/lookbackReport';
import type { BlindResult } from './BlindTestPanel';
import { postJob, waitForJob } from './labApi';
import { ProgressBar } from './ProgressBar';

// Fairness: the busy doctor, large parlour, big household and burial society
// in the test book were NOT flagged, and why (peer comparison or how the rule
// works). Then a held lead is marked explained and its hold released.

const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;

function PeerLine({ c }: { c: PeerCheck }) {
  return (
    <tr>
      <td>Rule {c.rule}{c.variant ? ` (${c.variant.replace('_', ' ')})` : ''} · {RULE_SHORT[c.rule]}</td>
      <td>{c.count.toLocaleString('en-ZA')} of {c.total.toLocaleString('en-ZA')} {c.what} ({pct(c.rate)})</td>
      <td>{c.peer_rate ? pct(c.peer_rate) : '—'}</td>
      <td>{c.floor ? pct(c.floor) : '—'}</td>
      <td>{c.flagged ? 'Flagged' : 'Not flagged'}</td>
      <td className="ct-muted">{c.reason}</td>
    </tr>
  );
}

export function FairnessPanel({ result, onResult }: { result: BlindResult | null; onResult: (r: BlindResult) => void }) {
  const [busy, setBusy] = React.useState(false);
  const [p, setP] = React.useState(0);
  const [error, setError] = React.useState('');
  const [reason, setReason] = React.useState('');
  const [explained, setExplained] = React.useState('');
  const load = async () => {
    setBusy(true); setError(''); setExplained(''); setReason('');
    try {
      const job = await postJob<BlindResult>('/api/lookback/blind', { with_hold: true });
      const done = await waitForJob<BlindResult>(job.id, (j) => setP(j.pct));
      onResult(done.result!);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  if (!result) {
    return (
      <section className="ct-lab-panel" aria-label="Fairness" data-testid="lab-fairness">
        <h2>Fairness: who was left alone, and why</h2>
        <p>This screen uses a hidden-pattern test book.</p>
        <button type="button" className="ct-lab-btn" onClick={() => void load()} disabled={busy}>Build a test book</button>
        {busy && <ProgressBar pct={p} label="Building and scanning 20,000 synthetic claims" />}
        {error && <p className="ct-lab-error" role="alert">{error}</p>}
      </section>
    );
  }
  const looks = result.scorecard.lookalike_results;
  const checks = result.network.peer_checks ?? [];
  const holdLead = result.network.leads.find((l) => l.hold);
  const held = new Set(result.network.leads.filter((l) => l.hold && !(explained && l.id === holdLead?.id)).flatMap((l) => l.claim_refs));
  return (
    <section className="ct-lab-panel" aria-label="Fairness" data-testid="lab-fairness">
      <h2>Fairness: who was left alone, and why</h2>
      <p className="ct-muted">From the test book with seed {result.seed.toLocaleString('en-ZA')}. Rates are compared with peers, after allowing for chance. {THRESHOLD_NOTE}</p>
      {looks.map((l) => {
        const mine = checks.filter((c) => c.label.toLowerCase() === l.subject.toLowerCase());
        return (
          <article key={l.kind} className="ct-lab-card is-wide" data-testid={`fair-${l.kind}`}>
            <h3>{l.label}: {l.flagged ? <span className="ct-pill is-bad">flagged</span> : <span className="ct-pill is-ok">not flagged</span>}</h3>
            <p>{l.plain} <span className="ct-muted">({l.subject}, {l.refs.length} claims)</span></p>
            {mine.length > 0 && (
              <div className="ct-table-wrap"><table className="ct-table">
                <thead><tr><th scope="col">Rule</th><th scope="col">This one</th><th scope="col">Peers</th><th scope="col">Line for a lead</th><th scope="col">Result</th><th scope="col">Why</th></tr></thead>
                <tbody>{mine.map((c) => <PeerLine key={`${c.rule}-${c.variant}`} c={c} />)}</tbody>
              </table></div>
            )}
            {l.kind === 'big_household' && <p className="ct-muted">Why: all five claims carry the same household reference. Rule d only looks at an account, phone or address shared by unrelated households (two or more), and rule e needs at least three. One family sharing one account is normal.</p>}
            {l.kind === 'burial_society' && <p className="ct-muted">Why: the policyholder is the society, recorded by its registration number, not a person's 13-digit ID number. Rule f looks for one person paying cover on many unrelated lives, so it does not count the society as one person. If a society were captured under a person's ID, rule f would raise a lead, and its innocent explanation names burial societies.</p>}
            {l.kind === 'rural_office' && <p className="ct-muted">Why: rule j compares a doctor with the other doctors at the same office. When every doctor at an office is slow, the office is slow, not the doctor.</p>}
          </article>
        );
      })}
      <h3>A lead marked explained, and its hold released</h3>
      {holdLead ? (
        <div data-testid="fair-release">
          <p className="ct-lab-lane"><strong>{held.size}</strong> claims held in this book · <strong>{(result.network.claims - held.size).toLocaleString('en-ZA')}</strong> in the 4-hour lane</p>
          <LeadCard lead={holdLead} holding={!explained} status={explained ? <span className="ct-pill is-ok">Explained</span> : undefined}>
            {!explained ? (
              <div className="ct-lab-explain">
                <label>Why this is innocent (required)
                  <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: second claim was a duplicate capture, cancelled" aria-label="Reason the lead is explained" />
                </label>
                <button type="button" className="ct-lab-btn is-quiet" disabled={reason.trim().length < 5} onClick={() => setExplained(reason.trim())} data-testid="fair-mark-explained">Mark explained and release the hold</button>
              </div>
            ) : <p className="ct-lab-note">Explained: {explained}. The hold is released and the claims go back to the 4-hour lane. The lead stays on record with the reason.</p>}
          </LeadCard>
        </div>
      ) : (
        <div>
          <p>The latest hidden-pattern test book happened to contain no payment hold. Build one that has a held lead to see it explained and released.</p>
          <button type="button" className="ct-lab-btn" onClick={() => void load()} disabled={busy} data-testid="fair-build-hold">Build a test book with a held lead</button>
          {busy && <ProgressBar pct={p} label="Building and scanning 20,000 synthetic claims" />}
          {error && <p className="ct-lab-error" role="alert">{error}</p>}
        </div>
      )}
    </section>
  );
}
