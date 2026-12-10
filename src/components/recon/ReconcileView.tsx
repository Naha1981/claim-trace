import React from 'react';
import {
  CLASS_LABEL, CLASS_TONE, claimFromUrl, displayValue, downloadEvidencePack, FIELD_LABELS, fmtR, openWithClaim, reconFetch, ReconError,
  shortHash, SOURCE_LABEL, STATUS_LABEL,
  type ChainView, type ClaimState, type ClaimSummary, type IntakeField, type ReconStatus, type ValueState,
} from '../../lib/reconClient';
import { ClaimList, ReconGate, SampleBadge } from './ReconShared';

type ClaimDetail = { claim: ClaimState; chain: ChainView };
const OUTCOMES = [['paid', 'Paid'], ['declined', 'Declined'], ['closed', 'Closed']] as const;
const shown = (field: IntakeField, v: string, state?: ValueState) => displayValue(field, v, state) || '—';

export function ReconcileView({ onNavigate }: { onNavigate: (route: '/intake-snapshot' | '/login') => void }) {
  const [status, setStatus] = React.useState<ReconStatus | null>(null);
  const [claims, setClaims] = React.useState<ClaimSummary[] | null>(null);
  const [selected, setSelected] = React.useState<string>(claimFromUrl());
  const [detail, setDetail] = React.useState<ClaimDetail | null>(null);
  const [error, setError] = React.useState<ReconError | null>(null);
  const [notice, setNotice] = React.useState('');

  const loadList = React.useCallback(async () => {
    try {
      const [s, l] = await Promise.all([reconFetch<ReconStatus>('/status'), reconFetch<{ claims: ClaimSummary[] }>('/claims')]);
      setStatus(s); setClaims(l.claims); setError(null);
      setSelected((cur) => cur || l.claims.find((c) => !c.variance)?.claim_ref || l.claims[0]?.claim_ref || '');
    } catch (e) { setError(e as ReconError); }
  }, []);
  const loadDetail = React.useCallback(async (ref: string) => {
    if (!ref) { setDetail(null); return; }
    try { setDetail(await reconFetch<ClaimDetail>(`/claims/${encodeURIComponent(ref)}`)); }
    catch (e) { setDetail(null); setNotice((e as Error).message); }
  }, []);
  React.useEffect(() => { void loadList(); }, [loadList]);
  React.useEffect(() => { setNotice(''); void loadDetail(selected); }, [selected, loadDetail]);
  React.useEffect(() => {
    const onPop = () => { const c = claimFromUrl(); if (c) setSelected(c); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const c = detail?.claim;
  const closed = claims?.filter((x) => x.variance) ?? [];

  return (
    <ReconGate error={error} onSignIn={() => onNavigate('/login')}>
      <div className="ct-recon">
        {claims && claims.length === 0 && (
          <section className="ct-card ct-empty" aria-label="No claims yet">
            <h2>Nothing to reconcile yet</h2>
            <p>Claims appear here once they have an intake snapshot.</p>
            <button type="button" className="ct-btn ct-btn-primary" onClick={() => onNavigate('/intake-snapshot')}>Go to intake snapshot</button>
          </section>
        )}
        {claims && claims.length > 0 && (
          <div className="ct-recon-grid">
            <ClaimList claims={claims} selected={selected} onSelect={setSelected} heading={`Claims · ${closed.length} of ${claims.length} closed`} />
            <section className="ct-card ct-recon-detail" aria-label="Outcome and variance">
              {!c && <p className="ct-muted">Choose a claim.</p>}
              {c && (
                <>
                  <header className="ct-recon-head">
                    <div>
                      <h2>{c.claim_ref} <SampleBadge label={c.label} /></h2>
                      <p className="ct-muted">Claimed {fmtR(c.amount_claimed_zar)} · intake frozen {c.captured_at.slice(0, 10)} <button type="button" className="ct-link-btn" onClick={() => openWithClaim('/intake-snapshot', c.claim_ref)}>See intake</button></p>
                    </div>
                    <span className={`ct-pill ${c.outcome ? 'is-ok' : 'is-info'}`}>{STATUS_LABEL[c.status]}</span>
                  </header>
                  {c.outcome
                    ? <VarianceView claim={c} chain={detail!.chain} onNotice={setNotice} />
                    : status?.can_close
                      ? <OutcomeForm claim={c} onDone={async (msg) => { setNotice(msg); await Promise.all([loadList(), loadDetail(c.claim_ref)]); }} />
                      : <p className="ct-note">A claims manager or head of recoveries records the outcome. Your role can read it once it is in.</p>}
                </>
              )}
              {notice && <p className="ct-note" role="status">{notice}</p>}
            </section>
          </div>
        )}
      </div>
    </ReconGate>
  );
}

function OutcomeForm({ claim, onDone }: { claim: ClaimState; onDone: (msg: string) => Promise<void> }) {
  const [outcome, setOutcome] = React.useState<'paid' | 'declined' | 'closed'>('paid');
  const [paid, setPaid] = React.useState('');
  const [due, setDue] = React.useState('');
  const [decided, setDecided] = React.useState('');
  const [ref, setRef] = React.useState('');
  const [proven, setProven] = React.useState<Record<string, string>>({});
  const [msg, setMsg] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const filled = Object.values(proven).filter((v) => v.trim()).length;
  return (
    <form className="ct-recon-outcome" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setMsg('');
      try {
        await reconFetch(`/claims/${encodeURIComponent(claim.claim_ref)}/outcome`, { method: 'POST', body: { outcome, amount_paid_zar: outcome === 'paid' ? paid : 0, amount_due_zar: due, decided_on: decided, settlement_ref: ref, proven } });
        await onDone('Outcome sealed. The variance below is final for this claim.');
      } catch (err) { setMsg((err as Error).message); setBusy(false); }
    }}>
      <h3>Outcome from the settlement record</h3>
      <div className="ct-seg" role="tablist" aria-label="Outcome">
        {OUTCOMES.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={outcome === k} onClick={() => setOutcome(k)}>{label}</button>)}
      </div>
      <div className="ct-recon-form-grid">
        {outcome === 'paid' && <label className="ct-field">Amount paid (R)<input inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} required /></label>}
        <label className="ct-field">Proven entitlement (R), if stated<input inputMode="decimal" value={due} onChange={(e) => setDue(e.target.value)} placeholder="Leave blank if not stated" /></label>
        <label className="ct-field">Decision date<input type="date" value={decided} onChange={(e) => setDecided(e.target.value)} required /></label>
        <label className="ct-field">Settlement reference<input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={80} /></label>
      </div>

      <h3>What the outcome proved</h3>
      <p className="ct-muted">Type what the settlement record shows. Leave a field blank if the record does not state it; blank fields are not compared.</p>
      <div className="ct-table-wrap">
        <table className="ct-table ct-recon-table">
          <thead><tr><th scope="col">Field</th><th scope="col">Decided on</th><th scope="col">Settlement record shows</th></tr></thead>
          <tbody>
            {claim.fields.map((f) => (
              <tr key={f.field}>
                <th scope="row">{FIELD_LABELS[f.field]}</th>
                <td>{shown(f.field, f.current_value, f.reviews.length && f.reviews[f.reviews.length - 1].action !== 'confirmed' ? f.reviews[f.reviews.length - 1].value_state : f.intake.value_state)}<div className="ct-muted ct-recon-who">{SOURCE_LABEL[f.intake.source]} · {f.intake.confidence}</div></td>
                <td>
                  <div className="ct-recon-proven">
                    <input aria-label={`${FIELD_LABELS[f.field]} proven`} value={proven[f.field] ?? ''} onChange={(e) => setProven({ ...proven, [f.field]: e.target.value })} maxLength={300} type={f.field === 'event_date' ? 'date' : 'text'} />
                    {f.current_value && <button type="button" className="ct-link-btn" onClick={() => setProven({ ...proven, [f.field]: f.current_value })}>Same</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="ct-recon-actions">
        <button type="submit" className="ct-btn ct-btn-primary" disabled={busy}>{busy ? 'Sealing…' : `Seal outcome (${filled} of 8 fields compared)`}</button>
      </div>
      <p className="ct-muted ct-recon-hint">Sealing is final. The outcome becomes part of the hash chain and cannot be edited.</p>
      {msg && <p className="ct-note is-bad" role="alert">{msg}</p>}
    </form>
  );
}

function VarianceView({ claim, chain, onNotice }: { claim: ClaimState; chain: ChainView; onNotice: (m: string) => void }) {
  const v = claim.variance!;
  const o = claim.outcome!;
  const [busy, setBusy] = React.useState(false);
  return (
    <>
      <section className="ct-kpis" aria-label="Variance summary">
        <div className="ct-card ct-kpi"><span>Fields with a variance</span><strong className={v.variances ? 'is-amber' : 'is-green'}>{v.variances}</strong><small className="ct-muted">{v.clean} clean · {v.not_proven} not stated</small></div>
        <div className="ct-card ct-kpi"><span>Leakage</span><strong className={v.leakage ? 'is-amber' : 'is-green'}>{v.leakage}</strong><small className="ct-muted">{v.corrected} corrected · {v.unexplained} unexplained</small></div>
        <div className="ct-card ct-kpi"><span>Rand found</span><strong className={v.rand_found_zar ? 'is-amber' : ''}>{fmtR(v.rand_found_zar)}</strong><small className="ct-muted">Paid on unsupported values</small></div>
        <div className="ct-card ct-kpi"><span>Rand protected</span><strong className="is-green">{fmtR(v.rand_protected_zar)}</strong><small className="ct-muted">Put right before payment</small></div>
      </section>
      <p className="ct-muted">{o.outcome[0].toUpperCase() + o.outcome.slice(1)} on {o.decided_on} · paid {fmtR(o.amount_paid_zar)}{o.amount_due_zar !== null ? ` · proven entitlement ${fmtR(o.amount_due_zar)}` : ''}{o.settlement_ref ? ` · ${o.settlement_ref}` : ''} · recorded by {o.recorded_by}</p>
      <div className="ct-table-wrap">
        <table className="ct-table ct-recon-table">
          <thead><tr><th scope="col">Field</th><th scope="col">Intake said</th><th scope="col">Outcome proved</th><th scope="col">Difference</th><th scope="col">Class</th><th scope="col">Rand effect</th></tr></thead>
          <tbody>
            {v.fields.map((f) => (
              <tr key={f.field}>
                <th scope="row">{f.label}<div className="ct-muted ct-recon-who">{SOURCE_LABEL[f.source]} · {f.confidence}{f.review ? ` · ${f.review.action}` : ''}</div></th>
                <td>{shown(f.field, f.intake_value, f.value_state)}{f.review && f.review.action !== 'confirmed' && <div className="ct-recon-now">Changed to {shown(f.field, f.decision_value, f.review.value_state)}</div>}</td>
                <td>{f.class === 'not_proven' ? '—' : shown(f.field, f.proven_value, f.personal && !f.proven_value ? 'erased' : 'shown')}</td>
                <td>{f.difference}</td>
                <td><span className={`ct-pill ${CLASS_TONE[f.class]}`}>{CLASS_LABEL[f.class]}</span></td>
                <td title={f.basis}>{f.rand_found_zar ? <><span className="is-amber">{fmtR(f.rand_found_zar)}</span><div className="ct-muted ct-recon-who">Found</div></> : f.rand_protected_zar ? <><span className="is-green">{fmtR(f.rand_protected_zar)}</span><div className="ct-muted ct-recon-who">Protected</div></> : <span className="ct-muted">R 0</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {v.fields.some((f) => f.class === 'corrected' || f.class === 'leakage' || f.class === 'unexplained') && (
        <details className="ct-recon-basis">
          <summary>How each rand effect was worked out</summary>
          <ul>{v.fields.filter((f) => f.class === 'corrected' || f.class === 'leakage' || f.class === 'unexplained').map((f) => <li key={f.field}><strong>{f.label}.</strong> {f.basis}</li>)}</ul>
          <p className="ct-muted">A claim counts once: its total is the largest single field effect, never the sum. Leakage means a rand effect is shown; a mismatch with none is unexplained.</p>
        </details>
      )}
      <footer className="ct-recon-foot">
        <span className="ct-muted">Chain {chain.valid ? 'intact' : 'broken'} · {chain.records} records · head <code>{shortHash(chain.head_hash)}</code></span>
        <button type="button" className="ct-btn ct-btn-primary" disabled={busy} onClick={async () => {
          setBusy(true);
          try { await downloadEvidencePack(claim.claim_ref); onNotice('Evidence pack downloaded.'); }
          catch (e) { onNotice((e as Error).message); }
          finally { setBusy(false); }
        }}>{busy ? 'Preparing…' : 'Export evidence pack (PDF)'}</button>
      </footer>
    </>
  );
}
