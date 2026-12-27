// Constraint brief (refactoring-ui Workflow B, steps 1-3; Step 9 layout):
// PRIMARY = the six report cards on a clean 2x3 landing grid, each with its own
// working button. Opening a card shows ONE dedicated full-width report view with
// a "Back to Reports" link; print/PDF emits only that view (html.ct-report-printing
// gate in v2.css). No snapshot panel below the cards, no detour off this screen.
// A report is a snapshot of an auditable system state, never a place where
// someone types financial results by hand (28 Nov alignment review, SCREEN_17).
// Every figure carries a source link to the workspace it came from. Exports are
// audit-logged through the real export endpoint. Tokens: project scale only.
import React from 'react';
import type {
  ClaimAgentRunRecord,
  ClaimPreviewRecord,
  HumanDecisionRecord,
  LedgerEntryInput,
  RecoveryCaseInput,
  RoleId,
} from '../lib/engine/types';
import { summarizeLedger } from '../lib/engine/ledger';
import { summarizeRecoveryPortfolio } from '../lib/engine/triage';
import { apiFetch, formatZar, formatZarExact } from '../utils/format';
import { safeErrorText } from '../lib/friendlyError';
import { auditUi, downloadText } from './v2/api';
import { csvRow } from '../lib/csvCell';
import { useClaimRouting } from '../lib/routing/useClaimRouting';
import { openReviewCount } from '../lib/routing/openQueue';
import type { RouteLight } from '../lib/engine/routing/types';
import { ROUTE_WORDS } from './v2/model';
import { attributionModel, savingsModel, CLASS_LABEL, PILOT_FEE_LABEL, PILOT_FEE_RATE } from './v2/sectionModel';
import { CREATE_WORKSPACE_CTA, SYNTHETIC_WATERMARK, previewCsvName, useDemoPreview, watermarkedCsv } from '../lib/demoPreview';
import { cents, fromRandInput } from '../lib/money';

type Format = 'lookback' | 'board' | 'dossier' | 'finance' | 'rag' | 'certificate';

const FORMATS: Array<{ id: Format; title: string; audience: string; filter: string; action: string }> = [
  { id: 'lookback', title: '6-Month Retrospective Look-Back Pack', audience: 'Upload a claims book, review the results, then save the pack as PDF or download its candidate CSV', filter: 'six-month-look-back', action: 'Open the look-back tool' },
  { id: 'board', title: 'Monthly Board Summary', audience: 'A dated snapshot of this organisation’s saved, recovered and review figures', filter: 'monthly-board-summary', action: 'Open board summary' },
  { id: 'dossier', title: 'Single-Claim 16-Point Final Dossier', audience: 'Open one claim’s printable report and save it as a PDF', filter: 'single-claim-dossier', action: 'Open the dossier picker' },
  { id: 'finance', title: 'Finance / Class A-B-C Value Ledger', audience: 'Download the available ledger rows with sign-off and bank-match status', filter: 'finance-class-ledger', action: 'Open finance ledger' },
  { id: 'rag', title: 'Red / Amber / Green / Not Assessed List Pack', audience: 'One list per colour plus a combined CSV, from the same routing answer as the claims list', filter: 'red-amber-green-list-pack', action: 'Open RAG lists' },
  { id: 'certificate', title: 'Finance & Class A/B/C Attribution Certificate', audience: 'A printable A4 certificate whose totals match the Savings ledger', filter: 'finance-class-attribution-certificate', action: 'Open certificate' },
];

/** Board Slide 2's one line. Every count is derived by the caller (the open-review queue and the
 *  routed total from the same routing answer the sidebar badge reads; the loaded book and the
 *  recorded decisions from this screen's props) — nothing here is a typed-in number, so an empty
 *  organisation honestly reads "0 in Needs your OK of 0 open claims · 0 decisions recorded". While
 *  the routing answer has not loaded, the loaded-book figure is shown instead of inventing a queue. */
