import React from 'react';
import { fmtR, pct, reconFetch, ReconError, shortHash, type ChainView, type Proof } from '../../lib/reconClient';
import { ReconGate } from './ReconShared';

type ProofResponse = { label: 'uploaded' | 'demo'; demo_files: number; chain: ChainView; proof: Proof };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(2, 4)}`;

export function RegulatorProofView({ onNavigate }: { onNavigate: (route: '/intake-snapshot' | '/reconcile' | '/login') => void }) {
  const [data, setData] = React.useState<ProofResponse | null>(null);
  const [error, setError] = React.useState<ReconError | null>(null);
  React.useEffect(() => {
    reconFetch<ProofResponse>('/proof').then(setData, (e) => setError(e as ReconError));
  }, []);
  const p = data?.proof;

  return (
    <ReconGate error={error} onSignIn={() => onNavigate('/login')}>
      <div className="ct-recon">
        {data && data.demo_files > 0 && <p className="ct-note">Sample data: {data.demo_files} file{data.demo_files === 1 ? '' : 's'} here are from a demonstration workspace.</p>}
        <section className="ct-kpis" aria-label="Regulator proof">
          <div className="ct-card ct-kpi">
            <span>Files checked field by field before assessment</span>
            <strong className="is-green">{p ? pct(p.checked_share) : '—'}</strong>
            <small className="ct-muted">{p ? `${p.files_checked_before_assessment} of ${p.files_assessed} files assessed` : ''}</small>
          </div>
          <div className="ct-card ct-kpi">
            <span>Override rate on low-confidence fields</span>
            <strong className="is-blue">{p ? pct(p.override_rate) : '—'}</strong>
            <small className="ct-muted">{p ? `${p.low_confidence_corrected + p.low_confidence_overridden} changed of ${p.low_confidence_reviewed} checked` : ''}</small>
          </div>
          <div className="ct-card ct-kpi">
            <span>Rand found</span>
            <strong className="is-amber">{p ? fmtR(p.portfolio.rand_found_zar) : '—'}</strong>
            <small className="ct-muted">Paid on values the outcome did not support</small>
          </div>
          <div className="ct-card ct-kpi">
            <span>Rand protected</span>
            <strong className="is-green">{p ? fmtR(p.portfolio.rand_protected_zar) : '—'}</strong>
            <small className="ct-muted">Put right before any payment</small>
          </div>
        </section>

        {p && p.files === 0 && (
          <section className="ct-card ct-empty" aria-label="No files yet">
            <h2>No files recorded yet</h2>
            <p>The figures fill in as claims are imported, checked and closed. Nothing here is estimated.</p>
            <button type="button" className="ct-btn ct-btn-primary" onClick={() => onNavigate('/intake-snapshot')}>Go to intake snapshot</button>
          </section>
        )}

        {p && p.files > 0 && (
          <div className="ct-recon-proof">
            <section className="ct-card ct-recon-wide" aria-label="Variance trend by month">
              <header className="ct-recon-head"><h2>Variance trend by month</h2><span className="ct-muted">{p.portfolio.files_closed} files closed</span></header>
              <div className="ct-recon-trend"><Trend trend={p.trend} /></div>
            </section>

            <section className="ct-card" aria-label="Portfolio reconciliation">
              <header className="ct-recon-head"><h2>Reconciliation on closed files</h2></header>
              <dl className="ct-dl">
                <div><dt>Files with any variance</dt><dd>{p.portfolio.files_with_variance} of {p.portfolio.files_closed} ({pct(p.portfolio.share_with_variance)})</dd></div>
                <div><dt>Field variances</dt><dd>{p.portfolio.field_variances}</dd></div>
                <div><dt>Corrected before payment</dt><dd>{p.portfolio.corrected}</dd></div>
                <div><dt>Leakage (paid as captured, proved wrong)</dt><dd>{p.portfolio.leakage}</dd></div>
                <div><dt>Low-confidence fields confirmed, then proved wrong</dt><dd>{p.confirmed_then_proved_wrong}</dd></div>
              </dl>
              <div className="ct-recon-actions"><button type="button" className="ct-btn ct-btn-outline" onClick={() => onNavigate('/reconcile')}>Open a file and export its evidence pack</button></div>
            </section>

            <section className="ct-card" aria-label="Escalation triggers">
              <header className="ct-recon-head"><h2>Escalation triggers</h2></header>
              <ul className="ct-recon-bullets">{p.escalation_triggers.map((t) => <li key={t}>{t}</li>)}</ul>
              <dl className="ct-dl">
                <div><dt>Fields captured</dt><dd>{p.fields_captured}</dd></div>
                <div><dt>Below {p.low_confidence_below} confidence</dt><dd>{p.low_confidence_fields}</dd></div>
                <div><dt>Of those, checked by a person</dt><dd>{p.low_confidence_reviewed}</dd></div>
                <div><dt>Confirmed · corrected · overrode</dt><dd>{p.low_confidence_confirmed} · {p.low_confidence_corrected} · {p.low_confidence_overridden}</dd></div>
              </dl>
            </section>

            <section className="ct-card" aria-label="Who signs off">
              <header className="ct-recon-head"><h2>Who checks and who signs off</h2></header>
              <dl className="ct-dl">
                <div><dt>Checks intake fields</dt><dd>Assessor, claims manager, investigator</dd></div>
                <div><dt>Opens for assessment</dt><dd>Assessor, claims manager</dd></div>
                <div><dt>Seals the outcome</dt><dd>Claims manager, head of recoveries</dd></div>
              </dl>
              <p className="ct-muted ct-recon-hint">Every change needs a reason. Every record names the person and the time, and is sealed in one hash chain.</p>
              <p className="ct-muted">Chain {data!.chain.valid ? 'intact' : 'broken'} · {data!.chain.records} records · Merkle root <code>{shortHash(data!.chain.merkle_root ?? '')}</code></p>
            </section>
          </div>
        )}

        <details className="ct-card ct-recon-basis">
          <summary>What regulators are asking</summary>
          <ul>
            <li><strong>South Africa.</strong> PPR rule 17.2 needs an adequate claims management framework. The SARB, FSCA and PA paper of 1 Dec 2026 proposes risk tiers and names agentic AI; comments close 26 Feb 2027.</li>
            <li><strong>United Kingdom.</strong> The FCA (19 Oct 2026) lists rubber-stamp human review as poor practice.</li>
            <li><strong>United States.</strong> The NAIC asks whether overrides happen and are recorded with reasons.</li>
            <li><strong>European Union.</strong> EIOPA (Aug 2025) expects defined oversight roles and training.</li>
          </ul>
          <p className="ct-muted">Manual audits typically sample about 2% of files. This screen covers every recorded file.</p>
        </details>
      </div>
    </ReconGate>
  );
}

function Trend({ trend }: { trend: Proof['trend'] }) {
  if (!trend.length) return <p className="ct-muted">The trend starts once the first claim is closed.</p>;
  const max = Math.max(1, ...trend.map((m) => m.files_closed));
  const w = 40;
  const gap = 28;
  const h = 120;
  const width = Math.max(trend.length * (w + gap) + gap, 240);
  return (
    <>
      <div>
      <svg className="ct-trend" width={width} height={h + 34} viewBox={`0 0 ${width} ${h + 34}`} role="img" aria-label="Files closed and files with a variance, by month">
        {trend.map((m, i) => {
          const x = gap + i * (w + gap);
          const all = (m.files_closed / max) * h;
          const varH = (m.files_with_variance / max) * h;
          return (
            <g key={m.month}>
              <rect className="ct-trend-all" x={x} y={h - all} width={w} height={all} rx={4} />
              <rect className="ct-trend-var" x={x} y={h - varH} width={w} height={varH} rx={4} />
              <text x={x + w / 2} y={h + 16} textAnchor="middle">{monthLabel(m.month)}</text>
              <text x={x + w / 2} y={h + 30} textAnchor="middle" className="ct-trend-sub">{m.files_closed ? Math.round((m.files_with_variance / m.files_closed) * 100) : 0}%</text>
            </g>
          );
        })}
      </svg>
      <p className="ct-trend-key"><span className="ct-trend-swatch is-all" aria-hidden="true" /> Files closed <span className="ct-trend-swatch is-var" aria-hidden="true" /> With a variance</p>
      </div>
      <div className="ct-table-wrap">
        <table className="ct-table">
          <thead><tr><th scope="col">Month</th><th scope="col">Closed</th><th scope="col">With variance</th><th scope="col">Leakage fields</th><th scope="col">Rand found</th><th scope="col">Rand protected</th></tr></thead>
          <tbody>{trend.map((m) => <tr key={m.month}><th scope="row">{monthLabel(m.month)}</th><td>{m.files_closed}</td><td>{m.files_with_variance}</td><td>{m.leakage}</td><td>{fmtR(m.rand_found_zar)}</td><td>{fmtR(m.rand_protected_zar)}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}
