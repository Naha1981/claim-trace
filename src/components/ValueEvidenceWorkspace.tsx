import React from 'react';
import { ArrowUpRight, CheckCheck, FileSearch, Landmark, ShieldCheck, Workflow, Download } from 'lucide-react';
import type { LedgerEntryInput, EvidenceItemRecord } from '../lib/engine/types';
import type { NavRoute } from '../routes';
import { partitionLedgerSnapshots } from '../lib/engine/ledger';
import { buildValueEvidenceReview, fingerprintValueReview, valuePath, type ValuePath } from '../lib/engine/valueEvidence';
import { formatZar } from '../utils/format';
import { InvestigationSurface } from './InvestigationSurface';
import { sessionIdentity } from '../lib/auth/clientAuth';
import { getToken } from '../lib/engine/tenantAccess';

// Browser-session marker only; never logged, persisted or included in a dossier.
export function browserScope() { try { return JSON.stringify([sessionIdentity(), getToken()]); } catch { return null; } }

type Focus = 'finance' | 'investigation' | 'assurance';
const PATH_LABELS: Record<ValuePath, string> = { recovery: 'Recovery', prevention: 'Prevention', avoided_cost: 'Avoided cost', not_an_outcome: 'Not a live outcome' };
const ASSURANCE = [
  ['IT & security', 'Tenant isolation, SSO/MFA, least privilege, encryption, audit retention, vulnerability review, restore tests, capacity and incident response.', '/settings'],
  ['Data & integrations', 'Source rights, lawful purpose, provider lineage, data quality, canonical identity, currency and reconciliation against insurer systems.', '/intake'],
  ['CFO & Finance', 'Approved attribution and cost definitions, bank evidence, net reversals/refunds, distinct approvers and no overlap across periods.', '/bank-reconciliation'],
  ['Privacy & counsel', 'Access and disclosure scope, retention, original evidence/custody, contradictions, actual counsel review and controlled release.', '/compliance'],
] as const;

