// The one-page address report: six lines, each with a severity (Clear / Check / High) and one
// sentence. Shown on the address check screen and in the case file; the same lines go into the
// evidence pack PDF. Every line is a lead for a person, never a finding, and never "verified".

import React from 'react';
import { authHeader } from '../lib/auth/clientAuth';
import { friendlyMessage, safeErrorText } from '../lib/friendlyError';

export type Severity = 'clear' | 'check' | 'high';
export type ReportKey = 'address_match' | 'seen_on' | 'address_type' | 'parlour_distance' | 'documents' | 'reviewed_by';
export interface ReportLine { key: ReportKey; label: string; severity: Severity; sentence: string }
export interface AddressReportData { overall: Severity; seen_on: string[]; lines: ReportLine[] }

export async function addressApi<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...authHeader(), ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(j?.error?.message ?? friendlyMessage(r.status, j));
  return j as T;
}

export const SEVERITY_TONE: Record<Severity, string> = {
  clear: 'bg-emerald-700 text-white ct-on-strong',
  check: 'bg-amber-400 text-amber-950',
  high: 'bg-red-700 text-white ct-on-strong',
};
export const SEVERITY_TAG: Record<Severity, string> = { clear: 'Clear', check: 'Check', high: 'High' };
const OVERALL_TEXT: Record<Severity, string> = {
  clear: 'Nothing on this address needs attention.',
  check: 'Some lines need a person to look.',
  high: 'Look at the High lines before paying.',
};

export function AddressReportBlock({ report, address, meta, compact = false }: { report: AddressReportData; address: string; meta?: string; compact?: boolean }) {
  return (
    <section className="rounded-2xl border-2 border-slate-200 bg-white ns-light-surface p-4 space-y-3" data-testid="address-report" aria-label="Address report">
      <header className="flex flex-wrap items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-xs uppercase tracking-wide text-slate-500">Address report{meta ? ` · ${meta}` : ''}</p>
          <h3 className={`${compact ? 'text-base' : 'text-lg'} font-bold break-words`}>{address}</h3>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${SEVERITY_TONE[report.overall]}`} data-testid="address-report-overall">Overall: {SEVERITY_TAG[report.overall]}</span>
      </header>
      <p className="text-sm font-semibold" data-testid="address-report-summary">{OVERALL_TEXT[report.overall]}</p>
      <table className="w-full text-sm">
        <thead className="sr-only"><tr><th>Check</th><th>Severity</th><th>What it found</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {report.lines.map((l) => (
            <tr key={l.key} data-testid={`report-${l.key}`} className="align-top">
              <th scope="row" className="py-2 pr-3 text-left font-semibold whitespace-nowrap w-0">{l.label}</th>
              <td className="py-2 pr-3 w-0"><span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${SEVERITY_TONE[l.severity]}`}>{SEVERITY_TAG[l.severity]}</span></td>
              <td className="py-2">{l.sentence}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-slate-500">Each line is a lead for a person, never a finding. Distances are straight-line; thresholds are illustrative, not calibrated. Reuse is counted within your organisation only.</p>
    </section>
  );
}

interface CaseCheck { check_id: string; claim_ref: string; address: string; run_by: string; run_at: string; report: AddressReportData }

/** The address report in the case file: the latest address check for this claim, or how to run one. */
export function CaseAddressReport({ claimRef }: { claimRef: string }) {
  const [state, setState] = React.useState<{ loading: boolean; items: CaseCheck[]; error: string }>({ loading: true, items: [], error: '' });
  React.useEffect(() => {
    let live = true;
    setState({ loading: true, items: [], error: '' });
    addressApi<{ items: CaseCheck[] }>(`/api/v1/address-checks?claim_ref=${encodeURIComponent(claimRef)}`)
      .then((j) => { if (live) setState({ loading: false, items: j.items, error: '' }); })
      .catch((e) => { if (live) setState({ loading: false, items: [], error: safeErrorText(e) }); });
    return () => { live = false; };
  }, [claimRef]);
  const open = `/address-verification?claim=${encodeURIComponent(claimRef)}`;
  if (state.loading) return <p className="text-sm text-slate-400" data-testid="case-address-report-loading">Loading the address report…</p>;
  if (state.error) return <p role="alert" className="text-sm text-red-300" data-testid="case-address-report-error">The address report could not be loaded: {state.error}</p>;
  const latest = state.items[0];
  if (!latest) {
    return (
      <div className="rounded-xl border border-slate-700 p-3 text-sm text-slate-300" data-testid="case-address-report-empty">
        No address check has been run for {claimRef} yet. <a className="font-medium text-emerald-400 underline" href={open}>Run the address check</a> to get the address report.
      </div>
    );
  }
  return (
    <div className="space-y-1" data-testid="case-address-report">
      <AddressReportBlock report={latest.report} address={latest.address} meta={`${latest.claim_ref} · checked by ${latest.run_by} · ${latest.run_at.replace('T', ' ').slice(0, 16)} UTC`} compact />
      <p className="text-xs text-slate-400">
        {state.items.length > 1 ? `${state.items.length - 1} earlier check${state.items.length > 2 ? 's' : ''} for this claim. ` : ''}
        <a className="font-medium text-emerald-400 underline" href={open}>Open the address check</a> to add documents or record the review. The same report is in the evidence pack.
      </p>
    </div>
  );
}
