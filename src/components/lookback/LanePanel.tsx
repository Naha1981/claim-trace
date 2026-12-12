import React from 'react';
import { THRESHOLD_NOTE, type LabScanResult } from '../../lib/lookbackReport';

// Speed and lane: most claims pass straight through the 4-hour lane; only the
// hold patterns stop a payment. Other leads go to a person while the payment
// carries on.

export function LanePanel({ result }: { result: LabScanResult | null }) {
  if (!result) return (
    <section className="ct-lab-panel" aria-label="4-hour lane" data-testid="lab-lane">
      <h2>Speed and the 4-hour lane</h2>
      <p>Run the hidden-pattern test or upload a file first. This screen uses the latest result.</p>
    </section>
  );
  const n = result.network.claims;
  const held = result.network.lane.hold_claims.length;
  const leadClaims = new Set(result.network.leads.filter((l) => !l.hold).flatMap((l) => l.claim_refs)).size;
  const clear = n - held;
  const share = (x: number) => (n ? (x / n) * 100 : 0);
  const holds = result.network.leads.filter((l) => l.hold);
  return (
    <section className="ct-lab-panel" aria-label="4-hour lane" data-testid="lab-lane">
      <h2>Speed and the 4-hour lane</h2>
      <p className="ct-lab-big">{clear.toLocaleString('en-ZA')} of {n.toLocaleString('en-ZA')} claims ({share(clear).toFixed(2)}%) go straight through. {held} wait for a person.</p>
      <div className="ct-lab-lanebar" role="img" aria-label={`${clear} claims in the lane, ${held} held`}>
        <div className="ct-lab-lanebar-go" style={{ width: `${Math.max(0.5, share(clear))}%` }} />
        <div className="ct-lab-lanebar-hold" style={{ width: `${Math.max(held ? 0.6 : 0, share(held))}%` }} />
      </div>
      <ul className="ct-lab-plan">
        <li className="is-run"><span aria-hidden="true">✓</span> <strong>{clear.toLocaleString('en-ZA')}</strong> claims stay in the 4-hour lane, including {leadClaims.toLocaleString('en-ZA')} on leads that an investigator looks at while the payment carries on.</li>
        <li className="is-skip"><span aria-hidden="true">–</span> <strong>{held}</strong> claims are held by {holds.length} hold pattern{holds.length === 1 ? '' : 's'}. Only two patterns can stop a payment: the same deceased claimed twice on one policy, and one bank account receiving payouts for three or more unrelated households.</li>
        <li className="is-run"><span aria-hidden="true">✓</span> The whole book was scanned in {(result.summary.elapsed_ms / 1000).toFixed(1)} seconds.</li>
      </ul>
      {holds.length > 0 && (
        <div className="ct-table-wrap"><table className="ct-table">
          <thead><tr><th scope="col">Hold</th><th scope="col">Claims</th><th scope="col">Why the payment waits</th></tr></thead>
          <tbody>{holds.map((l) => <tr key={l.id}><td>Rule {l.rule}: {l.pattern}</td><td>{l.claim_refs.join(', ')}</td><td className="ct-muted">{l.hold_reason}</td></tr>)}</tbody>
        </table></div>
      )}
      <p className="ct-muted">A hold is released as soon as a person marks the lead explained. {THRESHOLD_NOTE}</p>
    </section>
  );
}
