import React from 'react';
import { CircleCheck, Loader2, TriangleAlert } from 'lucide-react';
import { authHeader, storedAuth } from '../../lib/auth/clientAuth';
import { getSession } from '../../lib/engine/tenantAccess';
import { decodeCsvBytes, isCsvName, readChosenFileBytes, describeReadFailure } from '../../lib/intake/readUpload';
import { friendlyMessage } from '../../lib/friendlyError';
import { QUEUE_ROLES, MAX_ROWS_TEXT, type QueueResult } from '../intake/AddToQueue';
import { intakeSaveMessage } from '../../lib/intake/intakeSaveMessage';
import { reloadClaimRouting, useClaimRouting } from '../../lib/routing/useClaimRouting';
import { ALL_FIELDS, assign, columnStatus, fieldLabel, guessMapping, hasClaimRef, overrideOf, previewCsv, templateCsv, type Mapping } from './importModel';

import { ROUTE_ORDER, ROUTE_WORDS } from './model';
import { RouteIcon } from './Status';
import { downloadText, sha256Of } from './api';
import { V2Link } from './bits';
import type { CanonicalColumn } from '../../lib/engine/claimsFileIngest';
import type { RoleId } from '../../lib/engine/types';
import type { NavRoute } from '../LayoutShell';

const IntakeView = React.lazy(() => import('../IntakeView').then((m) => ({ default: m.IntakeView })));

// Screen 04: upload, confirm mapping, read and check, triage results. The file goes to the same
// server route as before (/api/intake/store-file) with the mapping the person confirmed.

type Picked = { name: string; bytes: Uint8Array; sha: string; preview: { headers: string[]; rows: string[][] } | null };
const STEPS = ['Upload file', 'Confirm mapping', 'Read and check', 'Triage results'];

async function storeFile(p: Picked, mapping: Mapping | null): Promise<QueueResult> {
  const csv = isCsvName(p.name);
  const res = await fetch('/api/intake/store-file', {
    method: 'POST',
    headers: {
      'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/octet-stream', 'X-File-Name': encodeURIComponent(p.name), ...authHeader(),
      ...(mapping ? { 'X-Column-Mapping': encodeURIComponent(JSON.stringify(overrideOf(mapping))) } : {}),
    },
    body: (csv ? decodeCsvBytes(p.bytes) : p.bytes) as BodyInit,
  });
  const body = await res.json().catch(() => ({})) as { error?: unknown };
  if (!res.ok) throw new Error(res.status === 401 ? 'Sign in to add claims to your queue.' : typeof body.error === 'string' && body.error.length < 400 ? body.error : friendlyMessage(res.status, body));
  return body as QueueResult;
}

