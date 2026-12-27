import React from 'react';
import type { NavRoute } from '../routes';
import type { ValueEvidenceReview } from '../lib/engine/valueEvidence';
import { investigationSurfaceMessage, readInvestigationSurface, planInvestigationPanels, type InvestigationPanel } from '../lib/engine/investigationSurface';
import { formatZar } from '../utils/format';
import { fromRandInput } from '../lib/money';

const LABELS: Record<InvestigationPanel, string> = { overview: 'Investigation workspace', explanation: 'Why this entry needs review', comparison: 'Document comparison', relationships: 'Entity relationship explorer', recovery: 'Recovery desk' };
/** Only the host's selected, server-read sample dossier supplies data. Layout
 * input cannot select a case, supply facts, hide the trust banner or run actions. */
export function InvestigationSurface({ dossier, onNavigate }: { dossier: ValueEvidenceReview; onNavigate: (route: NavRoute) => void }) {
  const surfaceId = 'ct-investigation-' + React.useId().replace(/[^A-Za-z0-9_-]/g, '');
  const [question, setQuestion] = React.useState('');
  const [wire, setWire] = React.useState(() => investigationSurfaceMessage(surfaceId, planInvestigationPanels('')));
  const [error, setError] = React.useState('');
  let panels: InvestigationPanel[] = [];
  try { panels = readInvestigationSurface(wire, surfaceId); } catch { /* Host banner and error survive a refused layout. */ }
  const e = dossier.source.entry;
  const go = (route: NavRoute, label: string) => <button type="button" className="ve-link" onClick={() => onNavigate(route)}>{label} →</button>;
  function assemble(event: React.FormEvent) {
    event.preventDefault();
    try { setWire(investigationSurfaceMessage(surfaceId, planInvestigationPanels(question))); setError(''); }
    catch { setError('Layout refused. Keep the request within 600 characters; the existing tools remain available.'); }
  }
  return <section className="ve-panel ct-investigation" aria-label="Investigation workspace">
    <p className="ve-eyebrow">Read-only view</p>
    <h2>Assemble this investigation view</h2>
    <p><strong>{e.case_ref}</strong> · selected sample entry {e.entry_id}. Local layout planner, not a live AI connection. Requests stay in this component and are not saved or sent to a model.</p>
    {go('/claims', 'Open source-connected claim investigation')}
    <div className="ve-truth" role="note">Sample metadata only. Confidence is not established. No original-document comparison, verified relationship, recovered cash, lawful claim decision or release authority is inferred. AI cannot reject claims or authorise payments.</div>
    <form onSubmit={assemble} className="ct-layout-request"><label>What would you like to inspect?<input value={question} maxLength={600} onChange={ev => setQuestion(ev.target.value)} placeholder="Explain the flag, compare documents and inspect recovery" /></label><button type="submit" className="ve-primary">Assemble view</button></form>
    <div className="ve-tools" role="group" aria-label="Investigation layout presets">{(['explanation', 'comparison', 'relationships', 'recovery'] as const).map(p => <button type="button" className="ve-link" key={p} onClick={() => { setQuestion(''); setWire(investigationSurfaceMessage(surfaceId, ['overview', p])); setError(''); }}>{LABELS[p]}</button>)}<button type="button" className="ve-link" onClick={() => { setQuestion(''); setWire(investigationSurfaceMessage(surfaceId, planInvestigationPanels(''))); }}>Show all panels</button></div>
    {(error || panels.length === 0) && <p role="alert">{error || 'The layout was refused. No generated action was executed.'}</p>}
    <div className="ct-investigation-grid">{panels.map(p => <article className="ct-investigation-card" key={p} data-panel={p}><h3>{LABELS[p]}</h3>
      {p === 'overview' && <><p>{e.description}</p><p>Recorded event: {e.event_type} · {e.event_date}. This is one ledger event, not the complete claim timeline.</p><p>{dossier.related_case_evidence.length} related case metadata record(s); original contents are not loaded here.</p>{go('/case-workspace', 'Open full case workspace')}{go('/ai-agents', 'Open existing AI agents')}{go('/needs-ok', 'Open human review')}</>}
      {p === 'explanation' && <><p>{dossier.source.evaluation.why_not_counted || dossier.source.evaluation.language_label}</p><dl><dt>What supports this panel?</dt><dd>Selected ledger entry {e.entry_id}; recorded flags and sample rule calculation, not a fraud finding.</dd><dt>Confidence / benign alternatives</dt><dd>No calibrated confidence or reviewed benign explanation is supplied by this entry. Check originals and contradictory material before drawing a conclusion.</dd></dl>{go('/finding-reviews', 'Review sourced findings')}</>}
      {p === 'comparison' && <><div className="ct-document-pair"><div><h4>Original document A</h4><p>Not selected or loaded. No extracted identity, date or amount is invented.</p></div><div><h4>Original document B</h4><p>Not selected or loaded. No discrepancy is claimed without both sources and locations.</p></div></div><p>Use the existing document workbench for original-linked extraction and review. This surface does not yet perform document diffs.</p>{go('/document-intelligence', 'Open document intelligence')}{go('/document-forensics', 'Open document forensics')}</>}
      {p === 'relationships' && <><p>Shared case metadata is not evidence of a personal, bank-account or beneficiary relationship. No graph edge is fabricated here.</p>{dossier.related_case_evidence.length > 0 && <ul>{dossier.related_case_evidence.map(item => <li key={item.evidence_id}>{item.evidence_id} · {item.title} · {item.source_adapter} · metadata only</li>)}</ul>}{go('/network', 'Open existing relationship graph')}{go('/address-verification', 'Open maps and physical-address checks')}{go('/sim-rica', 'Open RICA and SIM checks')}</>}
      {p === 'recovery' && <><dl><dt>Recorded amount at stake</dt><dd>{formatZar(fromRandInput(e.amount_at_stake))} · not actual recovered cash</dd><dt>Actual recovered / protected value</dt><dd>Not established from this sample metadata</dd><dt>Bank and authority checks</dt><dd>Recorded flags are not authenticated bank evidence, Finance approval or a release receipt.</dd></dl><p>Keep suspected loss, legally recoverable principal, demands, receipts, bank cash, prevention and net corrections/costs separate.</p>{go('/recovery', 'Open existing recovery desk')}{go('/bank-reconciliation', 'Open independent reconciliation')}</>}
    </article>)}</div>
    <details><summary>Inspect the layout message</summary><p>Application-owned constrained receiver; not the upstream React renderer or a general layout-protocol implementation. No actions, functions, URLs, HTML, data bindings or outbound data model.</p><pre>{wire}</pre></details>
  </section>;
}