export function boardReviewActivity(waiting: number | null, openTotal: number | null, decisionsCount: number, claimsLoaded: number): string {
  const recorded = `${decisionsCount} decision${decisionsCount === 1 ? '' : 's'} recorded`;
  if (waiting !== null && openTotal !== null) return `${waiting} in Needs your OK of ${openTotal} open claims · ${recorded}`;
  return `${claimsLoaded} claims currently loaded · ${recorded}`;
}

export const ReportsView: React.FC<{
  claims: ClaimPreviewRecord[];
  entries: LedgerEntryInput[];
  recoveryCases: RecoveryCaseInput[];
  decisions: HumanDecisionRecord[];
  agentRuns: ClaimAgentRunRecord[];
  activeRole: RoleId;
  onNavigate: (route: import('../routes').NavRoute) => void;
}> = ({ claims, entries, recoveryCases, decisions, agentRuns, activeRole, onNavigate }) => {
  const summary = React.useMemo(
    () => summarizeLedger(entries, summarizeRecoveryPortfolio(recoveryCases).total_lost),
    [entries, recoveryCases],
  );
  const [open, setOpen] = React.useState<Format | null>(null);
  const [receipt, setReceipt] = React.useState('');
  const [receiptIsError, setReceiptIsError] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [selectedClaim, setSelectedClaim] = React.useState(() => claims[0]?.claim_id ?? '');
  // 22 Dec walkthrough: in the signed-out Demo Preview, downloads are fictional and watermarked and
  // print happens without an audit record (there is no signed-in person to record it against).
  const preview = useDemoPreview();
  const routing = useClaimRouting();
  const routeRows = React.useMemo(() => routing.data?.claims ?? [], [routing.data]);
  const attr = React.useMemo(() => attributionModel(entries), [entries]);
  const sav = React.useMemo(() => savingsModel(entries, recoveryCases), [entries, recoveryCases]);
  const classOf = React.useMemo(() => new Map(attr.rows.map((row) => [row.entry_id, row])), [attr]);
  const waitingCount = routing.data ? openReviewCount(routing.data) : null;
  const openClaimsTotal = routing.data
    ? (typeof routing.data.metrics?.total === 'number' ? routing.data.metrics.total : routeRows.length)
    : null;
  // While a dedicated report view is open, print/PDF emits only that view (see v2.css).
  React.useEffect(() => {
    if (open === null) return;
    document.documentElement.classList.add('ct-report-printing');
    return () => { document.documentElement.classList.remove('ct-report-printing'); };
  }, [open]);

  const exportReport = async (filter: string, rowCount: number) => {
    setReceipt(''); setReceiptIsError(false); setExporting(true);
    try {
      const j = preview ? null : await apiFetch<{ ok: boolean; report_id?: string }>('/api/audit/export-pdf', activeRole, {
        method: 'POST',
        body: JSON.stringify({ filter, row_count: rowCount }),
      });
      setReceipt(preview
        ? `Printed from the Demo Preview: nothing was logged, because no one is signed in. Choose \u201cSave as PDF\u201d in the print window to keep it. ${CREATE_WORKSPACE_CTA}`
        : `Export logged${j?.report_id ? ` · report ID ${j.report_id}` : ' (no report ID returned)'}. The print window opens now. Choose "Save as PDF" in it. If nothing opens, allow pop-ups and print windows for this site and press the button again.`);
      setExporting(false);
      setTimeout(() => { try { window.print(); } catch { /* the receipt above stays visible */ } }, 400);
    } catch (e) {
      setReceiptIsError(true);
      setReceipt(`Export failed, nothing was logged: ${String(safeErrorText(e))}`);
    } finally { setExporting(false); }
  };

  const financeHeader = ['record', 'claim_or_case', 'event', 'amount_zar', 'basis', 'class', 'credit_pct', 'dual_signoff', 'bank_reconciled'];
  const financeBody = entries.map((entry) => {
    const row = classOf.get(entry.entry_id);
    return [
      entry.entry_id, entry.case_ref, entry.event_type, entry.amount_at_stake.toFixed(2), entry.basis,
      row?.cls ? `Class ${row.cls}` : 'not counted (duplicate snapshot)',
      row?.cls ? `${Math.round(row.rate * 100)}%` : '0%',
      entry.forensics_signoff && entry.finance_signoff ? 'yes' : 'no',
      entry.bank_reconciled ? 'yes' : 'no',
    ];
  });
  const exportFinanceCsv = async () => {
    setReceipt(''); setReceiptIsError(false); setExporting(true);
    try {
      if (!preview) await auditUi('export_csv', { route: 'reports-finance-ledger', rows: entries.length });
      const text = preview
        ? watermarkedCsv(financeHeader, financeBody)
        : [csvRow(financeHeader), ...financeBody.map((row) => csvRow(row))].join('\n');
      downloadText(preview ? previewCsvName('reports-finance-ledger') : 'claimtrace-finance-value-ledger.csv', text, 'text/csv');
      setReceipt(preview
        ? `Downloaded a fictional CSV marked \u201c${SYNTHETIC_WATERMARK}\u201d. ${CREATE_WORKSPACE_CTA}`
        : `Downloaded ${entries.length} ledger rows. The export is on the audit record.`);
    } catch (e) {
      setReceiptIsError(true);
      setReceipt(`CSV not exported, nothing was logged: ${String(safeErrorText(e))}`);
    } finally { setExporting(false); }
  };

  const LIGHTS: RouteLight[] = ['red', 'amber', 'green', 'not_assessed'];
  const ragList = (light: RouteLight | null) => routeRows.filter((row) => light === null || row.light === light);
  const ragCsv = async (light: RouteLight | null) => {
    setReceipt(''); setReceiptIsError(false); setExporting(true);
    const rows = ragList(light);
    const header = ['colour', 'claim_ref', 'policy_ref', 'amount_zar', 'recommended_route', 'completeness', 'payment'];
    const body = rows.map((row) => [ROUTE_WORDS[row.light].word, row.claim_ref, row.policy_ref, (row.amount_cents / 100).toFixed(2), row.recommended_route, row.completeness, row.payment_status]);
    try {
      if (!preview) await auditUi('export_csv', { route: `rag-${light ?? 'all'}`, rows: rows.length });
      const text = preview ? watermarkedCsv(header, body) : [csvRow(header), ...body.map((b) => csvRow(b))].join('\n');
      downloadText(preview ? previewCsvName(`rag-${light ?? 'all'}`) : `claimtrace-rag-${light ?? 'all'}-list.csv`, text, 'text/csv');
      setReceipt(preview
        ? `Downloaded a fictional CSV marked \u201c${SYNTHETIC_WATERMARK}\u201d. ${CREATE_WORKSPACE_CTA}`
        : `Downloaded ${rows.length} rows. The export is on the audit record.`);
    } catch (e) {
      setReceiptIsError(true);
      setReceipt(`CSV not exported: ${String(safeErrorText(e))}`);
    } finally { setExporting(false); }
  };

  const Source: React.FC<{ label: string; route: import('../routes').NavRoute }> = ({ label, route }) => (
    <button type="button" className="ct-no-print inline-flex items-center gap-1 ml-2 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800/60 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-slate-800 hover:border-emerald-700 transition-colors" onClick={() => onNavigate(route)}>Source: {label}</button>
  );

  const active = FORMATS.find((f) => f.id === open) ?? FORMATS[1];
  const flagged = claims.filter((c) => c.avs_r_status === 'MISMATCH' || c.agent_churn_flag || c.living_person_signal || c.dha_office_outlier || c.bi1663_box24_word_of_mouth);

  return (
    <section aria-label="Reports">
      {open === null && (
        <div className="ct-reports-grid grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="reports-grid">
          {FORMATS.map((f) => (
            <article key={f.id} data-testid={`report-card-${f.id}`} className="flex flex-col rounded-xl border border-slate-700 bg-slate-900 p-4">
              <h3 className="text-sm font-semibold text-slate-100">{f.title}</h3>
              <p className="text-xs text-slate-400 mt-1 flex-1">{f.audience}</p>
              <button
                type="button"
                data-testid={`report-open-${f.id}`}
                className="mt-3 rounded-lg border border-emerald-300 bg-emerald-700 px-4 py-3 text-sm font-semibold disabled:opacity-60"
                style={{ color: '#ffffff', backgroundColor: '#047857' }}
                onClick={() => { setOpen(f.id); setReceipt(''); }}
              >
                {f.action}
              </button>
            </article>
          ))}
        </div>
      )}

      {open !== null && (
        <div className="ct-report-view rounded-xl border border-slate-700 bg-slate-900 p-4" data-testid={`report-view-${open}`}>
          <button
            type="button"
            data-testid="reports-back"
            className="ct-report-back ct-no-print rounded-lg border border-slate-500 bg-slate-800 px-4 py-2.5 text-sm font-semibold text-slate-100"
            onClick={() => { setOpen(null); setReceipt(''); }}
          >
            ← Back to Reports
          </button>
          <h2 className="text-base font-semibold text-slate-100 mt-3">{active.title}</h2>

          {open === 'lookback' && (
            <div className="mt-3 rounded-lg border border-slate-700 bg-slate-950 p-4">
              <p className="text-sm text-slate-200">Choose a six-month claims file, map its columns, then review the results. The look-back tool keeps the file in memory for up to 30 minutes and provides candidate CSV and print-to-PDF options.</p>
              <p className="text-xs text-slate-400 mt-2">Only upload a file you are authorised to use. The report shows leads for a person to review, not claim decisions.</p>
              <Source label="Start the 6-Month Look-Back" route="/six-month-check" />
            </div>
          )}

          {open === 'board' && (
            <ol className="mt-3 space-y-3">
              <li className="ct-report-slide rounded-lg border border-slate-700 bg-slate-950 p-3">
                <p className="text-xs text-slate-400">Slide 1 · Money position</p>
                <p className="text-lg font-semibold text-slate-100 mt-1 break-words">{formatZarExact(fromRandInput(summary.incremental_protected_live))} protected live · {formatZarExact(fromRandInput(summary.bank_reconciled_cash_received))} recovered and bank-reconciled</p>
                <Source label="Savings Ledger" route="/savings-ledger" />
              </li>
              <li className="ct-report-slide rounded-lg border border-slate-700 bg-slate-950 p-3">
                <p className="text-xs text-slate-400">Slide 2 · Review activity</p>
                <p className="text-lg font-semibold text-slate-100 mt-1 break-words">{boardReviewActivity(waitingCount, openClaimsTotal, decisions.length, claims.length)}</p>
                <Source label="Needs Your OK" route="/needs-ok" />
              </li>
              <li className="ct-report-slide rounded-lg border border-slate-700 bg-slate-950 p-3">
                <p className="text-xs text-slate-400">Slide 3 · Cases under investigation</p>
                <p className="text-lg font-semibold text-slate-100 mt-1">{flagged.length} flagged cases with open evidence</p>
                <Source label="Case Workspace" route="/case-workspace" />
              </li>
              <li className="ct-report-slide rounded-lg border border-slate-700 bg-slate-950 p-3">
                <p className="text-xs text-slate-400">Slide 4 · AI workforce activity</p>
                <p className="text-lg font-semibold text-slate-100 mt-1">{agentRuns.length} advisory runs · 0 automated actions</p>
                <Source label="AI Workforce" route="/ai-ops" />
              </li>
              <li className="ct-report-slide rounded-lg border border-slate-700 bg-slate-950 p-3">
                <p className="text-xs text-slate-400">Slide 5 · Assurance and boundaries</p>
                <p className="text-sm text-slate-200 mt-1.5 leading-relaxed">Internally generated; not a regulator certification or independent assurance. Backtest value of {formatZarExact(fromRandInput(summary.would_have_protected_backtest))} is excluded from live outcomes.</p>
                <Source label="Audit & assurance" route="/compliance" />
              </li>
            </ol>
          )}

          {open === 'dossier' && (
            <div className="mt-3 rounded-lg border border-slate-700 bg-slate-950 p-4">
              <label className="block text-sm font-medium text-slate-200" htmlFor="report-claim">Choose a claim</label>
              <select id="report-claim" className="mt-2 w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-sm text-slate-100" value={selectedClaim} onChange={(event) => setSelectedClaim(event.target.value)}>
                {claims.map((claim) => <option key={claim.claim_id} value={claim.claim_id}>{claim.claim_id} · {formatZar(fromRandInput(claim.claim_amount))}</option>)}
              </select>
              <button type="button" disabled={!selectedClaim} className="ct-no-print mt-3 rounded-lg border border-slate-500 bg-slate-800 px-4 py-3 text-sm font-semibold text-slate-100 disabled:opacity-50" onClick={() => onNavigate(`/claim-report?claim=${encodeURIComponent(selectedClaim)}` as import('../routes').NavRoute)}>
                Open 16-Point Final Dossier
              </button>
              {claims.length === 0 && <p className="text-sm text-slate-400 mt-2">No claims are available for a dossier in this workspace.</p>}
            </div>
          )}

          {open === 'finance' && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[13px] min-w-[620px]">
                <thead>
                  <tr className="text-xs text-slate-400 border-b border-slate-700">
                    <th className="py-2 pr-3 font-semibold">Entry</th>
                    <th className="py-2 pr-3 font-semibold">Class</th>
                    <th className="py-2 pr-3 font-semibold">Amount</th>
                    <th className="py-2 pr-3 font-semibold">Sign-off</th>
                    <th className="py-2 font-semibold">Reconciliation</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.entry_id} className="border-b border-slate-800 align-top">
                      <td className="py-2 pr-3 text-slate-100 font-semibold whitespace-nowrap">{e.case_ref}</td>
                      <td className="py-2 pr-3 text-slate-300">{classOf.get(e.entry_id)?.cls ? `Class ${classOf.get(e.entry_id)!.cls} · ${Math.round(classOf.get(e.entry_id)!.rate * 100)}%` : 'Not counted (duplicate)'}</td>
                      <td className="py-2 pr-3 text-slate-100 whitespace-nowrap">{formatZarExact(fromRandInput(e.amount_at_stake))}</td>
                      <td className="py-2 pr-3 text-slate-300">{e.forensics_signoff && e.finance_signoff ? `Dual · ${e.forensics_signoff_by ?? 'forensics'} + ${e.finance_signoff_by ?? 'finance'}` : 'Pending'}</td>
                      <td className="py-2 text-slate-300">{e.bank_reconciled ? 'Bank-reconciled' : 'Not bank-reconciled'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-slate-400 mt-2">Class A/B/C is read from each ledger line&apos;s own flags — whether the insurer&apos;s existing control flagged it first, whether value was protected before payout, whether cash was bank-reconciled after it — by the same rules as the Savings ledger. Nothing is typed in or guessed. Full ledger:<Source label="Savings Ledger" route="/savings-ledger" /> · signed statement:<Source label="Rand found" route="/rand-found" /></p>
              {entries.length === 0 && <p className="text-sm text-slate-400 mt-2">No ledger entries are available yet.</p>}
            </div>
          )}

          {open === 'rag' && (
            <div className="mt-3">
              {routeRows.length === 0 && <p className="text-sm text-slate-400">No routed claims to list yet. Route colours come from the routing service, never from this screen.</p>}
              {routeRows.length > 0 && (
                <table className="w-full text-left text-[13px] min-w-[560px]">
                  <thead>
                    <tr className="text-xs text-slate-400 border-b border-slate-700">
                      <th className="py-2 pr-3 font-semibold">Colour</th>
                      <th className="py-2 pr-3 font-semibold">Claims</th>
                      <th className="py-2 pr-3 font-semibold">Value</th>
                      <th className="py-2 font-semibold">CSV</th>
                    </tr>
                  </thead>
                  <tbody>
                    {LIGHTS.map((light) => {
                      const rows = ragList(light);
                      const value = rows.reduce((sum, row) => sum + row.amount_cents, 0);
                      return (
                        <tr key={light} className="border-b border-slate-800">
                          <td className="py-2 pr-3 text-slate-100 font-semibold whitespace-nowrap">{ROUTE_WORDS[light].word}</td>
                          <td className="py-2 pr-3 text-slate-300">{rows.length}</td>
                          <td className="py-2 pr-3 text-slate-300 whitespace-nowrap">{formatZar(fromRandInput(value))}</td>
                          <td className="py-2"><button type="button" disabled={exporting} className="ct-no-print rounded border border-slate-500 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-100 disabled:opacity-60" onClick={() => void ragCsv(light)}>CSV ({ROUTE_WORDS[light].word})</button></td>
                        </tr>
                      );
                    })}
                    <tr className="border-b border-slate-800">
                      <td className="py-2 pr-3 text-slate-100 font-semibold">All four</td>
                      <td className="py-2 pr-3 text-slate-300">{routeRows.length}</td>
                      <td className="py-2 pr-3 text-slate-300 whitespace-nowrap">{formatZar(cents(routeRows.reduce((sum, row) => sum + row.amount_cents, 0)))}</td>
                      <td className="py-2"><button type="button" disabled={exporting} className="ct-no-print rounded border border-slate-500 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-100 disabled:opacity-60" onClick={() => void ragCsv(null)}>Combined CSV</button></td>
                    </tr>
                  </tbody>
                </table>
              )}
              <p className="text-xs text-slate-400 mt-2">Every CSV carries a watermark column reading “{SYNTHETIC_WATERMARK}” while you are in the Demo Preview. Exports are audit-logged for signed-in users.</p>
            </div>
          )}

          {open === 'certificate' && (
            <div className="mt-3">
              <AttributionCertificate sav={sav} attr={attr} preview={preview} />
              <p className="ct-no-print text-xs text-slate-400 mt-2">Totals are the same engine sums the Savings ledger shows (Net {formatZarExact(fromRandInput(sav.net))} = protected {formatZarExact(fromRandInput(sav.protected_live))} + saved {formatZarExact(fromRandInput(sav.saved))} − review cost {formatZarExact(fromRandInput(sav.review_cost))} − legal {formatZarExact(fromRandInput(sav.legal))}).{preview ? ' Printed from the Demo Preview: no audit record while signed out.' : ' The print is audit-logged.'}</p>
            </div>
          )}

          <div className="ct-report-actions ct-no-print mt-4 border-t border-slate-700 pt-3">
            {(open === 'board' || open === 'finance' || open === 'rag' || open === 'certificate') && <button
              className="rounded-lg border border-emerald-300 bg-emerald-700 text-white px-4 py-3 text-sm font-semibold w-full sm:w-auto disabled:opacity-60"
              style={{ color: '#ffffff', backgroundColor: '#047857' }}
              disabled={exporting}
              onClick={() => open === 'finance' || open === 'certificate' ? void exportReport(active.filter, entries.length) : open === 'rag' ? void exportReport(active.filter, routeRows.length) : void exportReport(active.filter, 5)}
            >
              {exporting ? 'Preparing…' : open === 'certificate' ? 'Print certificate (A4)' : `Save ${active.title} as PDF`}
            </button>}
            {open === 'finance' && <button type="button" disabled={exporting} className="ml-0 mt-2 sm:ml-2 rounded-lg border border-slate-500 bg-slate-800 px-4 py-3 text-sm font-semibold text-slate-100 disabled:opacity-60" onClick={() => void exportFinanceCsv()}>{exporting ? 'Preparing…' : 'Download ledger CSV'}</button>}
            {(open === 'board' || open === 'finance' || open === 'rag' || open === 'certificate') && <p className="text-xs text-slate-400 mt-2">{preview ? 'In the Demo Preview nothing is logged, because no one is signed in. The report above is what prints.' : 'PDF exports are audit-logged. The report above is what prints.'}</p>}
            {receipt && <p role={receiptIsError ? 'alert' : 'status'} data-testid="export-receipt" className="text-sm mt-2 break-words rounded-md px-3 py-2 font-medium" style={{ color: '#ffffff', backgroundColor: receiptIsError ? '#991b1b' : '#065f46', border: '1px solid ' + (receiptIsError ? '#fecaca' : '#6ee7b7') }}>{receipt}</p>}
          </div>
        </div>
      )}
    </section>
  );
};

