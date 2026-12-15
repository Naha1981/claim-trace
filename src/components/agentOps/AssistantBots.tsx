// Admin → Assistant bots (/ai-agents/assistant-bots). Owner rule 6, kept simple:
//   1. Stop all bots (one red button), or stop one bot.
//   2. Waiting for review: a DIFFERENT person publishes or sends back. Compliance publishes
//      bots that may suggest a payment hold.
//   3. Bots: ready-made and your own, each with its permission, usage today and limits.
//   4. New bot: pick a template, adjust, save as a draft, send for review.
// Bots only suggest. Nothing is sent, paid or changed by a bot. Sample data only.
import React from 'react';
import { authHeader } from '../../lib/auth/clientAuth';
import { useDataMode } from '../../lib/uiSettings';

type Preset = 'read_only' | 'draft_only' | 'needs_approval';
interface Settings { stopped: { by: string; at: string } | null; per_hour: number; per_day: number; in_room: boolean; roles: string[] }
export interface BotRow {
  id: string; name: string; job: string; preset: Preset; preset_label: string; preset_plain: string; tasks: string[]; rules: 'own' | 'general';
  origin: 'ready_made' | 'custom'; status: 'draft' | 'in_review' | 'published' | 'retired'; version: number; usable: boolean; why_not: string | null;
  settings: Settings; used_today: number; based_on?: string; created_by?: string; submitted_by?: string; published_by?: string; review_note?: string; instructions?: string;
}
interface Spec { name: string; job: string; based_on: string; preset: Preset; tasks: string[]; instructions: string; per_hour: number; per_day: number; in_room: boolean; roles: string[] }
interface Template { key: string; title: string; group: string; spec: Spec }
export interface BotsPayload {
  bots: BotRow[]; all_stopped: { by: string; at: string } | null; templates: Template[];
  me: { id: string; role: string }; can: { build: boolean; review: boolean; stop: boolean; start: boolean };
  tasks: Array<{ id: string; label: string }>; presets: Array<{ id: Preset; label: string; plain: string }>; model: string;
}

async function api<T>(p: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/assistant${p}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...authHeader(), 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(String((j as { error?: string }).error ?? 'Something went wrong. Nothing was changed.'));
  return j as T;
}

const STATUS_LABEL: Record<BotRow['status'], string> = { draft: 'Draft', in_review: 'Waiting for review', published: 'Published', retired: 'Retired' };

