import { InfoNote } from './Note';
import React from 'react';
import { authHeader } from '../lib/auth/clientAuth';
import type { SixMonthReview } from '../lib/engine/sixMonthReview';
import { friendlyMessage, safeErrorText } from '../lib/friendlyError';
import { useDataMode } from '../lib/uiSettings';

type Job = { id: string; state: string; expected_bytes: number; received_bytes: number; next_chunk: number; error?: string; result_sha256?: string };
let retainedSessionAudit: { job: Job | null; id: string; message: string } | null = null;
async function api(path: string, init: RequestInit = {}) {
  const response = await fetch('/api/historical-audits' + path, { ...init, headers: { ...authHeader(), ...init.headers } });
  if (!response.ok) { const result = await response.json().catch(() => ({})); throw Error(friendlyMessage(response.status, result, 'The upload did not finish. No result is claimed.')); }
  return response;
}
export function HistoricalAuditUpload({ onResult }: { onResult(result: any): void }) {
  // Insurer data: the server takes the organisation's own file (server/historicalAuditJobs.ts), so the sample-only wording does not apply.
  const own = useDataMode() === 'insurer';
  const [file, setFile] = React.useState<File | null>(null);
  const [job, setJob] = React.useState<Job | null>(() => retainedSessionAudit?.job ?? null);
  const [id, setId] = React.useState(() => retainedSessionAudit?.id ?? '');
  const [consent, setConsent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [message, setMessage] = React.useState(() => retainedSessionAudit?.message ?? '');
  const key = React.useRef(crypto.randomUUID());
  const lock = React.useRef(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (timer.current) clearTimeout(timer.current); }; }, []);
  async function task(run: () => Promise<void>) {
    if (lock.current) return; lock.current = true; setBusy(true); setError('');
    try { await run(); } catch (cause) { setError(safeErrorText(cause, 'Audit unavailable.')); } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function refresh(jobId: string) {
    const saved: Job = await (await api(`/jobs/${encodeURIComponent(jobId)}`)).json();
    if (!mounted.current) return;
    const runningMsg = `${saved.state}: ${saved.received_bytes.toLocaleString()} / ${saved.expected_bytes.toLocaleString()} source bytes saved.`;
    setJob(saved); setId(saved.id); setMessage(runningMsg);
    if (saved.state === 'completed') {
      const result = await (await api(`/jobs/${encodeURIComponent(jobId)}/result`)).json();
      const doneMsg = `Audit completed. ${result.ingest_report.rows_used.toLocaleString()} source rows analysed; no verified money booked.`;
      retainedSessionAudit = { job: saved, id: saved.id, message: doneMsg };
      setMessage(doneMsg);
      onResult(result);
    } else if (saved.state === 'running') {
      timer.current = setTimeout(() => { void refresh(jobId).catch(cause => setError(String(cause))); }, 750);
    } else if (saved.error) setError(saved.error);
  }
  async function upload() {
    if (!file) return;
    await task(async () => {
      const format = /\.xlsx$/i.test(file.name) ? 'xlsx' : /\.json$/i.test(file.name) ? 'json' : /\.csv$/i.test(file.name) ? 'csv' : '';
      if (!format || file.size < 1 || file.size > 250 * 1024 * 1024) throw Error('Choose CSV, flat JSON or XLSX up to 250 MiB. Evaluation limit: 150,000 source rows.');
      let current: Job;
      if (id) current = await (await api(`/jobs/${encodeURIComponent(id)}`)).json();
      else current = await (await api('/jobs', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': key.current }, body: JSON.stringify({ file_name: file.name, source_bytes: file.size, format, synthetic_only: true }) })).json();
      setJob(current); setId(current.id);
      if (current.expected_bytes !== file.size) throw Error('Selected file size differs from saved source. Start a new job, never replace an existing upload.');
      // Replay earlier chunks too: a different same-size file must not silently
      // append a suffix to a saved source. Server hashes bind every byte chunk.
      const size = 2 * 1024 * 1024;
      for (let index = 0; index * size < file.size; index++) {
        const chunk = file.slice(index * size, Math.min((index + 1) * size, file.size));
        current = await (await api(`/jobs/${current.id}/chunks/${index}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: chunk })).json();
        setJob(current); setMessage(`Saved ${current.received_bytes.toLocaleString()} / ${file.size.toLocaleString()} source bytes.`);
      }
      await api(`/jobs/${current.id}/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      await refresh(current.id);
    });
  }
  async function download(format: 'pdf' | 'xlsx' | 'source') {
    await task(async () => {
      const response = await api(`/jobs/${encodeURIComponent(id)}/${format === 'source' ? 'source' : 'export/' + format}`);
      const blob = await response.blob(); const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = `historical-audit-${id}.${format === 'source' ? 'bin' : format}`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(format === 'source' ? 'Original uploaded source downloaded.' : `Server-generated ${format.toUpperCase()} review pack. SHA-256: ${response.headers.get('X-Content-SHA256')}. Not Finance signed.`);
    });
  }
  return <section className="network-box" aria-label="Resumable historical audit">
    <h3>Large files <InfoNote title="About large-file audits"><p>CSV, XLSX or flat JSON, up to 250 MiB or 150,000 rows. The file uploads in 2 MiB pieces and can resume. A background worker checks the whole file, including matches across pieces. No AI model reads it.</p><p>The original file and results are kept on the server. Nothing here is a verified finding, a claims decision, a Finance sign-off or recovered cash.</p></InfoNote></h3>
    <p className="network-muted">{own ? 'For 6–12 months of your own claims; it can pause and resume.' : 'For 6–12 months of claims. Fictional data only; it can pause and resume.'}</p>
    <label>{own ? 'Historical claims file' : 'Synthetic historical source'}<input aria-label={own ? 'Historical claims file' : 'Synthetic historical source'} type="file" accept=".csv,.xlsx,.json" disabled={busy || job?.state === 'running'} onChange={event => { setFile(event.target.files?.[0] || null); setError(''); }}/></label>
    <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}/> {own ? 'I confirm this file holds my organisation’s claims and understand that saved candidates are not proven outcomes.' : 'I confirm this is fictional test data and understand that saved candidates are not proven outcomes.'}</label>
    <div className="network-controls"><button type="button" disabled={busy || !file || !consent || job?.state === 'running'} onClick={() => void upload()}>Upload or resume audit</button>
      <button type="button" disabled={busy || job?.state === 'running'} onClick={() => { retainedSessionAudit = null; key.current = crypto.randomUUID(); setId(''); setJob(null); setMessage('New audit selected. Earlier saved jobs remain unchanged.'); }}>Start another audit</button></div>
    <label>Saved historical audit ID<input aria-label="Saved historical audit ID" value={id} disabled={busy || job?.state === 'running'} onChange={event => setId(event.target.value)}/></label>
    <button type="button" disabled={busy || !id} onClick={() => void task(async () => { await refresh(id); })}>Reload saved historical audit</button>
    {job?.state === 'completed' && <div className="network-controls"><button type="button" disabled={busy} onClick={() => void download('pdf')}>Download server PDF review pack</button><button type="button" disabled={busy} onClick={() => void download('xlsx')}>Download server Excel review pack</button><button type="button" disabled={busy} onClick={() => void download('source')}>Download original audit source</button></div>}
    <p role="status">{message}</p>{error && <p role="alert">{error}</p>}
  </section>;
}
export type HistoricalAuditReview = SixMonthReview;
