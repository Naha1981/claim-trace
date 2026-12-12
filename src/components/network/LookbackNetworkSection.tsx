import React from 'react';
import type { CollisionResult, RuleId } from '../../lib/engine/collisionRules';
import { LeadCard } from './LeadCard';

// "Where claims meet" on a look-back file: the collision rules over the whole
// uploaded book, in memory only. Every result is a lead for a person.

export function LookbackNetworkSection({ network, synthetic }: { network: CollisionResult; synthetic: boolean }) {
  const [rule, setRule] = React.useState<'all' | 'hold' | RuleId>('all');
  const ran = network.rules.filter((r) => r.state === 'ran');
  const skipped = network.rules.filter((r) => r.state !== 'ran');
  const shown = network.leads.filter((l) => (rule === 'all' ? true : rule === 'hold' ? l.hold : l.rule === rule));
  return (
    <section className="network-box ct-net" aria-label="Where claims meet" data-testid="lookback-network">
      <h3>Where claims meet</h3>
      <p className="network-safety">Leads, not findings · rates compared with peers · thresholds illustrative, not calibrated{synthetic ? ' · SYNTHETIC data' : ''}</p>
      <div className="network-stats">
        <span><b>{network.leads.length}</b>lead{network.leads.length === 1 ? '' : 's'}</span>
        <span><b>{network.lane.hold_claims.length}</b>claims where the payment should wait</span>
        <span><b>{network.lane.in_lane.toLocaleString('en-ZA')}</b>claims stay in the 4-hour lane</span>
        <span><b>{ran.length} of {network.rules.length}</b>rules could run on this file</span>
      </div>
      <details className="network-info">
        <summary>Rules, baselines and what this file lacks</summary>
        <div className="network-table-wrap">
          <table className="network-table">
            <thead><tr><th>Rule</th><th>Ran?</th><th>Leads</th><th>Baseline in this book</th></tr></thead>
            <tbody>
              {network.rules.map((r) => (
                <tr key={r.rule}>
                  <td><strong>{r.rule.toUpperCase()}</strong> {r.label}</td>
                  <td>{r.state === 'ran' ? 'Yes' : r.state === 'off' ? 'Off' : 'Skipped'}</td>
                  <td>{r.state === 'ran' ? r.leads : '—'}</td>
                  <td className="network-muted">{r.baseline ?? r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {skipped.length > 0 && <p className="network-muted">Skipped rules need columns this file does not have. Nothing is guessed.</p>}
        <p className="network-muted">Own book only: other insurers' claims are not used. {network.cross_insurer_feeds.map((f) => `${f.label}: ${f.note}`).join(' ')}</p>
      </details>
      <details className="network-info">
        <summary>What these rules cannot catch</summary>
        <ul className="network-links">{network.honest_limits.map((t) => <li key={t}>{t}</li>)}</ul>
      </details>
      {network.leads.length > 0 && (
        <label>Show<select aria-label="Filter network leads" value={rule} onChange={(e) => setRule(e.target.value as typeof rule)}>
          <option value="all">All leads ({network.leads.length})</option>
          <option value="hold">Payment should wait ({network.leads.filter((l) => l.hold).length})</option>
          {ran.filter((r) => r.leads > 0).map((r) => <option key={r.rule} value={r.rule}>Rule {r.rule.toUpperCase()}: {r.label} ({r.leads})</option>)}
        </select></label>
      )}
      <div className="ct-net-leads">
        {shown.slice(0, 60).map((l) => <LeadCard key={l.id} lead={l} />)}
      </div>
      {shown.length > 60 && <p className="network-muted">Showing 60 of {shown.length} leads.</p>}
      {network.leads.length === 0 && <p>No patterns across claims in this file.</p>}
    </section>
  );
}
