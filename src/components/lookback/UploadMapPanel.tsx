import React from 'react';
import { MAPPABLE_FIELDS, INSURER_PROFILES, applySavedMapping, mappingOf, mappingProblems, rulePlan, type FieldMatch, type ColumnMapping, type InsurerProfileId } from '../../lib/engine/columnMapping';
import { THRESHOLD_NOTE, type LabScanResult } from '../../lib/lookbackReport';
import { LabError, downloadSample, labJson, postJob, uploadFile, waitForJob, type JobView } from './labApi';
import { ProgressBar } from './ProgressBar';
import { usePracticeHidden } from '../../lib/practiceScreens';

// Step 1 and 2 of the six-month check: send the file (CSV or Excel), then
// confirm which column holds what. Rules that need a missing column are
// skipped, and the screen says so before anything runs.

export const UPLOAD_LIMIT_MB = 50;
type Inspect = { format: 'csv' | 'xlsx'; sheet_name: string | null; headers: string[]; rows: number; suggested: FieldMatch[] };

const HOW: Record<FieldMatch['how'], [string, string]> = {
  name: ['Exact name', 'is-ok'],
  synonym: ['Known synonym', 'is-ok'],
  similar: ['Similar name: please check', 'is-warn'],
  person: ['Chosen by a person', 'is-ok'],
  none: ['Not found', ''],
};

export function tooBigText(bytes: number): string {
  const mb = (bytes / 1048576).toFixed(0);
  return `This file is ${mb} MB. The most one upload can take is ${UPLOAD_LIMIT_MB} MB (about 200,000 claims as CSV). Split it into two files by date (for example January to March, then April to June) and check each one. Saving an Excel workbook as CSV, or removing columns we do not use, also makes it smaller.`;
}

