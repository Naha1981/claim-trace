// The property look: the agent opens the open map in a real browser on the server, searches the address,
// zooms to the spot, and the building sources say whether there is a building there or open land.
// The answer is a lead; a named person looks at the screenshots and records what they saw.

import React from 'react';
import { Loader2, Bot, Eye, UserCheck } from 'lucide-react';
import { authHeader } from '../lib/auth/clientAuth';
import { safeErrorText } from '../lib/friendlyError';
import { addressApi as api } from './AddressReport';

export type PropertyOutcome = 'building_found' | 'no_building' | 'cannot_tell';
type PersonDecision = 'building_there' | 'open_land' | 'cannot_tell';
export interface PropertyStep { n: number; action: string; result: string; site: string; ok: boolean; at: string; shot: { file: string; sha256: string; bytes: number } | null; screen_url: string | null }
export interface PropertyData {
  outcome: PropertyOutcome; sentence: string; radius_m: number; nearest_m: number | null;
  sources: Array<{ id: string; label: string; coverage: 'complete' | 'partial'; ran: boolean; gap: string | null; found: number }>;
  landuse: string[];
  agent: { browser: 'ran' | 'off' | 'unavailable' | 'failed'; browser_note: string; steps: PropertyStep[]; osm_search: null | { found: boolean; results: number; name: string | null; distance_m: number | null }; blocked_hosts: string[] };
  run_by: string; run_at: string;
  person: null | { decision: PersonDecision; note: string; by: string; at: string };
}

export const OUTCOME_TAG: Record<PropertyOutcome, string> = { building_found: 'Building found', no_building: 'No building found', cannot_tell: 'Cannot tell' };
export const OUTCOME_TONE: Record<PropertyOutcome, string> = { building_found: 'bg-emerald-700 text-white ct-on-strong', no_building: 'bg-red-700 text-white ct-on-strong', cannot_tell: 'bg-amber-400 text-amber-950' };
const PERSON_TAG: Record<PersonDecision, string> = { building_there: 'Building there', open_land: 'Open land', cannot_tell: 'Cannot tell' };
const PERSON_TONE: Record<PersonDecision, string> = { building_there: 'bg-emerald-700 text-white ct-on-strong', open_land: 'bg-red-700 text-white ct-on-strong', cannot_tell: 'bg-amber-400 text-amber-950' };

