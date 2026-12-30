import React from 'react';
import { ArrowLeft, ArrowRight, Printer, AlertOctagon, AlertTriangle, CheckCircle2, HelpCircle, ShieldQuestion, FileSearch } from 'lucide-react';
import { formatDateTime, formatZar } from '../../utils/format';
import { fetchRoutingDetail, type RoutingDetail } from '../../lib/routing/useClaimRouting';
import { reportFrom, type ClaimReport } from '../../lib/routing/triage';
import type { ReportDecisionEntry } from '../../lib/routing/triage';
import { ROUTE_DISPLAY } from '../../lib/engine/routing/display';
import type { RouteLight } from '../../lib/engine/routing/types';
import { SampleTag } from '../claims/SampleBookCard';
import { FindingEvidencePanel } from '../evidence/FindingEvidencePanel';
import { auditUi } from '../v2/api';
import { storedAuth } from '../../lib/auth/clientAuth';

/** Findings with a Supporting Evidence panel (server/findingEvidence.ts). */
export const EVIDENCE_PANEL_RULES: readonly string[] = ['H-01'];

// One claim's evidence report. Every line is drawn from the server's stored
// assessment, its evidence references and its audit trail. Nothing on this page
// is typed by hand, and it can be printed or saved as a PDF from the browser.

const ICON: Record<RouteLight, React.ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>> = {
  red: AlertOctagon,
  amber: AlertTriangle,
  green: CheckCircle2,
  not_assessed: HelpCircle,
};

const rands = (cents: number) => formatZar(Math.round(cents / 100));

export function ClaimReportView({ claimRef, onNavigate }: { claimRef: string; onNavigate: (route: string) => void }) {
  const [detail, setDetail] = React.useState<RoutingDetail | null>(null);
  const [error, setError] = React.useState('');
  const [evidenceRule, setEvidenceRule] = React.useState<string | null>(null);
  const closeEvidence = React.useCallback(() => setEvidenceRule(null), []);

  const load = React.useCallback(() => {
    if (!claimRef) { setError('No claim was named, so there is no report to open.'); return; }
    setDetail(null); setError(''); setEvidenceRule(null);
    fetchRoutingDetail(claimRef).then(setDetail, (e: Error) => setError(e.message));
  }, [claimRef]);
  React.useEffect(load, [load]);

  const back = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    onNavigate('/');
  };

  if (error) {
    return (
      <div className="cr">
        <a className="cr-back" href="/" onClick={back}><ArrowLeft size={15} aria-hidden="true" />Back to Daily Triage</a>
        <section className="cr-card">
          <h1 className="cr-h1">The evidence report did not load</h1>
          <p className="cr-bad" role="alert">{error}</p>
        </section>
      </div>
    );
  }
  if (!detail) {
    return (
      <div className="cr">
        <a className="cr-back" href="/" onClick={back}><ArrowLeft size={15} aria-hidden="true" />Back to Daily Triage</a>
        <p className="cr-sub" role="status">Loading the evidence report for {claimRef || 'this claim'}…</p>
      </div>
    );
  }

  return (
    <>
      <ClaimReportBody report={reportFrom(detail)} onBack={() => onNavigate('/')} onOpenCase={() => onNavigate(`/case-workspace?claim=${encodeURIComponent(claimRef)}`)} onOpenEvidence={setEvidenceRule} />
      {evidenceRule && (
        <FindingEvidencePanel
          claimRef={claimRef}
          ruleId={evidenceRule}
          onClose={closeEvidence}
          onOpenClaim={(ref) => { setEvidenceRule(null); onNavigate(`/claim-report?claim=${encodeURIComponent(ref)}`); }}
        />
      )}
    </>
  );
}

/** The report itself, drawn from the server's answer. Pure, so a test can render it. */
/** The first sentence of a check's detail, so a summary line stays one line. */
function firstSentence(text: string, max = 180): string {
  const one = (text || '').replace(/\s+/g, ' ').trim();
  const cut = /^(.+?[.!?])(\s|$)/.exec(one)?.[1] ?? one;
  return cut.length > max ? `${cut.slice(0, max - 1).trimEnd()}…` : cut;
}

