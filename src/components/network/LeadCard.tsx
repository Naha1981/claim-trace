import React from 'react';
import type { NetLead } from '../../lib/engine/collisionRules';

// One collision-rule lead: the pattern, how it compares with peers, how sure
// the match is, the likely innocent reason, the next check and whether the
// payment waits. Shared by the look-back screen and the claim panel.

const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`);
const roleText = (r: string) => r.replace(/_/g, ' ');

export function HoldBadge({ hold }: { hold: boolean }) {
  return hold
    ? <span className="ct-pill is-bad" data-testid="hold-yes">Hold payment: yes</span>
    : <span className="ct-pill is-ok" data-testid="hold-no">Hold payment: no</span>;
}

export function LeadCard({ lead, holding, status, children, onOpenClaim }: {
  lead: Pick<NetLead, 'rule' | 'rule_label' | 'pattern' | 'claim_refs' | 'matched' | 'measure' | 'match_confidence' | 'match_basis' | 'strength' | 'innocent' | 'next_check' | 'hold' | 'hold_reason' | 'checked_at'>;
  /** Whether the hold still applies (stored leads: false once explained). */
  holding?: boolean;
  status?: React.ReactNode;
  children?: React.ReactNode;
  onOpenClaim?: (ref: string) => void;
}) {
  const hold = holding ?? lead.hold;
  return (
    <article className="ct-net-lead" data-rule={lead.rule}>
      <header className="ct-net-lead-head">
        <span className="ct-pill">Rule {lead.rule.toUpperCase()}</span>
        <span className={`ct-pill ${lead.strength === 'strong' ? 'is-warn' : ''}`}>{lead.strength === 'strong' ? 'Strong pattern' : 'Moderate pattern'}</span>
        <HoldBadge hold={hold} />
        {status}
      </header>
      <h4>{lead.pattern}</h4>
      <p className="ct-muted ct-net-rule">{lead.rule_label}</p>
      <dl className="ct-net-measure">
        <div><dt>This</dt><dd>{lead.measure.observed}</dd></div>
        <div><dt>Compared with</dt><dd>{lead.measure.baseline || '—'}</dd></div>
        {lead.measure.multiple !== null && <div><dt>Times peers</dt><dd>{lead.measure.multiple}×{lead.measure.peer_rate !== null ? ` (peer rate ${pct(lead.measure.peer_rate)})` : ''}</dd></div>}
        <div><dt>Same party?</dt><dd>{Math.round(lead.match_confidence * 100)}% sure · {lead.match_basis}</dd></div>
      </dl>
      {hold && lead.hold_reason && <p className="ct-net-hold" role="note"><strong>Why the payment waits:</strong> {lead.hold_reason}</p>}
      {!hold && <p className="ct-muted ct-net-lane">The payment stays in the 4-hour lane while someone looks.</p>}
      <p><strong>Likely innocent reason:</strong> {lead.innocent}</p>
      <p><strong>Next check:</strong> {lead.next_check}</p>
      <details className="ct-net-matched">
        <summary>Claims and matched fields ({lead.claim_refs.length} claim{lead.claim_refs.length === 1 ? '' : 's'})</summary>
        <div className="ct-table-wrap">
          <table className="ct-table">
            <thead><tr><th scope="col">Claim</th><th scope="col">Role</th><th scope="col">Value</th><th scope="col">Source</th></tr></thead>
            <tbody>
              {lead.matched.slice(0, 40).map((m, i) => (
                <tr key={`${m.claim_ref}:${m.role}:${i}`}>
                  <td>{onOpenClaim ? <button type="button" className="ct-link-btn" onClick={() => onOpenClaim(m.claim_ref)}>{m.claim_ref}</button> : m.claim_ref}</td>
                  <td>{roleText(m.role)}</td>
                  <td>{m.label}</td>
                  <td className="ct-muted">{m.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {lead.matched.length > 40 && <p className="ct-muted">Showing 40 of {lead.matched.length} matched fields.</p>}
        <p className="ct-muted">Checked {lead.checked_at.slice(0, 16).replace('T', ' ')} UTC.</p>
      </details>
      {children}
    </article>
  );
}
