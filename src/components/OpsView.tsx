// P2-1 ops screen: scheduler jobs and recent runs (sample data).
// Read-first, run buttons trigger a manual run server-side; every job output
// stays a draft and external effects stay approval-gated.
import * as React from 'react';
import { ShieldCheck } from 'lucide-react';
import { friendlyMessage, SIGN_IN_MESSAGE, safeErrorText } from '../lib/friendlyError';
import { authHeader } from '../lib/auth/clientAuth';
import { formatDateTime } from '../utils/format';

type Job = { job_id: string; description: string; cadence: string; external_effects: string };
type Run = { run_id: string; job_id: string; status: string; started_at: string; finished_at?: string; outputs: { kind: string; ref: string; status: string }[] };
type OpsData = { jobs: Job[]; recent_runs: Run[]; external_effects: string };

let activeRoleHeader: Record<string, string> = {};
// A signed-in account sends its own session; the sample role header is only for visitors.
function roleHeaders(): Record<string, string> { return { ...activeRoleHeader, ...authHeader() }; }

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
type ActivitySummary = { window_days: number; claims_in_queue: number; claims_added_in_window: number; people_active: number; total_actions: number; activity: { id: string; label: string; count: number }[]; privacy: string };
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
  const [activity, setActivity] = React.useState<ActivitySummary | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  React.useEffect(() => {
    getJson<{ items: ErrorItem[] }>('/api/v1/errors').then((d) => setErrors(d.items)).catch((e) => setProblem(`Error log: ${e.message}`));
    getJson<{ items: BugItem[] }>('/api/v1/bug-reports').then((d) => setBugs(d.items)).catch((e) => setProblem(`Bug reports: ${e.message}`));
    getJson<AnalyticsSummary>('/api/v1/analytics/summary').then(setAnalytics).catch((e) => setProblem(`Analytics: ${e.message}`));
    getJson<ActivitySummary>('/api/v1/analytics/activity?days=30').then(setActivity).catch(() => setActivity(null));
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
            <strong>{e.status}</strong> · {e.source} · {e.route} · {e.message} · {formatDateTime(e.created_at)}
          </li>
        ))}
      </ul>
      <h3 style={{ fontSize: 13, fontWeight: 600, marginTop: 12 }}>Bug reports ({bugs?.length ?? '…'})</h3>
      <ul style={{ fontSize: 13, listStyle: 'none', padding: 0 }}>
        {(bugs ?? []).slice(0, 20).map((b) => (
          <li key={b.report_id} style={{ border: '1px solid #eee', borderRadius: 6, padding: 6, marginBottom: 4 }}>
            <strong>{b.severity}</strong> · {b.status} · {b.summary} · {formatDateTime(b.created_at)}
          </li>
        ))}
      </ul>
      <h3 style={{ fontSize: 13, fontWeight: 600, marginTop: 12 }}>Your organisation's activity, last 30 days</h3>
      {activity && (
        <div data-testid="ops-activity">
          <p style={{ fontSize: 13 }}><strong>{activity.claims_added_in_window}</strong> claims added · <strong>{activity.claims_in_queue}</strong> in the queue · <strong>{activity.people_active}</strong> people active · <strong>{activity.total_actions}</strong> recorded actions</p>
          <ul style={{ fontSize: 13 }}>
            {activity.activity.map((a) => <li key={a.id}>{a.label}: {a.count}</li>)}
          </ul>
          <p style={{ fontSize: 12, color: '#555' }}>{activity.privacy}</p>
        </div>
      )}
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
    try { setData(await getOps()); setError(null); } catch (e) { setError(safeErrorText(e, 'That did not load. Try again.')); }
  }, []);
  React.useEffect(() => { void refresh(); }, [refresh]);

  return (
    <div className="ct-ops" style={{ display: 'grid', gap: 16, maxWidth: 960 }}>
      <p className="ct-note" style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}>
        <ShieldCheck size={16} aria-hidden /> Every run makes drafts for a person to review. Nothing sends, pays or contacts anyone: outside effects are approval-gated.
      </p>
      {error && (error === SIGN_IN_MESSAGE && !data
        ? <p className="ct-muted" data-testid="ops-signin">Sign in to see and run scheduled checks.</p>
        : <p role="alert" className="ct-note is-bad">{error}</p>)}
      {data && (
        <>
          <section className="ct-card" aria-labelledby="ops-jobs">
            <div className="ct-card-head"><h2 id="ops-jobs">Jobs</h2></div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}>
              {data.jobs.map((j) => (
                <li key={j.job_id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: 12, alignItems: 'center', padding: '12px 0', borderTop: '1px solid var(--ct-rule)' }}>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block' }}>{j.job_id.replace(/_/g, ' ')}</strong>
                    <span className="ct-muted" style={{ fontSize: 13 }}>{j.description}</span>
                    <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                      <span className="ct-pill is-info">{j.cadence}</span>
                      <span className="ct-pill is-ok">Drafts only</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="ct-btn ct-btn-outline"
                    disabled={busy === j.job_id}
                    onClick={async () => { setBusy(j.job_id); try { await runJob(j.job_id); await refresh(); } catch (e) { setError(safeErrorText(e, 'Run failed')); } finally { setBusy(null); } }}
                    aria-label={`Run ${j.job_id} now`}
                  >
                    {busy === j.job_id ? 'Running…' : 'Run now'}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="ct-card" aria-labelledby="ops-runs">
            <div className="ct-card-head"><h2 id="ops-runs">Recent runs</h2></div>
            {data.recent_runs.length === 0 && <p className="ct-muted" style={{ margin: 0 }}>No runs yet in this session.</p>}
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid' }}>
              {data.recent_runs.map((run) => (
                <li key={run.run_id} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--ct-rule)', fontSize: 14 }}>
                  <strong>{run.job_id.replace(/_/g, ' ')}</strong>
                  <span className={`ct-pill ${run.status === 'succeeded' || run.status === 'completed' ? 'is-ok' : 'is-warn'}`}>{run.status}</span>
                  <span className="ct-muted">{formatDateTime(run.started_at)}</span>
                  <span className="ct-muted">{run.outputs.length === 0 ? 'No findings' : `${run.outputs.length} draft output${run.outputs.length === 1 ? '' : 's'}`}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <ObservabilityAdmin />
    </div>
  );
}