/** Verification status appended to each check row: simulated is never a pass; unavailable is never verified. */
function verificationNote(c: ClaimReport['checks'][number]): string {
  if (c.simulated) return ' · SIMULATED – NOT COUNTED';
  if (c.status === 'source_unavailable') return ' · SOURCE UNAVAILABLE – NOT VERIFIED';
  if (c.status === 'info_missing' || c.status === 'incomplete' || c.status === 'not_performed') return ' · MISSING INFORMATION';
  return '';
}

/** The one line that says what put this claim on this light. */
function triggerLine(r: ClaimReport): string {
  if (r.flags.length > 0) {
    return `${r.flags.length} rule${r.flags.length === 1 ? '' : 's'} fired: ${r.flags.map((f) => `${f.ruleId} ${f.ruleName}`).join('; ')}.`;
  }
  if (r.light === 'not_assessed') return 'No rule flagged this claim. A required check could not run, so it is not fully assessed.';
  return `No rule flagged this claim. ${r.lightLabel}: ${r.lightMessage}.`;
}

/**
 * The three questions Lawrence asked every case to answer, in his order, kept
 * short: what triggered this light, the exact anomalies found, and the innocent
 * explanation that would clear it. The evidence tables sit below this block.
 */
function ReportAnswers({ report: r }: { report: ClaimReport }) {
  return (
    <section className="cr-answers" aria-label="The short answer" data-testid="report-answers">
      <div className="cr-answer">
        <h2 className="cr-h2">What triggered this light</h2>
        <p className="cr-detail" data-testid="report-trigger">{triggerLine(r)}</p>
      </div>
      <div className="cr-answer">
        <h2 className="cr-h2">The exact anomalies found</h2>
        {r.flags.length === 0 ? (
          <p className="cr-detail" data-testid="report-anomalies-none">
            {r.light === 'not_assessed'
              ? 'None. The light comes from a check that could not run, not from an anomaly.'
              : 'None. Every check that could run came back clear.'}
          </p>
        ) : (
          <ul className="cr-answer-list" data-testid="report-anomalies">
            {r.flags.map((f) => (
              <li key={f.ruleId}><b>{f.ruleId}</b> {firstSentence(f.detail)}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="cr-answer">
        <h2 className="cr-h2">The innocent explanation that would clear it</h2>
        {r.flags.length === 0 ? (
          <p className="cr-detail" data-testid="report-innocent-none">
            {r.light === 'not_assessed'
              ? `Nothing to explain away: the gap is a missing check. It clears when the missing record arrives${r.notChecked.length ? ` (${r.notChecked.map((g) => g.ruleName).join('; ')})` : ''}.`
              : 'Nothing to clear. No approved rule fired and every required check ran. A person still decides; this light is not a payout approval.'}
          </p>
        ) : (
          <ul className="cr-answer-list" data-testid="report-innocent-summary">
            {r.flags.map((f) => (
              <li key={f.ruleId} data-testid={`report-innocent-line-${f.ruleId}`}>
                <b>{f.ruleId}</b> {f.innocent} <span className="cr-clears">Clears when: {f.clears}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function ClaimReportBody({ report: r, onBack, onOpenCase, onOpenEvidence }: { report: ClaimReport; onBack: () => void; /** Absent inside the case workspace itself. */ onOpenCase?: () => void; onOpenEvidence?: (ruleId: string) => void }) {
  const [printNote, setPrintNote] = React.useState('');
  // Step 6: printing (or saving as PDF) is audited first, the same server record the v2
  // dossier writes. A signed-in person does not print if that record cannot be written;
  // the signed-out sample preview has no person to record, so it simply prints.
  const printReport = async () => {
    setPrintNote('');
    try { await auditUi('print', { claim_ref: r.claimRef }); }
    catch { if (storedAuth() || !r.sample) { setPrintNote('The print could not be recorded in the audit trail, so it was not started. Try again.'); return; } }
    window.print();
  };
  const evidenceButton = (ruleId: string) => (onOpenEvidence && EVIDENCE_PANEL_RULES.includes(ruleId) ? (
    <button type="button" className="fe-evidence-btn" onClick={() => onOpenEvidence(ruleId)} data-testid={`open-evidence-${ruleId}`}>
      <FileSearch size={15} aria-hidden="true" />Open supporting evidence
    </button>
  ) : null);
  const Icon = ICON[r.light];
  const back = (e: React.MouseEvent<HTMLAnchorElement>) => { e.preventDefault(); onBack(); };
  return (
    <div className="cr" data-testid="claim-report" data-claim={r.claimRef} data-light={r.light}>
      <div className="cr-tools">
        <a className="cr-back" href="/" onClick={back}><ArrowLeft size={15} aria-hidden="true" />Back to Daily Triage</a>
        <div className="cr-tool-actions">
          {onOpenCase && <button type="button" className="cr-open-case" onClick={onOpenCase}>Open this case <ArrowRight size={15} aria-hidden="true" /></button>}
          <button type="button" className="cr-print" onClick={() => void printReport()}><Printer size={15} aria-hidden="true" />Print or save as PDF</button>
        </div>
      </div>
      {printNote && <p className="cr-bad cr-print-note" role="alert" data-testid="report-print-note">{printNote}</p>}

      {r.sample && (
        <p className="cr-sample" data-testid="report-sample-label"><SampleTag /></p>
      )}

      <header className={`cr-head cr-${r.light}`}>
        <div>
          <p className="cr-eyebrow">Evidence report</p>
          <h1 className="cr-h1">{r.claimRef}</h1>
          <p className="cr-sub">Policy {r.policyRef} · {rands(r.amountCents)}</p>
        </div>
        <div className="cr-verdict">
          <span className={`cr-light cr-${r.light}`} data-testid="report-light"><Icon size={18} aria-hidden="true" />{r.lightLabel}</span>
          <p className="cr-sentence">{r.lightSentence}</p>
        </div>
      </header>

      <ReportAnswers report={r} />

      <details className="cr-record" data-testid="report-record">
        <summary className="cr-record-sum">The record behind this report</summary>
      <dl className="cr-facts">
        <div><dt>What this light means</dt><dd>{r.lightMessage}. Suggested next step in the process: {r.recommendedRoute}.</dd></div>
        <div><dt>Could every required check run?</dt><dd data-testid="report-completeness">{r.completeness === 'complete' ? 'Yes: every required check ran.' : 'No. At least one required check could not run, so this claim is not fully assessed.'}</dd></div>
        <div><dt>Rules that produced it</dt><dd data-testid="report-rule-ids">{r.flags.length ? r.flags.map((f) => f.ruleId).join(', ') : 'No approved rule flagged this claim.'}</dd></div>
        <div><dt>Rule catalogue</dt><dd>{r.catalogueId} v{r.catalogueVersion}</dd></div>
        <div><dt>Assessed</dt><dd>{formatDateTime(r.assessedAt)}</dd></div>
        <div><dt>Submitted</dt><dd data-testid="report-submitted">{r.submittedAt ? formatDateTime(r.submittedAt) : 'Not recorded on this claim record.'}</dd></div>
        <div><dt>Human review</dt><dd data-testid="report-human-review">{r.decisions.length > 0 ? `${r.decisions.length} recorded review action(s) — see the decision trail below.` : 'No human review action recorded yet.'}</dd></div>
        <div><dt>Inputs fingerprint</dt><dd><code className="cr-code" data-testid="report-fingerprint">{r.fingerprint}</code><br /><small>One SHA-256 over the facts, the policy-book entries and the catalogue version this assessment used. If any of them changes, this value changes.</small></dd></div>
      </dl>

      {r.light === 'not_assessed' && (
        <p className="cr-callout" data-testid="report-not-assessed">
          A missing required check is never shown as green and never made red automatically. This claim has no light until the check can run.
        </p>
      )}
      </details>

      <section className="cr-section" aria-labelledby="cr-triggered">
        <h2 id="cr-triggered" className="cr-h2">The rules that fired, and the evidence behind each</h2>
        {r.flags.length === 0 ? (
          <p className="cr-sub" data-testid="report-no-flags">No approved rule flagged this claim. The checks below are the whole of what ran.</p>
        ) : (
          <ol className="cr-flags">
            {r.flags.map((f) => (
              <li key={f.ruleId} className="cr-flag" data-testid={`report-flag-${f.ruleId}`}>
                <h3 className="cr-h3"><span className="cr-rule">{f.ruleId}</span> {f.ruleName} <span className="cr-kind">{f.kindWord}</span></h3>
                <p className="cr-detail">{f.detail}</p>
                <h4 className="cr-h4">The evidence it rests on</h4>
                {f.evidence.length === 0 ? (
                  <p className="cr-sub">This rule recorded no evidence reference, so a person must read the source record itself.</p>
                ) : (
                  <table className="cr-table">
                    <thead><tr><th>Reference</th><th>What it is</th><th>Source</th><th>Reference fingerprint</th></tr></thead>
                    <tbody>{f.evidence.map((e) => (
                      <tr key={e.ref}>
                        <td><code className="cr-code">{e.ref}</code></td>
                        <td>{e.label}</td>
                        <td>{e.source}</td>
                        <td><code className="cr-code">{e.sha256 ? e.sha256.slice(0, 16) : 'not recorded'}</code></td>
                      </tr>
                    ))}</tbody>
                  </table>
                )}
                <h4 className="cr-h4">The innocent explanation</h4>
                <p className="cr-detail" data-testid={`report-innocent-${f.ruleId}`}>{f.innocent}</p>
                <h4 className="cr-h4">What would clear it</h4>
                <p className="cr-detail">{f.clears}</p>
                {f.nextStep && <><h4 className="cr-h4">What to check next</h4><p className="cr-detail">{f.nextStep}</p></>}
                {f.relatedPolicies.length > 0 && <p className="cr-sub">Other policies involved: {f.relatedPolicies.join(', ')}</p>}
                {evidenceButton(f.ruleId)}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="cr-section" aria-labelledby="cr-checks">
        <h2 id="cr-checks" className="cr-h2">Every check that ran</h2>
        <table className="cr-table" data-testid="report-checks">
          <thead><tr><th>Rule</th><th>Status</th><th>What it found</th></tr></thead>
          <tbody>{r.checks.map((c) => (
            <tr key={c.ruleId} data-status={c.status}>
              <td><b>{c.ruleId}</b> {c.ruleName}{c.counted ? '' : <small> (found, not counted)</small>}</td>
              <td>{c.statusWord}{c.simulated ? ' · simulated, not verified' : ''}{c.exemption ? ` · exemption applied: ${c.exemption}` : ''}{verificationNote(c)}</td>
              <td>{c.detail}{c.notCountedReason ? ` ${c.notCountedReason}` : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>

      <section className="cr-section" aria-labelledby="cr-gaps">
        <h2 id="cr-gaps" className="cr-h2">What ClaimTrace did not check, and why</h2>
        {r.notChecked.length === 0 ? (
          <p className="cr-sub" data-testid="report-no-gaps">Every check in this catalogue ran on data it could read.</p>
        ) : (
          <ul className="cr-gaps" data-testid="report-gaps">
            {r.notChecked.map((g) => (
              <li key={g.ruleId}><b>{g.ruleId} {g.ruleName}</b>: {g.statusWord.toLowerCase()}. {g.detail}</li>
            ))}
          </ul>
        )}
        {r.unverified.length > 0 && (
          <p className="cr-callout" data-testid="report-unverified">
            Not verified in this environment: {r.unverified.join('; ')}. Each one is recorded above as simulated. A simulated result is never shown as verified, never counted as an indicator and never treated as a pass.
          </p>
        )}
        <p className="cr-sub">{r.paymentNote}</p>
      </section>

      <section className="cr-section" aria-labelledby="cr-compare">
        <h2 id="cr-compare" className="cr-h2">Investigator comparison — what each side found</h2>
        {!r.comparison.compared ? (
          <p className="cr-callout" data-testid="report-not-compared">
            INVESTIGATOR FINDINGS NOT SUPPLIED – COMPARISON NOT AVAILABLE. No insurer investigator finding is recorded on this claim, so ClaimTrace cannot show what was found by both sides, what only ClaimTrace found, or what only the insurer found. These counts are never estimated.
          </p>
        ) : (
          <>
            <dl className="cr-facts" data-testid="report-comparison-totals">
              <div><dt>Insurer investigator findings recorded</dt><dd>{r.comparison.rows.filter((x) => x.insurer).length}</dd></div>
              <div><dt>ClaimTrace findings</dt><dd>{r.comparison.rows.filter((x) => x.ct).length}</dd></div>
              <div><dt>Found by both</dt><dd>{r.comparison.both}</dd></div>
              <div><dt>ClaimTrace only</dt><dd>{r.comparison.ctOnly}</dd></div>
              <div><dt>Insurer only</dt><dd>{r.comparison.insurerOnly}</dd></div>
              <div><dt>Disagreements</dt><dd>{r.comparison.disagreements}</dd></div>
              <div><dt>Awaiting human verification</dt><dd>{r.comparison.awaitingVerification}</dd></div>
            </dl>
            <table className="cr-table" data-testid="report-comparison">
              <thead><tr><th>Check</th><th>Outcome</th><th>ClaimTrace finding</th><th>Insurer investigator finding</th></tr></thead>
              <tbody>{r.comparison.rows.map((x) => (
                <tr key={x.key} data-outcome={x.outcome}>
                  <td><b>{x.code}</b> {x.label}</td>
                  <td>{x.outcome}</td>
                  <td>{x.ct ? x.ct.detail : '—'}</td>
                  <td>{x.insurer ? `${x.insurer.detail} (${x.insurer.by} · ${x.insurer.byRole} · ${formatDateTime(x.insurer.at)})${x.insurer.demo ? ' [fictional demo record]' : ''}` : '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          </>
        )}
      </section>

      <section className="cr-section" aria-labelledby="cr-custody">
        <h2 id="cr-custody" className="cr-h2">What the originals support — and what they do not</h2>
        <p className="cr-detail" data-testid="report-hash-integrity">
          A matching SHA-256 proves the stored record has not changed since it was fingerprinted. It proves integrity of the file ClaimTrace holds; it does not prove the document's contents are truthful or authentic. Submitted values and extracted values below come from the insurer's claim record and its evidence references — they are compared field by field, not read off a document image ClaimTrace holds.
        </p>
        <p className="cr-sub">
          Every check above shows its submitted value, the value it was compared against, and the exact point of difference, with the evidence reference it rests on. Evidence references are part of the sealed assessment fingerprint ({r.fingerprint.slice(0, 16)}…).
        </p>
      </section>

      <section className="cr-section" aria-labelledby="cr-decision">
        <h2 id="cr-decision" className="cr-h2">The decision</h2>
        {r.decisions.length > 0 && (
          <ol className="cr-flags" data-testid="report-human-decisions">
            {r.decisions.map((d: ReportDecisionEntry, i: number) => (
              <li key={i} className="cr-flag">
                <h3 className="cr-h3">{d.action.replace(/_/g, ' ')} <span className="cr-kind">{d.by} · {d.byRole} · {formatDateTime(d.at)}</span></h3>
                <p className="cr-detail">{d.reason}</p>
                <p className="cr-sub">Evidence cited: {d.evidenceRefs.length ? d.evidenceRefs.join(', ') : 'none recorded'} · Confirmed irregularity: {d.confirmedIrregularity === null ? 'not recorded' : d.confirmedIrregularity ? 'yes' : 'no'}{d.reviewId ? ` · Review ${d.reviewId}` : ''}</p>
              </li>
            ))}
          </ol>
        )}
        {r.decision.decided ? (
          <dl className="cr-facts" data-testid="report-decision">
            <div><dt>Decided by</dt><dd>{r.decision.who} ({r.decision.role})</dd></div>
            <div><dt>Decision</dt><dd>{r.decision.action}</dd></div>
            <div><dt>Reason given</dt><dd>{r.decision.reason}</dd></div>
            <div><dt>When</dt><dd>{formatDateTime(r.decision.at)}</dd></div>
            <div><dt>Evidence cited</dt><dd>{r.decision.evidenceRefs.length ? r.decision.evidenceRefs.join(', ') : 'None cited'}</dd></div>
          </dl>
        ) : (
          <p className="cr-callout" data-testid="report-no-decision">
            <ShieldQuestion size={16} aria-hidden="true" /> {r.decision.statusWord}. No person has recorded a decision on this claim yet. ClaimTrace does not decide.
          </p>
        )}
      </section>

      <footer className="cr-foot">
        <p><b>ClaimTrace recommends a route. It never declines, pays, holds or releases a claim.</b> A red light means a person reviews the claim before payout; it is not a decline. The insurer's payment record and the PPR clock are never changed by ClaimTrace.</p>
        <p className="cr-sub">Report built from stored assessment and audit records for {r.claimRef}, catalogue {r.catalogueId} v{r.catalogueVersion}, at {formatDateTime(new Date().toISOString())}.</p>
      </footer>
    </div>
  );
}
