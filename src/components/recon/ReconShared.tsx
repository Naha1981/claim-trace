import React from 'react';
import { fmtR, STATUS_LABEL, type ClaimSummary, type ReconError } from '../../lib/reconClient';

/** Shows sign-in or database messages in place of the screen when a call fails. */
export function ReconGate({ error, onSignIn, children }: { error: ReconError | null; onSignIn: () => void; children: React.ReactNode }) {
  if (error?.signIn) {
    return (
      <section className="ct-card ct-empty" aria-label="Sign in needed">
        <h2>Sign in to see your workspace</h2>
        <p>Intake snapshots belong to your organisation. Sign in, or create an account, to see yours.</p>
        <button type="button" className="ct-btn ct-btn-primary" onClick={onSignIn}>Sign in</button>
      </section>
    );
  }
  if (error) {
    return (
      <section className="ct-card ct-empty" aria-label="Not available">
        <h2>Not available right now</h2>
        <p>{error.message}</p>
      </section>
    );
  }
  return <>{children}</>;
}

export function SampleBadge({ label }: { label: 'uploaded' | 'demo' }) {
  return label === 'demo' ? <span className="ct-pill is-warn">Sample data</span> : null;
}

/** Claim picker with a search box. Open claims first, then closed. */
export function ClaimList({ claims, selected, onSelect, heading, extra, closedFirst = false }: {
  claims: ClaimSummary[]; selected: string; onSelect: (ref: string) => void; heading: string; extra?: React.ReactNode; closedFirst?: boolean;
}) {
  const [q, setQ] = React.useState('');
  const shown = claims
    .filter((c) => !q || c.claim_ref.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => {
      const ca = a.variance ? 1 : 0;
      const cb = b.variance ? 1 : 0;
      return closedFirst ? cb - ca : ca - cb;
    });
  return (
    <aside className="ct-card ct-recon-list" aria-label={heading}>
      <header className="ct-recon-head"><h2>{heading}</h2>{extra}</header>
      <label className="ct-field"><span className="sr-only">Find a claim</span><input type="search" placeholder="Find a claim number" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <ul>
        {shown.map((c) => (
          <li key={c.claim_ref}>
            <button type="button" aria-current={c.claim_ref === selected ? 'true' : undefined} onClick={() => onSelect(c.claim_ref)}>
              <span className="ct-recon-list-main"><strong>{c.claim_ref}</strong><span className="ct-muted">{fmtR(c.amount_claimed_zar)}</span></span>
              <span className="ct-recon-list-meta">
                {c.variance
                  ? <span className={`ct-pill ${c.variance.leakage ? 'is-bad' : c.variance.unexplained ? 'is-warn' : c.variance.variances ? 'is-info' : 'is-ok'}`}>{c.variance.leakage ? `${c.variance.leakage} leakage` : c.variance.unexplained ? `${c.variance.unexplained} unexplained` : c.variance.corrected ? `${c.variance.corrected} corrected` : 'Clean'}</span>
                  : c.awaiting_check ? <span className="ct-pill is-warn">{c.awaiting_check} to check</span> : <span className="ct-pill">{STATUS_LABEL[c.status]}</span>}
              </span>
            </button>
          </li>
        ))}
        {!shown.length && <li className="ct-muted">No claim matches.</li>}
      </ul>
    </aside>
  );
}
