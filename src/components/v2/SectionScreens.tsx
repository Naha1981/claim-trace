import React from 'react';
import type {
  AuditLogRecord, ClaimAgentProposalRecord, ClaimAgentRunRecord, ClaimPreviewRecord, ConsentPolicyInput, LedgerEntryInput, RecoveryCaseInput, RoleId,
} from '../../lib/engine/types';
import { HonestStatus } from './Status';
import { V2Link } from './bits';
import { aiModel, auditActionRows, auditModel, auditWords, consentModel, isWorkspacePageView, recoveriesModel, recoveryRouteLanguage, savingsModel, whenZa, zar } from './sectionModel';
import { auditUi, downloadText } from './api';
import { AgentAnalyticsDashboard } from '../AgentAnalyticsDashboard';

// UX v2 headers for Recoveries, Savings ledger, Consent review, Audit controls and AI workforce.
// Each one summarises this organisation's own records in the new style, then the page's full tools
// follow underneath unchanged, so no existing action is lost. Every figure is added up from what the
// server sent; nothing is typed in by hand and nothing here changes a record.

type Go = (r: string) => void;

function Kpi({ label, value, note, tone = 'plain', testid, onClick }: { label: string; value: React.ReactNode; note?: string; tone?: 'plain' | 'good' | 'risk' | 'info' | 'warn'; testid?: string; onClick?: () => void }) {
  const content = <>
      <span className="v2-kpi-label">{label}</span>
      <strong className="v2-kpi-value">{value}</strong>
      {note ? <span className="v2-kpi-note">{note}</span> : null}
    </>;
  return onClick
    ? <button type="button" className={`v2-kpi is-${tone} is-clickable`} data-testid={testid} onClick={onClick}>{content}</button>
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
export function RecoveriesLead({ cases, entries, demo, onNavigate }: { cases: RecoveryCaseInput[]; entries: LedgerEntryInput[]; demo: boolean; onNavigate: Go }) {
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
        <Kpi testid="v2-rec-cases" label="Recovery cases" value={m.cases} onClick={() => onNavigate('/recovery?filter=all')} />
        <Kpi testid="v2-rec-paid" label="Paid out on these cases" value={zar(m.paid_out)} tone="risk" onClick={() => onNavigate('/recovery?filter=all')} />
        <Kpi testid="v2-rec-recoverable" label="Realistically recoverable" value={zar(m.practically_recoverable)} tone="info" note="Estimate after forced-sale discount, bonds and arrears" onClick={() => onNavigate('/recovery?filter=recoverable')} />
        <Kpi testid="v2-rec-cash" label="Cash received" value={zar(m.cash_reconciled)} tone="good" note="Counts only once matched to a bank line" onClick={() => onNavigate('/recovery?filter=cash')} />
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
                      <td>{r.claim_ref ? <V2Link href={`/case-workspace?claim=${encodeURIComponent(r.claim_ref)}`} onNavigate={onNavigate}>{r.claim_ref}</V2Link> : '—'}</td>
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
        <Kpi testid="v2-sav-net" label="Net value" value={zar(m.net)} tone="good" note="Protected + saved − review cost − legal cost" onClick={() => onNavigate('/savings-ledger?filter=net')} />
        <Kpi testid="v2-sav-protected" label="Protected before payout" value={zar(m.protected_live)} tone="info" onClick={() => onNavigate('/savings-ledger?filter=protected')} />
        <Kpi testid="v2-sav-saved" label="Legal spend avoided" value={zar(m.saved)} onClick={() => onNavigate('/savings-ledger?filter=saved')} />
        <Kpi testid="v2-sav-cash" label="Recovered cash (not in net)" value={zar(m.recovered_cash)} note="Bank-matched only" onClick={() => onNavigate('/savings-ledger?filter=recovered')} />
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
    </div>
  );
}

