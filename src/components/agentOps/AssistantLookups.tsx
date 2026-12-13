// ClaimTrace Assistant, Phase E screens. SYNTHETIC DATA, no real people.
//  - Register lookups: a person picks one of the six approved registers (and may type one
//    search word). A sandboxed browser opens it; every page is shown here as it happens
//    (live view) and written to the Assistant log. It stops at sign-in, captcha and payment pages.
//  - Scheduled tasks: repeat a task button on chosen sample cases. Drafts only: every card waits
//    for a person in "Needs your OK". A schedule never sends, pays, approves or opens websites.
import React from 'react';
import { authHeader } from '../../lib/auth/clientAuth';

const REGISTERS: Array<{ id: string; label: string }> = [
  { id: 'hpcsa', label: 'HPCSA (doctors and health practitioners)' },
  { id: 'lpc', label: 'Legal Practice Council (lawyers)' },
  { id: 'fsca', label: 'FSCA (financial advisers)' },
  { id: 'cipc', label: 'CIPC and BizPortal (companies, parlours)' },
  { id: 'saflii', label: 'SAFLII (court judgments)' },
  { id: 'municipal', label: 'Municipal undertaker lists' },
];
export const LOOKUP_REGISTER_KEY = 'ct_lookup_register';
/** The check card a lookup was started from ("Look it up for me"): a page that looks different greys out "Not found" on it. */
export const LOOKUP_CARD_KEY = 'ct_lookup_card';
interface RegisterState { id: string; ready: boolean; paused: { at: string; reason: string; found_by: string } | null }

interface Step { n: number; url: string; at: string; http_status: number | null; shot: string; stop?: string }
interface Run { run_id: string; register: string; status: string; message: string; steps: Step[]; blocked: Array<{ host: string; where: string }>; search_used: boolean }
const DONE = new Set(['done', 'stopped_login', 'stopped_captcha', 'stopped_payment', 'page_changed', 'refused_not_on_list', 'stopped_by_person', 'timeout', 'failed']);
const STATUS_WORDS: Record<string, string> = {
  queued: 'Starting', running: 'Running', done: 'Finished', stopped_login: 'Stopped at sign-in page', stopped_captcha: 'Stopped at captcha',
  stopped_payment: 'Stopped at payment page', page_changed: 'Page looks different', refused_not_on_list: 'Stopped: site not on the list', stopped_by_person: 'Stopped by you', timeout: 'Stopped: time limit', failed: 'Could not finish',
};

