import React from 'react';
import type {
  AuditLogRecord, ClaimAgentProposalRecord, ClaimAgentRunRecord, ClaimPreviewRecord, ConsentFactField, ConsentPolicyEvaluation, ConsentPolicyInput, EvidenceItemRecord, LedgerEntryInput, RecoveryCaseInput, RoleId,
} from '../../lib/engine/types';
import { HonestStatus } from './Status';
import { V2Link } from './bits';
import { aiModel, attributionModel, auditActionRows, auditDetailText, auditFilterRows, auditKpiCounts, auditWords, CLASS_LABEL, isWorkspacePageView, PILOT_FEE_LABEL, PILOT_FEE_RATE, recoveriesModel, recoveryRouteLanguage, savingsModel, whenZa, zar, type AuditFilter, type AttributionClass } from './sectionModel';
import { summarizeConsentAudit } from '../../lib/engine/consent';
import { CONSENT_FILTER_KEYS, CONSENT_KPI_LABELS, consentConflictView, consentDetailFacts, consentExposureUnknown, consentKpiMatches, consentKpiValue, consentScreenRows, formatConsentFactValue, type ConsentKpiKey } from '../../lib/routing/consentScreen';
import { apiFetch } from '../../utils/format';
import { previewAuditExamples, SYNTHETIC_WATERMARK, useDemoPreview } from '../../lib/demoPreview';
import { auditUi, downloadText } from './api';
import { ConsentLocationCapture } from './ConsentLocationCapture';
import { RemoveImportedPolicyPanel } from '../claims/RemoveImportedRecords';

// UX v2 headers for Recoveries, Savings ledger, Consent review and Audit controls. (The AI
// workforce landing is its own surface now — see AiWorkforceLead at the bottom of this file.)
// Each one summarises this organisation's own records in the new style, then the page's full tools
// follow underneath unchanged, so no existing action is lost. Every figure is added up from what the
// server sent; nothing is typed in by hand and nothing here changes a record.

type Go = (r: string) => void;

/** A summary KPI goes to its filtered list further down this same page (the casework under the
 *  lead) and scrolls there, so the card's effect is visible instead of silently changing a
 *  filter below the fold. The underlying views already filter in place from ?filter=. */