export function ImportScreen({ onNavigate }: { onNavigate: (r: string) => void }) {
  const [mode, setMode] = React.useState<'file' | 'connectors'>(() => (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'connectors' ? 'connectors' : 'file'));
  const [step, setStep] = React.useState(0);
  const [picked, setPicked] = React.useState<Picked | null>(null);
  const [mapping, setMapping] = React.useState<Mapping>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [result, setResult] = React.useState<QueueResult | null>(null);
  const [drag, setDrag] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  // Role from the signed-in account, or the sample-tenant session (same resolution as the old frame).
  const role = storedAuth()?.role ?? getSession()?.role ?? null;
  const allowed = !!role && QUEUE_ROLES.includes(role);
  const routing = useClaimRouting();

  const take = async (f: File) => {
    setError(''); setResult(null); setBusy(true);
    try {
      let bytes: Uint8Array;
      try { bytes = await readChosenFileBytes(f); } catch (e) { throw new Error('Could not read the file from this device. Pick it again. (' + describeReadFailure(e) + ')'); }
      if (!/\.(csv|xlsx|xlsm|pdf|png|jpe?g|webp|tiff?)$/i.test(f.name)) throw new Error(`${f.name} is not a file type ClaimTrace reads. Use CSV, Excel (.xlsx), PDF or a scan.`);
      const sha = await sha256Of(bytes.slice().buffer as ArrayBuffer);
      const preview = isCsvName(f.name) ? previewCsv(decodeCsvBytes(bytes)) : null;
      setPicked({ name: f.name, bytes, sha, preview });
      setMapping(preview ? guessMapping(preview.headers) : {});
      setStep(1);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const run = async () => {
    if (!picked) return;
    setBusy(true); setError(''); setStep(2);
    try {
      const r = await storeFile(picked, picked.preview ? mapping : null);
      setResult(r);
      if (r.stored > 0) window.dispatchEvent(new Event('claims-added'));
      await reloadClaimRouting();
      setStep(3);
    } catch (e) { setError((e as Error).message); setStep(1); }
    finally { setBusy(false); }
  };

  const skipped = (result?.rows ?? []).filter((r) => r.status === 'skipped');
  const msg = result ? intakeSaveMessage(result) : null;
  const activeRole = (role === 'insurer_admin' ? 'head_of_forensics' : (role ?? 'head_of_forensics')) as RoleId;
  return (
    <div className="v2-page v2-import" data-testid="v2-import">
      <header className="v2-page-head">
        <h1>Import claims</h1>
        <div className="v2-pills" role="tablist" aria-label="Import mode">
          <button type="button" role="tab" aria-selected={mode === 'file'} className={`v2-pill${mode === 'file' ? ' is-on' : ''}`} onClick={() => setMode('file')}>Upload file</button>
          <button type="button" role="tab" aria-selected={mode === 'connectors'} className={`v2-pill${mode === 'connectors' ? ' is-on' : ''}`} onClick={() => setMode('connectors')}>Connectors &amp; import log</button>
        </div>
      </header>
      {mode === 'connectors' ? (
        <React.Suspense fallback={<p role="status" className="v2-muted">Loading intake connectors…</p>}>
          <IntakeView onNavigate={(r: NavRoute) => onNavigate(r)} activeRole={activeRole} />
        </React.Suspense>
      ) : (<>
      <ol className="v2-stepper" aria-label="Import steps">
        {STEPS.map((s, i) => <li key={s} className={i === step ? 'is-on' : i < step ? 'is-done' : ''} aria-current={i === step ? 'step' : undefined}>{i + 1}. {s}</li>)}
      </ol>
      {!allowed && (
        <p role="alert" className="v2-note is-warn">{!role ? 'Sign in to add claims to your queue.' : `Your role (${role.replace(/_/g, ' ')}) cannot add claims. An administrator, claims manager or investigator can.`}</p>
      )}
      <div className="v2-import-grid">
        <section className="v2-card v2-pad" aria-labelledby="v2-file-h">
          <h2 id="v2-file-h">Your file</h2>
          <div className={`v2-drop${drag ? ' is-drag' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) void take(f); }}>
            <p>Drop a CSV, Excel (XLSX) or PDF claims file here</p>
            <button type="button" className="v2-link" onClick={() => inputRef.current?.click()} disabled={busy}>{picked ? 'Choose another file' : 'Choose a file'}</button>
            <input ref={inputRef} type="file" hidden accept=".csv,.xlsx,.xlsm,.pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff" onChange={(e) => { const f = e.target.files?.[0]; if (f) void take(f); e.target.value = ''; }} />
          </div>
          {picked && <>
            <p className="v2-file-name"><strong>{picked.name}</strong></p>
            <div className="v2-progress" role="progressbar" aria-label="Upload" aria-valuemin={0} aria-valuemax={100} aria-valuenow={step >= 3 ? 100 : step === 2 ? 70 : 35}><span style={{ width: `${step >= 3 ? 100 : step === 2 ? 70 : 35}%` }} /></div>
            <p className="v2-muted v2-small">{step >= 3 ? 'Read and checked.' : 'Read on this device. Nothing is stored until you confirm.'} The original is kept unchanged and fingerprinted (SHA-256): <code className="v2-code">{picked.sha.slice(7, 19)}…{picked.sha.slice(-6)}</code></p>
          </>}
          <p className="v2-muted v2-small">New to this? <button type="button" className="v2-link" onClick={() => downloadText('claimtrace-claims-template.csv', templateCsv())} data-testid="v2-import-template">Download the claims template (CSV)</button> — one row per claim, with its own Date of death column. Claim reference and amount are required, and a date of death in the future is not accepted.</p>
          <p className="v2-muted v2-small">One upload can add up to {MAX_ROWS_TEXT} claims. A claim already in your queue is not added twice.</p>
          <p className="v2-muted v2-small">For larger insurer books, use the bulk <V2Link href="/six-month-check" onNavigate={onNavigate}>6-Month Look-Back uploader</V2Link>.</p>
        </section>

        <section className="v2-card v2-pad" aria-labelledby="v2-map-h">
          {step <= 2 && <>
            <h2 id="v2-map-h">Confirm column mapping</h2>
            {!picked ? <p className="v2-muted">Choose a file first. You will check every column before anything runs.</p>
              : !picked.preview ? <p className="v2-muted">Excel, PDF and scanned files are read on the server. After you confirm, you will see exactly which columns were read and every row that was not added, with the reason.</p>
                : <MappingTable picked={picked} mapping={mapping} setMapping={setMapping} />}
            <p className="v2-note is-amber">Rows with a blank claim reference, or a date of death in the future, are rejected and listed in an exceptions log. Missing values are never guessed.</p>
            {error && <p role="alert" className="v2-error">{error}</p>}
            <div className="v2-btn-row v2-right">
              <button type="button" className="v2-btn v2-btn-ghost" onClick={() => { setPicked(null); setStep(0); setError(''); }} disabled={busy || !picked}>Back</button>
              <button type="button" className={`v2-btn ${allowed && !busy && picked && (picked.preview === null || hasClaimRef(mapping)) ? 'v2-btn-primary' : 'v2-btn-disabled'}`} onClick={() => void run()} disabled={!allowed || busy || !picked || (picked.preview !== null && !hasClaimRef(mapping))}>
                {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}Confirm and run checks
              </button>
            </div>
            {picked?.preview && !hasClaimRef(mapping) && <p className="v2-muted v2-small" role="status">Choose which column holds the claim reference to continue.</p>}
          </>}
          {step === 3 && result && <>
            <h2 id="v2-map-h">Triage results</h2>
            <p role="status" className={skipped.length ? 'v2-note is-amber' : 'v2-note is-green'} data-testid="v2-import-summary"><strong>{result.stored}</strong> claim{result.stored === 1 ? '' : 's'} added to your queue{skipped.length ? `, ${skipped.length} row${skipped.length === 1 ? '' : 's'} in the exceptions log below` : ''}.</p>
            {(result.consent_conflicts?.length ?? 0) > 0 && <p role="alert" className="v2-note is-warn" data-testid="v2-import-consent-conflicts">Consent facts for {result.consent_conflicts!.map((c) => c.policy_id).join(', ')} disagreed — between rows of the same policy, or with facts already on record. Those policies are marked in Consent review with both records side by side; a person with consent-review rights records which facts stand.</p>}
            {msg?.warning && <p role="alert" className="v2-note is-warn">{msg.warning}</p>}
            {routing.data && (
              <ul className="v2-mini-routes">
                {ROUTE_ORDER.map((l) => <li key={l} className={`is-${l}`}><RouteIcon light={l} size={18} /><span>{ROUTE_WORDS[l].word}</span><strong>{routing.data!.metrics.counts[l]}</strong></li>)}
              </ul>
            )}
            {routing.data && <p className="v2-muted v2-small">Counts for your whole queue, worked out by the server after this import.</p>}
            {skipped.length > 0 && (
              <details className="v2-details" open>
                <summary>Exceptions log ({skipped.length})</summary>
                <table className="v2-table"><thead><tr><th scope="col">Row</th><th scope="col">Claim ref</th><th scope="col">Why it was not added</th></tr></thead>
                  <tbody>{skipped.slice(0, 200).map((r, i) => <tr key={i}><td>{r.row ?? '-'}</td><td>{r.claim_ref || '(blank)'}</td><td>{r.reason}</td></tr>)}</tbody></table>
              </details>
            )}
            {(result.data_leads?.length ?? 0) > 0 && (
              <ul className="v2-mini-routes" data-testid="import-data-leads">
                {result.data_leads!.map((l) => (
                  <li key={`${l.id}-${l.detail}`} className={l.status === 'lead' ? 'is-amber' : undefined}>
                    <strong>{l.status === 'lead' ? 'Check the capture' : 'Checked'}:</strong> {l.detail} <span className="v2-muted v2-small">{l.innocent} {l.next_step}</span>
                  </li>
                ))}
              </ul>
            )}
            {(result.assessor_leads?.length ?? 0) > 0 && (
              <ul className="v2-mini-routes" data-testid="import-assessor-leads">
                {result.assessor_leads!.map((l) => (
                  <li key={`${l.id}-${l.detail}`} className={l.status === 'lead' ? 'is-amber' : undefined}>
                    <strong>{l.status === 'lead' ? 'Maker-checker lead' : 'Maker-checker'}:</strong> {l.detail} <span className="v2-muted v2-small">{l.innocent} {l.next_step}</span>
                  </li>
                ))}
              </ul>
            )}
            {result.columns_mapped && <p className="v2-muted v2-small">Columns read: {result.columns_mapped.map((c) => `${c.from} as ${fieldLabel(c.to as CanonicalColumn).toLowerCase()}`).join('; ')}.</p>}
            <div className="v2-btn-row v2-right">
              <button type="button" className="v2-btn v2-btn-ghost" onClick={() => { setPicked(null); setResult(null); setStep(0); }}>Import another file</button>
              <button type="button" className="v2-btn v2-btn-primary" onClick={() => onNavigate('/')}>Open Daily Triage</button>
            </div>
          </>}
        </section>
      </div>
      </>)}
    </div>
  );
}

function MappingTable({ picked, mapping, setMapping }: { picked: Picked; mapping: Mapping; setMapping: (m: Mapping) => void }) {
  const preview = picked.preview!;
  return (
    <table className="v2-table v2-map-table">
      <thead><tr><th scope="col">Your column</th><th scope="col">ClaimTrace field</th><th scope="col">Status</th></tr></thead>
      <tbody>
        {preview.headers.map((h) => {
          const st = columnStatus(mapping, h, preview);
          return (
            <tr key={h}>
              <td><code className="v2-code">{h}</code></td>
              <td>
                <select className="v2-select" value={mapping[h] ?? ''} aria-label={`ClaimTrace field for ${h}`} onChange={(e) => setMapping(assign(mapping, h, e.target.value as CanonicalColumn | ''))}>
                  <option value="">Not used</option>
                  {ALL_FIELDS.map((f) => <option key={f} value={f}>{fieldLabel(f)}</option>)}
                </select>
              </td>
              <td className={`v2-map-status is-${st}`}>{st === 'matched' ? <><CircleCheck size={16} aria-hidden="true" />Matched</> : st === 'check_date' ? <><TriangleAlert size={16} aria-hidden="true" />Check date format</> : 'Not used'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