async function api<T>(p: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/assistant${p}`, { ...init, headers: { 'content-type': 'application/json', ...authHeader(), ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String((j as { error?: string }).error ?? 'Something went wrong. Nothing was done.'));
  return j as T;
}

function Shot({ runId, file, alt }: { runId: string; file: string; alt: string }) {
  const [src, setSrc] = React.useState('');
  React.useEffect(() => {
    let url = '';
    let live = true;
    fetch(`/api/assistant/lookups/${runId}/shot/${file}`, { headers: authHeader() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (b && live) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [runId, file]);
  return src ? <img className="lk-shot" src={src} alt={alt} data-testid="lookup-shot" /> : <div className="lk-shot lk-shot-wait" role="status">Loading screenshot…</div>;
}

export function AssistantLookups() {
  const [register, setRegister] = React.useState(() => {
    try { const v = sessionStorage.getItem(LOOKUP_REGISTER_KEY) ?? ''; sessionStorage.removeItem(LOOKUP_REGISTER_KEY); return REGISTERS.some((r) => r.id === v) ? v : 'hpcsa'; } catch { return 'hpcsa'; }
  });
  const [card] = React.useState(() => {
    try { const v = sessionStorage.getItem(LOOKUP_CARD_KEY) ?? ''; sessionStorage.removeItem(LOOKUP_CARD_KEY); return v; } catch { return ''; }
  });
  const [registers, setRegisters] = React.useState<RegisterState[]>([]);
  const [canResume, setCanResume] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [run, setRun] = React.useState<Run | null>(null);
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [past, setPast] = React.useState<Array<{ run_id: string; register: string; status: string; at: string }>>([]);
  const [enabled, setEnabled] = React.useState<boolean | null>(null);

  const loadPast = React.useCallback(() => {
    api<{ enabled: boolean; runs: Array<{ run_id: string; register: string; status: string; at: string }>; registers?: RegisterState[]; can_resume?: boolean }>('/lookups')
      .then((j) => { setEnabled(j.enabled); setPast(j.runs ?? []); setRegisters(j.registers ?? []); setCanResume(!!j.can_resume); })
      .catch((e: Error) => setError(e.message));
  }, []);
  React.useEffect(loadPast, [loadPast]);

  // Live view: refresh the run every second until it ends.
  React.useEffect(() => {
    if (!run || DONE.has(run.status)) return;
    const t = setTimeout(() => {
      api<Run>(`/lookups/${run.run_id}`).then((r) => { setRun(r); if (DONE.has(r.status)) loadPast(); }).catch((e: Error) => setError(e.message));
    }, 1000);
    return () => clearTimeout(t);
  }, [run, loadPast]);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api<{ run_id: string }>('/lookups', { method: 'POST', body: JSON.stringify({ register, search, ...(card ? { proposal_id: card } : {}) }) });
      setRun({ run_id: r.run_id, register, status: 'queued', message: 'Opening the register…', steps: [], blocked: [], search_used: false });
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const resume = async (id: string) => {
    setError('');
    try { await api(`/lookups/pauses/${id}/resume`, { method: 'POST', body: '{}' }); loadPast(); } catch (e) { setError((e as Error).message); }
  };
  const label = (id: string) => (REGISTERS.find((r) => r.id === id)?.label ?? id).replace(/ \(.*\)$/, '');
  const chosen = registers.find((r) => r.id === register);
  const stop = async () => { if (run) await api(`/lookups/${run.run_id}/stop`, { method: 'POST', body: '{}' }).catch((e: Error) => setError(e.message)); };
  const open = async (id: string) => { try { setRun(await api<Run>(`/lookups/${id}`)); } catch (e) { setError((e as Error).message); } };

  const last = run?.steps[run.steps.length - 1];
  return (
    <section aria-label="Register lookups" className="ao-card lk" data-testid="lookups">
      <p className="ao-muted"><strong>SYNTHETIC DATA, no real people.</strong> ClaimTrace opens one approved public register for you and shows every page. It never signs in, solves a captcha or pays: it stops and a person takes over. You read the page and record what you found.</p>
      {enabled === false && <p role="status" className="ao-alert" data-testid="lookups-off">Register lookups are switched off for your organisation.</p>}
      {error && <p role="alert" className="ao-alert" data-testid="lookup-error">{error}</p>}
      {registers.filter((r) => r.paused).map((r) => (
        <p key={r.id} role="alert" className="lk-changed" data-testid="lookup-paused" data-register={r.id}>
          {label(r.id)} lookups paused: page changed. Re-check before switching back on.
          {canResume && <> <button type="button" className="ao-btn ghost" onClick={() => void resume(r.id)} data-testid="lookup-resume">I re-checked it: switch back on</button></>}
        </p>
      ))}
      {chosen && !chosen.ready && <p role="status" className="ao-muted" data-testid="lookup-not-confirmed">This register's exact search page has not been checked by hand yet, so ClaimTrace will not open it. Open the register yourself.</p>}
      <form className="ab-row" onSubmit={start} aria-label="Start a register lookup">
        <label className="ab-field">Register
          <select value={register} onChange={(e) => setRegister(e.target.value)} data-testid="lookup-register">
            {REGISTERS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>
        <label className="ab-field">Search word (optional)
          <input value={search} onChange={(e) => setSearch(e.target.value)} maxLength={80} placeholder="Name or number (sample data)" data-testid="lookup-search" />
        </label>
        <button type="submit" className="ao-btn" disabled={busy || enabled === false || !!chosen?.paused || (!!run && !DONE.has(run.status))} data-testid="lookup-start">Look it up</button>
      </form>

      {run && (
        <div className="lk-live" data-testid="lookup-live" aria-live="polite">
          <div className="lk-head">
            <strong data-testid="lookup-status">{STATUS_WORDS[run.status] ?? run.status}</strong>
            <span className="ao-muted">{REGISTERS.find((r) => r.id === run.register)?.label}</span>
            {!DONE.has(run.status) && <button type="button" className="ao-btn ghost" onClick={() => void stop()} data-testid="lookup-stop">Stop</button>}
          </div>
          <p className={run.status === 'page_changed' ? 'lk-changed' : 'ao-muted'} role={run.status === 'page_changed' ? 'alert' : undefined} data-testid="lookup-message">{run.message}</p>
          {last ? <Shot runId={run.run_id} file={last.shot} alt={`Screenshot of page ${last.n}: ${last.url}`} /> : <div className="lk-shot lk-shot-wait" role="status">Waiting for the first page…</div>}
          <ol className="lk-steps" data-testid="lookup-steps">
            {run.steps.map((s) => (
              <li key={s.n}><span className="lk-time">{s.at.slice(11, 19)}</span> <span className="lk-url">{s.url}</span>{s.http_status ? ` (HTTP ${s.http_status})` : ''}{s.stop ? <strong> · {STATUS_WORDS[s.stop]}</strong> : null}</li>
            ))}
          </ol>
          {run.blocked.length > 0 && <p className="ao-muted ab-small" data-testid="lookup-blocked">Blocked (not on the list): {[...new Set(run.blocked.map((b) => b.host))].join(', ')}</p>}
        </div>
      )}

      {past.length > 0 && (
        <table className="ao-table"><caption>Recent lookups (each page is in the Assistant log)</caption>
          <thead><tr><th>When</th><th>Register</th><th>Result</th><th /></tr></thead>
          <tbody>{past.slice(0, 10).map((p) => (
            <tr key={p.run_id}><td>{p.at.replace('T', ' ').slice(0, 16)}</td><td>{p.register}</td><td>{STATUS_WORDS[p.status] ?? p.status}</td>
              <td><button type="button" className="ao-btn ghost" onClick={() => void open(p.run_id)}>View</button></td></tr>
          ))}</tbody></table>
      )}
    </section>
  );
}

const TASKS: Array<{ id: string; label: string }> = [
  { id: 'check_claim', label: 'Check a claim' },
  { id: 'find_connections', label: 'Find connections' },
  { id: 'verify_professional', label: 'Verify a doctor, lawyer or parlour' },
  { id: 'review_document', label: 'Review a document' },
  { id: 'draft_letter', label: 'Draft a letter' },
  { id: 'explain_lead', label: 'Explain a lead' },
];
interface Schedule { schedule_id: string; task: string; case_ids: string[]; cadence: string; paused: boolean; last_run_at: string | null; next_run_at: string; valid: boolean; created_by: string }

export function AssistantSchedules({ claims }: { claims: Array<{ claim_id: string }> }) {
  const [list, setList] = React.useState<Schedule[]>([]);
  const [task, setTask] = React.useState('check_claim');
  const [caseId, setCaseId] = React.useState('');
  const [cadence, setCadence] = React.useState('daily');
  const [note, setNote] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const cases = React.useMemo(() => claims.map((c) => c.claim_id).slice(0, 200), [claims]);
  React.useEffect(() => { if (!caseId && cases[0]) setCaseId(cases[0]); }, [cases, caseId]);
  const load = React.useCallback(() => { api<{ schedules: Schedule[] }>('/schedules').then((j) => setList(j.schedules)).catch((e: Error) => setError(e.message)); }, []);
  React.useEffect(load, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(''); setNote('');
    try { await api('/schedules', { method: 'POST', body: JSON.stringify({ task, case_ids: [caseId], cadence }) }); setNote('Scheduled. It makes drafts only; every card waits for you.'); load(); }
    catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const act = async (id: string, action: string) => {
    setBusy(true); setError(''); setNote('');
    try { const j = await api<{ note?: string }>(`/schedules/${id}/${action}`, { method: 'POST', body: '{}' }); if (j.note) setNote(j.note); load(); }
    catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const taskLabel = (id: string) => TASKS.find((t) => t.id === id)?.label ?? id;
  return (
    <section aria-label="Scheduled tasks" className="ao-card" data-testid="schedules">
      <p className="ao-muted"><strong>SYNTHETIC DATA, no real people.</strong> A scheduled task repeats a task button on a sample case. <strong>Drafts only:</strong> its cards wait in Needs your OK. It never sends, pays, holds, approves or opens a website.</p>
      {error && <p role="alert" className="ao-alert" data-testid="schedule-error">{error}</p>}
      {note && <p role="status" className="as-note" data-testid="schedule-note">{note}</p>}
      <form className="ab-row" onSubmit={add} aria-label="New scheduled task">
        <label className="ab-field">Task
          <select value={task} onChange={(e) => setTask(e.target.value)} data-testid="schedule-task">{TASKS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
        </label>
        <label className="ab-field">Case
          <select value={caseId} onChange={(e) => setCaseId(e.target.value)} data-testid="schedule-case">{cases.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </label>
        <label className="ab-field">How often
          <select value={cadence} onChange={(e) => setCadence(e.target.value)} data-testid="schedule-cadence"><option value="daily">Daily</option><option value="weekly">Weekly</option></select>
        </label>
        <button type="submit" className="ao-btn" disabled={busy || !caseId} data-testid="schedule-add">Schedule</button>
      </form>
      <table className="ao-table" data-testid="schedule-list"><caption>Scheduled tasks ({list.length})</caption>
        <thead><tr><th>Task</th><th>Case</th><th>How often</th><th>Next run</th><th>Output</th><th /></tr></thead>
        <tbody>{list.map((s) => (
          <tr key={s.schedule_id} data-testid="schedule-row">
            <td>{taskLabel(s.task)}{!s.valid && <span className="ab-tag is-stopped">refused</span>}</td><td>{s.case_ids.join(', ')}</td><td>{s.cadence}</td>
            <td>{s.paused ? 'Paused' : s.next_run_at.replace('T', ' ').slice(0, 16)}</td><td>Drafts only</td>
            <td className="ab-actions">
              <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => void act(s.schedule_id, 'run')} data-testid="schedule-run">Run now</button>
              <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => void act(s.schedule_id, s.paused ? 'resume' : 'pause')}>{s.paused ? 'Resume' : 'Pause'}</button>
              <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => void act(s.schedule_id, 'delete')}>Delete</button>
            </td>
          </tr>
        ))}</tbody></table>
    </section>
  );
}
