import React from 'react';
import {
  ACTION_LABEL, CAPTURE_SOURCES, claimFromUrl, displayValue, FIELD_LABELS, INTAKE_FIELDS, LOW_CONFIDENCE_BELOW, openWithClaim, reconFetch,
  ReconError, shortDate, shortHash, SOURCE_LABEL, STATUS_LABEL, fmtR,
  type ChainView, type ClaimState, type ClaimSummary, type IntakeField, type ReconStatus,
} from '../../lib/reconClient';
import { ClaimList, ReconGate, SampleBadge } from './ReconShared';
import { PartyCardPanel } from './PartyCardPanel';
import { ClaimNetworkPanel } from '../network/ClaimNetworkPanel';

type ClaimDetail = { claim: ClaimState; chain: ChainView };
type Edit = { field: IntakeField; action: 'corrected' | 'overridden'; value: string; reason: string } | null;

/** Short name for a person in a table cell; the full email is on hover and in the sealed record. */
const who = (id: string) => id.split('@')[0];

export function IntakeSnapshotView({ onNavigate }: { onNavigate: (route: '/intake' | '/login') => void }) {
  const [status, setStatus] = React.useState<ReconStatus | null>(null);
  const [claims, setClaims] = React.useState<ClaimSummary[] | null>(null);
  const [chain, setChain] = React.useState<ChainView | null>(null);
  const [selected, setSelected] = React.useState<string>(claimFromUrl());
  const [detail, setDetail] = React.useState<ClaimDetail | null>(null);
  const [error, setError] = React.useState<ReconError | null>(null);
  const [notice, setNotice] = React.useState('');
  const [edit, setEdit] = React.useState<Edit>(null);
  const [busy, setBusy] = React.useState(false);
  const [lodging, setLodging] = React.useState(false);

  const loadList = React.useCallback(async () => {
    try {
      const [s, l] = await Promise.all([
        reconFetch<ReconStatus>('/status'),
        reconFetch<{ claims: ClaimSummary[]; chain: ChainView }>('/claims'),
      ]);
      setStatus(s); setClaims(l.claims); setChain(l.chain); setError(null);
      setSelected((cur) => cur || l.claims[0]?.claim_ref || '');
    } catch (e) { setError(e as ReconError); }
  }, []);
  const loadDetail = React.useCallback(async (ref: string) => {
    if (!ref) { setDetail(null); return; }
    try { setDetail(await reconFetch<ClaimDetail>(`/claims/${encodeURIComponent(ref)}`)); }
    catch (e) { setDetail(null); setNotice((e as Error).message); }
  }, []);

  React.useEffect(() => { void loadList(); }, [loadList]);
  React.useEffect(() => { void loadDetail(selected); setEdit(null); }, [selected, loadDetail]);
  React.useEffect(() => {
    const onPop = () => { const c = claimFromUrl(); if (c) setSelected(c); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  async function act(path: string, body: unknown, done: string) {
    setBusy(true); setNotice('');
    try {
      await reconFetch(path, { method: 'POST', body });
      setNotice(done); setEdit(null);
      await Promise.all([loadList(), loadDetail(selected)]);
    } catch (e) { setNotice((e as Error).message); }
    finally { setBusy(false); }
  }

  const frozen = claims?.length ?? 0;
  const lowFields = claims?.reduce((t, c) => t + c.low_confidence, 0) ?? 0;
  const awaiting = claims?.reduce((t, c) => t + c.awaiting_check, 0) ?? 0;
  const c = detail?.claim;
  const open = c && !c.outcome;

  return (
    <ReconGate error={error} onSignIn={() => onNavigate('/login')}>
      <div className="ct-recon">
        <section className="ct-kpis" aria-label="Intake snapshot summary">
          <div className="ct-card ct-kpi"><span>Claims with a frozen intake</span><strong>{claims ? frozen : '—'}</strong></div>
          <div className="ct-card ct-kpi"><span>Fields below {LOW_CONFIDENCE_BELOW} confidence</span><strong className={lowFields ? 'is-amber' : ''}>{claims ? lowFields : '—'}</strong></div>
          <div className="ct-card ct-kpi"><span>Flagged fields awaiting a check</span><strong className={awaiting ? 'is-amber' : 'is-green'}>{claims ? awaiting : '—'}</strong></div>
          <div className="ct-card ct-kpi"><span>Hash chain</span><strong className={chain?.valid === false ? 'is-amber' : 'is-green'}>{chain ? (chain.valid ? 'Intact' : 'Broken') : '—'}</strong><small className="ct-muted">{chain ? `${chain.records} sealed records` : ''}</small></div>
        </section>

        {claims && claims.length === 0 && !lodging && (
          <section className="ct-card ct-empty" aria-label="No claims yet">
            <h2>No claims in your workspace yet</h2>
            <p>Import a claims file and every claim gets its intake snapshot the moment it lands.</p>
            <div className="ct-recon-actions">
              <button type="button" className="ct-btn ct-btn-primary" onClick={() => onNavigate('/intake')}>Import a claims file</button>
              {status?.can_lodge && <button type="button" className="ct-btn ct-btn-outline" onClick={() => setLodging(true)}>Lodge one claim</button>}
            </div>
          </section>
        )}

        {lodging && <LodgeForm onCancel={() => setLodging(false)} onLodged={async (ref) => { setLodging(false); setSelected(ref); await loadList(); setNotice(`Intake for ${ref} frozen and sealed.`); }} />}

        {claims && claims.length > 0 && (
          <div className="ct-recon-grid">
            <ClaimList claims={claims} selected={selected} onSelect={setSelected} heading="Claims" extra={status?.can_lodge && !lodging ? <button type="button" className="ct-btn ct-btn-outline ct-btn-sm" onClick={() => setLodging(true)}>Lodge one claim</button> : null} />

            <section className="ct-card ct-recon-detail" aria-label="Intake snapshot">
              {!c && <p className="ct-muted">Choose a claim to see its intake snapshot.</p>}
              {c && (
                <>
                  <header className="ct-recon-head">
                    <div>
                      <h2>{c.claim_ref} <SampleBadge label={c.label} /></h2>
                      <p className="ct-muted">Frozen {c.captured_at.slice(0, 16).replace('T', ' ')} UTC by {c.captured_by} · {c.source_file} · claimed {fmtR(c.amount_claimed_zar)}</p>
                    </div>
                    <span className={`ct-pill ${c.outcome ? 'is-ok' : 'is-info'}`}>{STATUS_LABEL[c.status]}</span>
                  </header>

                  {status && !status.can_see_personal && <p className="ct-muted ct-recon-hint">ID numbers, names and bank details are masked for your role.</p>}
                  <div className="ct-table-wrap">
                    <table className="ct-table ct-recon-table">
                      <thead><tr><th scope="col">Field</th><th scope="col">Intake value</th><th scope="col">Source</th><th scope="col">Confidence</th><th scope="col">Human check</th></tr></thead>
                      <tbody>
                        {c.fields.map((f) => {
                          const last = f.reviews[f.reviews.length - 1];
                          return (
                            <React.Fragment key={f.field}>
                              <tr className={f.needs_check && !last ? 'is-flagged' : ''}>
                                <th scope="row">{FIELD_LABELS[f.field]}</th>
                                <td>{f.present ? <span className={f.intake.value_state === 'shown' || f.intake.value_state === 'masked' ? '' : 'ct-muted'}>{displayValue(f.field, f.intake.value, f.intake.value_state)}</span> : <span className="ct-muted">Not given</span>}
                                  {last && last.action !== 'confirmed' && <div className="ct-recon-now">Now: {displayValue(f.field, f.current_value, last.value_state)}</div>}</td>
                                <td>{SOURCE_LABEL[f.intake.source]}{f.intake.source_basis === 'import_default' && <span className="ct-muted"> · not stated</span>}</td>
                                <td><Confidence value={f.intake.confidence} basis={f.intake.confidence_basis} /></td>
                                <td>{last
                                  ? <><span className={`ct-pill ${last.action === 'confirmed' ? 'is-ok' : 'is-info'}`}>{ACTION_LABEL[last.action]}</span><div className="ct-muted ct-recon-who" title={last.actor_id}>{who(last.actor_id)} · {shortDate(last.at)}</div></>
                                  : f.needs_check ? <span className="ct-pill is-warn">Needs a check</span> : <span className="ct-muted">Not required</span>}
                                {open && status?.can_review && (
                                  <div className="ct-recon-row-actions" aria-label={`${FIELD_LABELS[f.field]} actions`}>
                                    <button type="button" className="ct-link-btn" disabled={busy} onClick={() => act(`/claims/${encodeURIComponent(c.claim_ref)}/review`, { field: f.field, action: 'confirmed' }, `${FIELD_LABELS[f.field]} confirmed.`)}>Confirm</button>
                                    <button type="button" className="ct-link-btn" disabled={busy} onClick={() => setEdit({ field: f.field, action: 'corrected', value: f.current_value, reason: '' })}>Correct</button>
                                    <button type="button" className="ct-link-btn" disabled={busy} onClick={() => setEdit({ field: f.field, action: 'overridden', value: f.current_value, reason: '' })}>Override</button>
                                  </div>
                                )}</td>
                              </tr>
                              {edit?.field === f.field && (
                                <tr className="ct-recon-edit"><td colSpan={5}>
                                  <form onSubmit={(e) => { e.preventDefault(); void act(`/claims/${encodeURIComponent(c.claim_ref)}/review`, edit, `${FIELD_LABELS[f.field]} ${edit.action === 'corrected' ? 'corrected' : 'overridden'}. The intake value stays on record.`); }}>
                                    <p className="ct-muted">{edit.action === 'corrected' ? 'Correct: the intake value was captured wrongly.' : 'Override: the value was captured as given, but you are putting another in its place.'}</p>
                                    <div className="ct-recon-form-row">
                                      <label className="ct-field">New value<input value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} required maxLength={300} /></label>
                                      <label className="ct-field">Reason<input value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} required minLength={5} maxLength={500} placeholder="What you checked, and where" /></label>
                                    </div>
                                    <div className="ct-recon-actions">
                                      <button type="submit" className="ct-btn ct-btn-primary" disabled={busy}>Save</button>
                                      <button type="button" className="ct-btn ct-btn-outline" onClick={() => setEdit(null)}>Cancel</button>
                                    </div>
                                  </form>
                                </td></tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <footer className="ct-recon-foot">
                    <span className="ct-muted">Sealed intake hash <code>{shortHash(c.intake_chain_hash)}</code></span>
                    <div className="ct-recon-actions">
                      {open && !c.assessment_opened_at && status?.can_assess && (
                        <button type="button" className="ct-btn ct-btn-outline" disabled={busy}
                          onClick={() => act(`/claims/${encodeURIComponent(c.claim_ref)}/assessment`, {}, 'Claim marked as opened for assessment.')}>
                          Open for assessment
                        </button>
                      )}
                      <button type="button" className="ct-btn ct-btn-primary" onClick={() => openWithClaim('/reconcile', c.claim_ref)}>{c.outcome ? 'See variance' : 'Record outcome'}</button>
                    </div>
                  </footer>
                  {open && !c.assessment_opened_at && c.fields.some((f) => f.needs_check && !f.reviews.length) && (
                    <p className="ct-muted ct-recon-hint">Check every flagged field first. Opening for assessment with fields unchecked counts against the check rate.</p>
                  )}
                  {c.assessment_opened_at && <p className="ct-muted ct-recon-hint">Opened for assessment {c.assessment_opened_at.slice(0, 16).replace('T', ' ')} UTC by {c.assessment_opened_by}. {c.checked_before_assessment ? 'Every flagged field was checked first.' : 'Some flagged fields were not checked first.'}</p>}
                  <PartyCardPanel claimRef={c.claim_ref} onOpenClaim={(ref) => openWithClaim('/intake-snapshot', ref)} />
                  <ClaimNetworkPanel claimRef={c.claim_ref} onOpenClaim={(ref) => openWithClaim('/intake-snapshot', ref)} />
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

function Confidence({ value, basis }: { value: number; basis: 'file' | 'format_check' }) {
  const low = value < LOW_CONFIDENCE_BELOW;
  return (
    <span className="ct-conf" title={basis === 'file' ? 'Confidence from the file' : 'Format check: shape of the value, not a model score'}>
      <span className="ct-conf-bar" aria-hidden="true"><span className={low ? 'is-low' : ''} style={{ width: `${value}%` }} /></span>
      <span className={low ? 'is-amber' : ''}>{value}</span>
      {low && <span className="sr-only">, below {LOW_CONFIDENCE_BELOW}</span>}
    </span>
  );
}

function LodgeForm({ onCancel, onLodged }: { onCancel: () => void; onLodged: (ref: string) => Promise<void> }) {
  const [form, setForm] = React.useState<Record<string, string>>({ source: 'manual' });
  const [msg, setMsg] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  return (
    <section className="ct-card" aria-label="Lodge one claim">
      <header className="ct-card-head ct-recon-head"><h2>Lodge one claim</h2></header>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setMsg('');
        try {
          const fields = Object.fromEntries(INTAKE_FIELDS.map((f) => [f, form[f] ?? '']));
          await reconFetch('/lodge', { method: 'POST', body: { claim_ref: form.claim_ref, amount_claimed_zar: form.amount, lodged_on: form.lodged_on, source: form.source, product: form.product, fields } });
          await onLodged(String(form.claim_ref).trim());
        } catch (err) { setMsg((err as Error).message); }
        finally { setBusy(false); }
      }}>
        <div className="ct-recon-form-grid">
          <label className="ct-field">Claim number<input value={form.claim_ref ?? ''} onChange={set('claim_ref')} required maxLength={80} /></label>
          <label className="ct-field">Amount claimed (R)<input inputMode="decimal" value={form.amount ?? ''} onChange={set('amount')} required /></label>
          <label className="ct-field">Lodged on<input type="date" value={form.lodged_on ?? ''} onChange={set('lodged_on')} /></label>
          <label className="ct-field">Came in by<select value={form.source} onChange={set('source')}>{CAPTURE_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}</select></label>
          {INTAKE_FIELDS.map((f) => (
            <label key={f} className="ct-field">{FIELD_LABELS[f]}<input value={form[f] ?? ''} onChange={set(f)} maxLength={300} type={f === 'event_date' ? 'date' : 'text'} /></label>
          ))}
        </div>
        <div className="ct-recon-actions">
          <button type="submit" className="ct-btn ct-btn-primary" disabled={busy}>{busy ? 'Sealing…' : 'Freeze intake'}</button>
          <button type="button" className="ct-btn ct-btn-outline" onClick={onCancel}>Cancel</button>
        </div>
        {msg && <p className="ct-note is-bad" role="alert">{msg}</p>}
      </form>
    </section>
  );
}