export function UploadMapPanel({ onResult }: { onResult: (r: LabScanResult) => void }) {
  const practiceHidden = usePracticeHidden();
  const [insurer, setInsurer] = React.useState<InsurerProfileId>('liberty');
  const [stage, setStage] = React.useState<'idle' | 'sending' | 'reading' | 'mapping' | 'scanning'>('idle');
  const [pct, setPct] = React.useState(0);
  const [phase, setPhase] = React.useState('');
  const [error, setError] = React.useState('');
  const [note, setNote] = React.useState('');
  const [fileJob, setFileJob] = React.useState<JobView<Inspect> | null>(null);
  const [matches, setMatches] = React.useState<FieldMatch[]>([]);
  const [sampleBusy, setSampleBusy] = React.useState('');
  const cancel = React.useRef({ cancelled: false });
  React.useEffect(() => () => { cancel.current.cancelled = true; }, []);

  const inspect = fileJob?.result;
  const mapping: ColumnMapping = React.useMemo(() => mappingOf(matches), [matches]);
  const plan = React.useMemo(() => rulePlan(mapping), [mapping]);
  const problems = inspect ? mappingProblems(inspect.headers, mapping) : [];

  const loadSaved = async (headers: string[], base: FieldMatch[], who: InsurerProfileId) => {
    try {
      const saved = await labJson<{ mapping: ColumnMapping | null }>(`/api/lookback/mappings/${who}`);
      if (saved.mapping) { setMatches(applySavedMapping(headers, saved.mapping, base)); setNote(`Using the mapping saved for ${INSURER_PROFILES.find((p) => p.id === who)!.label}. Check it below.`); return; }
    } catch { /* fall back to the suggestions */ }
    setMatches(base);
    setNote('');
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setError(''); setNote(''); setFileJob(null); setMatches([]);
    if (!/\.(csv|txt|xlsx|xlsm)$/i.test(f.name)) { setError('Choose a CSV file (.csv) or an Excel workbook (.xlsx). Older .xls files: open in Excel and save as .xlsx or CSV.'); return; }
    if (f.size > UPLOAD_LIMIT_MB * 1048576) { setError(tooBigText(f.size)); return; }
    try {
      setStage('sending'); setPct(0); setPhase('Sending the file');
      const job = await uploadFile(f, (p) => setPct(Math.round(p * 0.4)));
      setStage('reading');
      const done = await waitForJob<Inspect>(job.id, (j) => { setPhase(j.phase); setPct(40 + Math.round(j.pct * 0.6)); }, cancel.current);
      setFileJob(done);
      setStage('mapping');
      await loadSaved(done.result!.headers, done.result!.suggested, insurer);
    } catch (err) {
      setStage('idle');
      setError((err as Error).message);
    }
  };

  const changeInsurer = (who: InsurerProfileId) => {
    setInsurer(who);
    if (inspect) void loadSaved(inspect.headers, inspect.suggested, who);
  };

  const setColumn = (column: string, header: string) => {
    setMatches((ms) => ms.map((m) => {
      if (m.column === column) return { ...m, header: header || null, how: header ? 'person' : 'none', score: header ? 1 : 0 };
      // One column feeds one field: choosing it here clears it elsewhere.
      if (header && m.header === header) return { ...m, header: null, how: 'none', score: 0 };
      return m;
    }));
  };

  const save = async () => {
    setError('');
    try {
      await labJson(`/api/lookback/mappings/${insurer}`, { method: 'PUT', body: JSON.stringify({ mapping }) });
      setNote(`Mapping saved for ${INSURER_PROFILES.find((p) => p.id === insurer)!.label}. Next time a file from them is uploaded, these choices are used first. Only column headings are saved, never claim data.`);
    } catch (err) { setError((err as Error).message); }
  };

  const run = async () => {
    if (!fileJob) return;
    setError(''); setStage('scanning'); setPct(0); setPhase('Starting');
    try {
      const job = await postJob<LabScanResult>(`/api/lookback/jobs/${fileJob.id}/scan`, { mapping, insurer });
      const done = await waitForJob<LabScanResult>(job.id, (j) => { setPhase(j.phase); setPct(j.pct); }, cancel.current);
      setStage('mapping');
      onResult(done.result!);
    } catch (err) {
      setStage('mapping');
      setError((err as Error).message + ((err as LabError).code === 'NOT_FOUND' ? '' : ''));
    }
  };

  const sample = async (claims: number, format: 'csv' | 'xlsx') => {
    setSampleBusy(`${claims}-${format}`); setError('');
    try { await downloadSample(claims, format); } catch (err) { setError((err as Error).message); } finally { setSampleBusy(''); }
  };

  const found = matches.filter((m) => m.header);
  const missing = matches.filter((m) => !m.header);
  const unused = inspect ? inspect.headers.filter((h) => !found.some((m) => m.header === h)) : [];
  const busy = stage === 'sending' || stage === 'reading' || stage === 'scanning';

  return (
    <section className="ct-lab-panel" aria-label="Upload and map columns" data-testid="lab-upload">
      <h2>Upload a six-month claims file</h2>
      <p className="ct-muted">CSV or Excel (.xlsx), up to {UPLOAD_LIMIT_MB} MB, which is about 200,000 claims. A six-month book of 100,000 claims takes about 10 seconds. The file is held in memory for 30 minutes at most and never stored.</p>
      <div className="ct-lab-row">
        <label>Insurer
          <select aria-label="Insurer" value={insurer} onChange={(e) => changeInsurer(e.target.value as InsurerProfileId)} disabled={busy}>
            {INSURER_PROFILES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="ct-lab-file">
          <span className="ct-lab-btn">Choose a file</span>
          <input type="file" accept=".csv,.txt,.xlsx,.xlsm" onChange={onFile} disabled={busy} data-testid="lab-file" aria-label="Choose a claims file" />
        </label>
      </div>
      {!practiceHidden && <details className="ct-lab-details">
        <summary>No file to hand? Download a synthetic six-month file</summary>
        <p className="ct-muted">Made-up claims with hidden patterns and innocent look-alikes. SYNTHETIC DATA, no real people.</p>
        <div className="ct-lab-row">
          {[5000, 20000, 50000, 100000].map((n) => <button key={n} type="button" className="ct-lab-btn is-quiet" disabled={!!sampleBusy} onClick={() => void sample(n, 'csv')}>{sampleBusy === `${n}-csv` ? 'Making…' : `${n.toLocaleString('en-ZA')} claims (CSV)`}</button>)}
          <button type="button" className="ct-lab-btn is-quiet" disabled={!!sampleBusy} onClick={() => void sample(20000, 'xlsx')}>{sampleBusy === '20000-xlsx' ? 'Making…' : '20,000 claims (Excel)'}</button>
        </div>
      </details>}
      {busy && <ProgressBar pct={pct} label={stage === 'sending' ? `Sending the file (${Math.round(pct / 0.4)}%)` : phase} />}
      {error && <p className="ct-lab-error" role="alert">{error}</p>}
      {note && <p className="ct-lab-note" role="status">{note}</p>}

      {inspect && (stage === 'mapping' || stage === 'scanning') && (
        <div className="ct-lab-map" data-testid="lab-mapping">
          <h3>Check the columns</h3>
          <p><strong>{fileJob!.file_name}</strong> · {inspect.format === 'xlsx' ? `Excel${inspect.sheet_name ? `, sheet "${inspect.sheet_name}"` : ''}` : 'CSV'} · {inspect.rows.toLocaleString('en-ZA')} claims · {inspect.headers.length} columns</p>
          <div className="ct-lab-cols">
            <div><h4>Found ({found.length})</h4><p className="ct-muted">{found.map((m) => m.label).join(', ') || 'None'}</p></div>
            <div><h4>Not found ({missing.length})</h4><p className="ct-muted">{missing.map((m) => m.label).join(', ') || 'None'}</p></div>
            <div><h4>Columns in the file we do not use ({unused.length})</h4><p className="ct-muted">{unused.join(', ') || 'None'}</p></div>
          </div>
          <div className="ct-table-wrap">
            <table className="ct-table ct-lab-maptable">
              <thead><tr><th scope="col">What we look for</th><th scope="col">Column in your file</th><th scope="col">How it was found</th></tr></thead>
              <tbody>
                {MAPPABLE_FIELDS.map((f) => {
                  const m = matches.find((x) => x.column === f.column)!;
                  return (
                    <tr key={f.column} data-field={f.column}>
                      <td><strong>{f.label}</strong>{f.hint && <span className="ct-muted"> · {f.hint}</span>}</td>
                      <td>
                        <select aria-label={`Column for ${f.label}`} value={m?.header ?? ''} onChange={(e) => setColumn(f.column, e.target.value)} disabled={stage === 'scanning'}>
                          <option value="">— not in this file —</option>
                          {inspect.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                        </select>
                      </td>
                      <td><span className={`ct-pill ${HOW[m?.how ?? 'none'][1]}`}>{HOW[m?.how ?? 'none'][0]}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <h3>Which rules will run</h3>
          <ul className="ct-lab-plan" data-testid="lab-plan">
            {plan.map((p) => <li key={p.rule} className={p.runs ? 'is-run' : 'is-skip'}><span aria-hidden="true">{p.runs ? '✓' : '–'}</span> {p.text}</li>)}
          </ul>
          <p className="ct-muted">A rule never guesses: if its column is missing it is skipped and the results say so. {THRESHOLD_NOTE}</p>
          {problems.length > 0 && <p className="ct-lab-error" role="alert">{problems.join(' ')}</p>}
          <div className="ct-lab-row">
            <button type="button" className="ct-lab-btn is-quiet" onClick={() => void save()} disabled={!mapping.claim_ref || stage === 'scanning'}>Save this mapping for {INSURER_PROFILES.find((p) => p.id === insurer)!.label}</button>
            <button type="button" className="ct-lab-btn" onClick={() => void run()} disabled={problems.length > 0 || stage === 'scanning'} data-testid="lab-run">Run the check</button>
          </div>
          {stage === 'scanning' && <ProgressBar pct={pct} label={phase} />}
        </div>
      )}
    </section>
  );
}
