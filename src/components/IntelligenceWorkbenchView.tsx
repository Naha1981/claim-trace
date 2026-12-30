import React from 'react';
import { authHeader } from '../lib/auth/clientAuth';
import type { NavRoute } from '../routes';
import type { RoleId } from '../lib/engine/types';

/**
 * ClaimTrace Intelligence Workbench (Phase 1 — Lumen pilot).
 *
 * Conversational analytics over the authorised synthetic demo dataset,
 * executed in-process by the ClaimTrace server (server/lumenEngine.ts)
 * behind the /api/lumen routes, which enforce RBAC, tenant isolation and
 * audit logging. No second service is involved. Read-only: this page cannot change claims, evidence,
 * classifications or money. Every answer shows the generated SQL, the
 * dataset stamp and an explanation labelled Confirmed / Assumption /
 * Not found. Financial measures are never combined into one figure.
 */

type AskResult = {
  unsupported?: boolean;
  intent?: string;
  title?: string;
  sql?: string | null;
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
  row_count?: number;
  truncated?: boolean;
  chart?: { type?: string; title?: string } | null;
  explanation_level?: string;
  explanation?: string;
  supported_questions?: string[];
  dataset?: string;
  snapshot_id?: string;
  snapshot_fingerprint?: string;
  data_months?: string;
  engine?: string;
};

type PromptGroups = Array<{ name: string; questions: string[] }>;

const FALLBACK_PROMPTS: PromptGroups = [
  { name: 'Banking intelligence', questions: ['Which banking references are shared across different insured persons?'] },
  { name: 'Provider intelligence', questions: ['Which providers appear most frequently in review leads?'] },
  { name: 'Claims intelligence', questions: ['Compare the number of Red and Amber claims over the past six months.', 'Which claims have multiple independent review leads?'] },
  { name: 'Document intelligence', questions: ['What are the most common qualification checks producing findings?', 'Which document types are most frequently missing?'] },
  { name: 'Financial intelligence', questions: ['What potential exposure has been identified?', 'What cash has actually been recovered?'] },
  { name: 'Operational intelligence', questions: ['What is awaiting human review?'] },
];

const SERIES_COLOURS = ['#1F6B47', '#B3121B', '#8A5200', '#127A3A', '#1D4ED8', '#6B7280'];

function fmtCell(column: string, value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (Array.isArray(value)) return value.map((v) => String(v)).join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number' && column.endsWith('_cents')) {
    return `R ${(value / 100).toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`;
  }
  return String(value);
}

function shortLabel(value: unknown): string {
  const s = String(value ?? '');
  return s.length > 16 ? `${s.slice(0, 15)}…` : s;
}