// ---------------------------------------------------------------- Attribution certificate (P0 #6b)
// A printable A4 certificate whose figures are the same sums as the Savings ledger: one engine, no
// second set of numbers. Printed from the browser, so the insurer can keep a signed copy.
function AttributionCertificate({ sav, attr, preview }: { sav: ReturnType<typeof savingsModel>; attr: ReturnType<typeof attributionModel>; preview: boolean }) {
  const today = new Date().toISOString().slice(0, 10);
  const rows: Array<[string, string]> = [
    ['Protected before payout (live)', formatZarExact(fromRandInput(sav.protected_live))],
    ['Legal / review spend saved', formatZarExact(fromRandInput(sav.saved))],
    ['Cash recovered and bank-reconciled', formatZarExact(fromRandInput(sav.recovered_cash))],
    ['Review cost', `\u2212 ${formatZarExact(fromRandInput(sav.review_cost))}`],
    ['Legal cost', `\u2212 ${formatZarExact(fromRandInput(sav.legal))}`],
    ['Net value', formatZarExact(fromRandInput(sav.net))],
    [CLASS_LABEL.A, formatZarExact(fromRandInput(attr.totals.A.creditable))],
    [CLASS_LABEL.B, formatZarExact(fromRandInput(attr.totals.B.creditable))],
    [CLASS_LABEL.C, `${formatZarExact(fromRandInput(0))} (${attr.totals.C.count} line${attr.totals.C.count === 1 ? '' : 's'} flagged first by the insurer's existing control)`],
    ['Creditable value (Class A + B)', formatZarExact(fromRandInput(attr.creditable))],
    [`${Math.round(PILOT_FEE_RATE * 100)}% Illustrative Pilot Fee`, formatZarExact(fromRandInput(attr.fee))],
  ];
  return (
    <div className="v2-cert v2-cert-print" data-testid="v2-attribution-certificate">
      {preview && <p className="v2-watermark" role="note">{SYNTHETIC_WATERMARK}</p>}
      <p className="text-xs uppercase tracking-widest text-slate-500">ClaimTrace · internal, generated from the audited ledger</p>
      <h1 className="text-xl font-bold text-slate-100">Finance &amp; Class A/B/C Attribution Certificate</h1>
      <p className="text-sm text-slate-300 mt-1">Statement date {today}. Figures come from the same engine as the Savings ledger; no figure on this certificate is typed in. A generated report is not independent assurance.</p>
      <table className="mt-4 w-full text-left text-[13px]">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className="border-b border-slate-800">
              <td className="py-2 pr-3 text-slate-200">{label}</td>
              <td className="py-2 text-right font-semibold text-slate-100 whitespace-nowrap">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-slate-400 mt-3">{PILOT_FEE_LABEL}. Class rules: C when the insurer's own control flagged the case first; A when ClaimTrace alone protected value or avoided spend before payout; B (half) on bank-reconciled cash recovered after payout with ClaimTrace evidence behind it. Lines awaiting both sign-offs, backtests and non-cash events get no class and no credit.</p>
      <div className="mt-8 grid grid-cols-2 gap-6 text-xs text-slate-300">
        <div className="border-t border-slate-500 pt-2">Prepared by · {preview ? 'Demo Preview · Head of Forensics (no sign-in)' : 'Signed-in user (name on the audit record)'}</div>
        <div className="border-t border-slate-500 pt-2">Finance sign-off · {attr.rows.some((row) => row.signed === 'Both signed') ? 'some lines dual-signed' : 'not signed yet'}</div>
      </div>
    </div>
  );
}
