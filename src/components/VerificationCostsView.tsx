import React from 'react';
import '../manager.css';
import { Lock, ReceiptText } from 'lucide-react';
import type { RoleId } from '../lib/engine/types';
import { apiFetch, apiHeaders, ROLE_LABELS } from '../utils/format';
import { EmptyState } from './EmptyState';
import { formatRand, fieldLabel, providerName, LEVER_LABELS, type FieldId, type Lever, type RouteDecision } from '../lib/engine/verificationCosts';
import { syntheticValidSaId } from '../lib/engine/syntheticSaId';

// Verification cost optimisation (PRD v0.2). Fictional book, simulated providers.
// Every number on this page comes from the server ledger; nothing is computed in the browser.

type Tab = 'overview' | 'check' | 'sweep' | 'invoices' | 'rates' | 'ledger';
const TABS: [Tab, string][] = [['overview', 'Savings'], ['check', 'Run a check'], ['sweep', 'Book sweep'], ['invoices', 'Invoices'], ['rates', 'Rate card'], ['ledger', 'Ledger']];
// Fictional; the check digit is computed so the sample passes the checksum gate.
const SAMPLE_ID = syntheticValidSaId('600101500908');
const BASE = '/api/verification-costs';

interface Overview {
  actor_role: RoleId;
  period: string;
  settings: { pilot_mode: 'shadow' | 'active'; result_reuse: { contract_ref: string } | null; dedupe_window_hours: number; retention_days: number; fees: { gain_share_pct: number; min_platform_fee_cents: number; monthly_operating_cents: number } };
  savings: { estimated_cents: number; verified_cents: number; net_cents: number; shadow_would_save_cents: number; by_lever: Record<Lever, number>; fees: { claimtrace_cents: number; operating_cents: number }; verified_ratio_pct: number | null; baseline_cents: number; actual_cents: number };
  metrics: { lookups_charged: number; cost_per_verification_cents: number | null; baseline_per_verification_cents: number | null; batch_share_pct: number | null; duplicates_avoided: number; invalid_ids_stopped: number; duplicate_submissions_prevented: number; reconciliation_variance_pct: number | null; verified_ratio_pct: number | null };
  coverage: { swept: number; eligible: number; pct: number };
  deceased: { surfaced: number; confirmed: number; open: number };
  chain: { ok: boolean; broken_at: number | null; head: string; rows: number };
  invoices: { lines: number; flagged: number };
  legal_checks: { id: string; label: string }[];
}
interface Config { providers: { provider_id: string; name: string; connection: string; tiers: string[]; note: string }[]; workflows: { id: string; label: string; reason_code: string; purpose: string; fields: FieldId[]; realtime: string }[] }
interface Outcome { request_key: string; status: string; replayed: boolean; message: string; result: { death_status: string; date_of_death?: string } | null; fee_cents: number; decision?: RouteDecision }
interface Req { request_key: string; workflow: string; status: string; tier: string; provider_id: string; cost_cents: number; request_ref: string; updated_at: string; mode: string }
interface QueueItem { item_id: string; policy_ref: string; product: string; queue: string; note: string; status: string; decided_by?: string }
interface Match { invoice_ref: string; provider_id: string; batch_ref: string; inputs_billed: number; ledger_inputs: number; amount_cents: number; ledger_cents: number; variance_pct: number; status: string; paid: boolean }
interface Rate { rate_id: string; provider_id: string; tier: string; per_request_cents: number; per_field_cents: number; effective_from: string; effective_to?: string | null; source: string; contract_ref?: string | null }
interface LedgerRow { seq: number; at: string; event: string; workflow: string; tier: string; provider_id: string; fee_cents: number; batch_ref: string; reason_code: string; hashed_id: string; invoice_ref: string; mode: string }