function Builder({ data, busy, onSave, onCancel }: { data: BotsPayload; busy: boolean; onSave: (spec: Spec) => void; onCancel: () => void }) {
  const [key, setKey] = React.useState(data.templates[0]?.key ?? '');
  const [spec, setSpec] = React.useState<Spec | null>(data.templates[0] ? structuredClone(data.templates[0].spec) : null);
  const base = data.bots.find((b) => b.id === spec?.based_on);
  const set = <K extends keyof Spec>(k: K, v: Spec[K]) => setSpec((s) => (s ? { ...s, [k]: v } : s));
  if (!spec) return null;
  const groups = [...new Set(data.templates.map((t) => t.group))];
  return (
    <form className="ao-card ab-builder" data-testid="ab-builder" onSubmit={(e) => { e.preventDefault(); onSave(spec); }}>
      <h3 className="ab-h">New bot</h3>
      <label className="ab-field">Start from
        <select value={key} data-testid="ab-template" onChange={(e) => { const t = data.templates.find((x) => x.key === e.target.value)!; setKey(t.key); setSpec(structuredClone(t.spec)); }}>
          {groups.map((g) => <optgroup key={g} label={g}>{data.templates.filter((t) => t.group === g).map((t) => <option key={t.key} value={t.key}>{t.title}</option>)}</optgroup>)}
        </select>
      </label>
      <label className="ab-field">Name<input value={spec.name} maxLength={60} onChange={(e) => set('name', e.target.value)} data-testid="ab-name" /></label>
      <label className="ab-field">What it is for<input value={spec.job} maxLength={160} onChange={(e) => set('job', e.target.value)} data-testid="ab-job" /></label>
      <fieldset className="ab-field">
        <legend>Permission</legend>
        {data.presets.map((p) => (
          <label key={p.id} className="ab-radio"><input type="radio" name="preset" checked={spec.preset === p.id} onChange={() => set('preset', p.id)} data-testid={`ab-preset-${p.id}`} /> <strong>{p.label}</strong> <span className="ao-muted">{p.plain}</span></label>
        ))}
      </fieldset>
      <fieldset className="ab-field">
        <legend>Task buttons</legend>
        {data.tasks.filter((t) => base?.tasks.includes(t.id)).map((t) => (
          <label key={t.id} className="ab-check"><input type="checkbox" checked={spec.tasks.includes(t.id)} onChange={(e) => set('tasks', e.target.checked ? [...spec.tasks, t.id] : spec.tasks.filter((x) => x !== t.id))} /> {t.label}</label>
        ))}
      </fieldset>
      <div className="ab-row">
        <label className="ab-field">Answers per hour<input type="number" min={1} max={120} value={spec.per_hour} onChange={(e) => set('per_hour', Number(e.target.value))} data-testid="ab-per-hour" /></label>
        <label className="ab-field">Answers per day<input type="number" min={1} max={2000} value={spec.per_day} onChange={(e) => set('per_day', Number(e.target.value))} data-testid="ab-per-day" /></label>
      </div>
      <label className="ab-field">Instructions (kept for when an AI model is switched on)
        <textarea rows={4} maxLength={2000} value={spec.instructions} onChange={(e) => set('instructions', e.target.value)} data-testid="ab-instructions" />
      </label>
      <p className="ao-muted ab-small">Today answers come from ClaimTrace rules ({base?.name}). Saved as a draft. Another person must publish it.</p>
      <div className="ab-row">
        <button type="submit" className="ao-btn" disabled={busy} data-testid="ab-save">Save draft</button>
        <button type="button" className="ao-btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function AssistantBots() {
  const ownData = useDataMode() === 'insurer';
  const [data, setData] = React.useState<BotsPayload | null>(null);
  const [error, setError] = React.useState('');
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [building, setBuilding] = React.useState(false);
  const load = React.useCallback(() => { api<BotsPayload>('/bots').then(setData).catch((e: Error) => setError(e.message)); }, []);
  React.useEffect(load, [load]);
  const act = async (body: Record<string, unknown>, done?: () => void) => {
    setBusy(true); setError(''); setNote('');
    try {
      const j = await api<{ summary: string; bot?: { name: string } | null }>('/bots/action', body);
      setNote(`${j.bot?.name ? `${j.bot.name}: ` : ''}${j.summary}.`);
      done?.(); load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  if (!data) return <section className="ao-card" data-testid="assistant-bots">{error ? <p role="alert" className="ao-alert">{error}</p> : <p role="status" className="ao-muted">Loading bots…</p>}</section>;
  const review = data.bots.filter((b) => b.status === 'in_review');
  const live = data.bots.filter((b) => b.status !== 'retired' && b.status !== 'in_review');
  const taskLabel = (id: string) => data.tasks.find((t) => t.id === id)?.label ?? id;
  return (
    <section aria-label="Assistant bots" className="ab" data-testid="assistant-bots">
      <p className="ao-muted"><strong>{ownData ? "Your organisation's own claims." : 'SYNTHETIC DATA, no real people.'}</strong> Bots only suggest. A person approves every step.</p>
      {error && <p role="alert" className="ao-alert" data-testid="ab-error">{error}</p>}
      {note && <p role="status" className="as-note" data-testid="ab-note">{note}</p>}

      <div className={data.all_stopped ? 'ab-kill is-stopped' : 'ab-kill'}>
        {data.all_stopped
          ? <><strong data-testid="ab-all-stopped">All bots are stopped.</strong>{data.can.start && <button type="button" className="ao-btn" disabled={busy} onClick={() => void act({ action: 'start_all' })} data-testid="ab-start-all">Start all bots</button>}</>
          : <><span>Something wrong? Stop every bot at once.</span>{data.can.stop && <button type="button" className="ab-stop" disabled={busy} onClick={() => void act({ action: 'stop_all' })} data-testid="ab-stop-all">Stop all bots</button>}</>}
      </div>

      {review.length > 0 && (
        <div className="ao-card" data-testid="ab-review">
          <h3 className="ab-h">Waiting for review ({review.length})</h3>
          <ul className="ab-list">{review.map((b) => {
            const mine = b.created_by === data.me.id || b.submitted_by === data.me.id;
            return (
              <li key={b.id} className="ab-item" data-testid="ab-review-item">
                <div><strong>{b.name}</strong> <span className="ab-tag">{b.preset_label}</span><div className="ao-muted ab-small">{b.job}</div>
                  <div className="ao-muted ab-small">Tasks: {b.tasks.map(taskLabel).join(', ')} · {b.settings.per_hour}/hour, {b.settings.per_day}/day</div>
                  {b.instructions && <details className="ab-small"><summary>Instructions</summary><pre className="ab-pre">{b.instructions}</pre></details>}</div>
                <div className="ab-actions">
                  {mine ? <span className="ao-muted ab-small" data-testid="ab-four-eyes">Another person must review this.</span>
                    : data.can.review ? <>
                      <button type="button" className="ao-btn" disabled={busy} onClick={() => void act({ action: 'publish', bot_id: b.id })} data-testid="ab-publish">Publish</button>
                      <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => { const n = window.prompt('What should change?') ?? ''; void act({ action: 'send_back', bot_id: b.id, note: n }); }} data-testid="ab-send-back">Send back</button>
                    </> : null}
                </div>
              </li>
            );
          })}</ul>
        </div>
      )}

      <div className="ao-card">
        <div className="ab-head"><h3 className="ab-h">Bots ({live.length})</h3>{data.can.build && !building && <button type="button" className="ao-btn" onClick={() => setBuilding(true)} data-testid="ab-new">New bot</button>}</div>
        {building && <Builder data={data} busy={busy} onCancel={() => setBuilding(false)} onSave={(spec) => void act({ action: 'create', spec }, () => setBuilding(false))} />}
        <table className="ao-table" data-testid="ab-table">
          <thead><tr><th>Bot</th><th>Permission</th><th>State</th><th>Today</th><th>In room</th><th /></tr></thead>
          <tbody>{live.map((b) => (
            <tr key={b.id} data-testid={`ab-row-${b.id}`}>
              <td><strong>{b.name}</strong>{b.origin === 'custom' && <span className="ab-tag">Yours</span>}<div className="ao-muted ab-small">{b.job}</div>{b.review_note && <div className="ab-small" data-testid="ab-review-note">Reviewer: {b.review_note}</div>}</td>
              <td title={b.preset_plain}>{b.preset_label}</td>
              <td>{b.settings.stopped ? <span className="ab-tag is-stopped">Stopped</span> : STATUS_LABEL[b.status]}</td>
              <td>{b.used_today} / {b.settings.per_day}</td>
              <td>{b.settings.in_room ? 'Yes' : 'No'}</td>
              <td className="ab-actions">
                {b.status === 'draft' && data.can.build && <button type="button" className="ao-btn" disabled={busy} onClick={() => void act({ action: 'submit', bot_id: b.id })} data-testid="ab-submit">Send for review</button>}
                {b.status === 'published' && !b.settings.stopped && data.can.stop && <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => void act({ action: 'stop', bot_id: b.id })} data-testid="ab-stop">Stop</button>}
                {b.settings.stopped && data.can.start && <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => void act({ action: 'start', bot_id: b.id })} data-testid="ab-start">Start</button>}
                {data.can.build && b.id !== 'claimtrace-assistant' && b.status === 'published' && (
                  <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => void act({ action: 'set_limits', bot_id: b.id, limits: { in_room: !b.settings.in_room } })} data-testid="ab-room">{b.settings.in_room ? 'Leave room' : 'Join room'}</button>
                )}
                {b.origin === 'custom' && data.can.build && b.status === 'published' && <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => void act({ action: 'reopen', bot_id: b.id })}>Change</button>}
                {b.origin === 'custom' && data.can.build && <button type="button" className="ao-btn ghost" disabled={busy} onClick={() => void act({ action: 'retire', bot_id: b.id })}>Retire</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
        <p className="ao-muted ab-small">Answers: {data.model}. Every change is in the Assistant log.</p>
      </div>
    </section>
  );
}
