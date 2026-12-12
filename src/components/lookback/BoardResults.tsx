import React from 'react';
import { LeadCard } from '../network/LeadCard';
import { buildBoardPdf, leadsCsv, notChecked, plainLead, summaryTiles, THRESHOLD_NOTE, type LabScanResult, type PdfLike } from '../../lib/lookbackReport';
import { saveBlob } from './labApi';

// Board-ready results: the summary first, then each lead in plain English
// (what matched, the most likely innocent explanation, the next check), then
// what was not checked. Leads, indicators and patterns only.

export function BoardResults({ result, title = 'Results' }: { result: LabScanResult; title?: string }) {
  const [explained, setExplained] = React.useState<Record<string, string>>({});
  const [reason, setReason] = React.useState<Record<string, string>>({});
  const [filter, setFilter] = React.useState<'all' | 'hold'>('all');
  const [busy, setBusy] = React.useState('');
  const leads = result.network.leads;
  const holdRefs = new Set(leads.filter((l) => l.hold && !explained[l.id]).flatMap((l) => l.claim_refs));
  const shown = leads.filter((l) => filter === 'all' || l.hold);
  const summary = { ...result.summary, payment_holds: holdRefs.size };
  const stem = (result.file_name ?? 'synthetic-book').replace(/\.[a-z]+$/i, '');

  const pdf = async () => {
    setBusy('pdf');
    try {
      const { jsPDF } = await import('jspdf');
      const doc = buildBoardPdf(jsPDF as unknown as new () => PdfLike, { ...result, summary: { ...result.summary, payment_holds: holdRefs.size } });
      saveBlob(`${stem}-six-month-results.pdf`, doc.output('blob'));
    } finally { setBusy(''); }
  };
  const csv = () => saveBlob(`${stem}-six-month-leads.csv`, new Blob([leadsCsv(result)], { type: 'text/csv;charset=utf-8' }));

  return (
    <section className="ct-lab-panel" aria-label="Board-ready results" data-testid="lab-results">
      <div className="ct-lab-headrow">
        <h2>{title}</h2>
        <div className="ct-lab-row">
          <button type="button" className="ct-lab-btn is-quiet" onClick={() => void pdf()} disabled={busy === 'pdf'} data-testid="lab-export-pdf">{busy === 'pdf' ? 'Making PDF…' : 'Export PDF'}</button>
          <button type="button" className="ct-lab-btn is-quiet" onClick={csv} data-testid="lab-export-csv">Export CSV</button>
        </div>
      </div>
      <p className="ct-muted">{result.file_name ? `${result.file_name} · ` : ''}scanned in {(result.summary.elapsed_ms / 1000).toFixed(1)} seconds · every result is a lead for a person to check · {THRESHOLD_NOTE}</p>
      <div className="ct-lab-tiles" data-testid="lab-summary">
        {summaryTiles(summary).map(([k, v]) => <div key={k} className="ct-lab-tile"><b>{v}</b><span>{k}</span></div>)}
      </div>
      <p className="ct-lab-lane"><strong>{(result.summary.claims_scanned - holdRefs.size).toLocaleString('en-ZA')}</strong> claims stay in the 4-hour lane. <strong>{holdRefs.size}</strong> wait until a person checks a hold pattern.</p>

      <h3>Leads ({leads.length})</h3>
      {leads.length > 0 && (
        <label>Show <select aria-label="Filter leads" value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'hold')}>
          <option value="all">All leads ({leads.length})</option>
          <option value="hold">Payment holds ({leads.filter((l) => l.hold).length})</option>
        </select></label>
      )}
      {leads.length === 0 && <p>No patterns across claims in this file.</p>}
      {shown.slice(0, 60).map((l) => {
        const p = plainLead(l);
        const done = explained[l.id];
        return (
          <LeadCard key={l.id} lead={l} holding={l.hold && !done} status={done ? <span className="ct-pill is-ok" data-testid="lead-explained">Explained</span> : undefined}>
            <p className="ct-lab-plain"><strong>What matched:</strong> {p.what_matched}</p>
            {l.hold && !done && (
              <div className="ct-lab-explain">
                <label>Why this is innocent (required)
                  <input type="text" value={reason[l.id] ?? ''} onChange={(e) => setReason({ ...reason, [l.id]: e.target.value })} placeholder="For example: account holder confirmed as the family's aunt" aria-label="Reason the lead is explained" />
                </label>
                <button type="button" className="ct-lab-btn is-quiet" disabled={(reason[l.id] ?? '').trim().length < 5} onClick={() => setExplained({ ...explained, [l.id]: reason[l.id].trim() })} data-testid="mark-explained">Mark explained and release the hold</button>
              </div>
            )}
            {done && <p className="ct-muted">Explained: {done}. The hold is released and these claims return to the 4-hour lane. (In this demo the note stays on this screen; on the stored book it is recorded with who and when.)</p>}
          </LeadCard>
        );
      })}
      {shown.length > 60 && <p className="ct-muted">Showing 60 of {shown.length} leads. The CSV export has all of them.</p>}

      <h3>What we did NOT check</h3>
      <ul className="ct-lab-notchecked" data-testid="lab-not-checked">{notChecked(result).map((t) => <li key={t}>{t}</li>)}</ul>
      <details className="ct-lab-details">
        <summary>Rules and the baseline in this book</summary>
        <div className="ct-table-wrap"><table className="ct-table">
          <thead><tr><th scope="col">Rule</th><th scope="col">Ran?</th><th scope="col">Leads</th><th scope="col">Baseline (illustrative, not calibrated)</th></tr></thead>
          <tbody>{result.network.rules.map((r) => <tr key={r.rule}><td><strong>{r.rule}</strong> {r.label}</td><td>{r.state === 'ran' ? 'Yes' : 'Skipped'}</td><td>{r.state === 'ran' ? r.leads : '—'}</td><td className="ct-muted">{r.baseline ?? result.skipped.find((s) => s.rule === r.rule)?.text ?? r.reason}</td></tr>)}</tbody>
        </table></div>
      </details>
    </section>
  );
}