const STATUS_TEXT: Record<string, string> = { completed: 'Done', uncertain: 'Uncertain', not_received: 'Not received', blocked_invalid_id: 'Invalid ID', blocked_duplicate: 'Duplicate', reused: 'Reused', recorded: 'Recorded' };
const MATCH_TEXT: Record<string, string> = { matched: 'Matched', variance: 'Over 2% out', possible_double_billing: 'Extra inputs billed', not_in_ledger: 'Not in ledger' };
const QUEUE_TEXT: Record<string, string> = { premium_after_death: 'Premiums after death', claims_review: 'Claims review', beneficiary_tracing: 'Beneficiary tracing' };
const pct = (v: number | null) => (v === null ? '–' : `${v}%`);
const rand = (v: number | null) => (v === null ? '–' : formatRand(v));
const idem = () => ({ 'Idempotency-Key': crypto.randomUUID() });

export function VerificationCostsView({ activeRole: shellRole }: { activeRole: RoleId }) {
  const [tab, setTab] = React.useState<Tab>('overview');
  // Sample view: which role's requests to send when nobody is signed in. A signed-in token always wins on the server.
  const [viewAs, setViewAs] = React.useState<RoleId>(shellRole);
  const activeRole = viewAs;
  const [ov, setOv] = React.useState<Overview | null>(null);
  const [cfg, setCfg] = React.useState<Config | null>(null);
  const [blocked, setBlocked] = React.useState<string>('');
  const [msg, setMsg] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  // Gate controls on the role the server enforces, not the requested view.
  const serverRole: RoleId = ov?.actor_role ?? activeRole;
  const isFinance = serverRole === 'finance_cfo';
  const canLookup = serverRole === 'head_of_forensics' || serverRole === 'legal_recoveries';
  const canMode = isFinance || serverRole === 'compliance_dpo';

  const load = React.useCallback(async () => {
    try {
      const [o, c] = await Promise.all([apiFetch<Overview>(`${BASE}/overview`, activeRole), apiFetch<Config>(`${BASE}/config`, activeRole)]);
      setOv(o); setCfg(c); setBlocked('');
    } catch (e) { setBlocked((e as Error).message || 'The server refused the request.'); }
  }, [activeRole]);
  React.useEffect(() => { void load(); }, [load]);

  async function act<T>(fn: () => Promise<T>, after?: (v: T) => void) {
    setBusy(true); setMsg('');
    try { const v = await fn(); after?.(v); await load(); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }

  if (blocked && !ov) return (
    <div className="mw-page" data-testid="verification-costs">
      <h1>Verification costs</h1>
      <EmptyState icon={Lock} title="Sign in to see verification costs" body="This page reads your workspace ledger. Sign in, then open it again." note={blocked} />
    </div>
  );

  return (
    <div className="mw-page" data-testid="verification-costs">
      <h1>Verification costs</h1>
      <p className="mw-grey">Fictional policy book and simulated providers. No real Home Affairs traffic. Leads only; a person decides.</p>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
      <div role="tablist" aria-label="Verification cost areas" className="ct-seg">
        {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>View as
        <select value={viewAs} onChange={(e) => { setOv(null); setViewAs(e.target.value as RoleId); }} data-testid="vc-view-as">
          {(Object.keys(ROLE_LABELS) as RoleId[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
      </label>
      </div>
      {ov && ov.actor_role !== viewAs && <p className="mw-grey" data-testid="vc-signed-role">Signed in as {ROLE_LABELS[ov.actor_role]}. Your sign-in sets what you can do.</p>}
      {msg && <p role="alert" className="mw-bad" data-testid="vc-error">{msg}</p>}
      {!ov ? <p role="status" className="mw-grey">Loading…</p> : <>
        <Kpis ov={ov} />
        <div className="ct-tabs-panel" hidden={tab !== 'overview'}><OverviewTab ov={ov} canMode={canMode} isFinance={isFinance} busy={busy} act={act} role={activeRole} /></div>
        <div className="ct-tabs-panel" hidden={tab !== 'check'}>{cfg && <CheckTab cfg={cfg} role={activeRole} canLookup={canLookup} busy={busy} act={act} active={tab === 'check'} mode={ov.settings.pilot_mode} />}</div>
        <div className="ct-tabs-panel" hidden={tab !== 'sweep'}><SweepTab role={activeRole} canLookup={canLookup} canDecide={serverRole === 'head_of_forensics'} busy={busy} act={act} ov={ov} active={tab === 'sweep'} /></div>
        <div className="ct-tabs-panel" hidden={tab !== 'invoices'}><InvoiceTab role={activeRole} isFinance={isFinance} busy={busy} act={act} active={tab === 'invoices'} /></div>
        <div className="ct-tabs-panel" hidden={tab !== 'rates'}>{cfg && <RatesTab role={activeRole} isFinance={isFinance} busy={busy} act={act} cfg={cfg} active={tab === 'rates'} />}</div>
        <div className="ct-tabs-panel" hidden={tab !== 'ledger'}><LedgerTab role={activeRole} active={tab === 'ledger'} rows={ov.chain.rows} /></div>
      </>}
    </div>
  );
}

type Act = <T>(fn: () => Promise<T>, after?: (v: T) => void) => Promise<void>;

function Kpis({ ov }: { ov: Overview }) {
  const m = ov.metrics; const s = ov.savings;
  return (
    <div className="mw-cards four" data-testid="vc-kpis" style={{ margin: '4px 0 18px' }}>
      <div className="mw-card"><p className="mw-kicker">ESTIMATED SAVING</p><span className="mw-num" data-testid="vc-estimated">{formatRand(s.estimated_cents)}</span><small className="mw-grey">Before invoices</small></div>
      <div className="mw-card"><p className="mw-kicker">VERIFIED SAVING</p><span className="mw-num" data-testid="vc-verified">{formatRand(s.verified_cents)}</span><small className="mw-grey">Matched, paid invoices</small></div>
      <div className="mw-card"><p className="mw-kicker">NET SAVING</p><span className="mw-num" data-testid="vc-net">{formatRand(s.net_cents)}</span><small className="mw-grey">After fees and running costs</small></div>
      <div className="mw-card"><p className="mw-kicker">COST PER CHECK</p><span className="mw-num" data-testid="vc-cpv">{rand(m.cost_per_verification_cents)}</span><small className="mw-grey">Was {rand(m.baseline_per_verification_cents)}</small></div>
    </div>
  );
}

function OverviewTab({ ov, canMode, isFinance, busy, act, role }: { ov: Overview; canMode: boolean; isFinance: boolean; busy: boolean; act: Act; role: RoleId }) {
  const levers = Object.entries(ov.savings.by_lever) as [Lever, number][];
  const max = Math.max(1, ...levers.map(([, v]) => v));
  const m = ov.metrics;
  const targets: [string, string, boolean | null][] = [
    ['Checks on batch', pct(m.batch_share_pct), m.batch_share_pct === null ? null : m.batch_share_pct >= 50],
    ['Invoice variance', pct(m.reconciliation_variance_pct), m.reconciliation_variance_pct === null ? null : m.reconciliation_variance_pct < 2],
    ['Verified ÷ estimated', pct(m.verified_ratio_pct), m.verified_ratio_pct === null ? null : m.verified_ratio_pct > 90],
    ['Book swept this month', `${ov.coverage.pct}%`, null],
    ['Duplicates blocked', String(m.duplicates_avoided), null],
    ['Double submissions stopped', String(m.duplicate_submissions_prevented), null],
    ['Death leads (confirmed)', `${ov.deceased.surfaced} (${ov.deceased.confirmed})`, null],
  ];
  return <>
    <section className="mw-panel">
      <h2>Saving by lever</h2>
      {ov.savings.estimated_cents === 0 ? <p className="mw-grey">No savings yet. Run a check or a book sweep.</p> :
        <table className="mw-table" data-testid="vc-levers"><tbody>{levers.map(([k, v]) => (
          <tr key={k}><td style={{ width: '38%' }}>{LEVER_LABELS[k]}</td><td><span aria-hidden="true" style={{ display: 'inline-block', height: 8, borderRadius: 4, background: 'var(--ns-accent, #0a8f6c)', width: `${Math.round((v / max) * 100)}%`, minWidth: v ? 4 : 0 }} /></td><td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{formatRand(v)}</td></tr>
        ))}</tbody></table>}
      {ov.savings.shadow_would_save_cents > 0 && <p className="mw-grey" data-testid="vc-shadow">Shadow mode would have saved {formatRand(ov.savings.shadow_would_save_cents)}. Not counted above.</p>}
    </section>
    <section className="mw-panel">
      <h2>Pilot targets</h2>
      <table className="mw-table"><tbody>{targets.map(([k, v, ok]) => <tr key={k}><td>{k}</td><td style={{ textAlign: 'right' }} className={ok === null ? '' : ok ? 'mw-ok' : 'mw-bad'}>{v}</td></tr>)}</tbody></table>
    </section>
    <section className="mw-panel">
      <h2>Pilot mode</h2>
      <p>{ov.settings.pilot_mode === 'shadow' ? 'Shadow: the old pattern runs. Savings are recorded as "would have saved".' : 'Active: checks are routed to the cheapest suitable option.'}</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="mw-btn ghost" disabled={busy || !canMode} data-testid="vc-mode" onClick={() => act(() => apiFetch(`${BASE}/settings`, role, { method: 'POST', headers: idem(), body: JSON.stringify({ pilot_mode: ov.settings.pilot_mode === 'shadow' ? 'active' : 'shadow' }) }))}>
          Switch to {ov.settings.pilot_mode === 'shadow' ? 'active' : 'shadow'}
        </button>
        <a className="mw-btn" href={`${BASE}/report.pdf`} data-testid="vc-pdf" onClick={(e) => { e.preventDefault(); void downloadPdf(role); }}>CFO statement (PDF)</a>
      </div>
      {!canMode && <p className="mw-grey">Finance or Compliance can switch mode.</p>}
      <p className="mw-grey">Result reuse: {ov.settings.result_reuse ? `on, under ${ov.settings.result_reuse.contract_ref}` : 'off (default)'}. Fee model: {ov.settings.fees.gain_share_pct}% of verified saving, minimum {formatRand(ov.settings.fees.min_platform_fee_cents)}.</p>
    </section>
    <section className="mw-panel">
      <h2>Before go-live</h2>
      <ul data-testid="vc-legal">{ov.legal_checks.map((c) => <li key={c.id}>{c.label}</li>)}</ul>
    </section>
  </>;
}

async function downloadPdf(role: RoleId) {
  // apiFetch parses JSON; the statement is binary, so fetch it with the same role header.
  const r = await fetch(`${BASE}/report.pdf`, { headers: apiHeaders(role) });
  if (!r.ok) return;
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a'); a.href = url; a.download = 'claimtrace-verification-savings.pdf'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function CheckTab({ cfg, role, canLookup, busy, act, active, mode }: { cfg: Config; role: RoleId; canLookup: boolean; busy: boolean; act: Act; active: boolean; mode: string }) {
  const [wf, setWf] = React.useState('claim_check');
  const [id, setId] = React.useState(SAMPLE_ID);
  const [ref, setRef] = React.useState('CLM-2026-00887:death');
  const [live, setLive] = React.useState(true);
  const [sim, setSim] = React.useState('none');
  const [preview, setPreview] = React.useState<RouteDecision | null>(null);
  const [out, setOut] = React.useState<Outcome | null>(null);
  const [recent, setRecent] = React.useState<Req[]>([]);
  const w = cfg.workflows.find((x) => x.id === wf)!;

  React.useEffect(() => {
    if (!active) return;
    apiFetch<RouteDecision>(`${BASE}/route-preview`, role, { method: 'POST', headers: idem(), body: JSON.stringify({ workflow: wf, live_claim: live }) }).then(setPreview).catch(() => setPreview(null));
  }, [wf, live, role, active, mode]);
  const refresh = React.useCallback(() => { apiFetch<{ requests: Req[] }>(`${BASE}/lookups`, role).then((r) => setRecent(r.requests)).catch(() => undefined); }, [role]);
  React.useEffect(() => { if (active) refresh(); }, [active, refresh]);

  const run = () => act(() => apiFetch<Outcome>(`${BASE}/lookups`, role, { method: 'POST', headers: idem(), body: JSON.stringify({ workflow: wf, id_number: id, request_ref: ref, reason_code: w.reason_code, live_claim: live, simulate: sim }) }), (v) => { setOut(v); refresh(); });
  const follow = (path: 'status-check' | 'retry') => act(() => apiFetch<Outcome>(`${BASE}/lookups/${out!.request_key}/${path}`, role, { method: 'POST', headers: idem() }), (v) => { setOut({ ...out!, ...v }); refresh(); });

  return <>
    <section className="mw-panel">
      <h2>Run a check</h2>
      <div className="mw-form">
        <label>Workflow<select value={wf} onChange={(e) => setWf(e.target.value)} data-testid="vc-workflow">{cfg.workflows.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        <label>ID number (fictional)<input value={id} onChange={(e) => setId(e.target.value)} inputMode="numeric" data-testid="vc-id" /></label>
        <label>Request reference<input value={ref} onChange={(e) => setRef(e.target.value)} data-testid="vc-ref" /></label>
        <label>Provider response (test)<select value={sim} onChange={(e) => setSim(e.target.value)} data-testid="vc-sim"><option value="none">Normal</option><option value="timeout_received">Timeout, provider got it</option><option value="timeout_lost">Timeout, provider never got it</option></select></label>
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} data-testid="vc-live" /> Live claim decision</label>
      </div>
      <p className="mw-grey">{w.purpose} Fields: {w.fields.map(fieldLabel).join(', ')}.</p>
      <button className="mw-btn" disabled={busy || !canLookup} onClick={run} data-testid="vc-run">Run check</button>
      {!canLookup && <p className="mw-grey">Forensics or Recoveries can run checks.</p>}
      {out && <div className="mw-strip" role="status" data-testid="vc-outcome">
        <strong>{STATUS_TEXT[out.status] ?? out.status}.</strong> {out.message}
        {out.result && <> Result: {out.result.death_status}{out.result.date_of_death ? `, ${out.result.date_of_death}` : ''}.</>}
        {(out.status === 'uncertain' || out.status === 'not_received') && <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          {out.status === 'uncertain' && <button className="mw-btn" disabled={busy} onClick={() => follow('status-check')} data-testid="vc-status-check">Check status</button>}
          <button className="mw-btn ghost" disabled={busy} onClick={() => follow('retry')} data-testid="vc-retry">Retry</button>
        </div>}
      </div>}
    </section>
    {preview && <section className="mw-panel" data-testid="vc-route">
      <h2>Route: {preview.tier === 'batch' ? 'batch' : 'real-time'}, {preview.provider_id ? providerName(preview.provider_id) : 'none'}</h2>
      <p>{formatRand(preview.cost_cents)} per check, was {formatRand(preview.baseline.cost_cents)}. {preview.reasons[0]}</p>
      <div className="mw-scroll"><table className="mw-table"><thead><tr><th>Provider</th><th>Cost</th><th>Status</th></tr></thead><tbody>
        {preview.options.map((o) => <tr key={o.provider_id}><td>{providerName(o.provider_id)}</td><td>{o.cost_cents === null ? '–' : formatRand(o.cost_cents)}</td><td className={o.eligible ? '' : 'mw-grey'}>{o.reason}</td></tr>)}
      </tbody></table></div>
    </section>}
    {recent.length > 0 && <section className="mw-panel">
      <h2>Recent requests</h2>
      <div className="mw-scroll"><table className="mw-table" data-testid="vc-recent"><thead><tr><th>Reference</th><th>Workflow</th><th>Route</th><th>Cost</th><th>Status</th></tr></thead><tbody>
        {recent.slice(0, 12).map((r) => <tr key={r.request_key}><td>{r.request_ref}</td><td>{r.workflow.replace(/_/g, ' ')}</td><td>{r.tier || '–'}{r.mode === 'shadow' ? ' (shadow)' : ''}</td><td>{['completed'].includes(r.status) ? formatRand(r.cost_cents) : 'R 0'}</td><td>{STATUS_TEXT[r.status] ?? r.status}</td></tr>)}
      </tbody></table></div>
    </section>}
  </>;
}

function SweepTab({ role, canLookup, canDecide, busy, act, ov, active }: { role: RoleId; canLookup: boolean; canDecide: boolean; busy: boolean; act: Act; ov: Overview; active: boolean }) {
  const [portfolio, setPortfolio] = React.useState('funeral');
  const [size, setSize] = React.useState(1000);
  const [last, setLast] = React.useState<null | { candidates: number; charged: number; replayed: number; invalid: number; duplicates: number; hits: number; cost_cents: number; baseline_cents: number }>(null);
  const [items, setItems] = React.useState<QueueItem[]>([]);
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const refresh = React.useCallback(() => { apiFetch<{ items: QueueItem[] }>(`${BASE}/queue`, role).then((r) => setItems(r.items)).catch(() => undefined); }, [role]);
  React.useEffect(() => { if (active) refresh(); }, [active, refresh]);
  return <>
    <section className="mw-panel">
      <h2>Book sweep</h2>
      <p>Alive or deceased only, at batch price. Funeral book first. {ov.coverage.swept.toLocaleString('en-ZA')} of {ov.coverage.eligible.toLocaleString('en-ZA')} policies swept this month.</p>
      <div className="mw-form">
        <label>Portfolio<select value={portfolio} onChange={(e) => setPortfolio(e.target.value)} data-testid="vc-portfolio"><option value="funeral">Funeral</option><option value="all">Whole book</option></select></label>
        <label>Policies<input type="number" min={1} max={5000} value={size} onChange={(e) => setSize(Number(e.target.value))} data-testid="vc-size" /></label>
      </div>
      <button className="mw-btn" disabled={busy || !canLookup} onClick={() => act(() => apiFetch<NonNullable<typeof last>>(`${BASE}/sweeps`, role, { method: 'POST', headers: idem(), body: JSON.stringify({ portfolio, size }) }), (v) => { setLast(v); refresh(); })} data-testid="vc-sweep">Run sweep</button>
      {!canLookup && <p className="mw-grey">Forensics or Recoveries can run a sweep.</p>}
      {last && <div className="mw-strip" role="status" data-testid="vc-sweep-result">
        {last.charged.toLocaleString('en-ZA')} checked for {formatRand(last.cost_cents)} (full pull: {formatRand(last.baseline_cents)}). {last.hits} death lead(s). {last.replayed ? `${last.replayed} already done this month, not billed again. ` : ''}{last.invalid ? `${last.invalid} invalid ID(s) stopped.` : ''}
      </div>}
    </section>
    <section className="mw-panel">
      <h2>Death leads</h2>
      {items.length === 0 ? <p className="mw-grey">No leads yet.</p> :
        <div className="mw-scroll"><table className="mw-table" data-testid="vc-queue"><thead><tr><th>Policy</th><th>Queue</th><th>Next step</th><th>Decision</th></tr></thead><tbody>
          {items.slice(0, 25).map((q) => <tr key={q.item_id}><td>{q.policy_ref}<br /><small className="mw-grey">{q.product.replace('_', ' ')}</small></td><td>{QUEUE_TEXT[q.queue] ?? q.queue}</td><td style={{ maxWidth: 320 }}>{q.note}</td><td>
            {q.status === 'open' ? (canDecide ? <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 180 }}>
              <input placeholder="Reason" aria-label={`Reason for ${q.policy_ref}`} value={notes[q.item_id] ?? ''} onChange={(e) => setNotes({ ...notes, [q.item_id]: e.target.value })} />
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="mw-btn" disabled={busy} onClick={() => act(() => apiFetch(`${BASE}/queue/${q.item_id}/decision`, role, { method: 'POST', headers: idem(), body: JSON.stringify({ decision: 'confirmed', note: notes[q.item_id] ?? '' }) }), refresh)}>Confirm</button>
                <button className="mw-btn ghost" disabled={busy} onClick={() => act(() => apiFetch(`${BASE}/queue/${q.item_id}/decision`, role, { method: 'POST', headers: idem(), body: JSON.stringify({ decision: 'dismissed', note: notes[q.item_id] ?? '' }) }), refresh)}>Dismiss</button>
              </div></div> : <span className="mw-grey">Open</span>) : <span>{q.status === 'confirmed' ? 'Confirmed' : 'Dismissed'}</span>}
          </td></tr>)}
        </tbody></table></div>}
      <p className="mw-grey">A lead is not a finding. Premiums after death is an untested idea for the pilot.</p>
    </section>
  </>;
}

function InvoiceTab({ role, isFinance, busy, act, active }: { role: RoleId; isFinance: boolean; busy: boolean; act: Act; active: boolean }) {
  const [csv, setCsv] = React.useState('');
  const [matches, setMatches] = React.useState<Match[]>([]);
  const refresh = React.useCallback(() => { apiFetch<{ matches: Match[] }>(`${BASE}/invoices`, role).then((r) => setMatches(r.matches)).catch(() => undefined); }, [role]);
  React.useEffect(() => { if (active) refresh(); }, [active, refresh]);
  async function loadSample() { const r = await fetch(`${BASE}/invoices/sample`, { headers: apiHeaders(role) }); if (r.ok) setCsv(await r.text()); }
  return <>
    <section className="mw-panel">
      <h2>Import a provider invoice</h2>
      <p className="mw-grey">CSV columns: invoice_ref, provider_id, batch_ref, inputs_billed, amount_rands, payment_ref.</p>
      <textarea rows={6} style={{ width: '100%', fontFamily: 'IBM Plex Mono, monospace', fontSize: 12 }} value={csv} onChange={(e) => setCsv(e.target.value)} aria-label="Invoice CSV" data-testid="vc-csv" />
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button className="mw-btn ghost" onClick={() => void loadSample()} data-testid="vc-sample-invoice">Load sample invoice</button>
        <button className="mw-btn" disabled={busy || !isFinance || !csv.trim()} onClick={() => act(() => apiFetch(`${BASE}/invoices`, role, { method: 'POST', headers: idem(), body: JSON.stringify({ csv }) }), () => { setCsv(''); refresh(); })} data-testid="vc-import">Reconcile</button>
      </div>
      {!isFinance && <p className="mw-grey">Finance imports invoices.</p>}
    </section>
    <section className="mw-panel">
      <h2>Reconciliation</h2>
      {matches.length === 0 ? <EmptyState icon={ReceiptText} title="No invoices yet" body="Run checks, then reconcile the provider invoice here." /> :
        <div className="mw-scroll"><table className="mw-table" data-testid="vc-matches"><thead><tr><th>Batch</th><th>Inputs (ledger)</th><th>Billed (ledger)</th><th>Variance</th><th>Status</th></tr></thead><tbody>
          {matches.map((m) => <tr key={m.invoice_ref + m.batch_ref}><td>{m.batch_ref}<br /><small className="mw-grey">{m.invoice_ref}</small></td><td>{m.inputs_billed} ({m.ledger_inputs})</td><td>{formatRand(m.amount_cents)} ({formatRand(m.ledger_cents)})</td><td>{m.variance_pct}%</td><td className={m.status === 'matched' ? 'mw-ok' : 'mw-bad'}>{MATCH_TEXT[m.status] ?? m.status}{m.paid ? '' : ', unpaid'}</td></tr>)}
        </tbody></table></div>}
      <p className="mw-grey">Only matched, paid lines count as verified saving.</p>
    </section>
  </>;
}

function RatesTab({ role, isFinance, busy, act, cfg, active }: { role: RoleId; isFinance: boolean; busy: boolean; act: Act; cfg: Config; active: boolean }) {
  const [rates, setRates] = React.useState<Rate[]>([]);
  const [f, setF] = React.useState({ provider_id: 'intermediary_a', tier: 'batch', per_request: '0', per_field: '0.80', effective_from: new Date().toISOString().slice(0, 10), contract_ref: '' });
  const refresh = React.useCallback(() => { apiFetch<{ rates: Rate[] }>(`${BASE}/rate-card`, role).then((r) => setRates(r.rates)).catch(() => undefined); }, [role]);
  React.useEffect(() => { if (active) refresh(); }, [active, refresh]);
  const cents = (s: string) => Math.round(Number(s) * 100);
  return <>
    <section className="mw-panel">
      <h2>Rate card</h2>
      <div className="mw-scroll"><table className="mw-table" data-testid="vc-rates"><thead><tr><th>Provider</th><th>Tier</th><th>Per request</th><th>Per field</th><th>From</th><th>Source</th></tr></thead><tbody>
        {rates.map((r) => <tr key={r.rate_id}><td>{providerName(r.provider_id)}</td><td>{r.tier === 'batch' ? 'Batch' : 'Real-time'}</td><td>{formatRand(r.per_request_cents)}</td><td>{formatRand(r.per_field_cents)}</td><td>{r.effective_from}{r.effective_to ? ` to ${r.effective_to}` : ''}</td><td>{r.source === 'contract' ? `Contract ${r.contract_ref}` : r.source === 'reference' ? 'Published price' : 'Illustrative'}</td></tr>)}
      </tbody></table></div>
      <p className="mw-grey">A contract rate replaces the published price on its dates.</p>
    </section>
    <section className="mw-panel">
      <h2>Add a contract rate</h2>
      <div className="mw-form">
        <label>Provider<select value={f.provider_id} onChange={(e) => setF({ ...f, provider_id: e.target.value })}>{cfg.providers.filter((p) => p.connection === 'simulated').map((p) => <option key={p.provider_id} value={p.provider_id}>{p.name}</option>)}</select></label>
        <label>Tier<select value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value })}><option value="batch">Batch</option><option value="realtime">Real-time</option></select></label>
        <label>Contract reference<input value={f.contract_ref} onChange={(e) => setF({ ...f, contract_ref: e.target.value })} data-testid="vc-contract" /></label>
        <label>Per request (R)<input value={f.per_request} onChange={(e) => setF({ ...f, per_request: e.target.value })} inputMode="decimal" /></label>
        <label>Per field (R)<input value={f.per_field} onChange={(e) => setF({ ...f, per_field: e.target.value })} inputMode="decimal" /></label>
        <label>Effective from<input type="date" value={f.effective_from} onChange={(e) => setF({ ...f, effective_from: e.target.value })} /></label>
      </div>
      <button className="mw-btn" style={{ marginTop: 10 }} disabled={busy || !isFinance} data-testid="vc-add-rate" onClick={() => act(() => apiFetch(`${BASE}/rate-card`, role, { method: 'POST', headers: idem(), body: JSON.stringify({ provider_id: f.provider_id, tier: f.tier, per_request_cents: cents(f.per_request), per_field_cents: cents(f.per_field), effective_from: f.effective_from, contract_ref: f.contract_ref }) }), refresh)}>Add rate</button>
      {!isFinance && <p className="mw-grey">Finance maintains the rate card.</p>}
    </section>
    <section className="mw-panel">
      <h2>Providers</h2>
      <ul>{cfg.providers.map((p) => <li key={p.provider_id}><strong>{p.name}</strong> · {p.connection === 'simulated' ? 'Simulated' : 'Not connected'} · <span className="mw-grey">{p.note}</span></li>)}</ul>
    </section>
  </>;
}

