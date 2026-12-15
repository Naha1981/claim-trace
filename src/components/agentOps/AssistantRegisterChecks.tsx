// ClaimTrace Assistant, Phase E screens. SYNTHETIC DATA, no real people.
//  - Register checks: none of the six registers permits automated searching, so nothing automated
//    ever opens or searches a register. A person opens the register from a check card, searches it
//    themselves and records the result with the page and a screenshot. This screen lists those
//    checks (page, time, screenshot fingerprint) and any register paused because its page looked
//    different. Only Forensics or Compliance switch a paused register back on.
//  - Scheduled tasks: repeat a task button on chosen sample cases. Drafts only: every card waits
//    for a person in "Needs your OK". A schedule never sends, pays, approves or opens websites.
import React from 'react';
import { authHeader } from '../../lib/auth/clientAuth';
import { useDataMode } from '../../lib/uiSettings';

interface RegisterState { id: string; label: string; url: string; paused: { at: string; by: string; proposal_id: string } | null }
interface CheckRow { at: string; user: string; register: string; outcome: string; url: string | null; proposal_id: string; case_id: string; has_screenshot: boolean; shot_sha256: string | null }
const OUTCOME_WORDS: Record<string, string> = { found: 'Found', not_found: 'Not found', unclear: "Can't tell", page_changed: 'Page looks different' };

async function api<T>(p: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/assistant${p}`, { ...init, headers: { 'content-type': 'application/json', ...authHeader(), ...(init?.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String((j as { error?: string }).error ?? 'Something went wrong. Nothing was done.'));
  return j as T;
}

function Shot({ proposalId, alt }: { proposalId: string; alt: string }) {
  const [src, setSrc] = React.useState('');
  React.useEffect(() => {
    let url = '';
    let live = true;
    fetch(`/api/assistant/proposals/${proposalId}/screenshot`, { headers: authHeader() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (b && live) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => {});
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [proposalId]);
  return src ? <img className="lk-shot-thumb" src={src} alt={alt} data-testid="check-shot" /> : <span className="ao-muted">Loading screenshot…</span>;
}

export function AssistantRegisterChecks() {
  const ownData = useDataMode() === 'insurer';
  const [registers, setRegisters] = React.useState<RegisterState[]>([]);
  const [checks, setChecks] = React.useState<CheckRow[]>([]);
  const [canResume, setCanResume] = React.useState(false);
  const [error, setError] = React.useState('');
  const [view, setView] = React.useState('');

  const load = React.useCallback(() => {
    api<{ registers: RegisterState[]; checks: CheckRow[]; can_resume: boolean }>('/register-checks')
      .then((j) => { setRegisters(j.registers ?? []); setChecks(j.checks ?? []); setCanResume(!!j.can_resume); })
      .catch((e: Error) => setError(e.message));
  }, []);
  React.useEffect(load, [load]);
  const resume = async (id: string) => {
    setError('');
    try { await api(`/register-checks/pauses/${id}/resume`, { method: 'POST', body: '{}' }); load(); } catch (e) { setError((e as Error).message); }
  };
  const label = (id: string) => (registers.find((r) => r.id === id)?.label ?? id).replace(/ \(.*\)$/, '');

  return (
    <section aria-label="Register checks" className="ao-card lk" data-testid="register-checks">
      <p className="ao-muted"><strong>{ownData ? "Your organisation's own claims." : 'SYNTHETIC DATA, no real people.'}</strong> You search the register yourself. ClaimTrace never opens or searches a register for you: it records the page you searched, the time and your screenshot. Start a check from a check card in "Needs your OK".</p>
      {error && <p role="alert" className="ao-alert" data-testid="check-error">{error}</p>}
      {registers.filter((r) => r.paused).map((r) => (
        <p key={r.id} role="alert" className="lk-changed" data-testid="register-paused" data-register={r.id}>
          {label(r.id)} paused: page changed. Re-check before switching back on.
          {canResume && <> <button type="button" className="ao-btn ghost" onClick={() => void resume(r.id)} data-testid="register-resume">I re-checked it: switch back on</button></>}
        </p>
      ))}
      {checks.length === 0 ? <p className="ao-muted" data-testid="checks-empty">No register checks recorded yet.</p> : (
        <table className="ao-table" data-testid="checks-table"><caption>Recent register checks (each is in the Assistant log)</caption>
          <thead><tr><th>When</th><th>Case</th><th>Register</th><th>Result</th><th>Page searched</th><th>Screenshot</th></tr></thead>
          <tbody>{checks.slice(0, 20).map((c) => (
            <tr key={`${c.proposal_id}-${c.at}`} data-testid="check-row">
              <td>{c.at.replace('T', ' ').slice(0, 16)}</td><td>{c.case_id}</td><td>{label(c.register)}</td><td>{OUTCOME_WORDS[c.outcome] ?? c.outcome}</td>
              <td className="lk-url">{c.url ?? 'Not given'}</td>
              <td>{c.has_screenshot ? (view === `${c.proposal_id}-${c.at}` ? <Shot proposalId={c.proposal_id} alt={`Screenshot recorded for ${c.case_id}`} /> : <button type="button" className="ao-btn ghost" onClick={() => setView(`${c.proposal_id}-${c.at}`)} title={c.shot_sha256 ? `SHA-256 ${c.shot_sha256}` : undefined}>View</button>) : 'None'}</td>
            </tr>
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
  const ownData = useDataMode() === 'insurer';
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
      <p className="ao-muted"><strong>{ownData ? "Your organisation's own claims." : 'SYNTHETIC DATA, no real people.'}</strong> A scheduled task repeats a task button on a case. <strong>Drafts only:</strong> its cards wait in Needs your OK. It never sends, pays, holds, approves or opens a website.</p>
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
