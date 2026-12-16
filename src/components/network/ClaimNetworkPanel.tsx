import React from 'react';
import type { ClaimLane, LeadStatus, RunSummary, StoredLead } from '../../../server/collisionRules';
import { networkFetch } from '../../lib/reconClient';
import { HoldBadge, LeadCard } from './LeadCard';

// Where this claim meets others: collision-rule leads touching the claim, and
// whether its payment stays in the 4-hour lane. A lead is a pattern for a
// person to check, never a finding.

const STATUS_TEXT: Record<LeadStatus, string> = { open: 'Open', looking: 'Someone is looking', explained: 'Explained', referred: 'Referred for investigation' };
const STATUS_TONE: Record<LeadStatus, string> = { open: 'is-warn', looking: 'is-warn', explained: 'is-ok', referred: '' };

export function ClaimNetworkPanel({ claimRef, onOpenClaim }: { claimRef: string; onOpenClaim: (ref: string) => void }) {
  const [view, setView] = React.useState<(ClaimLane & { can_review: boolean; can_run: boolean }) | null>(null);
  const [error, setError] = React.useState('');
  const [form, setForm] = React.useState<{ lead_id: string; status: LeadStatus; note: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');

  const load = React.useCallback(async () => {
    try { setView(await networkFetch<ClaimLane & { can_review: boolean; can_run: boolean }>(`/claims/${encodeURIComponent(claimRef)}`)); setError(''); }
    catch (e) { setView(null); setError((e as Error).message); }
  }, [claimRef]);
  React.useEffect(() => { setForm(null); setNotice(''); void load(); }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true); setNotice('');
    try {
      await networkFetch(`/leads/${form.lead_id}/status`, { method: 'POST', body: { status: form.status, note: form.note } });
      setForm(null); setNotice('Status saved.');
      await load();
    } catch (err) { setNotice((err as Error).message); }
    finally { setBusy(false); }
  }

  async function runNow() {
    setBusy(true); setNotice('');
    try {
      const s = await networkFetch<RunSummary>('/run', { method: 'POST' });
      setNotice(`Rules ran over ${s.claims.toLocaleString('en-ZA')} claims: ${s.leads} lead${s.leads === 1 ? '' : 's'} (${s.new_leads} new).`);
      await load();
    } catch (err) { setNotice((err as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section className="ct-party ct-net" aria-label="Where this claim meets others">
      <header className="ct-recon-head">
        <div>
          <h3>Where this claim meets others</h3>
          <p className="ct-muted">Patterns across claims, compared with peers. Thresholds are illustrative, not yet calibrated on your past claims.</p>
        </div>
        {view && <div className="ct-net-lane-badge" data-testid="claim-lane">{view.lane === 'hold' ? <HoldBadge hold /> : view.lane === 'not_assessed' ? <span className="ct-pill" title="This claim is not in the stored claims book, so the network rules have not looked at it.">Not checked yet</span> : <span className="ct-pill is-ok">4-hour lane</span>}</div>}
      </header>
      {error && <p className="ct-muted">{error}</p>}
      {view && view.lane === 'hold' && <p className="ct-net-hold" role="note"><strong>Payment waits until a person looks:</strong> {view.hold_reasons.join(' ')}</p>}
      {view && !view.leads.length && <p className="ct-muted">No patterns touch this claim. The rules run a few seconds after each claims file import.</p>}
      {view?.leads.map((l: StoredLead) => (
        <LeadCard key={l.lead_id} lead={l} holding={l.holding} onOpenClaim={onOpenClaim}
          status={<span className={`ct-pill ${STATUS_TONE[l.status]}`}>{STATUS_TEXT[l.status]}</span>}>
          {l.not_seen_since && <p className="ct-muted">Not found by the latest run ({l.not_seen_since.slice(0, 10)}), for example because a setting changed. Kept for the record.</p>}
          {l.status_note && <p className="ct-muted">Last note: {l.status_note} — {l.status_by}, {l.status_at?.slice(0, 16).replace('T', ' ')} UTC</p>}
          {view.can_review && form?.lead_id !== l.lead_id && (
            <div className="ct-recon-row-actions">
              {(['looking', 'explained', 'referred'] as LeadStatus[]).filter((s) => s !== l.status).map((s) => (
                <button key={s} type="button" className="ct-link-btn" disabled={busy} onClick={() => setForm({ lead_id: l.lead_id, status: s, note: '' })}>
                  {s === 'looking' ? 'I am looking' : s === 'explained' ? 'Mark explained' : 'Refer for investigation'}
                </button>
              ))}
            </div>
          )}
          {form?.lead_id === l.lead_id && (
            <form onSubmit={save} className="ct-net-form">
              <label className="ct-field">{STATUS_TEXT[form.status]}: what was checked?
                <textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} required minLength={3} maxLength={1000} rows={2}
                  placeholder={form.status === 'explained' ? 'For example: account belongs to the family\'s burial society; letter on file' : 'No ID or account numbers'} />
              </label>
              <div className="ct-recon-actions">
                <button type="submit" className="ct-btn ct-btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
                <button type="button" className="ct-btn ct-btn-outline" onClick={() => setForm(null)}>Cancel</button>
              </div>
            </form>
          )}
        </LeadCard>
      ))}
      {view?.can_run && <div className="ct-recon-actions"><button type="button" className="ct-btn ct-btn-outline" disabled={busy} onClick={runNow}>{busy ? 'Running…' : 'Run the rules now'}</button></div>}
      {notice && <p className="ct-note" role="status">{notice}</p>}
    </section>
  );
}