function LedgerTab({ role, active, rows: total }: { role: RoleId; active: boolean; rows: number }) {
  const [data, setData] = React.useState<{ chain: { ok: boolean; broken_at: number | null; head: string }; rows: LedgerRow[] } | null>(null);
  React.useEffect(() => { if (active) apiFetch<NonNullable<typeof data>>(`${BASE}/ledger?limit=60`, role).then(setData).catch(() => undefined); }, [active, role, total]);
  if (!data) return null;
  return <section className="mw-panel">
    <h2>Ledger</h2>
    <p data-testid="vc-chain" className={data.chain.ok ? 'mw-ok' : 'mw-bad'}>{data.chain.ok ? `Hash chain intact · ${total} rows` : `Hash chain broken at row ${data.chain.broken_at}`}</p>
    <p className="mw-grey">Append-only. ID numbers are stored only as keyed hashes.</p>
    {data.rows.length === 0 ? <p className="mw-grey">No rows yet.</p> :
      <div className="mw-scroll"><table className="mw-table" data-testid="vc-ledger"><thead><tr><th>#</th><th>Event</th><th>Route</th><th>Fee</th><th>Batch</th><th>ID hash</th></tr></thead><tbody>
        {data.rows.map((r) => <tr key={r.seq}><td>{r.seq}</td><td>{r.event.replace(/_/g, ' ')}{r.mode === 'shadow' ? ' (shadow)' : ''}</td><td>{r.tier ? `${r.tier}, ${providerName(r.provider_id)}` : '–'}</td><td>{r.fee_cents ? formatRand(r.fee_cents) : '–'}</td><td>{r.batch_ref || r.invoice_ref || '–'}</td><td><code>{r.hashed_id || '–'}</code></td></tr>)}
      </tbody></table></div>}
  </section>;
}