// ---------------------------------------------------------------- Consent review
export function ConsentLead({ policies, demo }: { policies: ConsentPolicyInput[]; demo: boolean }) {
  const m = React.useMemo(() => consentModel(policies), [policies]);
  const attention = m.rows.filter((r) => r.duress || r.tier === 'Escalated' || r.gap === 'CONSENT GAP' || r.gap === 'CHANNEL NOT INDEPENDENT');
  return (
    <div className="v2-page v2-section" data-testid="v2-consent">
      <Head eyebrow="Consent review" title="Consent review" sub="Policies where someone other than the life assured took out or pays for the cover, and whether consent was confirmed through an independent channel. These are prompts for a person, not findings." />
      <SampleNote demo={demo} />
      <div className="v2-kpis">
        <Kpi testid="v2-con-total" label="Policies reviewed" value={m.total} />
        <Kpi testid="v2-con-third" label="Third-party policies" value={m.third_party} tone="info" />
        <Kpi testid="v2-con-gaps" label="Consent gaps" value={m.gaps} tone={m.gaps ? 'risk' : 'plain'} note={`${m.channel_not_independent} more with a channel that is not independent`} />
        <Kpi testid="v2-con-exposure" label="Cover at a consent gap" value={zar(m.exposure)} tone={m.exposure ? 'warn' : 'plain'} />
      </div>
      <section className="v2-card v2-pad" aria-labelledby="v2-con-att-h">
        <h2 id="v2-con-att-h">Needs a person to look{attention.length ? ` (${attention.length})` : ''}</h2>
        {m.total === 0 ? <p className="v2-muted" data-testid="v2-con-empty">No policies loaded for consent review yet.</p>
          : attention.length === 0 ? <p className="v2-muted"><HonestStatus state="pass" compact /> No policy has a consent gap, duress alert or escalation.</p> : (
            <div className="v2-table-wrap">
              <table className="v2-table">
                <thead><tr><th scope="col">Policy</th><th scope="col">Product</th><th scope="col">Consent</th><th scope="col">Contact</th><th scope="col" className="v2-num">Cover at gap</th></tr></thead>
                <tbody>
                  {attention.slice(0, 8).map((r) => (
                    <tr key={r.policy_id}>
                      <td>{r.policy_id}{r.duress ? <span className="v2-tag is-risk">Duress alert</span> : null}</td>
                      <td>{r.product}</td>
                      <td><HonestStatus state={r.gap === 'CONSENT GAP' ? 'missing' : 'review'} compact /> {r.gap === 'CONSENT GAP' ? 'No consent on record' : r.gap === 'CHANNEL NOT INDEPENDENT' ? 'Channel not independent' : r.tier}</td>
                      <td>{r.contact}</td>
                      <td className="v2-num">{zar(r.exposure)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        <p className="v2-muted v2-small">Age, race and other protected traits are never used in these checks.</p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- Audit controls
export function AuditLead({ log }: { log: AuditLogRecord[] }) {
  const [now] = React.useState(() => Date.now());
  const m = React.useMemo(() => auditModel(log, now), [log, now]);
  const [includePageViews, setIncludePageViews] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const rows = React.useMemo(() => auditActionRows(log, includePageViews, query), [log, includePageViews, query]);
  const pageViewCount = React.useMemo(() => log.filter((row) => isWorkspacePageView(row.action)).length, [log]);
  return (
    <div className="v2-page v2-section" data-testid="v2-audit">
      <Head eyebrow="Audit controls" title="Audit controls" sub="Who did what, and when, in this organisation. Every decision, manual verification, export and print is recorded under the person's own name and role. Records cannot be edited here." />
      <div className="v2-kpis">
        <Kpi testid="v2-aud-total" label="Audit records" value={m.total} />
        <Kpi testid="v2-aud-24h" label="In the last 24 hours" value={m.last_24h} tone="info" />
        <Kpi testid="v2-aud-actors" label="People and services" value={m.actors} />
        <Kpi testid="v2-aud-range" label="Most recent" value={<span className="v2-kpi-date">{whenZa(m.last_at)}</span>} note={m.first_at ? `First record ${whenZa(m.first_at)}` : undefined} />
      </div>
      <div className="v2-section-grid">
        <section className="v2-card v2-pad" aria-labelledby="v2-aud-latest-h">
          <div className="v2-audit-tools">
            <h2 id="v2-aud-latest-h">Meaningful actions ({rows.length})</h2>
            <input className="v2-input" type="search" aria-label="Search audit actions" placeholder="Search actions, people or claims" value={query} onChange={(event) => setQuery(event.target.value)} />
            <label><input type="checkbox" checked={includePageViews} onChange={(event) => setIncludePageViews(event.target.checked)} /> Include workspace page views ({pageViewCount})</label>
          </div>
          {rows.length === 0 ? <p className="v2-muted" data-testid="v2-aud-empty">No matching audit actions. Try another search or include workspace page views.</p> : (
            <div className="v2-table-wrap">
              <table className="v2-table">
                <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Role</th><th scope="col">What</th><th scope="col">On</th></tr></thead>
                <tbody>
                  {rows.slice(0, 25).map((r) => (
                    <tr key={r.audit_id}>
                      <td>{whenZa(r.created_at)}</td>
                      <td className="whitespace-nowrap">{r.actor_id || 'Unknown'}</td>
                      <td>{String(r.actor_role || 'Unknown').replace(/_/g, ' ')}</td>
                      <td>{auditWords(r.action)}</td>
                      <td className="whitespace-nowrap">{r.object_id || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <aside className="v2-card v2-pad v2-side-facts" aria-label="Records by type">
          <h2>Records by type</h2>
          <ul className="v2-facts">
            {m.families.map((f) => <li key={f.family}><span>{f.label}</span><strong>{f.count}</strong></li>)}
          </ul>
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- AI workforce
export function AiWorkforceLead({ runs, proposals, claims = [], activeRole, demo = false, onRefresh = async () => {}, onNavigate }: { runs: ClaimAgentRunRecord[]; proposals: ClaimAgentProposalRecord[]; claims?: ClaimPreviewRecord[]; activeRole?: RoleId; demo?: boolean; onRefresh?: () => Promise<void>; onNavigate: Go }) {
  const m = React.useMemo(() => aiModel(runs, proposals), [runs, proposals]);
  return (
    <div className="v2-page v2-section" data-testid="v2-ai-workforce">
      <Head eyebrow="AI workforce" title="AI workforce" sub="Assistants that read a claim and suggest a next step. They are leads only: an assistant never sends, pays, declines or changes a claim's route. A person approves or refuses every suggestion.">
        <V2Link href="/ai-agents/hub" onNavigate={onNavigate} className="v2-btn v2-btn-ghost">Agent operations</V2Link>
      </Head>
      <div className="v2-kpis">
        <Kpi testid="v2-ai-waiting" label="Suggestions waiting for a person" value={m.waiting} tone={m.waiting ? 'warn' : 'plain'} />
        <Kpi testid="v2-ai-approved" label="Approved by a person" value={m.approved} tone="good" />
        <Kpi testid="v2-ai-refused" label="Refused by a person" value={m.refused} />
        <Kpi testid="v2-ai-runs" label="Assistant runs" value={m.runs} note={`Last run: ${whenZa(m.last_run_at)}`} />
      </div>
      <p className="v2-note"><HonestStatus state="na" compact /> Suggestions with banned wording are blocked before anyone sees them{m.lint_blocked ? ` (${m.lint_blocked} blocked so far)` : ''}. Routes and payouts are decided by the rules and a person, with or without AI.</p>
      {demo && activeRole && (
        <section className="v2-card v2-pad" aria-labelledby="v2-ai-demo-analytics">
          <h2 id="v2-ai-demo-analytics">Sample agent analytics</h2>
          <p className="v2-muted v2-small">Demo-only charts. Hidden in insurer workspaces.</p>
          <AgentAnalyticsDashboard runs={runs} proposals={proposals} claims={claims} activeRole={activeRole} onRefresh={onRefresh} />
        </section>
      )}
    </div>
  );
}
