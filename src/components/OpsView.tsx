// P2-1 ops screen: scheduler jobs and recent runs (sample data).
// Read-first, run buttons trigger a manual run server-side; every job output
// stays a draft and external effects stay approval-gated.
import * as React from 'react';
import { ShieldCheck } from 'lucide-react';
import { friendlyMessage, SIGN_IN_MESSAGE } from '../lib/friendlyError';

type Job = { job_id: string; description: string; cadence: string; external_effects: string };
type Run = { run_id: string; job_id: string; status: string; started_at: string; finished_at?: string; outputs: { kind: string; ref: string; status: string }[] };
type OpsData = { jobs: Job[]; recent_runs: Run[]; external_effects: string };

let activeRoleHeader: Record<string, string> = {};
function roleHeaders(): Record<string, string> { return activeRoleHeader; }

async function getOps(): Promise<OpsData> {
  const r = await fetch('/api/v1/ops/scheduler', { headers: roleHeaders() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(friendlyMessage(r.status, j));
  return j;
}
async function runJob(jobId: string): Promise<void> {
  const r = await fetch(`/api/v1/ops/scheduler/${encodeURIComponent(jobId)}/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': `ops-ui-${Date.now()}`, ...roleHeaders() },
    body: '{}',
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(friendlyMessage(r.status, j, 'The run did not start. Nothing was changed.'));
}

// Insurer-handoff admin views: error log, analytics summary, bug reports.
type ErrorItem = { error_id: string; message: string; route: string; source: string; status: string; created_at: string };
type BugItem = { report_id: string; summary: string; severity: string; status: string; reported_by: string; created_at: string };
type AnalyticsSummary = { days: { day: string; events: Record<string, number>; unique_sessions: number }[]; totals: { events: number }; privacy: string };

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(path, { headers: roleHeaders() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(friendlyMessage(r.status, j));
  return j as T;
}

export function ObservabilityAdmin() {
  const [errors, setErrors] = React.useState<ErrorItem[] | null>(null);
  const [bugs, setBugs] = React.useState<BugItem[] | null>(null);
  const [analytics, setAnalytics] = React.useState<AnalyticsSummary | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  React.useEffect(() => {
    getJson<{ items: ErrorItem[] }>('/api/v1/errors').then((d) => setErrors(d.items)).catch((e) => setProblem(`Error log: ${e.message}`));
    getJson<{ items: BugItem[] }>('/api/v1/bug-reports').then((d) => setBugs(d.items)).catch((e) => setProblem(`Bug reports: ${e.message}`));
    getJson<AnalyticsSummary>('/api/v1/analytics/summary').then(setAnalytics).catch((e) => setProblem(`Analytics: ${e.message}`));
  }, []);
  return (
    <section aria-label="Errors, analytics and bug reports" style={{ marginTop: 28 }}>
      <h2 style={{ fontSize: 15, fontWeight: 600 }}>Errors, analytics and bug reports</h2>
      <p style={{ color: '#555', fontSize: 13 }}>Self-hosted on this server only. Analytics are allowlisted step events with no personal information.</p>
      {problem && (problem.includes(SIGN_IN_MESSAGE)
        ? <p className="ct-muted" style={{ fontSize: 13 }} data-testid="ops-admin-signin">Sign in as an admin to see the error log, usage and bug reports.</p>
        : <p role="alert" style={{ color: '#b91c1c', fontSize: 13 }}>{problem} (admin roles only)</p>)}
      <h3 style={{ fontSize: 13, fontWeight: 600, marginTop: 12 }}>Error log ({errors?.length ?? '…'})</h3>
      <ul style={{ fontSize: 13, listStyle: 'none', padding: 0 }}>
        {(errors ?? []).slice(0, 20).map((e) => (
          <li key={e.error_id} style={{ border: '1px solid #eee', borderRadius: 6, padding: 6, marginBottom: 4 }}>
            <strong>{e.status}</strong> · {e.source} · {e.route} · {e.message} · {new Date(e.created_at).toLocaleString()}
          </li>
        ))}
      </ul>
      <h3 style={{ fontSize: 13, fontWeight: 600, marginTop: 12 }}>Bug reports ({bugs?.length ?? '…'})</h3>
      <ul style={{ fontSize: 13, listStyle: 'none', padding: 0 }}>
        {(bugs ?? []).slice(0, 20).map((b) => (
          <li key={b.report_id} style={{ border: '1px solid #eee', borderRadius: 6, padding: 6, marginBottom: 4 }}>
            <strong>{b.severity}</strong> · {b.status} · {b.summary} · {new Date(b.created_at).toLocaleString()}
          </li>
        ))}
      </ul>
      <h3 style={{ fontSize: 13, fontWeight: 600, marginTop: 12 }}>Usage analytics</h3>
      {analytics && (
        <>
          <p style={{ fontSize: 13, color: '#555' }}>{analytics.privacy}</p>
          <ul style={{ fontSize: 13 }}>
            {analytics.days.map((d) => (
              <li key={d.day}>{d.day}: {d.unique_sessions} sessions · {Object.entries(d.events).map(([k, v]) => `${k} ${v}`).join(', ')}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function OpsView({ activeRole = 'claims_manager' }: { activeRole?: string }) {
  activeRoleHeader = activeRole ? { 'x-nahashield-demo-role': activeRole } : {};
  const [data, setData] = React.useState<OpsData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const refresh = React.useCallback(async () => {
    try { setData(await getOps()); setError(null); } catch (e) { setError(e instanceof Error ? e.message : 'That did not load. Try again.'); }
  }, []);
  React.useEffect(() => { void refresh(); }, [refresh]);

  return (
    <div style={{ padding: 16, maxWidth: 960 }}>
      <h1 style={{ fontSize: 20, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
        <ShieldCheck size={20} aria-hidden /> Ops · Scheduled checks
      </h1>
      <p style={{ color: '#555', maxWidth: 720 }}>
        Scheduled background checks across the sample book. Every run produces drafts for human review.
        Nothing here sends a message, pays out, or contacts anyone: external effects are approval-gated.
      </p>
      {error && (error === SIGN_IN_MESSAGE && !data
        ? <p className="ct-muted" data-testid="ops-signin">Sign in to see and run scheduled checks.</p>
        : <p role="alert" style={{ color: '#b91c1c' }}>{error}</p>)}
      {data && (
        <>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginTop: 16 }}>Jobs</h2>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', borderBottom: '1px solid #ddd' }}>
                <th style={{ padding: 6 }}>Job</th><th style={{ padding: 6 }}>Cadence</th><th style={{ padding: 6 }}>Outputs</th><th style={{ padding: 6 }} />
              </tr>
            </thead>
            <tbody>
              {data.jobs.map((j) => (
                <tr key={j.job_id} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: 6 }}><strong>{j.job_id}</strong><div style={{ color: '#555' }}>{j.description}</div></td>
                  <td style={{ padding: 6 }}>{j.cadence}</td>
                  <td style={{ padding: 6 }}>drafts only</td>
                  <td style={{ padding: 6 }}>
                    <button
                      type="button"
                      disabled={busy === j.job_id}
                      onClick={async () => { setBusy(j.job_id); try { await runJob(j.job_id); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : 'Run failed'); } finally { setBusy(null); } }}
                      aria-label={`Run ${j.job_id} now`}
                    >
                      {busy === j.job_id ? 'Running…' : 'Run now'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginTop: 20 }}>Recent runs</h2>
          {data.recent_runs.length === 0 && <p style={{ color: '#555' }}>No runs yet in this session.</p>}
          <ul style={{ fontSize: 13, paddingLeft: 0, listStyle: 'none' }}>
            {data.recent_runs.map((run) => (
              <li key={run.run_id} style={{ border: '1px solid #eee', borderRadius: 6, padding: 8, marginBottom: 6 }}>
                <strong>{run.job_id}</strong> · {run.status} · {new Date(run.started_at).toLocaleString()} ·{' '}
                {run.outputs.length === 0 ? 'no findings' : `${run.outputs.length} draft output${run.outputs.length === 1 ? '' : 's'}`}
              </li>
            ))}
          </ul>
        </>
      )}
      <ObservabilityAdmin />
    </div>
  );
}
