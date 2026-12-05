import React from 'react';
import { PREFLIGHT_SCENARIOS, preflightSyntheticExtract, syntheticExtractFixture, type PreflightScenario, type SyntheticPreflightReport } from '../lib/demo/syntheticExtractPreflight';

/** Separate fabricated exercise: never receives claim IDs, roles or a request function. */
export function SyntheticExtractPreflight() {
  const [scenario, setScenario] = React.useState<PreflightScenario>('balanced');
  const [report, setReport] = React.useState<SyntheticPreflightReport>();
  return <section aria-label="Synthetic extract preflight exercise" className="rounded-xl border p-4 text-sm">
    <h2 className="font-semibold">Synthetic extract preflight — separate exercise</h2>
    <p className="mt-2">Practise checking a fabricated payment extract before any real-data integration. These bundled fixtures are not the signed workspace records above. No upload, paste, provider connection or import is available here.</p>
    <p className="mt-2 text-xs text-amber-900">Matching fixture totals is not source authentication, fraud detection, legal clearance or production readiness. All insurer processing and release gates remain unaccepted.</p>
    <details className="mt-3"><summary className="cursor-pointer font-semibold">Open synthetic preflight exercise</summary>
      <p className="mt-2 text-xs">Fixed demo scope: SYN-PLANE-A · ZAR · 1 May to 1 November 2026, end excluded. Four fabricated transactions include two installments for one claim and one reversal. These bounds are not insurer policy or an approved data model.</p>
      <form className="mt-3 space-y-2" onSubmit={e => { e.preventDefault(); setReport(preflightSyntheticExtract(syntheticExtractFixture(scenario))); }}>
        <label className="block">Synthetic preflight scenario<select className="mt-1 block w-full rounded border p-2" value={scenario} onChange={e => {
          const chosen = PREFLIGHT_SCENARIOS.find(s => s.id === e.target.value); if (!chosen) return;
          setScenario(chosen.id); setReport(undefined);
        }}>{PREFLIGHT_SCENARIOS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <button type="submit" className="rounded border px-3 py-2">Run synthetic preflight</button>
        <button type="button" className="ml-2 rounded border px-3 py-2" onClick={() => { setScenario('balanced'); setReport(undefined); }}>Reset exercise</button>
      </form>
      {report && <div aria-label="Synthetic preflight result" className="mt-3 space-y-2 rounded border p-3">
        <p role="status" className="font-semibold">{report.status === 'fixture_controls_match' ? 'Fixture controls match — exercise only' : 'Fixture issues found — no import performed'}</p>
        <p>Issues found: {report.issue_count}. Production import authorised: No. Source verified: No. Fraud determined: No.</p>
        {report.computed_totals ? <><p className="text-xs">Computed fixture totals only. Amounts are ZAR minor units (100 = R1), not savings or recoveries.</p><dl className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          <dt>Transaction rows</dt><dd>{report.computed_totals.row_count}</dd>
          <dt>Distinct claim references</dt><dd>{report.computed_totals.unique_claims}</dd>
          <dt>Gross payments (minor units)</dt><dd>{report.computed_totals.gross_paid_minor}</dd>
          <dt>Reversed payments (minor units)</dt><dd>{report.computed_totals.reversed_minor}</dd>
          <dt>Net payments (minor units)</dt><dd>{report.computed_totals.net_paid_minor}</dd>
        </dl></> : <p>No computed totals are shown for malformed, mixed-scope or inconsistent-reference input. No rows were silently repaired or dropped.</p>}
        {!!report.issues.length && <ul className="ml-5 list-disc">{report.issues.map((issue, i) => <li key={i} className="break-words"><strong>{issue.code}</strong> · {issue.field} · {issue.message}</li>)}</ul>}
        {report.issues_truncated && <p>Only the first 64 issues are displayed; the issue count includes the remainder.</p>}
        <h3 className="font-semibold">Exercise limitations</h3><ul className="ml-5 list-disc text-xs">{report.limitations.map(text => <li key={text}>{text}</li>)}</ul>
      </div>}
    </details>
  </section>;
}