/** Genuine data-driven chart: bars/lines are drawn from the returned rows only. */
function ResultChart({ result }: { result: AskResult }) {
  const rows = result.rows ?? [];
  const columns = result.columns ?? [];
  if (rows.length === 0 || columns.length < 2) return null;
  const numericCols = columns.filter((c) => rows.some((r) => typeof r[c] === 'number'));
  if (numericCols.length === 0) return null;
  const xCol = columns.find((c) => !numericCols.includes(c)) ?? columns[0];
  const series = numericCols.slice(0, 6);
  const W = 720;
  const H = 300;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 44;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  let maxY = 0;
  for (const r of rows) for (const s of series) {
    const v = r[s];
    if (typeof v === 'number' && v > maxY) maxY = v;
  }
  if (maxY <= 0) return null;
  const y = (v: number) => padT + plotH - (v / maxY) * plotH;
  const isLine = result.chart?.type === 'line';
  const n = rows.length;
  const x = (i: number) => padL + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const grid = [0.25, 0.5, 0.75, 1].map((f) => (
    <g key={f}>
      <line x1={padL} x2={W - padR} y1={padT + plotH - f * plotH} y2={padT + plotH - f * plotH} stroke="#E5E7EB" strokeWidth="1" />
      <text x={padL - 8} y={padT + plotH - f * plotH + 4} textAnchor="end" fontSize="11" fill="#6B7280">{Math.round(maxY * f).toLocaleString('en-ZA')}</text>
    </g>
  ));
  return (
    <figure className="mt-4">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="auto" role="img" aria-label={`Chart of ${result.title ?? 'results'}`} style={{ maxWidth: 760 }}>
        {grid}
        {!isLine && series.map((s, si) => {
          const groupW = plotW / Math.max(n, 1);
          const barW = Math.max(2, (groupW * 0.72) / series.length);
          return rows.map((r, i) => {
            const v = r[s];
            if (typeof v !== 'number') return null;
            const bx = padL + i * groupW + groupW * 0.14 + si * barW;
            return <rect key={`${s}-${i}`} x={bx} y={y(v)} width={barW} height={Math.max(0, padT + plotH - y(v))} fill={SERIES_COLOURS[si % SERIES_COLOURS.length]}><title>{`${fmtCell(xCol, r[xCol])} · ${s}: ${fmtCell(s, v)}`}</title></rect>;
          });
        })}
        {isLine && series.map((s, si) => {
          const points = rows.map((r, i) => (typeof r[s] === 'number' ? `${x(i)},${y(r[s] as number)}` : null)).filter(Boolean).join(' ');
          return (
            <g key={s}>
              <polyline points={points} fill="none" stroke={SERIES_COLOURS[si % SERIES_COLOURS.length]} strokeWidth="2.5" />
              {rows.map((r, i) => (typeof r[s] === 'number'
                ? <circle key={i} cx={x(i)} cy={y(r[s] as number)} r="3.5" fill={SERIES_COLOURS[si % SERIES_COLOURS.length]}><title>{`${fmtCell(xCol, r[xCol])} · ${s}: ${fmtCell(s, r[s])}`}</title></circle>
                : null))}
            </g>
          );
        })}
        {rows.map((r, i) => (
          <text key={`x-${i}`} x={isLine ? x(i) : padL + (i + 0.5) * (plotW / Math.max(n, 1))} y={H - padB + 18} textAnchor="middle" fontSize="11" fill="#374151">{shortLabel(r[xCol])}</text>
        ))}
        <line x1={padL} x2={W - padR} y1={padT + plotH} y2={padT + plotH} stroke="#9CA3AF" strokeWidth="1" />
      </svg>
      {series.length > 1 && (
        <figcaption className="v2-muted v2-small" style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {series.map((s, si) => (
            <span key={s}><span aria-hidden="true" style={{ display: 'inline-block', width: 10, height: 10, background: SERIES_COLOURS[si % SERIES_COLOURS.length], marginRight: 5 }} />{s.replace(/_/g, ' ')}</span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

function levelStyle(level?: string): React.CSSProperties {
  if (level === 'Confirmed') return { background: '#127A3A', color: '#fff' };
  if (level === 'Assumption') return { background: '#FFB000', color: '#1F2937' };
  return { background: '#6B7280', color: '#fff' };
}

export function IntelligenceWorkbenchView({ activeRole, navigate }: { activeRole?: RoleId; navigate?: (route: NavRoute) => void }) {
  const [question, setQuestion] = React.useState('');
  const [state, setState] = React.useState<'checking' | 'ready' | 'unavailable' | 'denied'>('checking');
  const [notice, setNotice] = React.useState('');
  const [prompts, setPrompts] = React.useState<PromptGroups>(FALLBACK_PROMPTS);
  const [running, setRunning] = React.useState(false);
  const [error, setError] = React.useState('');
  const [result, setResult] = React.useState<AskResult | null>(null);

  React.useEffect(() => {
    let live = true;
    (async () => {
      try {
        const statusRes = await fetch('/api/lumen/status', { headers: { ...authHeader() } });
        const status = await statusRes.json().catch(() => ({}));
        if (!live) return;
        if (statusRes.status === 403) { setState('denied'); setNotice(status.error ?? 'Your role cannot use portfolio analytics.'); return; }
        if (!status.enabled) { setState('unavailable'); setNotice(status.error ?? 'The Intelligence Workbench is unavailable on this server. The rest of ClaimTrace is unaffected.'); return; }
        setState('ready');
        try {
          const pRes = await fetch('/api/lumen/prompts', { method: 'POST', headers: { ...authHeader(), 'content-type': 'application/json' }, body: '{}' });
          if (pRes.ok) {
            const body = await pRes.json();
            if (live && Array.isArray(body.groups) && body.groups.length > 0) setPrompts(body.groups);
          }
        } catch { /* built-in prompt library stays */ }
      } catch {
        if (live) { setState('unavailable'); setNotice('The Intelligence Workbench could not be reached. The rest of ClaimTrace is unaffected.'); }
      }
    })();
    return () => { live = false; };
  }, []);

  const run = React.useCallback(async (raw?: string) => {
    const q = (raw ?? question).trim();
    if (q.length < 3 || running) return;
    setQuestion(q);
    setRunning(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/lumen/ask', {
        method: 'POST',
        headers: { ...authHeader(), 'content-type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 403) { setState('denied'); setNotice(body.error ?? 'Your role cannot use portfolio analytics.'); return; }
      if (!res.ok) {
        if (body.code === 'ANALYSIS_FAILED') setState('unavailable');
        setError(body.error ?? `The question could not be answered (status ${res.status}).`);
        return;
      }
      setResult(body as AskResult);
    } catch {
      setState('unavailable');
      setError('The analysis could not be completed right now. ClaimTrace itself is unaffected.');
    } finally {
      setRunning(false);
    }
  }, [question, running]);

  return (
    <main className="v2-pad" style={{ maxWidth: 1080, margin: '0 auto' }}>
      <p className="v2-eyebrow">Portfolio Intelligence · Powered by Lumen</p>
      <h1>Intelligence Workbench</h1>
      <p className="v2-muted" style={{ maxWidth: 760 }}>
        Ask questions about authorised claims data and inspect exactly how each answer was produced — the
        generated SQL, the dataset, and the underlying claim references. Read-only pilot on synthetic
        demonstration data: nothing here changes a claim, an outcome or a payment.
        {activeRole ? <> Signed in as {String(activeRole).replace(/_/g, ' ')}.</> : null}
      </p>

      {state === 'checking' && <p role="status" className="v2-note mt-4">Checking the Intelligence Workbench…</p>}
      {state === 'unavailable' && <p role="alert" className="v2-error mt-4">{notice}</p>}
      {state === 'denied' && (
        <section className="v2-card v2-pad mt-4" aria-label="Access restricted">
          <h2>Portfolio analytics is restricted</h2>
          <p className="v2-muted">{notice || 'Your role cannot use the Intelligence Workbench. Investigators, claims managers, finance, compliance and executives (summary-only) can.'}</p>
        </section>
      )}

      {state === 'ready' && (
        <>
          <form className="mt-4" onSubmit={(e) => { e.preventDefault(); void run(); }}>
            <label className="grid gap-1 text-sm" htmlFor="workbench-question">
              Ask ClaimTrace
              <span className="flex gap-2">
                <input
                  id="workbench-question"
                  className="v2-input"
                  style={{ flex: 1 }}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Which banking references are shared across different insured persons?"
                  maxLength={500}
                  autoComplete="off"
                />
                <button type="submit" className="v2-btn v2-btn-primary" disabled={running || question.trim().length < 3}>
                  {running ? 'Analysing…' : 'Ask'}
                </button>
              </span>
            </label>
          </form>

          <section aria-label="Suggested questions" className="mt-4">
            {prompts.map((group) => (
              <div key={group.name} className="mt-3">
                <h3 className="v2-small" style={{ fontWeight: 700 }}>{group.name}</h3>
                <div className="flex flex-wrap gap-2 mt-1">
                  {group.questions.map((q) => (
                    <button key={q} type="button" className="v2-btn" disabled={running} onClick={() => void run(q)}>{q}</button>
                  ))}
                </div>
              </div>
            ))}
          </section>

          {error && <p role="alert" className="v2-error mt-4">{error}</p>}

          <div aria-live="polite">
            {running && <p role="status" className="v2-note mt-4">Running the analysis against the approved dataset…</p>}
            {!running && result?.unsupported && (
              <section className="v2-card v2-pad mt-4" aria-label="Unsupported question">
                <h2>That question form is not supported yet</h2>
                <p className="v2-muted">{result.explanation}</p>
                <p className="v2-small mt-2" style={{ fontWeight: 700 }}>Try one of these:</p>
                <div className="flex flex-wrap gap-2 mt-1">
                  {(result.supported_questions ?? []).slice(0, 8).map((q) => (
                    <button key={q} type="button" className="v2-btn" onClick={() => void run(q)}>{q}</button>
                  ))}
                </div>
              </section>
            )}
            {!running && result && !result.unsupported && (
              <section className="v2-card v2-pad mt-4" aria-label="Analysis result">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h2 className="m-0">{result.title ?? 'Analysis result'}</h2>
                  <span className="v2-tag" style={levelStyle(result.explanation_level)}>{result.explanation_level ?? 'Confirmed'}</span>
                </div>
                <p className="mt-2">{result.explanation}</p>
                <p className="v2-muted v2-small mt-2">
                  Dataset: {result.dataset ?? 'synthetic-demo'} · Snapshot {result.snapshot_id ?? '—'}
                  {result.snapshot_fingerprint ? ` · fingerprint ${result.snapshot_fingerprint}` : ''}
                  {result.data_months ? ` · months ${result.data_months}` : ''}
                  {result.engine ? ` · ${result.engine}` : ''}
                  {' '}· {result.row_count ?? result.rows?.length ?? 0} result row{(result.row_count ?? 0) === 1 ? '' : 's'}
                  {result.truncated ? ' (table truncated for display)' : ''}
                </p>
                <ResultChart result={result} />
                {(result.rows?.length ?? 0) > 0 ? (
                  <div className="mt-4" style={{ overflowX: 'auto', maxHeight: 420, overflowY: 'auto' }}>
                    <table className="v2-table">
                      <thead>
                        <tr>{(result.columns ?? []).map((c) => <th key={c} scope="col">{c.replace(/_/g, ' ')}</th>)}</tr>
                      </thead>
                      <tbody>
                        {result.rows!.map((row, i) => (
                          <tr key={i}>{(result.columns ?? []).map((c) => <td key={c}>{fmtCell(c, row[c])}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="v2-muted mt-3">No matching records in this dataset for the filters applied.</p>
                )}
                {result.sql && (
                  <details className="mt-4">
                    <summary>Inspect the generated SQL</summary>
                    <pre className="v2-small" style={{ whiteSpace: 'pre-wrap', background: '#F3F4F6', padding: 12, borderRadius: 8 }}>{result.sql}</pre>
                  </details>
                )}
                {navigate && (
                  <div className="flex flex-wrap gap-2 mt-4">
                    <button type="button" className="v2-btn" onClick={() => navigate('/network')}>Open Relationship Map</button>
                    <button type="button" className="v2-btn" onClick={() => navigate('/risk-radar')}>Open Risk Radar</button>
                    <button type="button" className="v2-btn" onClick={() => navigate('/leakage')}>Open Portfolio Intelligence</button>
                  </div>
                )}
                <p className="v2-muted v2-small mt-3">Patterns are leads for human investigation, not findings. Assign an agent or open the claim workspace to verify before acting.</p>
              </section>
            )}
          </div>
        </>
      )}
    </main>
  );
}