const goTools = (go: Go, route: string) => () => {
  go(route);
  window.setTimeout(() => document.getElementById('v2-tools-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
};

function Kpi({ label, value, note, tone = 'plain', testid, onClick, pressed }: { label: string; value: React.ReactNode; note?: string; tone?: 'plain' | 'good' | 'risk' | 'info' | 'warn'; testid?: string; onClick?: () => void; pressed?: boolean }) {
  const content = <>
      <span className="v2-kpi-label">{label}</span>
      <strong className="v2-kpi-value">{value}</strong>
      {note ? <span className="v2-kpi-note">{note}</span> : null}
    </>;
  return onClick
    ? <button type="button" className={`v2-kpi is-${tone} is-clickable`} data-testid={testid} aria-pressed={pressed} onClick={onClick}>{content}</button>
    : <div className={`v2-kpi is-${tone}`} data-testid={testid}>{content}</div>;
}

function Head({ title, sub, eyebrow, children }: { title: string; sub: string; eyebrow: string; children?: React.ReactNode }) {
  return (
    <header className="v2-page-head v2-section-head">
      <div>
        <p className="v2-eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="v2-sub">{sub}</p>
      </div>
      {children ? <div className="v2-head-actions">{children}</div> : null}
    </header>
  );
}

function SampleNote({ demo }: { demo: boolean }) {
  return demo ? <p className="v2-note is-sample" data-testid="v2-sample-note"><strong>Synthetic Preview.</strong> These are sample figures for a fictional insurer. No real people.</p> : null;
}

// ---------------------------------------------------------------- Recoveries
export function RecoveriesLead({ cases, entries, demo, onNavigate, knownClaims }: { cases: RecoveryCaseInput[]; entries: LedgerEntryInput[]; demo: boolean; onNavigate: Go; knownClaims?: string[] }) {
  const m = React.useMemo(() => recoveriesModel(cases, entries), [cases, entries]);
  const [message, setMessage] = React.useState('');
  const exportReport = async () => {
    setMessage('');
    try {
      await auditUi('export_csv', { route: 'recoveries', rows: m.rows.length });
      const quote = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
      const csv = ['case,claim_ref,paid_zar,recoverable_zar,suggested_route']
        .concat(m.rows.map((r) => {
          const route = recoveryRouteLanguage(r.route, r.recoverable);
          return [r.case_id, r.claim_ref, r.paid, Math.max(0, r.recoverable), route.plain].map(quote).join(',');
        })).join('\n');
      downloadText('claimtrace-recoveries-report.csv', csv);
      setMessage(`Downloaded ${m.rows.length} recovery cases. The export is on the audit record.`);
    } catch (error) {
      setMessage(`Report not exported: ${(error as Error).message}`);
    }
  };
  return (
    <div className="v2-page v2-section" data-testid="v2-recoveries">
      <Head eyebrow="Recoveries" title="Recoveries" sub="Claims already paid that may be worth recovering, sorted by what can realistically come back. A person decides every step; nothing is sent or filed automatically.">
        <button type="button" onClick={() => void exportReport()} className="v2-btn v2-btn-ghost">Export Recoveries Report</button>
      </Head>
      <SampleNote demo={demo} />
      {message && <p className="v2-note" role="status">{message}</p>}
      <div className="v2-kpis">
        <Kpi testid="v2-rec-cases" label="Recovery cases" value={m.cases} onClick={goTools(onNavigate, '/recovery?filter=all')} />
        <Kpi testid="v2-rec-paid" label="Paid out on these cases" value={zar(m.paid_out)} tone="risk" onClick={goTools(onNavigate, '/recovery?filter=all')} />
        <Kpi testid="v2-rec-recoverable" label="Realistically recoverable" value={zar(m.practically_recoverable)} tone="info" note="Estimate after forced-sale discount, bonds and arrears" onClick={goTools(onNavigate, '/recovery?filter=recoverable')} />
        <Kpi testid="v2-rec-cash" label="Cash received" value={zar(m.cash_reconciled)} tone="good" note="Counts only once matched to a bank line" onClick={goTools(onNavigate, '/recovery?filter=cash')} />
      </div>
      <div className="v2-section-grid">
        <section className="v2-card v2-pad" aria-labelledby="v2-rec-top-h">
          <h2 id="v2-rec-top-h">Largest realistic recoveries</h2>
          {m.rows.length === 0 ? <p className="v2-muted" data-testid="v2-rec-empty">No recovery cases yet. A case is opened from an amber claim that was paid and then checked.</p> : (
            <div className="v2-table-wrap">
              <table className="v2-table">
                <thead><tr><th scope="col">Case</th><th scope="col">Claim</th><th scope="col" className="v2-num">Paid</th><th scope="col" className="v2-num">Recoverable</th><th scope="col">Suggested route</th></tr></thead>
                <tbody>
                  {m.rows.slice(0, 6).map((r) => (
                    <tr key={r.case_id}>
                      <td>{r.case_id}</td>
                      <td>{r.claim_ref ? (knownClaims === undefined || knownClaims.includes(r.claim_ref)
                        ? <V2Link href={`/case-workspace?claim=${encodeURIComponent(r.claim_ref)}`} onNavigate={onNavigate}>{r.claim_ref}</V2Link>
                        : <span>{r.claim_ref} <span className="v2-muted v2-small">(prior-period claim)</span></span>) : '—'}</td>
                      <td className="v2-num">{zar(r.paid)}</td>
                      <td className="v2-num">{zar(r.recoverable)}</td>
                      <td>
                        {(() => { const route = recoveryRouteLanguage(r.route, r.recoverable); return <><span>{route.plain}</span><details className="v2-legal-detail"><summary>Legal detail</summary><p>{route.detail}</p></details></>; })()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <aside className="v2-card v2-pad v2-side-facts" aria-label="How recoveries are counted">
          <h2>How it is counted</h2>
          <ul className="v2-facts">
            <li><span>Projected legal cost</span><strong>{zar(m.projected_legal)}</strong></li>
            <li><span>Early write-offs suggested</span><strong>{m.write_offs}</strong></li>
            <li><span>Ledger lines awaiting two sign-offs</span><strong>{m.awaiting_signoff}</strong></li>
          </ul>
          <p className="v2-muted v2-small">Recovered money counts only when a bank line matches it. Estimates never count as cash.</p>
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Savings ledger
export function SavingsLead({ entries, cases, demo, onNavigate }: { entries: LedgerEntryInput[]; cases: RecoveryCaseInput[]; demo: boolean; onNavigate: Go }) {
  const m = React.useMemo(() => savingsModel(entries, cases), [entries, cases]);
  return (
    <div className="v2-page v2-section" data-testid="v2-savings">
      <Head eyebrow="Savings ledger" title="Savings ledger" sub="Every rand protected, saved and recovered, each tied to a ledger line. A figure counts only after forensics and finance have both signed it.">
        <V2Link href="/rand-found" onNavigate={onNavigate} className="v2-btn v2-btn-ghost">Sealed savings statement</V2Link>
      </Head>
      <SampleNote demo={demo} />
      <div className="v2-kpis">
        <Kpi testid="v2-sav-net" label="Net value" value={zar(m.net)} tone="good" note="Protected + saved − review cost − legal cost" onClick={goTools(onNavigate, '/savings-ledger?filter=net')} />
        <Kpi testid="v2-sav-protected" label="Protected before payout" value={zar(m.protected_live)} tone="info" onClick={goTools(onNavigate, '/savings-ledger?filter=protected')} />
        <Kpi testid="v2-sav-saved" label="Legal spend avoided" value={zar(m.saved)} onClick={goTools(onNavigate, '/savings-ledger?filter=saved')} />
        <Kpi testid="v2-sav-cash" label="Recovered cash (not in net)" value={zar(m.recovered_cash)} note="Bank-matched only" onClick={goTools(onNavigate, '/savings-ledger?filter=recovered')} />
      </div>
      <div className="v2-section-grid">
        <section className="v2-card v2-pad" aria-labelledby="v2-sav-lines-h">
          <h2 id="v2-sav-lines-h">Latest ledger lines</h2>
          {m.rows.length === 0 ? <p className="v2-muted" data-testid="v2-sav-empty">No ledger lines yet. Lines are added when a person records an outcome on a claim.</p> : (
            <div className="v2-table-wrap">
              <table className="v2-table">
                <thead><tr><th scope="col">Date</th><th scope="col">Case</th><th scope="col">Event</th><th scope="col" className="v2-num">Amount</th><th scope="col">Counts as</th><th scope="col">Sign-off</th></tr></thead>
                <tbody>
                  {m.rows.slice(0, 8).map((r) => (
                    <tr key={r.entry_id}>
                      <td>{r.date}</td>
                      <td>{r.case_ref}</td>
                      <td>{r.event}{r.basis === 'Backtest' ? <span className="v2-tag">Backtest</span> : null}</td>
                      <td className="v2-num">{zar(r.amount)}</td>
                      <td>{r.label}</td>
                      <td>{r.signed === 'Both signed' ? <HonestStatus state="pass" compact /> : <HonestStatus state="review" compact />} {r.signed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <aside className="v2-card v2-pad v2-side-facts" aria-label="Ledger checks">
          <h2>Ledger checks</h2>
          <ul className="v2-facts">
            <li><span>Live lines</span><strong>{m.live_count}</strong></li>
            <li><span>Backtest lines (never counted as cash)</span><strong>{m.backtest_count}</strong></li>
            <li><span>Would have protected (backtest)</span><strong>{zar(m.backtest)}</strong></li>
            <li><span>Awaiting two sign-offs</span><strong>{m.awaiting_signoff}</strong></li>
            <li><span>Review cost deducted</span><strong>{zar(m.review_cost)}</strong></li>
            <li><span>Legal cost deducted</span><strong>{zar(m.legal)}</strong></li>
            <li><span>Duplicate lines held back</span><strong>{m.held_duplicates}</strong></li>
          </ul>
        </aside>
      </div>
      <AttributionPanel entries={entries} net={m.net} />
    </div>
  );
}

/** Class A / B / C attribution with filter tabs and the illustrative 15% pilot fee (22 Dec, P0 #5). */
export function AttributionPanel({ entries, net }: { entries: LedgerEntryInput[]; net: number }) {
  const a = React.useMemo(() => attributionModel(entries), [entries]);
  const [tab, setTab] = React.useState<'all' | AttributionClass>('all');
  const rows = tab === 'all' ? a.rows : a.rows.filter((r) => r.cls === tab);
  const tabs: Array<['all' | AttributionClass, string]> = [['all', `All lines ${a.rows.length}`], ['A', `Class A ${a.totals.A.count}`], ['B', `Class B ${a.totals.B.count}`], ['C', `Class C ${a.totals.C.count}`]];
  return (
    <section className="v2-card v2-pad" aria-labelledby="v2-attr-h" data-testid="v2-attribution">
      <h2 id="v2-attr-h">Class A / B / C attribution</h2>
      <p className="v2-muted v2-small">Each class is read from the ledger line itself: whether the insurer&apos;s own control flagged it first, and whether the value was protected before payout or recovered after it. Lines still waiting for both sign-offs get no class and no credit.</p>
      <div className="v2-kpis">
        <Kpi testid="v2-attr-a" label={CLASS_LABEL.A} value={zar(a.totals.A.creditable)} tone="good" note={`${a.totals.A.count} line${a.totals.A.count === 1 ? '' : 's'}, credited in full`} />
        <Kpi testid="v2-attr-b" label={CLASS_LABEL.B} value={zar(a.totals.B.creditable)} tone="info" note={`${zar(a.totals.B.counted)} recovered × 50%`} />
        <Kpi testid="v2-attr-c" label={CLASS_LABEL.C} value={zar(0)} note={`${a.totals.C.count} line${a.totals.C.count === 1 ? '' : 's'}, ${zar(a.totals.C.counted)} flagged first by the insurer`} />
        <Kpi testid="v2-attr-fee" label={`${Math.round(PILOT_FEE_RATE * 100)}% Illustrative Pilot Fee`} value={zar(a.fee)} tone="warn" note={`${Math.round(PILOT_FEE_RATE * 100)}% of creditable value ${zar(a.creditable)} (Class A + B only). ${PILOT_FEE_LABEL}.`} />
      </div>
      <div className="v2-pills" role="tablist" aria-label="Filter by class">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`v2-pill${tab === id ? ' is-on' : ''}`} style={{ minHeight: 44 }} onClick={() => setTab(id)} data-testid={`v2-attr-tab-${id}`}>{label}</button>
        ))}
      </div>
      <div className="v2-table-wrap" role="tabpanel">
        <table className="v2-table">
          <thead><tr><th scope="col">Date</th><th scope="col">Case</th><th scope="col">Event</th><th scope="col">Class</th><th scope="col" className="v2-num">Credit</th><th scope="col" className="v2-num">Counted value</th><th scope="col" className="v2-num">Creditable value</th><th scope="col">Why</th><th scope="col">Sign-off</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.entry_id} data-class={r.cls ?? 'none'}>
                <td>{r.date}</td><td>{r.case_ref}</td><td>{r.event}</td>
                <td>{r.cls ? <strong>Class {r.cls}</strong> : <span className="v2-muted">No class yet</span>}</td>
                <td className="v2-num">{r.cls ? `${Math.round(r.rate * 100)}%` : '—'}</td>
                <td className="v2-num">{r.cls ? zar(r.counted) : '—'}</td>
                <td className="v2-num">{r.cls ? zar(r.creditable) : '—'}</td>
                <td className="v2-small">{r.why}</td><td>{r.signed}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={9} className="v2-muted">No ledger lines in this class.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="v2-small">Net value stays {zar(net)} (protected + saved − review cost − legal cost). The pilot fee is {PILOT_FEE_LABEL.toLowerCase()}; ClaimTrace never invoices or pays anything by itself.</p>
    </section>
  );
}

// ---------------------------------------------------------------- Consent review
// Step 13 (P-Consent, F72): ONE KPI row of five clickable filter cards at the very top,
// ONE clean table under it, and each policy's consent & duress detail opening inside its
// own row. No simulator, no second table, no stacked panels, no inner scroll box.

/** The two disagreeing records side by side, the fields that disagree marked, and — while
 * the conflict is open — the decision form: which facts stand, decided by whom, when, why. */
function ConsentConflictPanel({
  policy,
  activeRole,
  onRefresh,
  demo,
}: {
  policy: ConsentPolicyInput;
  activeRole: RoleId;
  onRefresh: () => Promise<void> | void;
  demo: boolean;
}) {
  const view = consentConflictView(policy);
  const [picked, setPicked] = React.useState<Record<string, number>>({});
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState('');
  if (!view || !policy.conflict_review) return null;
  const observations = policy.conflict_review.observations;
  const open = view.status === 'open';
  const disputedViews = view.fields.filter((f) => f.disputed);
  const ready = disputedViews.every((f) => picked[f.field] !== undefined) && reason.trim().length >= 4;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      const values: Record<string, unknown> = {};
      for (const f of disputedViews) values[f.field] = f.choices[picked[f.field]].value;
      await apiFetch('/api/consent/resolve-conflict', activeRole, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ policy_id: policy.policy_id, values, reason: reason.trim() }),
      });
      setMessage('Decision recorded. The facts you chose now stand on this policy; the disagreement and your decision stay on the record.');
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record the decision.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="v2-card v2-pad mt-4" data-testid="v2-consent-conflict">
      <strong>{open ? 'Consent facts disagree — needs review' : 'Consent facts conflict — decided'}</strong>
      <p className="v2-muted v2-small mt-1">
        Detected {view.detected_at.slice(0, 10)} from {view.source === 'same_file_rows' ? 'rows in the same file' : 'a later file disagreeing with the record on file'}.
        {open
          ? ' The disputed facts read as unknown until a person records which facts stand — nothing was silently settled by keeping one record.'
          : ' A person has recorded which facts stand; the disagreement stays on the record below.'}
        {view.history_count > 0 ? ` This conflict was reopened after ${view.history_count} earlier decision${view.history_count === 1 ? '' : 's'}.` : null}
      </p>
      <div className="v2-table-wrap">
        <table className="v2-table">
          <thead>
            <tr>
              <th scope="col">Fact</th>
              {observations.map((o, i) => (
                <th scope="col" key={i}>{o.claim_ref ? `${o.source} · ${o.claim_ref}` : o.source}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.fields.map((f) => (
              <tr key={f.field} className={f.disputed ? 'is-disputed' : undefined}>
                <td>{f.label}{f.disputed ? <> <span className="v2-tag is-risk">Disagreed</span></> : null}</td>
                {observations.map((o, i) => {
                  const display = formatConsentFactValue(f.field, o.facts[f.field] ?? null);
                  return <td key={i}>{f.disputed ? <strong>{display}</strong> : display}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open ? (
        demo ? (
          <p className="v2-muted v2-small mt-2">In the signed-in workspace, a person with consent-review rights records here which facts stand, and the decision is kept on this policy.</p>
        ) : (
          <form className="mt-3" data-testid="v2-conflict-decision-form" onSubmit={(e) => void submit(e)}>
            <p className="v2-small"><strong>Record which facts stand.</strong> Choose one asserted value per disagreed fact; the choice and your reason are recorded against this policy.</p>
            {disputedViews.map((f) => (
              <fieldset key={f.field} className="mt-2">
                <legend className="v2-small">{f.label}</legend>
                {f.choices.map((c, idx) => (
                  <label key={idx} className="v2-small" style={{ display: 'block' }}>
                    <input
                      type="radio"
                      name={`conflict-${f.field}`}
                      checked={picked[f.field] === idx}
                      onChange={() => setPicked((p) => ({ ...p, [f.field]: idx }))}
                    /> {c.display} <span className="v2-muted">({c.sources.join(', ')} said this)</span>
                  </label>
                ))}
              </fieldset>
            ))}
            <label className="grid gap-1 text-sm mt-2">Reason for this decision
              <textarea className="v2-input" required minLength={4} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why do these facts stand? For example: signed consent form checked against the policy file." />
            </label>
            <button type="submit" className="v2-btn v2-btn-primary mt-2" data-testid="v2-conflict-decide" disabled={busy || !ready}>
              {busy ? 'Recording…' : 'Record decision'}
            </button>
            {message ? <p className="v2-note mt-3" role="status">{message}</p> : null}
            {error ? <p className="v2-error mt-3" role="alert">{error}</p> : null}
          </form>
        )
      ) : view.resolution ? (
        <div className="mt-2" data-testid="v2-conflict-resolution">
          <p className="v2-small">
            <strong>Decided {view.resolution.decided_at.slice(0, 10)} by {view.resolution.decided_by_role}</strong> ({view.resolution.decided_by}) — “{view.resolution.reason}”
          </p>
          <ul className="v2-facts">
            {Object.entries(view.resolution.values).map(([field, value]) => (
              <li key={field}><span>{view.fields.find((f) => f.field === field)?.label ?? field}</span><strong>{formatConsentFactValue(field as ConsentFactField, value ?? null)}</strong></li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** The consent & duress detail that opens inside a clicked policy row. */
export function ConsentPolicyDetail({
  policy,
  out,
  evidenceItems = [],
  activeRole = 'head_of_forensics',
  onRefresh = () => {},
  demo = false,
}: {
  policy: ConsentPolicyInput;
  out: ConsentPolicyEvaluation;
  evidenceItems?: EvidenceItemRecord[];
  activeRole?: RoleId;
  onRefresh?: () => Promise<void> | void;
  demo?: boolean;
}) {
  return (
    <div className="v2-consent-detail" data-testid="v2-consent-detail-body">
      {policy.duress_alert && (
        <div className="v2-note is-risk" data-testid="v2-duress-alert">
          <span>
            <strong>SILENT DURESS ALERT · {policy.policy_id}</strong> — HIGH PRIORITY
            <br />
            Assured: {policy.assured_alias} · Proposer: {policy.proposer_alias} · Cover {policy.cover_amount !== null ? `${zar(policy.cover_amount)} (${policy.accidental_multiplier ?? '?'}x)` : 'not supplied in the file'}
            <br />
            Coerced handset received neutral timeout screen. Policy issuance paused pending specialist human intervention (POPIA s71).
            {policy.cert_hash ? <><br />Vault Seal: <span className="v2-mono">{policy.cert_hash}</span></> : null}
          </span>
        </div>
      )}
      <ul className="v2-facts">
        {consentDetailFacts(policy, out).map((f) => (
          <li key={f.label}><span>{f.label}</span><strong>{f.value}</strong></li>
        ))}
      </ul>
      <ConsentConflictPanel policy={policy} activeRole={activeRole} onRefresh={onRefresh} demo={demo} />
      <RemoveImportedPolicyPanel policy={policy} activeRole={activeRole} onRemoved={onRefresh} />
      {out.escalation_reasons.length > 0 ? (
        <p className="v2-muted v2-small">Escalated because: {out.escalation_reasons.join('; ')}.</p>
      ) : null}
      {demo
        ? <section className="v2-card v2-pad mt-4" data-testid="consent-location-demo-note"><strong>Consent location verification · Preview</strong><p className="v2-muted v2-small mt-1">The capture workflow is available to signed-in insurer evidence writers. Camera, GPS and address storage are disabled in the synthetic preview.</p></section>
        : <ConsentLocationCapture policy={policy} evidenceItems={evidenceItems} activeRole={activeRole} onRefresh={onRefresh} />}
      <details className="v2-small">
        <summary>Lawful basis and human decision boundary</summary>
        <p className="mt-1.5">This screen models consent evidence and contact checks. It is not a case-specific lawful-processing register. An unsigned form, third-party payer or missing independent contact is a review indicator, not a finding of fraud. No real consent request is delivered.</p>
        <p className="mt-1.5">Reviewer must check original signed records, the applicable lawful basis, purpose and any other authority before processing real personal information.</p>
      </details>
      <p className="v2-muted v2-small">Sample policy record only — review consent gaps, not claim eligibility.</p>
    </div>
  );
}

export function ConsentLead({
  policies,
  demo,
  evidenceItems = [],
  activeRole = 'head_of_forensics',
  onRefresh = () => {},
}: {
  policies: ConsentPolicyInput[];
  demo: boolean;
  evidenceItems?: EvidenceItemRecord[];
  activeRole?: RoleId;
  onRefresh?: () => Promise<void> | void;
}) {
  const [filter, setFilter] = React.useState<ConsentKpiKey>('all');
  const [openId, setOpenId] = React.useState<string | null>(null);
  const counts = React.useMemo(() => summarizeConsentAudit(policies), [policies]);
  const rows = React.useMemo(() => consentScreenRows(policies), [policies]);
  const filtered = React.useMemo(() => rows.filter((r) => consentKpiMatches(r, filter)), [rows, filter]);
  const heading = filter === 'all'
    ? `All policies (${counts.total_policies})`
    : `${CONSENT_KPI_LABELS[filter]} (${filtered.length} of ${counts.total_policies})`;
  return (
    <div className="v2-page v2-section" data-testid="v2-consent">
      <Head eyebrow="Consent review" title="Consent review" sub="Policies where someone other than the life assured took out or pays for the cover, and whether consent was confirmed through an independent channel. These are prompts for a person, not findings." />
      <SampleNote demo={demo} />
      <div className="v2-kpis is-five" role="group" aria-label="Filter the consent table">
        {CONSENT_FILTER_KEYS.map((k) => (
          <Kpi
            key={k}
            testid={`v2-con-kpi-${k}`}
            label={CONSENT_KPI_LABELS[k]}
            value={consentKpiValue(k, counts)}
            tone={k === 'missing' ? 'risk' : k === 'third' ? 'info' : k === 'escalated' ? 'plain' : 'warn'}
            onClick={() => setFilter((f) => (f === k ? 'all' : k))}
            pressed={filter === k}
          />
        ))}
      </div>
      {counts.conflict_open_count > 0 ? (
        <p className="v2-note is-warn" role="alert" data-testid="v2-con-conflicts">
          {counts.conflict_open_count} {counts.conflict_open_count === 1 ? 'policy needs' : 'policies need'} review — imported consent facts disagree and no decision is recorded yet. Open the policy to see both records side by side and record which facts stand.
        </p>
      ) : null}
      <section className="v2-card v2-pad" aria-labelledby="v2-con-table-h">
        <div className="v2-audit-tools">
          <h2 id="v2-con-table-h">{heading}</h2>
          <button
            type="button"
            className="v2-btn v2-btn-ghost"
            data-testid="v2-con-show-all"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            Show all
          </button>
        </div>
        {counts.total_policies === 0 ? (
          <p className="v2-muted" data-testid="v2-con-empty">No policies loaded for consent review yet.</p>
        ) : filtered.length === 0 ? (
          <p className="v2-muted" data-testid="v2-con-filter-empty">No policy matches this filter. Choose Show all to see every policy.</p>
        ) : (
          <>
            <div className="v2-table-wrap">
              <table className="v2-table">
                <thead>
                  <tr>
                    <th scope="col">Policy</th>
                    <th scope="col">Product</th>
                    <th scope="col">Consent Status</th>
                    <th scope="col">Contact Independence</th>
                    <th scope="col" className="v2-num">Exposure</th>
                    <th scope="col">Open -&gt;</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(({ policy, out }) => (
                    <React.Fragment key={policy.policy_id}>
                      <tr data-testid="v2-con-row" className={openId === policy.policy_id ? 'is-open' : undefined}>
                        <td>{policy.policy_id}{policy.duress_alert === true ? <span className="v2-tag is-risk">Duress alert</span> : policy.duress_alert === null ? <span className="v2-tag">Duress unknown</span> : null}{policy.conflict_review?.status === 'open' ? <span className="v2-tag is-risk">Conflict — needs review</span> : policy.conflict_review?.status === 'resolved' ? <span className="v2-tag">Conflict decided</span> : null}</td>
                        <td>{policy.product_type}</td>
                        <td>
                          {/* Overall assessment first: an incomplete assessment is Grey even when the
                              consent result itself is confirmed; the confirmed result shows beneath. */}
                          <HonestStatus state={out.assessment_status === 'Not Fully Assessed' ? 'not_checked' : out.consent_gap_status === 'CONSENT GAP' ? 'missing' : out.consent_gap_status === 'CHANNEL NOT INDEPENDENT' ? 'review' : 'pass'} compact />{' '}
                          {out.assessment_status === 'Not Fully Assessed'
                            ? 'Not fully assessed'
                            : out.consent_gap_status === 'CONSENT GAP' ? 'No consent on record' : out.consent_gap_status === 'CHANNEL NOT INDEPENDENT' ? 'Channel not independent' : 'Consent on record'}
                          {out.assessment_status === 'Not Fully Assessed' && out.consent_gap_status === 'CONSENT GAP' ? <div className="v2-muted v2-small">Confirmed: No consent on record</div> : null}
                          {out.assessment_status === 'Not Fully Assessed' && out.consent_gap_status === 'CHANNEL NOT INDEPENDENT' ? <div className="v2-muted v2-small">Confirmed: Channel not independent</div> : null}
                          {out.assessment_status === 'Not Fully Assessed' && out.consent_gap_status === 'OK' ? <div className="v2-muted v2-small">Confirmed: Consent on record</div> : null}
                        </td>
                        <td>
                          {out.contact_independence_status}
                          <div className="v2-muted v2-small">Source: {policy.contact_source}</div>
                        </td>
                        <td className="v2-num">{out.exposure_at_gap > 0 ? zar(out.exposure_at_gap) : consentExposureUnknown(policy, out) ? 'Unknown' : zar(0)}</td>
                        <td>
                          <button
                            type="button"
                            className="v2-btn v2-btn-ghost"
                            data-testid="v2-con-open"
                            aria-label={`Open ${policy.policy_id}`}
                            aria-expanded={openId === policy.policy_id}
                            onClick={() => setOpenId((id) => (id === policy.policy_id ? null : policy.policy_id))}
                          >
                            Open -&gt;
                          </button>
                        </td>
                      </tr>
                      {openId === policy.policy_id ? (
                        <tr data-testid="v2-consent-detail">
                          <td colSpan={6}>
                            <ConsentPolicyDetail policy={policy} out={out} evidenceItems={evidenceItems} activeRole={activeRole} onRefresh={onRefresh} demo={demo} />
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="v2-muted v2-small" data-testid="v2-con-showing">Showing {filtered.length} of {counts.total_policies} policies.</p>
          </>
        )}
        <p className="v2-muted v2-small">Age, race and other protected traits are never used in these checks.</p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- Audit controls
// Step 12 (P-Audit, F25/F26/F45/F73): ONE KPI row whose cards filter the SINGLE audit table.
// Counts come from the same rows the table can show. In the Demo Preview the table shows the
// six fictional examples instead of the workspace log — they are never written into a real
// signed-in insurer workspace, and there is no second examples table.
const AUDIT_FILTER_LABEL: Record<AuditFilter, string> = {
  all: 'Actions logged', decision: 'Decisions', export: 'Exports & prints', role: 'Role changes',
};

/** Zero-width break opportunities after "/" so route paths wrap at slashes, never mid-word. */
const slashSafe = (value: string) => value.replace(/\//g, '/\u200B');

export function AuditLead({ log }: { log: AuditLogRecord[] }) {
  const [filter, setFilter] = React.useState<AuditFilter>('all');
  const [includePageViews, setIncludePageViews] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const preview = useDemoPreview();
  const source = React.useMemo(() => (preview ? previewAuditExamples() : log), [preview, log]);
  const baseRows = React.useMemo(() => auditActionRows(source, includePageViews, ''), [source, includePageViews]);
  const counts = React.useMemo(() => auditKpiCounts(baseRows), [baseRows]);
  const rows = React.useMemo(
    () => auditFilterRows(auditActionRows(source, includePageViews, query), filter),
    [source, includePageViews, query, filter],
  );
  const pageViewCount = React.useMemo(() => source.filter((row) => isWorkspacePageView(row.action)).length, [source]);
  const shown = rows.slice(0, 25);
  const emptyText = filter === 'all'
    ? 'No matching audit actions. Try another search or include workspace page views.'
    : `No ${AUDIT_FILTER_LABEL[filter].toLowerCase()} recorded yet. Choose \u201CTotal actions logged\u201D to see every action.`;
  return (
    <div className="v2-page v2-section" data-testid="v2-audit">
      <Head eyebrow="Audit controls" title="Audit controls" sub="Who did what, and when, in this organisation. Every decision, manual verification, export and print is recorded under the person's own name and role. Records cannot be edited here." />
      <div className="v2-kpis">
        <Kpi testid="v2-aud-total" label="Total actions logged" value={counts.total} onClick={() => setFilter('all')} pressed={filter === 'all'} />
        <Kpi testid="v2-aud-decisions" label="Decisions" value={counts.decisions} tone="info" onClick={() => setFilter('decision')} pressed={filter === 'decision'} />
        <Kpi testid="v2-aud-exports" label="Exports & prints" value={counts.exports} onClick={() => setFilter('export')} pressed={filter === 'export'} />
        <Kpi testid="v2-aud-roles" label="Role changes" value={counts.roleChanges} onClick={() => setFilter('role')} pressed={filter === 'role'} />
      </div>
      <section className="v2-card v2-pad" aria-labelledby="v2-aud-latest-h">
        <div className="v2-audit-tools">
          <h2 id="v2-aud-latest-h">{AUDIT_FILTER_LABEL[filter]} ({rows.length})</h2>
          <input className="v2-input" type="search" aria-label="Search audit actions" placeholder="Search actions, people or claims" value={query} onChange={(event) => setQuery(event.target.value)} />
          {!preview && <label><input type="checkbox" checked={includePageViews} onChange={(event) => setIncludePageViews(event.target.checked)} /> Include workspace page views ({pageViewCount})</label>}
        </div>
        {preview && (
          <>
            <p className="v2-watermark" role="note">{SYNTHETIC_WATERMARK}</p>
            <p className="v2-muted v2-small">Demo Preview: six fictional examples show what the record looks like once your team works in its own workspace. They are marked Fictional, are not stored, and never appear in a signed-in insurer workspace.</p>
          </>
        )}
        {rows.length === 0 ? (
          <p className="v2-muted" data-testid="v2-aud-empty">{emptyText}</p>
        ) : (
          <>
            <div className="v2-table-wrap">
              <table className="v2-table">
                <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Role</th><th scope="col">What</th><th scope="col">On</th><th scope="col">Details</th></tr></thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.audit_id}>
                      <td>{whenZa(r.created_at)}</td>
                      <td className="whitespace-nowrap">{r.actor_id || 'Unknown'}</td>
                      <td>{String(r.actor_role || 'Unknown').replace(/_/g, ' ')}</td>
                      <td>{auditWords(r.action)}{preview && <span className="v2-tag">Fictional</span>}</td>
                      <td>{slashSafe(r.object_id || '—')}</td>
                      <td data-testid="v2-aud-detail">{auditDetailText(r) || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > shown.length && <p className="v2-muted v2-small" data-testid="v2-aud-showing">Showing {shown.length} of {rows.length} actions — search or pick a card to narrow the list.</p>}
          </>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- AI workforce
// Step 10 (D8): ONE landing behaviour, decided by who is looking and whether AI is connected.
// - Demo Preview: four clickable cards (waiting / approved / refused / runs) reveal the matching
//   sample drafts, badged "Advisory only · Simulated preview · Human approves every step".
// - Real insurer, no AI host configured: ONE calm status card and nothing else (no zero-KPI grid,
//   no tasks, no chat box). The deterministic rules, OCR, forensics and network run without AI.
// - Real insurer, AI connected: the same cards reveal read-only lists; acting on drafts lives in
//   Admin → Approvals & audit (D8: re-check at the redesign). No chat box, no task buttons.
// The wrapper (agentOps/AiWorkforceLanding) supplies `connection` and never calls the assistant
// APIs signed-out, so the Demo Preview can never show a sign-in error banner.
export type AiConnectionState = 'checking' | 'not_connected' | 'connected' | 'error' | 'signed_out';

type AiReveal = 'waiting' | 'approved' | 'refused' | 'runs';

const AI_REVEAL_TITLES: Record<AiReveal, string> = {
  waiting: 'Suggestions waiting for a person',
  approved: 'Approved by a person',
  refused: 'Refused by a person',
  runs: 'Assistant runs',
};

function proposalDetail(p: ClaimAgentProposalRecord): string {
  const payload = p.proposed_payload ?? {};
  return payload.evidence_summary || payload.notice_text || p.rationale || '';
}

export function AiWorkforceLead({ runs, proposals, demo = false, connection, setupHint = null, onNavigate }: {
  runs: ClaimAgentRunRecord[];
  proposals: ClaimAgentProposalRecord[];
  demo?: boolean;
  connection?: AiConnectionState;
  setupHint?: string | null;
  onNavigate: Go;
}) {
  const m = React.useMemo(() => aiModel(runs, proposals), [runs, proposals]);
  const [reveal, setReveal] = React.useState<AiReveal | null>(null);
  const [toolsOpen, setToolsOpen] = React.useState(false);
  const toggle = (k: AiReveal) => setReveal((r) => (r === k ? null : k));
  const calmTail = 'ClaimTrace’s deterministic rules, OCR, forensics & network run 100% without AI.';
  const head = (
    <Head eyebrow="AI workforce" title="AI workforce" sub="Assistants that read a claim and suggest a next step. They are leads only: an assistant never sends, pays, declines or changes a claim's route. A person approves or refuses every suggestion.">
      <V2Link href="/ai-agents/hub" onNavigate={onNavigate} className="v2-btn v2-btn-ghost">Agent operations</V2Link>
      <V2Link href="/ai-agents/team" onNavigate={onNavigate} className="v2-btn v2-btn-ghost" data-testid="assistant-admin">Admin</V2Link>
    </Head>
  );
  const shell = (card: React.ReactNode, testid: string) => (
    <div className="v2-page v2-section" data-testid="v2-ai-workforce">
      {head}
      <section className="v2-card v2-pad" data-testid={testid}>{card}</section>
    </div>
  );

  if (!demo) {
    const state = connection ?? 'checking';
    if (state === 'not_connected') return shell(<>
      <p><strong>AI Assistants: Not connected</strong> — {calmTail}</p>
      {setupHint && <p className="v2-muted">{setupHint}</p>}
    </>, 'v2-ai-not-connected');
    if (state === 'checking') return shell(<p className="v2-muted">Checking whether AI assistants are connected for this organisation…</p>, 'v2-ai-checking');
    if (state === 'signed_out') return shell(<p>Sign in to see whether AI assistants are connected for this organisation. {calmTail}</p>, 'v2-ai-signed-out');
    if (state === 'error') return shell(<p>AI assistant connection couldn’t be checked just now. {calmTail}</p>, 'v2-ai-connection-error');
    // 'connected' falls through to the cards below.
  }

  const itemsFor = (k: AiReveal) => (k === 'runs'
    ? runs.map((r) => ({
      key: r.run_id,
      head: r.agent_name || r.agent_id || r.run_id,
      meta: r.claim_id ?? '',
      detail: (r.brief as { summary?: string } | undefined)?.summary ?? '',
      when: r.created_at ?? '',
    }))
    : (k === 'waiting' ? proposals.filter((p) => p.status === 'pending')
      : k === 'approved' ? proposals.filter((p) => p.status === 'approved')
        : proposals.filter((p) => p.status === 'rejected'))
      .map((p) => ({
        key: p.proposal_id,
        head: p.title || p.proposal_id,
        meta: [p.agent_id, p.claim_id].filter(Boolean).join(' · '),
        detail: proposalDetail(p),
        when: p.created_at ?? '',
      })));
  const shown = reveal ? itemsFor(reveal) : [];

  return (
    <div className="v2-page v2-section" data-testid="v2-ai-workforce">
      {head}
      {demo && <p className="v2-note" data-testid="v2-ai-demo-marking">Advisory only · Simulated preview · Human approves every step</p>}
      {!demo && (
        <section className="v2-card v2-pad" data-testid="v2-ai-connected">
          <p><strong>AI assistants are connected</strong> for this organisation. Their suggestions are leads only: a person approves or refuses every step, and nothing is sent, paid, declined or changed automatically.</p>
          <p className="v2-muted">Act on drafts in <V2Link href="/ai-agents/approvals" onNavigate={onNavigate}>Admin → Approvals &amp; audit</V2Link>.</p>
        </section>
      )}
      <div className="v2-kpis">
        <Kpi testid="v2-ai-waiting" label="Suggestions waiting for a person" value={m.waiting} tone={m.waiting ? 'warn' : 'plain'} onClick={() => toggle('waiting')} pressed={reveal === 'waiting'} />
        <Kpi testid="v2-ai-approved" label="Approved by a person" value={m.approved} tone="good" onClick={() => toggle('approved')} pressed={reveal === 'approved'} />
        <Kpi testid="v2-ai-refused" label="Refused by a person" value={m.refused} onClick={() => toggle('refused')} pressed={reveal === 'refused'} />
        <Kpi testid="v2-ai-runs" label="Assistant runs" value={m.runs} note={`Last run: ${whenZa(m.last_run_at)}`} onClick={() => toggle('runs')} pressed={reveal === 'runs'} />
      </div>
      <div className="v2-kpis" data-testid="v2-ai-tools" aria-label="AI workspace tools">
        {([
          ['v2-ai-open-room', 'Group Room & Specialists', '6 room bots', 'Ask the room or 1:1 specialist with bot memory and handoffs', '/ai-agents/chat'],
          ['v2-ai-open-check', 'Claim Check & Queue', '12 playbooks', 'Run a specialist on a claim; every proposal awaits human approval', '/ai-agents/orchestrator'],
          ['v2-ai-open-bots', 'Specialist Bots & Builder', 'Draft & review', 'Manage built-in bots, build custom bots, review and stop switches', '/ai-agents/assistant-bots'],
          ['v2-ai-open-approvals', 'Approvals & Audit Log', `${m.waiting} waiting`, 'Approve or decline drafts and inspect the assistant audit trail', '/ai-agents/approvals'],
        ] as const).map(([testid, title, big, small, href]) => demo ? (
          <button key={testid} type="button" className="v2-kpi is-click" data-testid={testid} aria-expanded={toolsOpen} aria-pressed={toolsOpen} onClick={() => setToolsOpen((o) => !o)}>
            <span className="v2-kpi-label">{title}</span>
            <strong className="v2-kpi-value">{big}</strong>
            <span className="v2-kpi-note">{small}</span>
          </button>
        ) : (
          <V2Link key={testid} href={href} onNavigate={onNavigate} className="v2-kpi is-click" data-testid={testid}>
            <span>{title}</span>
            <strong>{big}</strong>
            <small>{small}</small>
          </V2Link>
        ))}
      </div>
      {demo && toolsOpen && (
        <section className="v2-card v2-pad" data-testid="v2-ai-howto" aria-labelledby="v2-ai-howto-h">
          <h3 id="v2-ai-howto-h">How to command an assistant</h3>
          <ol>
            <li><strong>Open the Group Room &amp; Specialists</strong> (first card above) once you are signed in, and choose the claim to work on.</li>
            <li><strong>Type the task in plain words</strong> — for example “summarise the documents on this claim” or “draft a request for the missing bank statement”. Or run a Claim Check playbook on the claim.</li>
            <li><strong>The assistant only drafts.</strong> Its suggestion lands under “Suggestions waiting for a person” above. A person approves or refuses it in <em>Admin → Approvals &amp; audit</em>; nothing is sent, paid or changed automatically.</li>
          </ol>
          <p className="v2-muted v2-small">In this Demo Preview the room itself needs a signed-in workspace, so the cards explain the flow instead of opening a sign-in wall. The drafts above are the fictional ones the flow produces.</p>
        </section>
      )}
      {reveal && (
        <section className="v2-card v2-pad" data-testid="v2-ai-reveal" aria-label={AI_REVEAL_TITLES[reveal]}>
          <h3>{AI_REVEAL_TITLES[reveal]}</h3>
          {demo
            ? <p className="v2-muted v2-small">Advisory only · Simulated preview · Human approves every step</p>
            : <p className="v2-muted v2-small">Read-only preview. Approve or refuse in <V2Link href="/ai-agents/approvals" onNavigate={onNavigate}>Admin → Approvals &amp; audit</V2Link>.</p>}
          {shown.length === 0
            ? <p className="v2-muted">{demo ? 'No sample drafts in this group yet.' : 'Nothing here yet.'}</p>
            : (
              <ul>
                {shown.map((it) => (
                  <li key={it.key}>
                    <strong>{it.head}</strong>
                    {it.meta && <span className="v2-muted"> · {it.meta}</span>}
                    {it.detail && <span> — {it.detail}</span>}
                    {it.when && <span className="v2-muted v2-small"> · {whenZa(it.when)}</span>}
                  </li>
                ))}
              </ul>
            )}
        </section>
      )}
      <p className="v2-note"><HonestStatus state="na" compact /> Suggestions with banned wording are blocked before anyone sees them{m.lint_blocked ? ` (${m.lint_blocked} blocked so far)` : ''}. Routes and payouts are decided by the rules and a person, with or without AI.</p>
    </div>
  );
}
