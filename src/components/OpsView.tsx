// P2-1 ops screen: scheduler jobs and recent runs (sample data).
// Read-first, run buttons trigger a manual run server-side; every job output
// stays a draft and external effects stay approval-gated.
import * as React from 'react';
import { ShieldCheck } from 'lucide-react';

type Job = { job_id: string; description: string; cadence: string; external_effects: string };
type Run = { run_id: string; job_id: string; status: string; started_at: string; finished_at?: string; outputs: { kind: string; ref: string; status: string }[] };
type OpsData = { jobs: Job[]; recent_runs: Run[]; external_effects: string };

async function getOps(): Promise<OpsData> {
  const r = await fetch('/api/v1/ops/scheduler');
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || 'Request failed');
  return j;
}
async function runJob(jobId: string): Promise<void> {
  const r = await fetch(`/api/v1/ops/scheduler/${encodeURIComponent(jobId)}/run`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': `ops-ui-${Date.now()}` },
    body: '{}',
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || 'Run failed');
}

export function OpsView() {
  const [data, setData] = React.useState<OpsData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const refresh = React.useCallback(async () => {
    try { setData(await getOps()); setError(null); } catch (e) { setError(e instanceof Error ? e.message : 'Request failed'); }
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
      {error && <p role="alert" style={{ color: '#b91c1c' }}>{error}</p>}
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
    </div>
  );
}
