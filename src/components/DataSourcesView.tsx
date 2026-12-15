import React from 'react';
import '../manager.css';
import type { RoleId } from '../lib/engine/types';
import { apiFetch, apiHeaders } from '../utils/format';
import { PROVIDER_SPECS, SYNTHETIC_PROVIDER_LABEL, type ProviderKind } from '../lib/providers/catalogue';
import { useDataMode } from '../lib/uiSettings';

// Data sources: one switchboard for every outside check (Home Affairs, registers,
// bank, phone line and SIM, court records, person search, photo check, maps).
// Each source is off, synthetic or live. Live is set in the server settings and
// stays held until the pilot agreement and release gate allow it. A person runs
// every check with a purpose and a claim reference; agents can only propose.

type Source = { kind: ProviderKind; label: string; checks: string; used_by: string; mode: string; effective: 'off' | 'synthetic' | 'live' | 'blocked'; provider_name: string; reason: string; register: boolean; cost_note: string };
type Hub = { sources: Source[]; live_gate: { open: boolean; reason: string }; can_run: boolean; can_switch: boolean; can_audit: boolean };
type Result = { answer: Record<string, unknown>; indicators: { level: string; text: string }[]; innocent: string; synthetic: boolean; label: string | null; provider_name: string; audit_id: string; cost_cents: number | null };
type AuditRow = { id: string; at: string; kind: string; mode: string; actor: string; reference: string; outcome: string; code: string | null; indicators: number };

const BASE = '/api/providers';
const STATE_WORDS: Record<Source['effective'], string> = { off: 'Off', synthetic: 'Synthetic', live: 'Live', blocked: 'Live, held' };
// Fictional examples. The last digit picks the synthetic case: 1, 2 and 3 are the worrying ones.
const EXAMPLES: Record<ProviderKind, Record<string, string>> = {
  home_affairs: { id_number: '6001015009081', date_of_death: '2026-05-01' },
  doctor_register: { practice_number: 'SYN-0000002', name: 'Dr Synthetic Sample' },
  company_register: { registration_number: '2026/000002/07', name: 'Synthetic Funerals' },
  bank_verification: { account_number: '62000000003', branch_code: '250655', id_number: '6001015009084', account_holder: 'S Sample' },
  telecom: { msisdn: '+27820000001', id_number: '6001015009084' },
  court_records: { name: 'Synthetic Person', id_number: '6001015009081' },
  person_search: { name: 'Synthetic Person' },
  media_check: { file_sha256: 'f'.repeat(64), media_type: 'image' },
  geocode: { address: '12 Sample Street, Soweto', compare_to: 'Polokwane' },
  messaging: { channel: 'sms', to: '+27820000004', body: 'Please send a certified copy of the death certificate for your claim.', template_id: 'doc_request_v1' },
};