export function ValueEvidenceWorkspace({ orgId, entries, evidenceItems, onNavigate, preview = false }: {
  orgId: string; entries: LedgerEntryInput[]; evidenceItems: EvidenceItemRecord[]; onNavigate: (route: NavRoute) => void;
  /** Demo Preview: constant fictional records, so browser-scope drift has nothing real to
   *  withhold. Signed-in workspaces (the default) keep every scope guard below. */
  preview?: boolean;
}) {
  const [focus, setFocus] = React.useState<Focus>('finance');
  const [path, setPath] = React.useState<ValuePath | 'all'>('all');
  const [selection, setSelection] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const attempt = React.useRef(0);
  const initialScope = React.useRef(browserScope());
  const [scopeChanged, setScopeChanged] = React.useState(false);
  React.useEffect(() => {
    if (preview) return;
    const invalidate = () => { attempt.current++; setSelection(''); setMessage(''); setBusy(false); setScopeChanged(true); };
    const check = () => { if (browserScope() === null || browserScope() !== initialScope.current) invalidate(); };
    window.addEventListener('workspace-changed', invalidate); window.addEventListener('ct-session', invalidate); window.addEventListener('claimtrace-auth-changed', invalidate);
    window.addEventListener('storage', check); window.addEventListener('focus', check);
    return () => { window.removeEventListener('workspace-changed', invalidate); window.removeEventListener('ct-session', invalidate); window.removeEventListener('claimtrace-auth-changed', invalidate); window.removeEventListener('storage', check); window.removeEventListener('focus', check); };
  }, [preview]);
  React.useEffect(() => { setSelection(''); setMessage(''); setBusy(false); return () => { attempt.current++; }; }, [orgId, entries, evidenceItems]);
  const partition = partitionLedgerSnapshots(entries);
  const visible = partition.accepted.filter(e => path === 'all' || valuePath(e) === path);
  const selectedId = visible.some(e => e.entry_id === selection) ? selection : '';
  let dossier: ReturnType<typeof buildValueEvidenceReview> | undefined;
  let error = '';
  if (selectedId) try { dossier = buildValueEvidenceReview({ orgId, entries, evidenceItems, entryId: selectedId }); } catch { error = 'This entry is incomplete or conflicted. Resolve its source before preparing a dossier.'; }
  async function download() {
    if (!dossier || (!preview && (scopeChanged || browserScope() === null || browserScope() !== initialScope.current))) { if (!preview) setScopeChanged(true); return; }
    const seq = ++attempt.current;
    setBusy(true); setMessage('');
    try {
      const envelope = await fingerprintValueReview(dossier);
      if (attempt.current !== seq) return;
      if (!preview && (browserScope() === null || browserScope() !== initialScope.current)) { setScopeChanged(true); return; }
      const url = URL.createObjectURL(new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = 'claimtrace-value-evidence-SYNTHETIC-DRAFT.json';
      document.body.appendChild(a);
      try { a.click(); } finally { a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); }
      setMessage(`Draft download requested. Payload SHA-256: ${envelope.payload_sha256}. Confirm the file arrived in your browser; this is not a release receipt.`);
    } catch { if (attempt.current === seq) setMessage('The draft could not be prepared. No verified download is claimed. Use a secure browser context and retry.'); }
    finally { if (attempt.current === seq) setBusy(false); }
  }
  function choose(id: string) { attempt.current++; setBusy(false); setMessage(''); setSelection(id); }
  const open = (route: NavRoute, label: string) => <button type="button" className="ve-link" onClick={() => onNavigate(route)}>{label}<ArrowUpRight size={15} aria-hidden="true" /></button>;
  if (!preview && (scopeChanged || initialScope.current === null)) return <section className="ve-panel" aria-label="Workspace scope changed"><h2>Reload the current workspace</h2><p role="alert">The session or workspace changed, or its scope could not be checked. Previous entries and draft downloads are unavailable.</p><button type="button" className="ve-primary" onClick={() => window.location.reload()}>Reload workspace</button></section>;
  return <div className="ve-workspace">
    <header className="ve-header"><div><p className="ve-eyebrow">OUTCOMES · EVIDENCE · ASSURANCE</p><h2>Make the result defensible.</h2><p>From a review lead to a financial result you can explain.</p></div><span className="ve-badge">SAMPLE WORKSPACE · NOT LIVE EVIDENCE</span></header>
    <section className="ve-truth" aria-label="Outcome assurance boundary"><ShieldCheck size={24} aria-hidden="true"/><div><h2>Actual recovered or protected value: not established</h2><p>These fictional records demonstrate a review workflow. Recorded flags, source hashes and AI findings do not prove bank cash, incremental prevention or an approved release. “Not established” does not mean zero.</p></div></section>
    <div className="ve-focus" role="group" aria-label="Workspace focus — not access permissions">
      {([['finance', Landmark, 'CFO & Finance'], ['investigation', FileSearch, 'Investigation team'], ['assurance', ShieldCheck, 'IT & assurance']] as const).map(([id, Icon, label]) => <button type="button" key={id} aria-pressed={focus === id} onClick={() => setFocus(id)}><Icon size={18} aria-hidden="true"/>{label}</button>)}
    </div>
    {focus === 'investigation' && <section className="ve-panel" aria-label="Investigation workflow"><div className="ve-section-heading"><div><p className="ve-eyebrow">TODAY’S WORK</p><h2>Move the case forward, not just the score</h2></div><Workflow aria-hidden="true"/></div><div className="ve-flow">
      {([
        ['01', 'Review the lead', 'Triage deadlines and missing information. A score is not a finding.', '/claims', 'Open claims queue'],
        ['02', 'Corroborate', 'Inspect originals, source lineage and innocent explanations.', '/case-workspace', 'Open case workspace'],
        ['03', 'Record a decision', 'Document rationale, authority and the next human action.', '/needs-ok', 'Open human review'],
        ['04', 'Confirm the outcome', 'Trace actual bank cash or the final prevented payment, then seek Finance review.', '/savings-ledger', 'Open money stages'],
      ] as const).map(([n, title, text, route, label]) => <article key={n}><span className="ve-step">{n}</span><h3>{title}</h3><p>{text}</p>{open(route, label)}</article>)}
    </div><div className="ve-tools"><span>Specialist workbenches</span>{open('/address-verification', 'Maps & physical address')}{open('/sim-rica', 'RICA & SIM checks')}{open('/ai-agents', 'AI agents')}{open('/document-forensics', 'Document forensics')}{open('/network', 'Relationship graph')}</div><p className="ve-note">Map matches and SIM signals require lawful source verification. Missing data is unknown, not a clean check. Agents prepare work; humans approve consequential actions.</p></section>}
    {focus === 'assurance' && <section className="ve-panel" aria-label="Gatekeeper evidence checklist"><p className="ve-eyebrow">DUE DILIGENCE, NOT A CERTIFICATION</p><h2>Answer the gatekeeper with artifacts</h2><p>Each insurer needs actual environment-specific evidence and named reviewer dispositions. A checklist or successful sample is not acceptance.</p><div className="ve-assurance-grid">{ASSURANCE.map(([owner, text, route]) => <article key={owner}><h3>{owner}</h3><span className="ve-status">Review required · not assessed here</span><p>{text}</p>{open(route, `Open ${owner} workbench`)}</article>)}</div></section>}
    {focus === 'finance' && <section className="ve-definitions" aria-label="Financial outcome definitions">
      <article><Landmark aria-hidden="true"/><h2>Recovered cash</h2><p>Original loss → unique receipt → bank reconciliation → net refunds/reversals → authorised recognition.</p><small>Promises and judgments are not cash.</small></article>
      <article><CheckCheck aria-hidden="true"/><h2>Incremental prevention</h2><p>Pre-payment intervention → final lawful outcome → payment did not occur → existing-control comparison → Finance review.</p><small>A hold, alert or backtest is not a saving.</small></article>
      <article><FileSearch aria-hidden="true"/><h2>Net financial benefit</h2><p>Non-overlapping approved outcomes less actual review, legal and operating costs, under the insurer’s agreed attribution policy.</p><small>No ROI asserted without the full cost basis.</small></article>
    </section>}
    <section className="ve-panel" aria-label="Outcome evidence explorer"><div className="ve-section-heading"><div><p className="ve-eyebrow">TRACE A RECORDED FIGURE</p><h2>Inspect an outcome’s evidence trail</h2><p>Select a sample entry. See what was recorded, what is related and what still needs evidence.</p></div>{open('/savings-ledger', 'Full savings ledger')}</div>
      <label className="ve-filter">Outcome type<select aria-label="Outcome type" value={path} onChange={e => { choose(''); setPath(e.target.value as typeof path); }}><option value="all">All sample entries</option>{Object.entries(PATH_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      {partition.rejected.length > 0 && <p className="ve-note" role="status">{partition.rejected.length} duplicate, conflicting or unidentified snapshot row(s) excluded from this list. This is snapshot-ID handling, not economic transaction deduplication.</p>}
      <div className="ve-explorer"><div className="ve-entry-list" role="group" aria-label="Select a sample ledger entry">{visible.length === 0 ? <p>No entries in this category. No outcome is inferred.</p> : visible.map(e => <button type="button" key={e.entry_id} aria-pressed={selectedId === e.entry_id} onClick={() => choose(e.entry_id)}><span className="ve-entry-top"><strong>{e.entry_id}</strong><span>{e.basis === 'Backtest' ? 'Backtest' : 'Sample live basis'}</span></span><b>{e.event_type}</b><span>{e.case_ref} · recorded amount at stake</span><strong>{Number.isFinite(e.amount_at_stake) && e.amount_at_stake >= 0 ? formatZar(e.amount_at_stake) : 'Invalid amount — review source'}</strong></button>)}</div>
      <div className="ve-detail" aria-label="Selected outcome dossier">{!selectedId && <div className="ve-empty"><FileSearch size={32} aria-hidden="true"/><h3>Start with one recorded outcome</h3><p>Choose an entry to inspect its calculation and evidence gaps. No case is selected automatically.</p></div>}{error && <p role="alert">{error}</p>}{dossier && <>
        <span className="ve-status">{PATH_LABELS[dossier.path]} · evidence not established</span><h3>{dossier.source.entry.entry_id} · {dossier.source.entry.case_ref}</h3><p>{dossier.source.entry.description}</p>
        <dl className="ve-facts"><div><dt>Existing sample calculation</dt><dd>{dossier.source.evaluation.language_label}</dd></div><div><dt>Calculation limit</dt><dd>{dossier.source.evaluation.why_not_counted || 'Eligible under sample rules only; not authenticated outcome evidence.'}</dd></div><div><dt>Bank-reconciled flag</dt><dd>{dossier.recorded_indicators.bank_reconciled ? 'Recorded yes · not authenticated bank cash' : 'Not recorded'}</dd></div><div><dt>Distinct named reviewers</dt><dd>{dossier.recorded_indicators.distinct_named_reviewers_recorded ? 'Recorded · authority and signatures unverified' : 'Not established in this entry'}</dd></div></dl>
        <details className="ve-sources"><summary>Calculation inputs &amp; outputs · sample rules only</summary><dl className="ve-facts">
          {([
            ['Recorded amount at stake', dossier.source.entry.amount_at_stake],
            ['Recorded legal costs', dossier.source.entry.legal_costs],
            ['Calculated live protected amount', dossier.source.evaluation.live_protected],
            ['Calculated net recovered amount', dossier.source.evaluation.net_cash_recovered],
            ['Calculated avoided spend', dossier.source.evaluation.futile_spend_avoided],
            ['Historical what-if — never live value', dossier.source.evaluation.would_have_protected],
            ['Calculated false-positive review cost', dossier.source.evaluation.fp_review_cost],
          ] as const).map(([label, amount]) => <div key={label}><dt>{label}</dt><dd>{formatZar(amount)}</dd></div>)}
          <div><dt>Sample booking factor</dt><dd>{dossier.source.evaluation.booking_factor}</dd></div>
        </dl><p>Existing sample rule outputs, not verified outcomes. Sample net recovered amount deducts recorded legal costs; it is not a gross bank-statement receipt. This is not a complete operating-cost or ROI calculation.</p></details>
        <h4>Evidence still required</h4><ol className="ve-requirements">{dossier.required_outcome_evidence.map((r, i) => <li key={r.requirement}><span>{i + 1}</span><div>{r.requirement}<small>Not established from these records</small></div></li>)}</ol>
        <details className="ve-sources"><summary>{dossier.related_case_evidence.length} related case evidence item(s) · metadata only</summary><p>Same insurer and case reference only. This does not bind an item to the financial outcome or verify its original bytes.</p>{dossier.related_case_evidence.map(e => <article key={e.evidence_id}><strong>{e.evidence_id} · {e.title}</strong><p>{e.source_adapter} · {e.evidence_tag}</p><code>Recorded content SHA-256: {e.sha256_content || 'not recorded'}</code></article>)}{dossier.evidence_diagnostics.held_metadata_rows > 0 && <p>Conflicting or unidentified metadata excluded: {dossier.evidence_diagnostics.held_metadata_rows}.</p>}{open('/vault', 'Inspect evidence vault')}</details>
        <div className="ve-download"><button type="button" className="ve-primary" disabled={busy} onClick={() => void download()}><Download size={16} aria-hidden="true"/>{busy ? 'Preparing draft…' : 'Download selected draft dossier'}</button><p>JSON with exact payload fingerprint. No signature, trusted timestamp, release approval, bank confirmation or external delivery.</p></div>
      </>}{message && <p className="ve-note" role="status">{message}</p>}</div></div>
    </section>
    {focus === 'investigation' && (dossier ? <InvestigationSurface key={`${orgId}:${selectedId}`} dossier={dossier} onNavigate={onNavigate}/> : <p className="ve-note">Select an entry above to assemble its read-only investigation view. No case is selected automatically.</p>)}
    <footer className="ve-footer"><div><h2>Deliver the right pack to the right reviewer</h2><p>Manager: priorities and decisions. Investigator: sources, contradictions and next actions. CFO: net outcome and costs. IT: tested controls. Counsel: case-specific originals, disclosure and actual review.</p></div><div>{open('/reports', 'Reports & briefing drafts')}{open('/document-studio', 'Document studio')}{open('/compliance', 'Audit & assurance')}</div></footer>
  </div>;
}
