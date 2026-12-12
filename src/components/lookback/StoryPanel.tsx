import React from 'react';
import type { NetLead } from '../../lib/engine/collisionRules';
import type { ClaimCheck } from '../../lib/engine/patternLab';
import { LeadCard } from '../network/LeadCard';
import { plainLead } from '../../lib/lookbackReport';
import { postJob, waitForJob } from './labApi';
import { ProgressBar } from './ProgressBar';

// One story case, before and after. Before: four claims, each normal on its
// own. After: the same doctor, parlour and bank account link them.

type StoryRow = { claim_ref: string; deceased: string; claimant_relationship: string; province: string; amount_zar: string; claim_date: string; household: string; doctor: string; funeral_parlour: string; bank_account: string; address: string; checks: ClaimCheck[] };
type StoryResult = { claims: number; scan_ms: number; rows: StoryRow[]; shared: Array<{ field: string; shared: boolean; values: number }>; links: { doctor: string; funeral_parlour: string; bank_account: string }; leads: NetLead[]; lane: { held: number; in_lane: number } };

const FIELD: Record<string, string> = { doctor: 'Doctor', funeral_parlour: 'Funeral parlour', bank_account: 'Bank account', address: 'Address', phone: 'Phone', household: 'Household', policyholder_id: 'Policyholder' };

/** A small fixed-layout network: claims on the left, the shared doctor, parlour and account on the right. */
export function StoryNetwork({ claims, links }: { claims: string[]; links: Array<{ kind: string; label: string }> }) {
  const W = 640, H = 300;
  const cy = (i: number, n: number) => 40 + (i * (H - 80)) / Math.max(1, n - 1);
  return (
    <svg className="ct-lab-graph" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${claims.length} claims linked by ${links.map((l) => l.kind).join(', ')}`} data-testid="story-graph">
      {claims.map((c, i) => links.map((l, j) => <line key={`${c}-${l.kind}`} x1={150} y1={cy(i, claims.length)} x2={470} y2={cy(j, links.length)} className={`ct-lab-edge is-${l.kind}`} />))}
      {claims.map((c, i) => (
        <g key={c} transform={`translate(150 ${cy(i, claims.length)})`}>
          <rect x={-130} y={-16} width={130} height={32} rx={6} className="ct-lab-node is-claim" />
          <text x={-65} y={5} textAnchor="middle" className="ct-lab-node-text">{c}</text>
        </g>
      ))}
      {links.map((l, j) => (
        <g key={l.kind} transform={`translate(470 ${cy(j, links.length)})`}>
          <rect x={0} y={-18} width={160} height={36} rx={18} className={`ct-lab-node is-${l.kind}`} />
          <text x={80} y={-2} textAnchor="middle" className="ct-lab-node-text is-small">{FIELD[l.kind] ?? l.kind}</text>
          <text x={80} y={12} textAnchor="middle" className="ct-lab-node-text is-small">{l.label.length > 24 ? `${l.label.slice(0, 23)}…` : l.label}</text>
        </g>
      ))}
    </svg>
  );
}

export function StoryPanel() {
  const [res, setRes] = React.useState<StoryResult | null>(null);
  const [view, setView] = React.useState<'before' | 'after'>('before');
  const [busy, setBusy] = React.useState(false);
  const [pct, setPct] = React.useState(0);
  const [error, setError] = React.useState('');
  const load = async () => {
    setBusy(true); setError('');
    try {
      const job = await postJob<StoryResult>('/api/lookback/story');
      const done = await waitForJob<StoryResult>(job.id, (j) => setPct(j.pct));
      setRes(done.result!); setView('before');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  React.useEffect(() => { void load(); }, []);
  return (
    <section className="ct-lab-panel" aria-label="Story case" data-testid="lab-story">
      <h2>One story case</h2>
      <div className="ct-lab-row">
        <button type="button" className={`ct-lab-btn ${view === 'before' ? '' : 'is-quiet'}`} onClick={() => setView('before')} aria-pressed={view === 'before'} data-testid="story-before">Before: one claim at a time</button>
        <button type="button" className={`ct-lab-btn ${view === 'after' ? '' : 'is-quiet'}`} onClick={() => setView('after')} aria-pressed={view === 'after'} data-testid="story-after">After: claims checked together</button>
      </div>
      {busy && <ProgressBar pct={pct} label="Building the story book" />}
      {error && <p className="ct-lab-error" role="alert">{error}</p>}
      {res && view === 'before' && (
        <div data-testid="story-before-view">
          <p className="ct-lab-big">Four claims. Each one looks normal on its own.</p>
          <div className="ct-lab-cards">
            {res.rows.map((r) => (
              <article key={r.claim_ref} className="ct-lab-card">
                <h4>{r.claim_ref}</h4>
                <p className="ct-muted">{r.province} · R{Number(r.amount_zar).toLocaleString('en-ZA')} · death {r.claim_date}</p>
                <ul className="ct-lab-checks">{r.checks.map((c) => <li key={c.label} className={c.ok ? 'is-run' : 'is-skip'}><span aria-hidden="true">{c.ok ? '✓' : '!'}</span> {c.label} <span className="ct-muted">({c.detail})</span></li>)}</ul>
                <p><span className="ct-pill is-ok">Would pay in the 4-hour lane</span></p>
              </article>
            ))}
          </div>
        </div>
      )}
      {res && view === 'after' && (
        <div data-testid="story-after-view">
          <p className="ct-lab-big">The same doctor, the same parlour and the same bank account link them, across {res.rows.length} different households.</p>
          <StoryNetwork claims={res.rows.map((r) => r.claim_ref)} links={[{ kind: 'doctor', label: res.links.doctor }, { kind: 'funeral_parlour', label: res.links.funeral_parlour }, { kind: 'bank_account', label: `Account ${res.links.bank_account}` }]} />
          <p className="ct-muted">Shared: {res.shared.filter((s) => s.shared).map((s) => FIELD[s.field] ?? s.field).join(', ')}. Not shared: {res.shared.filter((s) => !s.shared).map((s) => FIELD[s.field] ?? s.field).join(', ')}, so these are not one family.</p>
          <p className="ct-muted">A busy doctor or parlour on its own is normal. It is the bank account receiving payouts for four unrelated households that raises the lead; the doctor and parlour are shown so the investigator sees the whole picture.</p>
          <div>
            {res.leads.map((l) => <LeadCard key={l.id} lead={l}><p className="ct-lab-plain"><strong>What matched:</strong> {plainLead(l).what_matched}</p></LeadCard>)}
          </div>
          <p className="ct-muted">Found in {(res.scan_ms / 1000).toFixed(1)} seconds among {res.claims.toLocaleString('en-ZA')} claims. {res.lane.in_lane.toLocaleString('en-ZA')} other claims stay in the 4-hour lane.</p>
        </div>
      )}
    </section>
  );
}