export function DataSourcesView({ activeRole }: { activeRole: RoleId }) {
  const insurerData = useDataMode() === 'insurer';
  const [hub, setHub] = React.useState<Hub | null>(null);
  const [error, setError] = React.useState('');
  const [pick, setPick] = React.useState<ProviderKind>('telecom');
  const [form, setForm] = React.useState<Record<string, string>>(EXAMPLES.telecom);
  const [purpose, setPurpose] = React.useState('Check before payout of a sample claim');
  const [reference, setReference] = React.useState('SYN-CLM-0001');
  const [approve, setApprove] = React.useState(false);
  const [result, setResult] = React.useState<Result | null>(null);
  const [audit, setAudit] = React.useState<AuditRow[] | null>(null);
  const [chainOk, setChainOk] = React.useState<boolean | null>(null);

  const load = React.useCallback(async () => {
    try {
      const h = await apiFetch<Hub>(BASE, activeRole);
      setHub(h);
      if (h.can_audit) { const a = await apiFetch<{ entries: AuditRow[]; verification: { ok: boolean } }>(`${BASE}/audit`, activeRole); setAudit(a.entries); setChainOk(a.verification.ok); } else { setAudit(null); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load the data sources.'); }
  }, [activeRole]);
  React.useEffect(() => { void load(); }, [load]);

  const choose = (k: ProviderKind) => { setPick(k); setForm(EXAMPLES[k]); setResult(null); setApprove(false); setError(''); };
  const run = async () => {
    setError(''); setResult(null);
    const request = Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim() !== ''));
    try {
      const r = await apiFetch<Result>(`${BASE}/${pick}/check`, activeRole, { method: 'POST', headers: { ...apiHeaders(activeRole), 'content-type': 'application/json' }, body: JSON.stringify({ request, purpose, reference, approve }) });
      setResult(r); setApprove(false); void load();
    } catch (e) { setError(e instanceof Error ? e.message : 'The check did not run.'); void load(); }
  };
  const switchMode = async (k: ProviderKind, mode: 'off' | 'synthetic') => {
    setError('');
    try { await apiFetch(`${BASE}/${k}/mode`, activeRole, { method: 'POST', headers: { ...apiHeaders(activeRole), 'content-type': 'application/json' }, body: JSON.stringify({ mode, note: `Set from the Data sources screen` }) }); void load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not switch the source.'); }
  };

  const chosen = hub?.sources.find((s) => s.kind === pick);
  const spec = PROVIDER_SPECS[pick];
  return (
    <div className="mw-page">
      {insurerData
        ? <p className="mw-strip" role="note"><strong>Not connected yet.</strong> Until your administrator connects a real provider in the server settings, each source here gives simulated answers or is off, and says so on every result.</p>
        : <p className="mw-strip" role="note"><strong>{SYNTHETIC_PROVIDER_LABEL}.</strong> Every source here gives made-up answers or is off. A real provider is plugged in through the server settings, and stays held until the pilot agreement and POPIA sign-off.</p>}
      {error && <p className="mw-bad" role="alert">{error}</p>}
      {hub && !hub.live_gate.open && <p className="mw-grey" role="status">Live checks are held: {hub.live_gate.reason}</p>}

      <section className="mw-panel" aria-labelledby="ds-list">
        <h2 id="ds-list">Data sources</h2>
        <div className="mw-scroll">
          <table className="mw-table">
            <thead><tr><th scope="col">Source</th><th scope="col">What it answers</th><th scope="col">State</th><th scope="col">Provider</th>{hub?.can_switch && <th scope="col">Switch</th>}</tr></thead>
            <tbody>
              {(hub?.sources ?? []).map((s) => (
                <tr key={s.kind} aria-selected={s.kind === pick}>
                  <td><button type="button" className="mw-btn ghost" onClick={() => choose(s.kind)}>{s.label}</button></td>
                  <td>{s.checks}</td>
                  <td><strong>{STATE_WORDS[s.effective]}</strong><br /><span className="mw-grey">{s.reason}</span></td>
                  <td>{s.provider_name || '—'}</td>
                  {hub?.can_switch && <td>{s.effective === 'off'
                    ? <button type="button" className="mw-btn ghost" onClick={() => switchMode(s.kind, 'synthetic')}>Use synthetic</button>
                    : <button type="button" className="mw-btn ghost" onClick={() => switchMode(s.kind, 'off')}>Switch off</button>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mw-panel" aria-labelledby="ds-run">
        <h2 id="ds-run">Run a check: {spec.label}</h2>
        <p className="mw-grey">{spec.cost_note}</p>
        {!hub?.can_run && <p className="mw-grey" role="status">Your desk can look but not run checks. An investigator, legal or assessor desk runs them.</p>}
        <div className="mw-form">
          {spec.request.map((f) => (
            <label key={f.name}>{f.note}{f.required ? '' : ' (optional)'}
              <input value={form[f.name] ?? ''} onChange={(e) => setForm({ ...form, [f.name]: e.target.value })} />
            </label>
          ))}
          <label>Why this check is needed<input value={purpose} onChange={(e) => setPurpose(e.target.value)} /></label>
          <label>Claim reference<input value={reference} onChange={(e) => setReference(e.target.value)} /></label>
          <label><input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} /> I approve this check for this claim</label>
          <button type="button" className="mw-btn" disabled={!hub?.can_run || chosen?.effective === 'off' || chosen?.effective === 'blocked'} onClick={run}>Run check</button>
        </div>
        {result && (
          <div className="mw-card" role="status" aria-live="polite">
            {result.label && <p><strong>{result.label}.</strong></p>}
            {result.indicators.length === 0 ? <p>Nothing to look at.</p> : <ul>{result.indicators.map((i) => <li key={i.text}>{i.level === 'check' ? 'Look before paying: ' : 'Note: '}{i.text}</li>)}</ul>}
            <p className="mw-grey">Could be innocent: {result.innocent}</p>
            <p className="mw-grey">Logged as {result.audit_id}. An indicator is a lead for a person to check, never a decision.</p>
          </div>
        )}
      </section>

      {audit && (
        <section className="mw-panel" aria-labelledby="ds-audit">
          <h2 id="ds-audit">Check log {chainOk === null ? '' : chainOk ? '(chain verified)' : '(chain BROKEN)'}</h2>
          <p className="mw-grey">Who, when, which source and why. The ID number, account, phone and name are never kept here.</p>
          <div className="mw-scroll">
            <table className="mw-table">
              <thead><tr><th scope="col">When</th><th scope="col">Source</th><th scope="col">State</th><th scope="col">By</th><th scope="col">Claim</th><th scope="col">Outcome</th></tr></thead>
              <tbody>{audit.slice(0, 25).map((a) => <tr key={a.id}><td>{a.at.slice(0, 19).replace('T', ' ')}</td><td>{PROVIDER_SPECS[a.kind as ProviderKind]?.label ?? a.kind}</td><td>{a.mode}</td><td>{a.actor}</td><td>{a.reference || '—'}</td><td>{a.outcome}{a.code ? ` (${a.code})` : ''}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
