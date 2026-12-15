import React from 'react';
import { apiFetch, apiHeaders, formatZar } from '../utils/format';
import { storedAuth } from '../lib/auth/clientAuth';
import { getToken } from '../lib/engine/tenantAccess';
import type { RoleId } from '../lib/engine/types';
import { compareEvidenceSummaries, selectInvestigationSources, type SourceInvestigationReply } from '../lib/engine/sourceInvestigation';
import { readInvestigationSurface, type InvestigationPanel } from '../lib/engine/investigationSurface';
import { ShownIf } from '../lib/practiceScreens';

const titles: Record<InvestigationPanel, string> = { overview: 'Loaded claim sources', explanation: 'Explain recorded signals', comparison: 'Compare stored evidence summaries', relationships: 'Recorded source relationships', recovery: 'Linked recovery records' };
const session = () => { try { return JSON.stringify([storedAuth()?.token ?? '', getToken()]); } catch { return null; } };
const digest = (s: unknown) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
/** Signed-in request that keeps the server's own sentence (the shared helper replaces some with a generic line). */
async function readSources<T>(url: string, role: RoleId, options?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...apiHeaders(role) } }); }
  catch (e) { if ((e as Error)?.name === 'AbortError') throw e; throw Error('The ClaimTrace server could not be reached, so no sources were loaded. Check your connection and press the button again.'); }
  const body = await res.json().catch(() => ({})) as { error?: unknown };
  if (!res.ok) throw Error(typeof body.error === 'string' && body.error.trim() ? body.error
    : res.status === 401 ? 'You are signed out, so no sources were loaded. Sign in again, then press the button.'
    : `No sources were loaded: the server answered with status ${res.status} and no reason.`);
  return body as T;
}
/** Which part of the server's reply failed the screen's own check, in plain words. */
function replyProblem(e: unknown): string {
  const p = e as Error & { source?: string; reason?: string };
  // Reason only: nothing from a rejected reply (ids, titles) is echoed on screen.
  if (typeof p?.source === 'string' && typeof p.reason === 'string') return `a ${p.source.split(' ')[0]} record in the reply: ${p.reason}`;
  const m = String(p?.message ?? '');
  if (m === 'Invalid execution metadata') return 'the reply did not say which layout method ran';
  if (/surface|layout|panel/i.test(m)) return 'the panel layout in the reply is not one this screen allows';
  return 'the reply was for a different claim or request, or a safety flag in it was wrong';
}
function validate(value: SourceInvestigationReply, claimId: string, requestId: string, surfaceId: string) {
  if (value?.version !== 1 || value.claim_id !== claimId || value.request_id !== requestId || value.sources?.claim?.claim_id !== claimId || value.sources.synthetic_only !== true
    || value.sources.classification !== 'CURRENT_WORKSPACE_RECORDS_NOT_ORIGINAL_VERIFICATION' || !digest(value.scope_fingerprint) || !digest(value.snapshot_sha256) || value.release_authorised !== false || value.real_outcome_proven !== false
    || !['model', 'rules_only', 'fallback'].includes(value.execution?.mode) || !Array.isArray(value.sources.evidence) || value.sources.evidence.some(e => e.case_ref !== claimId) || !Array.isArray(value.sources.recovery) || value.sources.recovery.some(r => r.claim_ref !== claimId)) throw Error('Invalid source-bound response');
  if (typeof value.execution.provider !== 'string' || typeof value.execution.model !== 'string' || typeof value.execution.reason !== 'string') throw Error('Invalid execution metadata');
  readInvestigationSurface(value.layout_wire, surfaceId);
  // Validate/sanitise response values for rendering, not tenant authority. The
  // real scope decision remains on the server; this local sentinel is not data.
  const sources = selectInvestigationSources({ org_id: 'response-shape-validation', claims_preview: [value.sources.claim as never], evidence_items: value.sources.evidence.map(e => ({ ...e, org_id: 'response-shape-validation', original_stored: e.original_stored_recorded } as never)), recovery_cases: value.sources.recovery as never }, claimId);
  return { ...value, sources };
}
export function ClaimSourceInvestigation(props: { claimId: string; role: RoleId; request?: typeof apiFetch }) {
  return <ScopedClaimSourceInvestigation key={JSON.stringify([props.claimId, props.role])} {...props}/>;
}
function ScopedClaimSourceInvestigation({ claimId, role, request = readSources }: { claimId: string; role: RoleId; request?: typeof apiFetch }) {
  const surfaceId = 'ct-investigation-' + React.useId().replace(/[^A-Za-z0-9_-]/g, '');
  const [question, setQuestion] = React.useState('');
  const [reply, setReply] = React.useState<SourceInvestigationReply | null>(null);
  const [busy, setBusy] = React.useState(false), [error, setError] = React.useState(''), [invalidated, setInvalidated] = React.useState(false);
  const [showAll, setShowAll] = React.useState(false), [left, setLeft] = React.useState(''), [right, setRight] = React.useState('');
  const initialSession = React.useRef(session()), sequence = React.useRef(0), controller = React.useRef<AbortController | null>(null), alive = React.useRef(false);
  React.useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; sequence.current++; controller.current?.abort(); }; }, []);
  React.useEffect(() => {
    const invalidate = () => { sequence.current++; controller.current?.abort(); setReply(null); setBusy(false); setQuestion(''); setLeft(''); setRight(''); setInvalidated(true); };
    const check = () => { if (session() === null || session() !== initialSession.current) invalidate(); };
    const events = ['ct-session', 'claimtrace-auth-changed', 'workspace-changed'];
    events.forEach(e => window.addEventListener(e, invalidate)); window.addEventListener('storage', check); window.addEventListener('focus', check);
    return () => { events.forEach(e => window.removeEventListener(e, invalidate)); window.removeEventListener('storage', check); window.removeEventListener('focus', check); };
  }, []);
  async function load(event: React.FormEvent) {
    event.preventDefault();
    if (busy || invalidated || session() === null || session() !== initialSession.current) { setReply(null); setInvalidated(true); return; }
    const seq = ++sequence.current, requestId = 'read-' + seq, abort = new AbortController(); controller.current?.abort(); controller.current = abort;
    const current = () => alive.current && sequence.current === seq && !abort.signal.aborted && session() !== null && session() === initialSession.current;
    setReply(null); setError(''); setBusy(true); setLeft(''); setRight(''); setShowAll(false);
    try {
      const result = await request<SourceInvestigationReply>(`/api/claims/${encodeURIComponent(claimId)}/investigation-surface`, role, { method: 'POST', signal: abort.signal, cache: 'no-store', body: JSON.stringify({ question, request_id: requestId, surface_id: surfaceId }) });
      if (!current()) return;
      try { setReply(validate(result, claimId, requestId, surfaceId)); }
      catch (e) { if (current()) setError(`The sources for ${claimId} could not be loaded because the server's reply failed this screen's check (${replyProblem(e)}). Nothing from that reply is shown.`); }
    } catch (e) {
      // The server's own sentence, which names the source that failed and why.
      if (current()) setError(`The sources for ${claimId} could not be loaded. ${String((e as Error)?.message || 'No reason was given.')}`);
    }
    finally { if (current()) setBusy(false); }
  }
  const scopeCurrent = session() !== null && session() === initialSession.current;
  const visible = scopeCurrent && !invalidated ? reply : null;
  const panels = visible ? (showAll ? ['overview', 'explanation', 'comparison', 'relationships', 'recovery'] as InvestigationPanel[] : readInvestigationSurface(visible.layout_wire, surfaceId)) : [];
  let comparison: ReturnType<typeof compareEvidenceSummaries> | null = null;
  if (visible && left && right && left !== right) comparison = compareEvidenceSummaries(visible.sources, left, right);
  const sourceSelect = (label: string, value: string, set: (v: string) => void) => <label>{label}<select aria-label={label} value={value} onChange={e => set(e.target.value)}><option value="">Choose a loaded record</option>{visible?.sources.evidence.map(e => <option key={e.evidence_id} value={e.evidence_id}>{e.evidence_id} · {e.title}</option>)}</select></label>;
  return <section className="ct-source-investigation" aria-label="Source-connected claim investigation">
    <div className="ct-source-header"><h3>Sources for {claimId}</h3><p>Read-only. Decisions and approvals stay separate.</p></div>
    <p className="ct-source-safety" role="note">Records from your workspace. AI may only arrange the panels; it cannot add facts, reject claims, approve payments or release evidence. Stored summaries are not independently checked originals.</p>
    {!scopeCurrent || invalidated ? <p role="alert">Session or workspace changed. Reload this claim page before loading any source data.</p> : <form onSubmit={event => void load(event)}><label>What should this investigation view focus on?<input maxLength={600} value={question} onChange={e => setQuestion(e.target.value)} placeholder="Explain the signals, compare summaries and show recovery records"/></label><button type="submit" disabled={busy || !claimId}>{busy ? 'Reading current sources…' : 'Load sources and assemble view'}</button></form>}
    <p className="ct-source-note">Your question stays in ClaimTrace. Only category labels and source counts reach the layout model, and nothing is saved.</p>
    {error && <p role="alert">{error}</p>}
    {visible && <><div role="status" className="ct-source-execution"><strong>{visible.execution.mode === 'model' ? 'Model-selected layout' : visible.execution.mode === 'fallback' ? 'Rules-only fallback — not an AI result' : 'Rules-only — no AI call'}</strong><p>{visible.execution.provider} · {visible.execution.model}</p><p>{visible.execution.reason}</p></div>
      <button type="button" onClick={() => setShowAll(true)}>Show every source panel</button>
      <div className="ct-source-grid">{panels.map(panel => <article data-source-panel={panel} key={panel}><h4>{titles[panel]}</h4>
        {panel === 'overview' && <><dl><dt>Source claim and policy</dt><dd>{visible.sources.claim.claim_id} → {visible.sources.claim.policy_ref || 'policy not recorded'}</dd><dt>Recorded status / submitted</dt><dd>{visible.sources.claim.status} · {visible.sources.claim.submitted_at}</dd><dt>Coverage</dt><dd>{visible.sources.evidence.length} exact-claim evidence record(s); {visible.sources.recovery.length} exact-claim recovery record(s). Policy-only and other-org evidence are not joined.</dd></dl><p>Record coverage is not complete original-document coverage or the full claim timeline.</p><code>Snapshot SHA-256: {visible.snapshot_sha256}</code></>}
        {panel === 'explanation' && <><p><strong>Source: {claimId}, field avs_r_status.</strong> Recorded value: {visible.sources.claim.avs_r_status}. A match, mismatch or unknown does not itself decide payment or establish wrongdoing.</p><p>Calibrated confidence: not established. Innocent alternatives and original-source corroboration still need human review.</p>{visible.sources.evidence.length === 0 ? <p>No exact-claim evidence records are loaded. Missing evidence is unknown, not a clean result.</p> : visible.sources.evidence.map(e => <details key={e.evidence_id}><summary>{e.evidence_id} · {e.title}</summary><p>{e.content_summary}</p><p>Recorded class: {e.evidence_tag}; source adapter: {e.source_adapter}. These are recorded labels, not a fresh verification.</p><code>Recorded content hash: {e.sha256_content || 'not recorded'}</code><p>Original stored flag: {e.original_stored_recorded ? 'recorded yes; original bytes not fetched here' : 'not established'}.</p></details>)}</>}
        {panel === 'comparison' && <><p>Choose two loaded evidence summaries. Highlighted differences are text differences in stored summaries—not original-document, identity, date or amount verification.</p><div className="ct-summary-pair">{sourceSelect('Summary A', left, setLeft)}{sourceSelect('Summary B', right, setRight)}</div>{left && right && left === right && <p role="alert">Choose two different evidence records.</p>}{!comparison && <p>Comparison has not run. Two different loaded records are required.</p>}{comparison && <><p>Sources: {comparison.left.evidence_id} ↔ {comparison.right.evidence_id}. No calibrated semantic or authenticity conclusion.</p><div className="ct-summary-pair"><strong>{comparison.left.evidence_id}</strong><strong>{comparison.right.evidence_id}</strong>{comparison.rows.map(row => <React.Fragment key={row.line}><pre data-different={row.different}>{row.line}: {row.left ?? '[no stored line]'}</pre><pre data-different={row.different}>{row.line}: {row.right ?? '[no stored line]'}</pre></React.Fragment>)}</div></>}</>}
        {panel === 'relationships' && <><p>These are explicit source-record links, not inferred personal, beneficiary, bank-ownership or culpability relationships.</p><ul>{visible.sources.claim.policy_ref ? <li>{claimId} → {visible.sources.claim.policy_ref}: recorded policy_ref on the claim</li> : <li>{claimId}: no policy reference is recorded on this claim</li>}{visible.sources.evidence.map(e => <li key={e.evidence_id}>{claimId} → {e.evidence_id}: exact recorded evidence case_ref</li>)}{visible.sources.recovery.map(r => <li key={r.case_id}>{claimId} → {r.case_id}: exact recorded recovery claim_ref</li>)}</ul><a href="/network">Open full relationship workbench</a></>}
        {panel === 'recovery' && <><p>Actual cash recovered, legally recoverable value and incremental prevention: not established by these records. No aggregate or recognition is calculated.</p>{visible.sources.recovery.length === 0 ? <p>No exact-claim recovery record is loaded.</p> : visible.sources.recovery.map(r => <dl key={r.case_id}><dt>Source recovery record</dt><dd>{r.case_id} · {r.status}</dd><dt>Original payout field — legacy sample ZAR convention</dt><dd>{formatZar(r.original_payout)} · {r.payout_date}. Not recovered bank cash or an accepted loss classification.</dd></dl>)}<a href="/recovery">Open recovery desk</a> · <a href="/bank-reconciliation">Open reconciliation</a></>}
      </article>)}</div><footer><a href="/vault">Evidence vault</a> · <ShownIf route="/document-intelligence"><a href="/document-intelligence">Document intelligence</a> · </ShownIf><a href="/address-verification">Physical address / maps</a> · <a href="/sim-rica">RICA / SIM</a> · <a href="/ai-agents">Existing AI agents</a><p>This is not a canonical released report, authenticated original, verified financial record or court package.</p></footer></>}
  </section>;
}
