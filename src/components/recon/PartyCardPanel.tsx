import React from 'react';
import type { CheckStatus, PartyCard, PartyCardEntry } from '../../lib/engine/partyCards';
import { partyFetch, shortDate } from '../../lib/reconClient';

// Party card: the people, providers and contact points on one claim, with how
// many other claims each appears on. A count is not a finding. Bank accounts
// show the last four digits only, for every role.

const STATUS_TEXT: Record<CheckStatus, string> = { verified: 'Verified', unverified: 'Unverified', failed: 'Failed' };
const STATUS_TONE: Record<CheckStatus, string> = { verified: 'is-ok', unverified: 'is-warn', failed: 'is-bad' };
type CheckForm = { party_id: string; check_name: string; status: CheckStatus; source: string; answer_received: string; checked_at: string; cost_zar: string };

export function PartyCardPanel({ claimRef, onOpenClaim }: { claimRef: string; onOpenClaim: (ref: string) => void }) {
  const [card, setCard] = React.useState<PartyCard | null>(null);
  const [error, setError] = React.useState('');
  const [form, setForm] = React.useState<CheckForm | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');

  const load = React.useCallback(async () => {
    try { setCard(await partyFetch<PartyCard>(`/claims/${encodeURIComponent(claimRef)}`)); setError(''); }
    catch (e) { setCard(null); setError((e as Error).message); }
  }, [claimRef]);
  React.useEffect(() => { setForm(null); setNotice(''); void load(); }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true); setNotice('');
    try {
      const { party_id, ...body } = form;
      await partyFetch(`/${party_id}/checks`, { method: 'POST', body: { ...body, claim_ref: claimRef } });
      setForm(null); setNotice('Check recorded.');
      await load();
    } catch (err) { setNotice((err as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section className="ct-party" aria-label="Party card">
      <header className="ct-recon-head">
        <div>
          <h3>Party card</h3>
          <p className="ct-muted">Who and what is on this claim. "Also on" is a count to look at, not a finding.</p>
        </div>
      </header>
      {error && <p className="ct-muted">{error}</p>}
      {card && !card.parties.length && <p className="ct-muted">No parties recorded for this claim yet. They are read when a claims file is imported or a claim is lodged.</p>}
      {card && card.parties.length > 0 && (
        <div className="ct-table-wrap">
          <table className="ct-table ct-party-table">
            <thead><tr><th scope="col">Role</th><th scope="col">Party</th><th scope="col">Also on</th><th scope="col">Check</th></tr></thead>
            <tbody>
              {card.parties.map((p) => (
                <React.Fragment key={`${p.role}:${p.party_id}`}>
                  <tr>
                    <th scope="row">{p.role_label}</th>
                    <td><PartyValue p={p} /></td>
                    <td>
                      {p.other_claims ? (
                        <>
                          <span className={p.same_household ? 'ct-muted' : ''}>{p.shared_text}</span>
                          <div className="ct-party-refs">
                            {p.other_claim_refs.map((r) => <button key={r} type="button" className="ct-link-btn" onClick={() => onOpenClaim(r)}>{r}</button>)}
                            {p.other_claims > p.other_claim_refs.length && <span className="ct-muted">and {p.other_claims - p.other_claim_refs.length} more</span>}
                          </div>
                        </>
                      ) : <span className="ct-muted">Only this claim</span>}
                    </td>
                    <td>
                      {p.latest_check
                        ? <span title={`${p.latest_check.check_name} · ${p.latest_check.source} · ${p.latest_check.answer_received}`}><span className={`ct-pill ${STATUS_TONE[p.latest_check.status]}`}>{STATUS_TEXT[p.latest_check.status]}</span><div className="ct-muted ct-recon-who">{p.latest_check.check_name} · {shortDate(p.latest_check.checked_at)}</div></span>
                        : <span className="ct-muted">Not checked</span>}
                      {card.can_record_check && (
                        <div className="ct-recon-row-actions">
                          <button type="button" className="ct-link-btn" disabled={busy}
                            onClick={() => setForm({ party_id: p.party_id, check_name: '', status: 'verified', source: '', answer_received: '', checked_at: new Date().toISOString().slice(0, 10), cost_zar: '' })}>Record check</button>
                        </div>
                      )}
                    </td>
                  </tr>
                  {form?.party_id === p.party_id && (
                    <tr className="ct-recon-edit"><td colSpan={4}>
                      <form onSubmit={save}>
                        <div className="ct-recon-form-grid">
                          <label className="ct-field">What was checked<input value={form.check_name} onChange={(e) => setForm({ ...form, check_name: e.target.value })} required minLength={2} maxLength={120} placeholder="For example: Home Affairs alive status" /></label>
                          <label className="ct-field">Result<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as CheckStatus })}>
                            {(Object.keys(STATUS_TEXT) as CheckStatus[]).map((s) => <option key={s} value={s}>{STATUS_TEXT[s]}</option>)}
                          </select></label>
                          <label className="ct-field">Where<input value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} required minLength={2} maxLength={200} placeholder="Register, provider or person" /></label>
                          <label className="ct-field">Answer received<input value={form.answer_received} onChange={(e) => setForm({ ...form, answer_received: e.target.value })} required minLength={2} maxLength={1000} placeholder="No ID or account numbers" /></label>
                          <label className="ct-field">Checked on<input type="date" value={form.checked_at} onChange={(e) => setForm({ ...form, checked_at: e.target.value })} required /></label>
                          <label className="ct-field">Cost (R, optional)<input inputMode="decimal" value={form.cost_zar} onChange={(e) => setForm({ ...form, cost_zar: e.target.value })} /></label>
                        </div>
                        <div className="ct-recon-actions">
                          <button type="submit" className="ct-btn ct-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save check'}</button>
                          <button type="button" className="ct-btn ct-btn-outline" onClick={() => setForm(null)}>Cancel</button>
                        </div>
                      </form>
                    </td></tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {card && !card.can_see_personal && card.parties.length > 0 && <p className="ct-muted ct-recon-hint">Names and numbers are masked for your role.</p>}
      {notice && <p className="ct-note" role="status">{notice}</p>}
    </section>
  );
}

function PartyValue({ p }: { p: PartyCardEntry }) {
  const main = p.kind === 'person' ? (p.name ?? p.label) : (p.value ?? p.label);
  const sub = p.kind === 'person' && p.name ? (p.value ? `ID ${p.value}` : p.label.startsWith('ID ') ? p.label : '') : '';
  return (
    <>
      <span className={p.value_state === 'erased' ? 'ct-muted' : ''}>{main}</span>
      {p.value_state === 'erased' && <span className="ct-pill ct-party-tag">Erased after retention</span>}
      {sub && <div className="ct-muted ct-recon-who">{sub}</div>}
      <div className="ct-muted ct-party-src" title={p.notes || undefined}>{p.source.replace(/^upload /, 'File ')}{p.notes ? ' · ' + p.notes : ''}</div>
    </>
  );
}