/** One screenshot, fetched with the signed-in person's token (it belongs to one organisation only). */
export function AgentScreenshot({ step, compact = false }: { step: PropertyStep; compact?: boolean }) {
  const [src, setSrc] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState('');
  React.useEffect(() => {
    if (!step.screen_url) return;
    let url: string | null = null; let live = true;
    fetch(step.screen_url, { headers: authHeader() })
      .then(async (r) => { if (!r.ok) { const j = await r.json().catch(() => ({})); throw Error(j?.error?.message ?? `HTTP ${r.status}`); } return r.blob(); })
      .then((b) => { if (live) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch((e) => { if (live) setFailed(safeErrorText(e)); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [step.screen_url]);
  if (!step.screen_url) return null;
  if (failed) return <p role="alert" className="text-xs text-red-700">Screenshot {step.n} could not be loaded: {failed}</p>;
  if (!src) return <div className={`ct-photo-wait rounded-lg ${compact ? 'h-24' : 'h-56'}`} role="img" aria-label={`Screenshot ${step.n} loading`} />;
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" title="Open full size">
      <img src={src} alt={`Agent screenshot ${step.n}: ${step.action}`} data-testid={`property-shot-${step.n}`} className={`w-full rounded-lg border border-slate-300 object-cover ${compact ? 'h-24' : ''}`} />
    </a>
  );
}

/** The answer, the sentence and the steps with screenshots. Used on the address screen and in the AI room. */
export function PropertyResult({ property, compact = false }: { property: PropertyData; compact?: boolean }) {
  const shots = property.agent.steps.filter((s) => s.screen_url);
  return (
    <div className="space-y-2" data-testid="property-result">
      <p className="flex items-start gap-3">
        <span data-testid="property-outcome" className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap ${OUTCOME_TONE[property.outcome]}`}><Bot size={16} />{OUTCOME_TAG[property.outcome]}</span>
        <span className="text-sm pt-0.5" data-testid="property-sentence">{property.sentence}</span>
      </p>
      <p className="text-xs text-slate-600" data-testid="property-sources">
        Sources: {property.sources.map((s) => (s.ran ? `${s.label} (${s.found} within ${property.radius_m} m)` : `${s.label}: not used, ${s.gap ?? 'no answer'}`)).join(' · ') || 'none answered'}
      </p>
      <p className="text-xs text-slate-600" data-testid="property-browser-note">{property.agent.browser_note}</p>
      {compact ? (
        shots.length > 0 && <div className="grid grid-cols-3 gap-2">{shots.map((s) => <AgentScreenshot key={s.n} step={s} compact />)}</div>
      ) : (
        <ol className="space-y-3" data-testid="property-steps">
          {property.agent.steps.map((s) => (
            <li key={s.n} className="rounded-xl border border-slate-200 p-3 space-y-2">
              <p className="text-sm"><span className="font-bold">Step {s.n}. {s.action}</span>{s.site ? <span className="text-xs text-slate-600"> · {s.site}</span> : null}</p>
              <p className={`text-xs ${s.ok ? 'text-slate-600' : 'text-red-700'}`}>{s.result}</p>
              <AgentScreenshot step={s} />
              {s.shot && <p className="text-[11px] text-slate-500 break-all">SHA-256 {s.shot.sha256} · {s.at.replace('T', ' ').slice(0, 19)} UTC</p>}
            </li>
          ))}
        </ol>
      )}
      {property.agent.blocked_hosts.length > 0 && <p className="text-xs text-slate-600">Blocked (not approved sites): {property.agent.blocked_hosts.join(', ')}</p>}
    </div>
  );
}

/** The panel on the address screen: send the agent, see what it found, record what you saw. */
export function PropertyLook<T extends { check_id: string; property: PropertyData | null; point: unknown }>({ check, onChange, blocked }: { check: T; onChange: (c: T) => void; blocked: string | null }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [note, setNote] = React.useState('');
  const look = async () => {
    setBusy(true); setError('');
    try { onChange(await api<T>(`/api/v1/address-checks/${encodeURIComponent(check.check_id)}/look`, { method: 'POST', body: JSON.stringify({}) })); }
    catch (e) { setError(safeErrorText(e)); } finally { setBusy(false); }
  };
  const record = async (decision: PersonDecision) => {
    setBusy(true); setError('');
    try { onChange(await api<T>(`/api/v1/address-checks/${encodeURIComponent(check.check_id)}/look/person`, { method: 'POST', body: JSON.stringify({ decision, note }) })); }
    catch (e) { setError(safeErrorText(e)); } finally { setBusy(false); }
  };
  const p = check.property;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white ns-light-surface p-4 space-y-3" data-testid="property-look" aria-label="Is there a building at the address">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold">Is there a building at the address, or open land?</h3>
        {!blocked && (
          <button type="button" disabled={busy} onClick={() => void look()} data-testid="property-look-run" className="inline-flex items-center gap-2 rounded-lg bg-blue-700 hover:bg-blue-600 text-white ct-on-strong px-3 py-1.5 text-sm font-bold disabled:opacity-40">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Eye size={16} />}{busy ? 'The agent is looking (up to a minute)...' : p ? 'Send the agent to look again' : 'Send the agent to look'}
          </button>
        )}
      </div>
      {!p && <p className="text-sm text-slate-600">The agent opens the open map in a real browser, searches this address, zooms to the spot and takes a screenshot at each step. Open building data then says whether a building stands inside the search ring. It only reads approved map sites and never signs in or submits anything.</p>}
      {p && <PropertyResult property={p} />}
      {p && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 ns-light-surface p-3 space-y-2" data-testid="property-person">
          <p className="text-sm font-bold">What do you see in the screenshots?</p>
          <p className="flex items-start gap-3">
            <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap ${p.person ? PERSON_TONE[p.person.decision] : 'bg-blue-700 text-white ct-on-strong'}`}><UserCheck size={16} />{p.person ? PERSON_TAG[p.person.decision] : 'Needs a person'}</span>
            <span className="text-sm pt-0.5">{p.person ? `${p.person.by} recorded this on ${p.person.at.replace('T', ' ').slice(0, 16)} UTC.${p.person.note ? ` Note: ${p.person.note}` : ''}` : 'The agent\'s answer is a lead. A person confirms what is at the spot.'}</span>
          </p>
          {blocked ? <p className="text-xs text-slate-600" role="note">{blocked}</p> : (
            <>
              <label className="block text-xs font-semibold">Note (optional)
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you saw, e.g. a house with a tin roof inside the ring" maxLength={500} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void record('building_there')} className="rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white ct-on-strong px-3 py-1.5 text-sm font-bold disabled:opacity-40">Building there</button>
                <button type="button" disabled={busy} onClick={() => void record('open_land')} className="rounded-lg bg-red-700 hover:bg-red-600 text-white ct-on-strong px-3 py-1.5 text-sm font-bold disabled:opacity-40">Open land</button>
                <button type="button" disabled={busy} onClick={() => void record('cannot_tell')} className="rounded-lg bg-amber-400 hover:bg-amber-300 text-amber-950 px-3 py-1.5 text-sm font-bold disabled:opacity-40">Cannot tell</button>
              </div>
              <p className="text-xs text-slate-500">Your name and the time are recorded with your answer.</p>
            </>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  );
}
